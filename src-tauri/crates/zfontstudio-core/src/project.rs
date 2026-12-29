use crate::plist_json::{dict_to_json, to_json};
use norad::designspace::{Axis, DesignSpaceDocument, Dimension};
use norad::{Color, DataRequest, Font, Glyph, Layer, Line, PointType};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value as Json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, thiserror::Error, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ProjectError {
    #[error("{path} is not a UFO folder or a designspace file")]
    NotAProject { path: String },
    #[error("could not read the designspace {path}: {message}")]
    Designspace { path: String, message: String },
    #[error("could not read the UFO {path}: {message}")]
    Ufo { path: String, message: String },
    #[error("the designspace {path} has no sources that could be opened")]
    NoSources { path: String },
    #[error("opening {path} stopped unexpectedly: {message}")]
    Interrupted { path: String, message: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ProjectWarning {
    MissingLayer { ufo: String, layer: String, folder: String },
    SourceFailed { source: String, message: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PointKind {
    Move,
    Line,
    Offcurve,
    Curve,
    Qcurve,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PointSnapshot {
    pub x: f64,
    pub y: f64,
    #[serde(rename = "type")]
    pub kind: PointKind,
    pub smooth: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identifier: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ContourSnapshot {
    pub points: Vec<PointSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identifier: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ComponentSnapshot {
    pub base: String,
    pub transform: [f64; 6],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identifier: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AnchorSnapshot {
    pub x: f64,
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identifier: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GuidelineSnapshot {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub angle: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identifier: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageSnapshot {
    pub file_name: String,
    pub transform: [f64; 6],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GlyphSnapshot {
    pub name: String,
    pub width: f64,
    pub height: f64,
    pub unicodes: Vec<u32>,
    pub contours: Vec<ContourSnapshot>,
    pub components: Vec<ComponentSnapshot>,
    pub anchors: Vec<AnchorSnapshot>,
    pub guidelines: Vec<GuidelineSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<ImageSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub lib: Map<String, Json>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerSnapshot {
    pub name: String,
    pub is_default: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    pub lib: Map<String, Json>,
    pub glyphs: Vec<GlyphSnapshot>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SourceSnapshot {
    pub id: String,
    pub name: String,
    pub path: String,
    pub location: BTreeMap<String, f64>,
    pub info: Map<String, Json>,
    pub lib: Map<String, Json>,
    pub features: String,
    pub groups: BTreeMap<String, Vec<String>>,
    pub kerning: Vec<(String, String, f64)>,
    pub layers: Vec<LayerSnapshot>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AxisSnapshot {
    pub index: usize,
    pub name: String,
    pub tag: String,
    pub minimum: f64,
    pub default: f64,
    pub maximum: f64,
    pub map: Vec<(f64, f64)>,
    pub hidden: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub values: Option<Vec<f64>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceSnapshot {
    pub index: usize,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub family_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filename: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub postscript_name: Option<String>,
    pub location: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConditionSnapshot {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub maximum: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleSnapshot {
    pub name: String,
    pub condition_sets: Vec<Vec<ConditionSnapshot>>,
    pub substitutions: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MasterSnapshot {
    pub index: usize,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layer: Option<String>,
    pub name: String,
    pub location: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectSnapshot {
    pub name: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base: Option<String>,
    pub format: &'static str,
    pub warnings: Vec<ProjectWarning>,
    pub sources: Vec<SourceSnapshot>,
    pub axes: Vec<AxisSnapshot>,
    pub instances: Vec<InstanceSnapshot>,
    pub masters: Vec<MasterSnapshot>,
    pub rules: Vec<RuleSnapshot>,
}

pub fn piecewise_map(v: f64, map: &[(f64, f64)]) -> f64 {
    let Some(&(first_in, first_out)) = map.first() else {
        return v;
    };
    let &(last_in, last_out) = map.last().unwrap_or(&(first_in, first_out));
    if v <= first_in {
        return v + first_out - first_in;
    }
    if v >= last_in {
        return v + last_out - last_in;
    }
    for pair in map.windows(2) {
        let ((a_in, a_out), (b_in, b_out)) = (pair[0], pair[1]);
        if v <= b_in {
            return a_out + (b_out - a_out) * (v - a_in) / (b_in - a_in);
        }
    }
    v
}

fn axis_snapshot((index, axis): (usize, &Axis)) -> AxisSnapshot {
    let mut map: Vec<(f64, f64)> = axis.map.iter().flatten().map(|m| (m.input, m.output)).collect();
    map.sort_by(|a, b| a.0.total_cmp(&b.0));
    map.dedup_by(|a, b| a.0 == b.0);
    let values = axis.values.clone();
    let lowest = values.iter().flatten().copied().fold(f64::INFINITY, f64::min);
    let highest = values.iter().flatten().copied().fold(f64::NEG_INFINITY, f64::max);
    AxisSnapshot {
        index,
        name: axis.name.clone(),
        tag: axis.tag.clone(),
        minimum: axis.minimum.unwrap_or(if lowest.is_finite() { lowest } else { axis.default }),
        default: axis.default,
        maximum: axis.maximum.unwrap_or(if highest.is_finite() { highest } else { axis.default }),
        map,
        hidden: axis.hidden,
        values,
    }
}

pub fn design_location(dims: &[Dimension], axes: &[AxisSnapshot]) -> BTreeMap<String, f64> {
    let mut out = BTreeMap::new();
    for axis in axes {
        let dim = dims.iter().find(|d| d.name == axis.name);
        let value = match dim {
            Some(Dimension { xvalue: Some(x), .. }) => *x,
            Some(Dimension { uservalue: Some(u), .. }) => piecewise_map(*u, &axis.map),
            _ => piecewise_map(axis.default, &axis.map),
        };
        out.insert(axis.name.clone(), value);
    }
    for d in dims {
        if !out.contains_key(&d.name) {
            if let Some(x) = d.xvalue.or(d.uservalue) {
                out.insert(d.name.clone(), x);
            }
        }
    }
    out
}

pub enum ProjectPath {
    Ufo(PathBuf),
    Designspace(PathBuf),
}

pub fn resolve(path: &Path) -> Option<ProjectPath> {
    let is_ufo = |p: &Path| p.is_dir() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("ufo"));
    if path.is_file() && path.extension().is_some_and(|e| e.eq_ignore_ascii_case("designspace")) {
        return Some(ProjectPath::Designspace(path.to_path_buf()));
    }
    path.ancestors().find(|p| is_ufo(p)).map(|p| ProjectPath::Ufo(p.to_path_buf()))
}

pub fn color_string(c: &Color) -> String {
    let (r, g, b, a) = c.channels();
    format!("{r},{g},{b},{a}")
}

fn point_kind(t: &PointType) -> PointKind {
    match t {
        PointType::Move => PointKind::Move,
        PointType::Line => PointKind::Line,
        PointType::OffCurve => PointKind::Offcurve,
        PointType::Curve => PointKind::Curve,
        PointType::QCurve => PointKind::Qcurve,
    }
}

fn object_libs(g: &Glyph) -> plist::Dictionary {
    let mut libs = plist::Dictionary::new();
    let mut add = |id: Option<&norad::Identifier>, lib: Option<&plist::Dictionary>| {
        if let (Some(id), Some(lib)) = (id, lib) {
            libs.insert(id.as_str().to_string(), plist::Value::Dictionary(lib.clone()));
        }
    };
    for a in &g.anchors {
        add(a.identifier(), a.lib());
    }
    for gl in &g.guidelines {
        add(gl.identifier(), gl.lib());
    }
    for c in &g.contours {
        add(c.identifier(), c.lib());
        for p in &c.points {
            add(p.identifier(), p.lib());
        }
    }
    for c in &g.components {
        add(c.identifier(), c.lib());
    }
    libs
}

fn glyph_lib(g: &Glyph) -> Map<String, Json> {
    let mut lib = dict_to_json(&g.lib);
    let objects = object_libs(g);
    if !objects.is_empty() {
        lib.insert(PUBLIC_OBJECT_LIBS.into(), to_json(&plist::Value::Dictionary(objects)));
    }
    lib
}

pub const PUBLIC_OBJECT_LIBS: &str = "public.objectLibs";

fn raw_plist(path: &Path) -> Option<plist::Dictionary> {
    if !path.is_file() {
        return Some(plist::Dictionary::new());
    }
    plist::Value::from_file(path).ok()?.into_dictionary()
}

fn raw_groups(path: &Path) -> Option<BTreeMap<String, Vec<String>>> {
    raw_plist(path)?
        .into_iter()
        .map(|(k, v)| {
            let members = v.into_array()?.into_iter().map(|m| m.into_string()).collect::<Option<Vec<_>>>()?;
            Some((k, members))
        })
        .collect()
}

fn raw_kerning(path: &Path) -> Option<Vec<(String, String, f64)>> {
    let mut out = Vec::new();
    for (first, seconds) in raw_plist(path)? {
        for (second, value) in seconds.into_dictionary()? {
            let v = value.as_real().or_else(|| value.as_signed_integer().map(|i| i as f64))?;
            out.push((first.clone(), second, v));
        }
    }
    Some(out)
}

fn transform(t: &norad::AffineTransform) -> [f64; 6] {
    [t.x_scale, t.xy_scale, t.yx_scale, t.y_scale, t.x_offset, t.y_offset]
}

pub fn glyph_snapshot(g: &Glyph) -> GlyphSnapshot {
    GlyphSnapshot {
        name: g.name().to_string(),
        width: g.width,
        height: g.height,
        unicodes: g.codepoints.iter().map(u32::from).collect(),
        contours: g
            .contours
            .iter()
            .map(|c| ContourSnapshot {
                points: c
                    .points
                    .iter()
                    .map(|p| PointSnapshot {
                        x: p.x,
                        y: p.y,
                        kind: point_kind(&p.typ),
                        smooth: p.smooth,
                        name: p.name.as_ref().map(|n| n.to_string()),
                        identifier: p.identifier().map(|i| i.as_str().to_string()),
                    })
                    .collect(),
                identifier: c.identifier().map(|i| i.as_str().to_string()),
            })
            .collect(),
        components: g
            .components
            .iter()
            .map(|c| ComponentSnapshot {
                base: c.base.to_string(),
                transform: transform(&c.transform),
                identifier: c.identifier().map(|i| i.as_str().to_string()),
            })
            .collect(),
        anchors: g
            .anchors
            .iter()
            .map(|a| AnchorSnapshot {
                x: a.x,
                y: a.y,
                name: a.name.as_ref().map(|n| n.to_string()),
                color: a.color.as_ref().map(color_string),
                identifier: a.identifier().map(|i| i.as_str().to_string()),
            })
            .collect(),
        guidelines: g
            .guidelines
            .iter()
            .map(|gl| {
                let (x, y, angle) = match gl.line {
                    Line::Vertical(x) => (Some(x), None, None),
                    Line::Horizontal(y) => (None, Some(y), None),
                    Line::Angle { x, y, degrees } => (Some(x), Some(y), Some(degrees)),
                };
                GuidelineSnapshot {
                    x,
                    y,
                    angle,
                    name: gl.name.as_ref().map(|n| n.to_string()),
                    color: gl.color.as_ref().map(color_string),
                    identifier: gl.identifier().map(|i| i.as_str().to_string()),
                }
            })
            .collect(),
        image: g.image.as_ref().map(|i| ImageSnapshot {
            file_name: i.file_name().to_string_lossy().into_owned(),
            transform: transform(&i.transform),
            color: i.color.as_ref().map(color_string),
        }),
        note: g.note.clone(),
        lib: glyph_lib(g),
    }
}

fn layer_snapshot(layer: &Layer, is_default: bool) -> LayerSnapshot {
    LayerSnapshot {
        name: layer.name().to_string(),
        is_default,
        color: layer.color.as_ref().map(color_string),
        lib: dict_to_json(&layer.lib),
        glyphs: layer.iter().map(glyph_snapshot).collect(),
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string())
}

pub fn load_ufo_tolerant(path: &Path) -> Result<(Font, Vec<ProjectWarning>), ProjectError> {
    let skipped = Mutex::new(Vec::new());
    let request = DataRequest::all().filter_layers(|name, dir| {
        let ok = path.join(dir).join("contents.plist").is_file();
        if !ok {
            skipped.lock().unwrap().push(ProjectWarning::MissingLayer {
                ufo: file_name(path),
                layer: name.to_string(),
                folder: dir.display().to_string(),
            });
        }
        ok
    });
    let font = Font::load_requested_data(path, request).map_err(|e| ProjectError::Ufo {
        path: path.display().to_string(),
        message: e.to_string(),
    })?;
    Ok((font, skipped.into_inner().unwrap()))
}

pub fn source_snapshot(id: String, name: String, path: &Path, location: BTreeMap<String, f64>, font: &Font) -> SourceSnapshot {
    let default_name = font.default_layer().name().clone();
    let info = raw_plist(&path.join("fontinfo.plist"))
        .or_else(|| plist::to_value(&font.font_info).ok().and_then(|v| v.into_dictionary()))
        .map(|d| dict_to_json(&d))
        .unwrap_or_default();
    let lib = raw_plist(&path.join("lib.plist")).unwrap_or_else(|| font.lib.clone());
    let groups = raw_groups(&path.join("groups.plist")).unwrap_or_else(|| {
        font.groups
            .iter()
            .map(|(k, v)| (k.to_string(), v.iter().map(|n| n.to_string()).collect()))
            .collect()
    });
    let kerning = raw_kerning(&path.join("kerning.plist")).unwrap_or_else(|| {
        font.kerning
            .iter()
            .flat_map(|(first, seconds)| seconds.iter().map(move |(second, v)| (first.to_string(), second.to_string(), *v)))
            .collect()
    });
    SourceSnapshot {
        id,
        name,
        path: path.display().to_string(),
        location,
        info,
        lib: dict_to_json(&lib),
        features: font.features.clone(),
        groups,
        kerning,
        layers: font.iter_layers().map(|l| layer_snapshot(l, *l.name() == default_name)).collect(),
    }
}

fn family_name(font: &Font, fallback: &Path) -> String {
    font.font_info
        .family_name
        .clone()
        .unwrap_or_else(|| fallback.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default())
}

fn source_label(designspace_style: Option<&str>, ufo_style: Option<&str>, designspace_name: Option<&str>, filename: &str) -> String {
    [designspace_style, ufo_style, designspace_name]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            Path::new(filename)
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| filename.to_string())
        })
}

struct LoadedSource {
    snapshot: SourceSnapshot,
    family: String,
    warnings: Vec<ProjectWarning>,
}

pub fn load_project(path: &Path) -> Result<ProjectSnapshot, ProjectError> {
    match resolve(path) {
        Some(ProjectPath::Ufo(ufo)) => {
            let (font, warnings) = load_ufo_tolerant(&ufo)?;
            let name = family_name(&font, &ufo);
            let style = font.font_info.style_name.clone().unwrap_or_default();
            let source = source_snapshot("default".into(), style, &ufo, BTreeMap::new(), &font);
            Ok(ProjectSnapshot {
                name,
                path: ufo.display().to_string(),
                base: None,
                format: "ufo",
                warnings,
                sources: vec![source],
                axes: Vec::new(),
                instances: Vec::new(),
                masters: Vec::new(),
                rules: Vec::new(),
            })
        }
        Some(ProjectPath::Designspace(ds)) => {
            let doc = DesignSpaceDocument::load(&ds).map_err(|e| ProjectError::Designspace {
                path: ds.display().to_string(),
                message: e.to_string(),
            })?;
            let base = ds.parent().unwrap_or(Path::new("."));
            let axes: Vec<AxisSnapshot> = doc.axes.iter().enumerate().map(axis_snapshot).collect();
            let mut files: Vec<&norad::designspace::Source> = Vec::new();
            for s in &doc.sources {
                match files.iter().position(|f| f.filename == s.filename) {
                    Some(i) if files[i].layer.is_some() && s.layer.is_none() => files[i] = s,
                    Some(_) => {}
                    None => files.push(s),
                }
            }
            let loaded: Vec<Result<LoadedSource, ProjectWarning>> = files
                .par_iter()
                .map(|s| {
                    let ufo = base.join(&s.filename);
                    let (font, warnings) = load_ufo_tolerant(&ufo).map_err(|e| ProjectWarning::SourceFailed {
                        source: s.filename.clone(),
                        message: match e {
                            ProjectError::Ufo { message, .. } => message,
                            other => other.to_string(),
                        },
                    })?;
                    let location = design_location(&s.location, &axes);
                    let name = source_label(
                        s.stylename.as_deref(),
                        font.font_info.style_name.as_deref(),
                        s.name.as_deref(),
                        &s.filename,
                    );
                    let family = family_name(&font, &ufo);
                    Ok(LoadedSource {
                        snapshot: source_snapshot(s.filename.clone(), name, &ufo, location, &font),
                        family,
                        warnings,
                    })
                })
                .collect();
            let mut warnings = Vec::new();
            let mut sources = Vec::new();
            let mut family = None;
            for r in loaded {
                match r {
                    Ok(loaded) => {
                        family.get_or_insert(loaded.family);
                        warnings.extend(loaded.warnings);
                        sources.push(loaded.snapshot);
                    }
                    Err(e) => warnings.push(e),
                }
            }
            if sources.is_empty() {
                return Err(ProjectError::NoSources {
                    path: ds.display().to_string(),
                });
            }
            let name = family.unwrap_or_else(|| ds.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
            let masters = doc
                .sources
                .iter()
                .enumerate()
                .filter(|(_, s)| sources.iter().any(|loaded| loaded.id == s.filename))
                .map(|(index, s)| {
                    let base = sources
                        .iter()
                        .find(|loaded| loaded.id == s.filename)
                        .map(|l| l.name.clone())
                        .unwrap_or_default();
                    MasterSnapshot {
                        index,
                        source: s.filename.clone(),
                        layer: s.layer.clone(),
                        name: match &s.layer {
                            Some(layer) => format!("{base} / {layer}"),
                            None => base,
                        },
                        location: design_location(&s.location, &axes),
                    }
                })
                .collect();
            Ok(ProjectSnapshot {
                name,
                path: ds.display().to_string(),
                base: std::fs::read_to_string(&ds).ok(),
                format: "designspace",
                warnings,
                sources,
                masters,
                rules: doc
                    .rules
                    .rules
                    .iter()
                    .enumerate()
                    .map(|(i, r)| RuleSnapshot {
                        name: r.name.clone().unwrap_or_else(|| format!("rule {}", i + 1)),
                        condition_sets: r
                            .condition_sets
                            .iter()
                            .map(|set| {
                                set.conditions
                                    .iter()
                                    .map(|c| ConditionSnapshot {
                                        name: c.name.clone(),
                                        minimum: c.minimum,
                                        maximum: c.maximum,
                                    })
                                    .collect()
                            })
                            .collect(),
                        substitutions: r.substitutions.iter().map(|s| (s.name.to_string(), s.with.to_string())).collect(),
                    })
                    .collect(),
                instances: doc
                    .instances
                    .iter()
                    .enumerate()
                    .map(|(i, inst)| InstanceSnapshot {
                        index: i,
                        name: inst
                            .name
                            .clone()
                            .or_else(|| inst.stylename.clone())
                            .unwrap_or_else(|| format!("Instance {}", i + 1)),
                        family_name: inst.familyname.clone(),
                        style_name: inst.stylename.clone(),
                        filename: inst.filename.clone(),
                        postscript_name: inst.postscriptfontname.clone(),
                        location: design_location(&inst.location, &axes),
                    })
                    .collect(),
                axes,
            })
        }
        None => Err(ProjectError::NotAProject {
            path: path.display().to_string(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixtures() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans")
    }

    #[test]
    fn a_designspace_opens_with_every_source() {
        let snap = load_project(&fixtures().join("MutatorSans-weight-only.designspace")).unwrap();
        assert_eq!(snap.format, "designspace");
        assert_eq!(snap.sources.len(), 2);
        assert!(snap.warnings.is_empty(), "{:?}", snap.warnings);
        let light = &snap.sources[0];
        assert_eq!(light.location.get("weight"), Some(&0.0));
        assert!(light.layers.iter().filter(|l| l.is_default).count() == 1);
        assert!(!light.kerning.is_empty());
    }

    #[test]
    fn axes_and_instances_come_with_the_designspace() {
        let snap = load_project(&fixtures().join("MutatorSans-weight-only.designspace")).unwrap();
        assert_eq!(snap.axes.len(), 1);
        let wght = &snap.axes[0];
        assert_eq!(
            (wght.name.as_str(), wght.tag.as_str(), wght.minimum, wght.default, wght.maximum),
            ("weight", "wght", 0.0, 0.0, 1000.0)
        );
        assert_eq!(snap.instances.len(), 2);
        assert_eq!(snap.instances[1].style_name.as_deref(), Some("BoldCondensed"));
        assert_eq!(snap.instances[1].location.get("weight"), Some(&1000.0));
        let ufo = load_project(&fixtures().join("MutatorSansLightCondensed.ufo")).unwrap();
        assert!(ufo.axes.is_empty() && ufo.instances.is_empty());
    }

    #[test]
    fn user_values_go_through_the_axis_map_and_missing_axes_use_the_default() {
        let dir = std::env::temp_dir().join(format!("zfs-ds5-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        for ufo in ["MutatorSansLightCondensed.ufo", "MutatorSansBoldCondensed.ufo"] {
            let target = dir.join(ufo);
            for entry in walk(&fixtures().join(ufo)) {
                let rel = entry.strip_prefix(fixtures().join(ufo)).unwrap();
                std::fs::create_dir_all(target.join(rel).parent().unwrap()).unwrap();
                std::fs::copy(&entry, target.join(rel)).unwrap();
            }
        }
        let ds = dir.join("Test.designspace");
        std::fs::write(
            &ds,
            r#"<?xml version='1.0' encoding='UTF-8'?>
<designspace format="5.0">
  <axes>
    <axis tag="wght" name="Weight" minimum="100" maximum="900" default="400">
      <map input="100" output="20"/>
      <map input="400" output="80"/>
      <map input="900" output="200"/>
    </axis>
    <axis tag="wdth" name="Width" minimum="75" maximum="100" default="100"/>
  </axes>
  <sources>
    <source filename="MutatorSansLightCondensed.ufo"><location><dimension name="Weight" uservalue="100"/></location></source>
    <source filename="MutatorSansBoldCondensed.ufo"><location><dimension name="Weight" xvalue="200"/><dimension name="Width" uservalue="75"/></location></source>
  </sources>
  <instances>
    <instance name="Medium"><location><dimension name="Weight" uservalue="650"/></location></instance>
  </instances>
</designspace>
"#,
        )
        .unwrap();
        let snap = load_project(&ds).unwrap();
        let loc = |i: usize| snap.sources[i].location.clone();
        assert_eq!(loc(0), BTreeMap::from([("Weight".to_string(), 20.0), ("Width".to_string(), 100.0)]));
        assert_eq!(loc(1), BTreeMap::from([("Weight".to_string(), 200.0), ("Width".to_string(), 75.0)]));
        assert_eq!(snap.instances[0].name, "Medium");
        assert_eq!(snap.instances[0].location.get("Weight"), Some(&140.0));
        assert_eq!(snap.axes[0].map, vec![(100.0, 20.0), (400.0, 80.0), (900.0, 200.0)]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn layer_sources_become_masters_without_loading_their_ufo_twice() {
        let dir = std::env::temp_dir().join(format!("zfs-layers-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        for ufo in ["MutatorSansLightCondensed.ufo", "MutatorSansBoldCondensed.ufo"] {
            for entry in walk(&fixtures().join(ufo)) {
                let rel = entry.strip_prefix(fixtures().join(ufo)).unwrap();
                std::fs::create_dir_all(dir.join(ufo).join(rel).parent().unwrap()).unwrap();
                std::fs::copy(&entry, dir.join(ufo).join(rel)).unwrap();
            }
        }
        let ds = dir.join("Layers.designspace");
        std::fs::write(
            &ds,
            r#"<?xml version='1.0' encoding='UTF-8'?>
<designspace format="4.1">
  <axes><axis tag="wght" name="weight" minimum="0" maximum="1000" default="0"/></axes>
  <rules>
    <rule name="narrow">
      <conditionset><condition name="weight" minimum="600"/></conditionset>
      <sub name="I" with="I.narrow"/>
    </rule>
  </rules>
  <sources>
    <source filename="MutatorSansLightCondensed.ufo" layer="support.crossbar" stylename="Support"><location><dimension name="weight" xvalue="700"/></location></source>
    <source filename="MutatorSansLightCondensed.ufo" stylename="Light"><location><dimension name="weight" xvalue="0"/></location></source>
    <source filename="MutatorSansBoldCondensed.ufo" stylename="Bold"><location><dimension name="weight" xvalue="1000"/></location></source>
  </sources>
</designspace>
"#,
        )
        .unwrap();
        let snap = load_project(&ds).unwrap();
        assert_eq!(
            snap.sources.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
            ["MutatorSansLightCondensed.ufo", "MutatorSansBoldCondensed.ufo"]
        );
        assert_eq!(snap.sources[0].location.get("weight"), Some(&0.0));
        let masters: Vec<_> = snap
            .masters
            .iter()
            .map(|m| (m.source.as_str(), m.layer.as_deref(), m.location["weight"]))
            .collect();
        assert_eq!(
            masters,
            [
                ("MutatorSansLightCondensed.ufo", Some("support.crossbar"), 700.0),
                ("MutatorSansLightCondensed.ufo", None, 0.0),
                ("MutatorSansBoldCondensed.ufo", None, 1000.0)
            ]
        );
        assert_eq!(snap.masters[0].name, "Light / support.crossbar");
        assert_eq!(snap.rules.len(), 1);
        assert_eq!(snap.rules[0].name, "narrow");
        assert_eq!(snap.rules[0].condition_sets[0][0].minimum, Some(600.0));
        assert_eq!(snap.rules[0].condition_sets[0][0].maximum, None);
        assert_eq!(snap.rules[0].substitutions, [("I".to_string(), "I.narrow".to_string())]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn walk(dir: &Path) -> Vec<PathBuf> {
        let mut out = Vec::new();
        for e in std::fs::read_dir(dir).unwrap().flatten() {
            let p = e.path();
            if p.is_dir() {
                out.extend(walk(&p));
            } else {
                out.push(p);
            }
        }
        out
    }

    #[test]
    fn the_axis_map_is_piecewise_linear_and_extends_past_its_ends() {
        let map = [(100.0, 20.0), (400.0, 80.0), (900.0, 200.0)];
        assert_eq!(piecewise_map(400.0, &map), 80.0);
        assert_eq!(piecewise_map(250.0, &map), 50.0);
        assert_eq!(piecewise_map(50.0, &map), -30.0);
        assert_eq!(piecewise_map(1000.0, &map), 300.0);
        assert_eq!(piecewise_map(7.0, &[]), 7.0);
    }

    #[test]
    fn a_file_inside_a_ufo_opens_that_ufo() {
        let snap = load_project(&fixtures().join("MutatorSansLightCondensed.ufo/glyphs/A_.glif")).unwrap();
        assert_eq!(snap.format, "ufo");
        assert!(snap.path.ends_with("MutatorSansLightCondensed.ufo"));
    }

    #[test]
    fn snapshot_glyphs_match_norad_exactly() {
        let ufo = fixtures().join("MutatorSansLightCondensed.ufo");
        let font = Font::load(&ufo).unwrap();
        let snap = load_project(&ufo).unwrap();
        let src = &snap.sources[0];
        let total: usize = font.iter_layers().map(|l| l.len()).sum();
        assert_eq!(src.layers.iter().map(|l| l.glyphs.len()).sum::<usize>(), total);
        for layer in &src.layers {
            let original = font.layers.get(&layer.name).unwrap();
            for g in &layer.glyphs {
                let o = original.get_glyph(&g.name).unwrap();
                assert_eq!(g.width, o.width);
                let points: Vec<(f64, f64)> = o.contours.iter().flat_map(|c| c.points.iter().map(|p| (p.x, p.y))).collect();
                let ours: Vec<(f64, f64)> = g.contours.iter().flat_map(|c| c.points.iter().map(|p| (p.x, p.y))).collect();
                assert_eq!(points, ours, "{}", g.name);
                assert_eq!(g.components.len(), o.components.len());
                assert_eq!(g.anchors.len(), o.anchors.len());
                assert_eq!(g.guidelines.len(), o.guidelines.len());
            }
        }
    }

    #[test]
    fn sources_are_named_by_style_before_file_name() {
        assert_eq!(source_label(Some("Bold"), Some("Caption 0"), Some("master.0"), "a/B.ufo"), "Bold");
        assert_eq!(source_label(None, Some("Caption 0"), Some("master.0"), "a/B.ufo"), "Caption 0");
        assert_eq!(source_label(Some(" "), None, Some("master.0"), "a/B.ufo"), "master.0");
        assert_eq!(source_label(None, None, None, "Masters/text/SourceSerif_1.ufo"), "SourceSerif_1");
    }

    #[test]
    fn colors_keep_full_precision() {
        let c = Color::new(0.386, 0.3097, 0.614, 0.6525).unwrap();
        assert_eq!(color_string(&c), "0.386,0.3097,0.614,0.6525");
    }

    #[test]
    fn a_missing_layer_folder_is_skipped_with_a_warning() {
        let tmp = std::env::temp_dir().join(format!("zfs-missing-layer-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let ufo = tmp.join("Broken.ufo");
        let font = Font::load(fixtures().join("MutatorSansLightCondensed.ufo")).unwrap();
        font.save(&ufo).unwrap();
        let layer_dir = ufo.join("glyphs.background");
        assert!(layer_dir.is_dir());
        std::fs::remove_dir_all(&layer_dir).unwrap();
        assert!(Font::load(&ufo).is_err());
        let snap = load_project(&ufo).unwrap();
        assert_eq!(
            snap.warnings,
            vec![ProjectWarning::MissingLayer {
                ufo: "Broken.ufo".into(),
                layer: "background".into(),
                folder: "glyphs.background".into(),
            }]
        );
        assert_eq!(serde_json::to_value(&snap.warnings[0]).unwrap()["kind"], "missingLayer");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    #[ignore = "needs ZFS_CORPUS pointing at a folder of real UFO and designspace sources"]
    fn every_project_in_the_corpus_opens() {
        let root = PathBuf::from(std::env::var("ZFS_CORPUS").expect("set ZFS_CORPUS"));
        let mut stack = vec![root];
        let mut opened = 0;
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(&dir).unwrap().flatten() {
                let p = entry.path();
                let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
                if ext == "designspace" || (ext == "ufo" && p.is_dir()) {
                    let snap = load_project(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
                    assert!(!snap.sources.is_empty());
                    opened += 1;
                } else if p.is_dir() {
                    stack.push(p);
                }
            }
        }
        assert!(opened > 0);
        eprintln!("opened {opened} projects");
    }

    #[test]
    fn something_else_is_rejected() {
        let err = load_project(&fixtures().join("LICENSE")).unwrap_err();
        assert!(matches!(err, ProjectError::NotAProject { .. }));
        assert_eq!(serde_json::to_value(&err).unwrap()["kind"], "notAProject");
    }
}
