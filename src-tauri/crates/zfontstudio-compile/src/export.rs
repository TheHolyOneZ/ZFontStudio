use crate::otf::{ttf_to_otf, OtfOptions};
use crate::{compile_ttf, CompileError};
use kurbo::{BezPath, PathEl};
use norad::{Contour, ContourPoint, PointType};
use read_fonts::types::{NameId, Tag};
use read_fonts::{FontRef, TableProvider};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use write_fonts::FontBuilder;
use zfontstudio_core::booleans::remove_overlap;
use zfontstudio_core::designspace::DesignspaceEdit;
use zfontstudio_core::outline::{contour_path, glyph_path};
use zfontstudio_core::project::load_ufo_tolerant;
use zfontstudio_core::save::{SaveError, SourceChanges};
use zfontstudio_core::stage::{stage_project, StageError, Staged, StagedSource};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ExportKind {
    StaticTtf,
    StaticOtf,
    Variable,
    InstancesTtf,
    InstancesOtf,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceBuild {
    pub stem: String,
    pub changes: SourceChanges,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub project: String,
    #[serde(default)]
    pub sources: Vec<SourceChanges>,
    #[serde(default)]
    pub designspace: Option<DesignspaceEdit>,
    #[serde(default)]
    pub instances: Vec<InstanceBuild>,
    pub kind: ExportKind,
    pub folder: String,
    #[serde(default)]
    pub hint: bool,
    #[serde(default)]
    pub web: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Hinting {
    Off,
    Cff,
    Ttfautohint { version: String },
    Missing,
    Unsupported,
    Failed { message: String },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExportedFont {
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    pub folder: String,
    pub fonts: Vec<ExportedFont>,
    pub hinting: Hinting,
}

#[derive(Debug, thiserror::Error, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ExportError {
    #[error("{path} is not a UFO or designspace")]
    NotAProject { path: String },
    #[error("the designspace {path} could not be read: {message}")]
    Designspace { path: String, message: String },
    #[error("the sources of {path} do not share a common folder")]
    Scattered { path: String },
    #[error("{path} has fewer than two masters, so it cannot become a variable font")]
    NotVariable { path: String },
    #[error("{path} has no master to export")]
    NoMasters { path: String },
    #[error("{path} has no instances to export")]
    NoInstances { path: String },
    #[error("{path} is a UFO {version} source; only UFO 3 can take unsaved changes")]
    NotUfo3 { path: String, version: String },
    #[error("{path} has no layer called {layer}")]
    MissingLayer { path: String, layer: String },
    #[error("{path}: {message}")]
    Io { path: String, message: String },
    #[error("{path} is malformed: {message}")]
    Malformed { path: String, message: String },
    #[error("no file name could be made for the glyph {glyph}")]
    FileName { glyph: String },
    #[error("{input} could not be compiled: {message}")]
    Compile { input: String, message: String },
    #[error("overlaps in {glyph} could not be removed: {message}")]
    Overlap { glyph: String, message: String },
}

fn unstaged(staged: Option<&Staged>, path: String) -> String {
    match staged {
        Some(s) => s.original_path(Path::new(&path)).display().to_string(),
        None => path,
    }
}

fn from_save(e: SaveError, staged: Option<&Staged>) -> ExportError {
    match e {
        SaveError::NotUfo3 { path, version } => ExportError::NotUfo3 {
            path: unstaged(staged, path),
            version,
        },
        SaveError::MissingLayer { path, layer } => ExportError::MissingLayer {
            path: unstaged(staged, path),
            layer,
        },
        SaveError::Io { path, message } => ExportError::Io {
            path: unstaged(staged, path),
            message,
        },
        SaveError::Malformed { path, message } => ExportError::Malformed {
            path: unstaged(staged, path),
            message,
        },
        SaveError::FileName { glyph } => ExportError::FileName { glyph },
    }
}

impl From<StageError> for ExportError {
    fn from(e: StageError) -> Self {
        match e {
            StageError::NotAProject { path } => ExportError::NotAProject { path },
            StageError::Designspace { path, message } => ExportError::Designspace { path, message },
            StageError::Scattered { path } => ExportError::Scattered { path },
            StageError::Io { path, message } => ExportError::Io { path, message },
            StageError::Save(e) => from_save(e, None),
        }
    }
}

pub fn path_to_contours(path: &BezPath) -> Vec<Contour> {
    let pt = |p: kurbo::Point, typ: PointType| ContourPoint::new(p.x, p.y, typ, false, None, None);
    let mut out = Vec::new();
    let mut points: Vec<ContourPoint> = Vec::new();
    let flush_open = |points: &mut Vec<ContourPoint>, out: &mut Vec<Contour>| {
        if points.len() > 1 {
            points[0].typ = PointType::Move;
            out.push(Contour::new(std::mem::take(points), None));
        }
        points.clear();
    };
    for el in path.elements() {
        match *el {
            PathEl::MoveTo(p) => {
                flush_open(&mut points, &mut out);
                points.push(pt(p, PointType::Line));
            }
            PathEl::LineTo(p) => points.push(pt(p, PointType::Line)),
            PathEl::QuadTo(a, p) => {
                points.push(pt(a, PointType::OffCurve));
                points.push(pt(p, PointType::QCurve));
            }
            PathEl::CurveTo(a, b, p) => {
                points.push(pt(a, PointType::OffCurve));
                points.push(pt(b, PointType::OffCurve));
                points.push(pt(p, PointType::Curve));
            }
            PathEl::ClosePath => {
                if points.len() > 1 {
                    let first = (points[0].x, points[0].y);
                    let last = points.last().map(|p| (p.x, p.y, p.typ));
                    if let Some((x, y, typ)) = last {
                        if (x, y) == first && typ != PointType::OffCurve {
                            points.pop();
                            points[0].typ = typ;
                        }
                    }
                    if points.len() > 1 {
                        out.push(Contour::new(std::mem::take(&mut points), None));
                    }
                }
                points.clear();
            }
        }
    }
    flush_open(&mut points, &mut out);
    out
}

fn is_open(c: &Contour) -> bool {
    c.points.first().is_some_and(|p| p.typ == PointType::Move)
}

pub fn drop_empty_names(info: &mut norad::FontInfo) -> bool {
    let mut changed = false;
    for field in [
        &mut info.copyright,
        &mut info.family_name,
        &mut info.style_name,
        &mut info.style_map_family_name,
        &mut info.trademark,
        &mut info.open_type_name_compatible_full_name,
        &mut info.open_type_name_description,
        &mut info.open_type_name_designer,
        &mut info.open_type_name_designer_url,
        &mut info.open_type_name_license,
        &mut info.open_type_name_license_url,
        &mut info.open_type_name_manufacturer,
        &mut info.open_type_name_manufacturer_url,
        &mut info.open_type_name_preferred_family_name,
        &mut info.open_type_name_preferred_subfamily_name,
        &mut info.open_type_name_sample_text,
        &mut info.open_type_name_unique_id,
        &mut info.open_type_name_version,
        &mut info.open_type_name_wws_family_name,
        &mut info.open_type_name_wws_subfamily_name,
        &mut info.postscript_font_name,
        &mut info.postscript_full_name,
        &mut info.postscript_weight_name,
    ] {
        if field.as_deref().is_some_and(|s| s.trim().is_empty()) {
            *field = None;
            changed = true;
        }
    }
    changed
}

pub fn fill_style_map_family(info: &mut norad::FontInfo) -> bool {
    if info.style_map_family_name.is_some() {
        return false;
    }
    let Some(family) = info
        .open_type_name_preferred_family_name
        .clone()
        .or_else(|| info.family_name.clone())
    else {
        return false;
    };
    let style = info
        .open_type_name_preferred_subfamily_name
        .clone()
        .or_else(|| info.style_name.clone())
        .unwrap_or_default();
    let ribbi = ["regular", "italic", "bold", "bold italic"].contains(&style.trim().to_lowercase().as_str());
    info.style_map_family_name = Some(if ribbi || style.trim().is_empty() {
        family
    } else {
        format!("{} {}", family.trim(), style.trim())
    });
    true
}

pub fn fill_vendor_id(info: &mut norad::FontInfo) -> bool {
    if info.open_type_os2_vendor_id.as_deref().is_some_and(|v| !v.trim().is_empty()) {
        return false;
    }
    info.open_type_os2_vendor_id = Some("NONE".into());
    true
}

pub fn prepare_source(ufo: &Path, remove_overlaps: bool) -> Result<(), ExportError> {
    let (mut font, _) = load_ufo_tolerant(ufo).map_err(|e| ExportError::Malformed {
        path: ufo.display().to_string(),
        message: e.to_string(),
    })?;
    let mut changed = drop_empty_names(&mut font.font_info);
    changed |= fill_style_map_family(&mut font.font_info);
    changed |= fill_vendor_id(&mut font.font_info);
    if !remove_overlaps {
        if changed {
            font.save(ufo).map_err(|e| ExportError::Io {
                path: ufo.display().to_string(),
                message: e.to_string(),
            })?;
        }
        return Ok(());
    }
    let names: Vec<_> = font
        .default_layer()
        .iter()
        .filter(|g| g.contours.iter().any(|c| !is_open(c)))
        .map(|g| g.name().clone())
        .collect();
    let mut replaced = Vec::with_capacity(names.len());
    for name in &names {
        let Some(glyph) = font.default_layer().get_glyph(name) else {
            continue;
        };
        let overlap = |message: String| ExportError::Overlap {
            glyph: name.to_string(),
            message,
        };
        let (closed, open): (Vec<&Contour>, Vec<&Contour>) = glyph.contours.iter().partition(|c| !is_open(c));
        let mut path = BezPath::new();
        if glyph.components.is_empty() {
            for c in &closed {
                contour_path(&c.points, kurbo::Affine::IDENTITY, &mut path).map_err(|e| overlap(e.to_string()))?;
            }
        } else {
            let mut flat = glyph.clone();
            flat.contours = closed.iter().map(|c| (*c).clone()).collect();
            path = glyph_path(&font, &flat).map_err(|e| overlap(e.to_string()))?;
        }
        let merged = remove_overlap(&path).map_err(|e| overlap(e.to_string()))?;
        let mut contours = path_to_contours(&merged);
        contours.extend(open.into_iter().cloned());
        replaced.push((name.clone(), contours));
    }
    changed |= !replaced.is_empty();
    let layer = font.default_layer_mut();
    for (name, contours) in replaced {
        if let Some(g) = layer.get_glyph_mut(&name) {
            g.contours = contours;
            g.components.clear();
        }
    }
    if changed {
        font.save(ufo).map_err(|e| ExportError::Io {
            path: ufo.display().to_string(),
            message: e.to_string(),
        })?;
    }
    Ok(())
}

const OVERLAP_COMPOUND: u16 = 0x0400;
const REPEAT: u8 = 0x08;
const OVERLAP_SIMPLE: u8 = 0x40;

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    data.get(at..at + 2).map(|b| u16::from_be_bytes([b[0], b[1]]))
}

fn flag_glyph(glyph: &[u8]) -> Result<Vec<u8>, String> {
    if glyph.len() < 10 {
        return Ok(glyph.to_vec());
    }
    let contours = i16::from_be_bytes([glyph[0], glyph[1]]);
    let mut out = glyph.to_vec();
    if contours < 0 {
        let flags = u16_at(glyph, 10).ok_or("a composite glyph is truncated")?;
        out[10..12].copy_from_slice(&(flags | OVERLAP_COMPOUND).to_be_bytes());
        return Ok(out);
    }
    if contours == 0 {
        return Ok(out);
    }
    let at = 10 + 2 * contours as usize;
    let instructions = u16_at(glyph, at).ok_or("a simple glyph is truncated")? as usize;
    let first = at + 2 + instructions;
    let flag = *glyph.get(first).ok_or("a simple glyph has no point flags")?;
    if flag & OVERLAP_SIMPLE != 0 {
        return Ok(out);
    }
    if flag & REPEAT == 0 {
        out[first] = flag | OVERLAP_SIMPLE;
        return Ok(out);
    }
    let repeats = *glyph.get(first + 1).ok_or("a repeated point flag has no count")?;
    let mut middle = vec![(flag & !REPEAT) | OVERLAP_SIMPLE];
    match repeats {
        0 => {}
        1 => middle.push(flag & !REPEAT),
        n => middle.extend_from_slice(&[flag, n - 1]),
    }
    out.splice(first..first + 2, middle);
    Ok(out)
}

pub fn set_overlap_flags(font: &[u8]) -> Result<Vec<u8>, CompileError> {
    let read = |e: read_fonts::ReadError| CompileError::ReadBack(e.to_string());
    let fr = FontRef::new(font).map_err(read)?;
    let Some(glyf) = fr.table_data(Tag::new(b"glyf")) else {
        return Ok(font.to_vec());
    };
    let glyf = glyf.as_bytes();
    let loca_data = fr
        .table_data(Tag::new(b"loca"))
        .ok_or_else(|| CompileError::ReadBack("the loca table is missing".into()))?;
    let loca = loca_data.as_bytes();
    let mut head = fr
        .table_data(Tag::new(b"head"))
        .ok_or_else(|| CompileError::ReadBack("the head table is missing".into()))?
        .as_bytes()
        .to_vec();
    let short = fr.head().map_err(read)?.index_to_loc_format() == 0;
    let count = fr.maxp().map_err(read)?.num_glyphs() as usize;
    let offset = |i: usize| -> Option<usize> {
        if short {
            u16_at(loca, i * 2).map(|v| v as usize * 2)
        } else {
            loca.get(i * 4..i * 4 + 4)
                .map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]) as usize)
        }
    };
    let mut new_glyf = Vec::with_capacity(glyf.len() + count * 4);
    let mut offsets = Vec::with_capacity(count + 1);
    for gid in 0..count {
        let bad = || CompileError::ReadBack(format!("glyph {gid} has a broken loca entry"));
        let (start, end) = (offset(gid).ok_or_else(bad)?, offset(gid + 1).ok_or_else(bad)?);
        let data = glyf.get(start..end).ok_or_else(bad)?;
        offsets.push(new_glyf.len());
        if data.is_empty() {
            continue;
        }
        let flagged = flag_glyph(data).map_err(|e| CompileError::ReadBack(format!("glyph {gid}: {e}")))?;
        new_glyf.extend_from_slice(&flagged);
        while new_glyf.len() % 4 != 0 {
            new_glyf.push(0);
        }
    }
    offsets.push(new_glyf.len());
    let use_short = new_glyf.len() < 0x2_0000;
    let mut new_loca = Vec::with_capacity(offsets.len() * 4);
    for o in &offsets {
        if use_short {
            new_loca.extend_from_slice(&((o / 2) as u16).to_be_bytes());
        } else {
            new_loca.extend_from_slice(&(*o as u32).to_be_bytes());
        }
    }
    head[50..52].copy_from_slice(&i16::from(!use_short).to_be_bytes());

    let mut builder = FontBuilder::new();
    builder.add_raw(Tag::new(b"glyf"), new_glyf);
    builder.add_raw(Tag::new(b"loca"), new_loca);
    builder.add_raw(Tag::new(b"head"), head);
    for rec in fr.table_directory().table_records() {
        let tag = rec.tag();
        if [b"glyf", b"loca", b"head"].iter().any(|t| tag == Tag::new(t)) {
            continue;
        }
        if let Some(data) = fr.table_data(tag) {
            builder.add_raw(tag, data.as_bytes().to_vec());
        }
    }
    Ok(builder.build())
}

fn name_string(fr: &FontRef, id: NameId) -> Option<String> {
    let name = fr.name().ok()?;
    let records = name.name_record();
    let pick = |platform: u16| {
        records
            .iter()
            .filter(|r| r.name_id() == id && r.platform_id() == platform)
            .find_map(|r| r.string(name.string_data()).ok().map(|s| s.chars().collect::<String>()))
    };
    pick(3).or_else(|| pick(1)).filter(|s| !s.trim().is_empty())
}

pub fn safe_file_stem(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim_matches('.').to_string();
    let reserved = ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "LPT1", "LPT2", "LPT3"];
    if trimmed.is_empty() {
        "Untitled".into()
    } else if reserved.iter().any(|r| r.eq_ignore_ascii_case(&trimmed)) {
        format!("{trimmed}_")
    } else {
        trimmed
    }
}

pub fn static_file_name(font: &[u8], fallback: &str, extension: &str) -> String {
    let stem = FontRef::new(font)
        .ok()
        .and_then(|fr| name_string(&fr, NameId::POSTSCRIPT_NAME))
        .unwrap_or_else(|| fallback.to_string());
    format!("{}.{extension}", safe_file_stem(&stem))
}

pub fn variable_file_name(font: &[u8], fallback: &str) -> String {
    let Ok(fr) = FontRef::new(font) else {
        return format!("{}.ttf", safe_file_stem(fallback));
    };
    let family = name_string(&fr, NameId::TYPOGRAPHIC_FAMILY_NAME)
        .or_else(|| name_string(&fr, NameId::FAMILY_NAME))
        .unwrap_or_else(|| fallback.to_string());
    let mut tags: Vec<String> = fr
        .fvar()
        .ok()
        .and_then(|f| {
            f.axes()
                .ok()
                .map(|axes| axes.iter().map(|a| a.axis_tag().to_string().trim_end().to_string()).collect())
        })
        .unwrap_or_default();
    tags.sort_by_key(|t| (t.chars().next().is_some_and(|c| c.is_ascii_uppercase()), t.clone()));
    tags.dedup();
    if tags.is_empty() {
        format!("{}.ttf", safe_file_stem(&family))
    } else {
        format!("{}[{}].ttf", safe_file_stem(&family), tags.join(","))
    }
}

fn write_atomic(path: &Path, data: &[u8]) -> Result<(), ExportError> {
    let err = |e: std::io::Error| ExportError::Io {
        path: path.display().to_string(),
        message: e.to_string(),
    };
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let tmp = path.with_file_name(format!(".{name}.{}.tmp", std::process::id()));
    fs::write(&tmp, data).map_err(err)?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        err(e)
    })
}

fn restage(e: ExportError, staged: &Staged) -> ExportError {
    match e {
        ExportError::Io { path, message } => ExportError::Io {
            path: unstaged(Some(staged), path),
            message,
        },
        ExportError::Malformed { path, message } => ExportError::Malformed {
            path: unstaged(Some(staged), path),
            message,
        },
        other => other,
    }
}

fn compile_source(staged: &Staged, source: &Path, path: &Path) -> Result<Vec<u8>, ExportError> {
    compile_ttf(path, None).map_err(|e| ExportError::Compile {
        input: staged.original_path(source).display().to_string(),
        message: match e {
            CompileError::Fontc { message, .. } => {
                message.replace(&*path.display().to_string(), &staged.original_path(path).display().to_string())
            }
            other => other.to_string(),
        },
    })
}

fn to_otf(staged: &Staged, source: &Path, ttf: &[u8], hint: bool) -> Result<Vec<u8>, ExportError> {
    let input = staged.original_path(source).display().to_string();
    let (ufo, _) = load_ufo_tolerant(source).map_err(|e| ExportError::Malformed {
        path: input.clone(),
        message: e.to_string(),
    })?;
    let options = OtfOptions {
        remove_overlaps: true,
        keep_fractions: false,
        hint,
    };
    ttf_to_otf(&ufo, ttf, options).map_err(|e| match e {
        CompileError::Overlap { glyph, source } => ExportError::Overlap {
            glyph,
            message: source.to_string(),
        },
        other => ExportError::Compile {
            input,
            message: other.to_string(),
        },
    })
}

fn stem_of(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Untitled".into())
}

pub fn export(request: &ExportRequest, scratch: &Path) -> Result<ExportSummary, ExportError> {
    let project = Path::new(&request.project);
    let mut staged = stage_project(project, scratch)?;
    if let Some(edit) = &request.designspace {
        if let Err(e) = staged.apply_designspace(edit) {
            return Err(match e {
                StageError::Save(e) => from_save(e, Some(&staged)),
                other => other.into(),
            });
        }
    }
    for change in &request.sources {
        staged.apply(change).map_err(|e| match e {
            StageError::Save(e) => from_save(e, Some(&staged)),
            other => other.into(),
        })?;
    }

    let mut outputs: Vec<(String, Vec<u8>)> = Vec::new();
    match request.kind {
        ExportKind::StaticTtf | ExportKind::StaticOtf => {
            let masters: Vec<StagedSource> = staged.masters().cloned().collect();
            if masters.is_empty() {
                return Err(ExportError::NoMasters {
                    path: request.project.clone(),
                });
            }
            let otf = request.kind == ExportKind::StaticOtf;
            for m in &masters {
                prepare_source(&m.staged, !otf).map_err(|e| restage(e, &staged))?;
                let ttf = compile_source(&staged, &m.staged, &m.staged)?;
                let (bytes, extension) = if otf {
                    (to_otf(&staged, &m.staged, &ttf, request.hint)?, "otf")
                } else {
                    (ttf, "ttf")
                };
                outputs.push((static_file_name(&bytes, &stem_of(&m.original), extension), bytes));
            }
        }
        ExportKind::InstancesTtf | ExportKind::InstancesOtf => {
            if request.instances.is_empty() {
                return Err(ExportError::NoInstances {
                    path: request.project.clone(),
                });
            }
            let otf = request.kind == ExportKind::InstancesOtf;
            for (n, instance) in request.instances.iter().enumerate() {
                let copy = staged.instance_copy(&instance.changes, n + 1).map_err(|e| match e {
                    StageError::Save(e) => from_save(e, Some(&staged)),
                    other => other.into(),
                })?;
                prepare_source(&copy, !otf).map_err(|e| restage(e, &staged))?;
                let ttf = compile_source(&staged, &copy, &copy)?;
                let (bytes, extension) = if otf {
                    (to_otf(&staged, &copy, &ttf, request.hint)?, "otf")
                } else {
                    (ttf, "ttf")
                };
                outputs.push((static_file_name(&bytes, &instance.stem, extension), bytes));
            }
        }
        ExportKind::Variable => {
            if !staged.designspace || staged.masters().count() < 2 {
                return Err(ExportError::NotVariable {
                    path: request.project.clone(),
                });
            }
            for s in &staged.sources {
                prepare_source(&s.staged, false).map_err(|e| restage(e, &staged))?;
            }
            let bytes = compile_source(&staged, &staged.project, &staged.project)?;
            let flagged = set_overlap_flags(&bytes).map_err(|e| ExportError::Compile {
                input: request.project.clone(),
                message: e.to_string(),
            })?;
            outputs.push((variable_file_name(&flagged, &stem_of(project)), flagged));
        }
    }

    let hinting = if !request.hint {
        Hinting::Off
    } else {
        match request.kind {
            ExportKind::StaticOtf | ExportKind::InstancesOtf => Hinting::Cff,
            ExportKind::Variable => Hinting::Unsupported,
            ExportKind::StaticTtf | ExportKind::InstancesTtf => match crate::autohint::find() {
                None => Hinting::Missing,
                Some(tool) => {
                    let hinted: Result<Vec<Vec<u8>>, String> = outputs
                        .iter()
                        .map(|(name, bytes)| crate::autohint::run(&tool, bytes, scratch).map_err(|m| format!("{name}: {m}")))
                        .collect();
                    match hinted {
                        Ok(all) => {
                            for ((_, bytes), h) in outputs.iter_mut().zip(all) {
                                *bytes = h;
                            }
                            Hinting::Ttfautohint {
                                version: tool.version.clone(),
                            }
                        }
                        Err(message) => Hinting::Failed { message },
                    }
                }
            },
        }
    };

    if request.web {
        for (name, bytes) in outputs.iter_mut() {
            *bytes = crate::woff2::encode(bytes).map_err(|e| ExportError::Compile {
                input: name.clone(),
                message: e.to_string(),
            })?;
            let stem = name.rsplit_once('.').map(|(s, _)| s.to_string()).unwrap_or_else(|| name.clone());
            *name = format!("{stem}.woff2");
        }
    }

    let folder = PathBuf::from(&request.folder);
    fs::create_dir_all(&folder).map_err(|e| ExportError::Io {
        path: request.folder.clone(),
        message: e.to_string(),
    })?;
    let mut used: HashSet<String> = HashSet::new();
    let mut fonts = Vec::with_capacity(outputs.len());
    for (name, bytes) in outputs {
        let mut file = name.clone();
        let mut n = 2;
        while !used.insert(file.to_lowercase()) {
            let (stem, ext) = name.rsplit_once('.').unwrap_or((&name, "ttf"));
            file = format!("{stem}-{n}.{ext}");
            n += 1;
        }
        let path = folder.join(&file);
        write_atomic(&path, &bytes)?;
        fonts.push(ExportedFont {
            path: path.display().to_string(),
            bytes: bytes.len() as u64,
        });
    }
    Ok(ExportSummary {
        folder: request.folder.clone(),
        fonts,
        hinting,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlap_flags_go_on_the_first_point_and_split_repeats() {
        let mut simple = vec![0, 1, 0, 0, 0, 0, 0, 10, 0, 10, 0, 3, 0, 0];
        simple.extend_from_slice(&[0x01 | REPEAT, 3, 0, 0]);
        let out = flag_glyph(&simple).unwrap();
        assert_eq!(&out[14..], &[0x01 | OVERLAP_SIMPLE, 0x01 | REPEAT, 2, 0, 0]);

        let mut two = simple.clone();
        two[15] = 1;
        assert_eq!(&flag_glyph(&two).unwrap()[14..], &[0x01 | OVERLAP_SIMPLE, 0x01, 0, 0]);

        let mut plain = simple.clone();
        plain[14] = 0x01;
        assert_eq!(flag_glyph(&plain).unwrap()[14], 0x01 | OVERLAP_SIMPLE);

        let composite = vec![0xff, 0xff, 0, 0, 0, 0, 0, 10, 0, 10, 0x00, 0x02, 0, 5, 0, 0];
        assert_eq!(&flag_glyph(&composite).unwrap()[10..12], &(0x0002 | OVERLAP_COMPOUND).to_be_bytes());
    }

    #[test]
    fn legacy_family_names_follow_ufo2ft() {
        let mut info = norad::FontInfo {
            family_name: Some("Sans".into()),
            style_name: Some("Light Condensed".into()),
            style_map_family_name: Some(" ".into()),
            ..Default::default()
        };
        assert!(drop_empty_names(&mut info));
        assert!(fill_style_map_family(&mut info));
        assert_eq!(info.style_map_family_name.as_deref(), Some("Sans Light Condensed"));

        let mut bold = norad::FontInfo {
            family_name: Some("Sans".into()),
            style_name: Some("Bold Italic".into()),
            ..Default::default()
        };
        fill_style_map_family(&mut bold);
        assert_eq!(bold.style_map_family_name.as_deref(), Some("Sans"));

        let mut set = norad::FontInfo {
            style_map_family_name: Some("Kept".into()),
            ..Default::default()
        };
        assert!(!fill_style_map_family(&mut set));
    }

    #[test]
    fn a_missing_vendor_id_becomes_none_like_ufo2ft() {
        let mut empty = norad::FontInfo::default();
        assert!(fill_vendor_id(&mut empty));
        assert_eq!(empty.open_type_os2_vendor_id.as_deref(), Some("NONE"));
        let mut blank = norad::FontInfo {
            open_type_os2_vendor_id: Some("    ".into()),
            ..Default::default()
        };
        assert!(fill_vendor_id(&mut blank));
        let mut set = norad::FontInfo {
            open_type_os2_vendor_id: Some("ZSYN".into()),
            ..Default::default()
        };
        assert!(!fill_vendor_id(&mut set));
        assert_eq!(set.open_type_os2_vendor_id.as_deref(), Some("ZSYN"));
    }

    #[test]
    fn file_names_are_safe_on_every_system() {
        assert_eq!(safe_file_stem("My Family-Bold"), "MyFamily-Bold");
        assert_eq!(safe_file_stem("a/b:c"), "a_b_c");
        assert_eq!(safe_file_stem("CON"), "CON_");
        assert_eq!(safe_file_stem(" .. "), "Untitled");
    }

    #[test]
    fn boolean_output_becomes_ufo_contours() {
        let mut path = BezPath::new();
        path.move_to((0., 0.));
        path.line_to((100., 0.));
        path.curve_to((100., 50.), (50., 100.), (0., 100.));
        path.close_path();
        let contours = path_to_contours(&path);
        assert_eq!(contours.len(), 1);
        let types: Vec<_> = contours[0].points.iter().map(|p| p.typ).collect();
        assert_eq!(
            types,
            vec![
                PointType::Line,
                PointType::Line,
                PointType::OffCurve,
                PointType::OffCurve,
                PointType::Curve
            ]
        );

        let mut closed = BezPath::new();
        closed.move_to((0., 0.));
        closed.curve_to((50., 0.), (100., 50.), (100., 100.));
        closed.curve_to((50., 100.), (0., 50.), (0., 0.));
        closed.close_path();
        let c = &path_to_contours(&closed)[0];
        assert_eq!(c.points.len(), 6);
        assert_eq!(c.points[0].typ, PointType::Curve);
    }
}
