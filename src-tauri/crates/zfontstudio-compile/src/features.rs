use fea_rs::compile::{NopVariationInfo, VariationInfo};
use fea_rs::parse::{FileSystemResolver, SourceLoadError, SourceResolver};
use fea_rs::{GlyphMap, Kind, Level, ParseTree};
use fontdrasil::coords::{CoordConverter, NormalizedLocation, UserCoord};
use fontdrasil::types::Axis;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use write_fonts::tables::variations::VariationRegion;
use write_fonts::types::Tag;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct FeaCheck {
    pub diagnostics: Vec<FeaDiagnostic>,
    pub features: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FeaAxis {
    pub name: String,
    pub tag: String,
    pub minimum: f64,
    pub default: f64,
    pub maximum: f64,
}

#[derive(Debug, thiserror::Error)]
#[error("not available while checking")]
pub struct CheckOnly;

struct Axes(Vec<Axis>);

impl Axes {
    fn new(axes: &[FeaAxis]) -> Option<Self> {
        let out: Vec<Axis> = axes
            .iter()
            .filter_map(|a| {
                let tag = Tag::new_checked(a.tag.as_bytes()).ok()?;
                let (min, default, max) = (UserCoord::new(a.minimum), UserCoord::new(a.default), UserCoord::new(a.maximum));
                Some(Axis {
                    name: a.name.clone(),
                    tag,
                    min,
                    default,
                    max,
                    hidden: false,
                    converter: CoordConverter::unmapped(min, default, max),
                    localized_names: HashMap::new(),
                })
            })
            .collect();
        (!out.is_empty()).then_some(Axes(out))
    }
}

impl VariationInfo for Axes {
    type Error = CheckOnly;

    fn axis_count(&self) -> u16 {
        self.0.len() as u16
    }

    fn axis(&self, axis_tag: Tag) -> Option<(usize, &Axis)> {
        self.0.iter().enumerate().find(|(_, a)| a.tag == axis_tag)
    }

    fn resolve_variable_metric(
        &self,
        _locations: &HashMap<NormalizedLocation, i16>,
    ) -> Result<(i16, Vec<(VariationRegion, i16)>), CheckOnly> {
        Err(CheckOnly)
    }

    fn resolve_glyphs_number_value(&self, _name: &str) -> Result<HashMap<NormalizedLocation, f64>, CheckOnly> {
        Err(CheckOnly)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FeaDiagnostic {
    pub start: usize,
    pub end: usize,
    pub message: String,
    pub error: bool,
}

struct InMemoryRoot {
    root: PathBuf,
    text: Arc<str>,
    files: FileSystemResolver,
}

impl SourceResolver for InMemoryRoot {
    fn get_contents(&self, path: &Path) -> Result<Arc<str>, SourceLoadError> {
        if path == self.root {
            Ok(self.text.clone())
        } else {
            self.files.get_contents(path)
        }
    }

    fn resolve_raw_path(&self, path: &Path, included_from: Option<&Path>) -> PathBuf {
        self.files.resolve_raw_path(path, included_from)
    }

    fn canonicalize(&self, path: &Path) -> Result<PathBuf, SourceLoadError> {
        if path == self.root {
            Ok(path.to_path_buf())
        } else {
            self.files.canonicalize(path)
        }
    }
}

fn utf16_offset(text: &str, byte: usize) -> usize {
    let byte = byte.min(text.len());
    let mut at = byte;
    while !text.is_char_boundary(at) {
        at -= 1;
    }
    text[..at].encode_utf16().count()
}

fn defined_features(tree: &ParseTree) -> Vec<String> {
    let mut out = BTreeSet::new();
    for statement in tree.root().iter_children() {
        if !matches!(statement.kind(), Kind::FeatureNode | Kind::VariationNode) {
            continue;
        }
        let Some(node) = statement.as_node() else { continue };
        if let Some(tag) = node.iter_children().find(|t| t.kind() == Kind::Tag).and_then(|t| t.token_text()) {
            out.insert(tag.to_string());
        }
    }
    out.into_iter().collect()
}

fn failure(message: String) -> FeaCheck {
    FeaCheck {
        diagnostics: vec![FeaDiagnostic {
            start: 0,
            end: 0,
            message,
            error: true,
        }],
        features: Vec::new(),
    }
}

pub fn check_features(text: &str, glyphs: &[String], ufo: &Path, axes: &[FeaAxis]) -> FeaCheck {
    let root = ufo.join("features.fea");
    let map = match GlyphMap::new(glyphs.iter().map(|g| fea_rs::GlyphIdent::Name(g.as_str().into()))) {
        Ok(map) => map,
        Err(e) => return failure(e.to_string()),
    };
    let resolver = InMemoryRoot {
        root: root.clone(),
        text: text.into(),
        files: FileSystemResolver::new(ufo.parent().map(Path::to_path_buf).unwrap_or_default()),
    };
    let (tree, mut diagnostics) = match fea_rs::parse::parse_root(root.clone(), Some(&map), Box::new(resolver)) {
        Ok(parsed) => parsed,
        Err(e) => return failure(e.to_string()),
    };
    let mut all = diagnostics.diagnostics().to_vec();
    if !diagnostics.has_errors() {
        diagnostics = match Axes::new(axes) {
            Some(info) => fea_rs::compile::validate(&tree, &map, Some(&info)),
            None => fea_rs::compile::validate::<NopVariationInfo>(&tree, &map, None),
        };
        all.extend(diagnostics.diagnostics().iter().cloned());
    }
    let mut out: Vec<FeaDiagnostic> = all
        .iter()
        .filter(|d| d.level != Level::Info)
        .map(|d| {
            let in_root = tree.get_source(d.message.file).is_some_and(|s| s.path() == root);
            let span = d.message.span.range();
            let (start, end) = if in_root {
                (utf16_offset(text, span.start), utf16_offset(text, span.end))
            } else {
                (0, 0)
            };
            let message = if in_root {
                d.message.text.clone()
            } else {
                let file = tree
                    .get_source(d.message.file)
                    .map(|s| s.path().display().to_string())
                    .unwrap_or_default();
                format!("{file}: {}", d.message.text)
            };
            FeaDiagnostic {
                start,
                end,
                message,
                error: d.level == Level::Error,
            }
        })
        .collect();
    out.sort_by_key(|d| (d.start, d.end));
    out.dedup();
    FeaCheck {
        diagnostics: out,
        features: defined_features(&tree),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn glyphs() -> Vec<String> {
        ["a", "b", "f", "i", "f_i", "a.sc"].iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn valid_code_has_no_diagnostics() {
        let dir = std::env::temp_dir();
        let text = "languagesystem DFLT dflt;\n@lower = [a b];\nfeature liga {\n  sub f i by f_i;\n} liga;\nfeature smcp { sub a by a.sc; } smcp;\n";
        assert_eq!(check_features(text, &glyphs(), &dir, &[]).diagnostics, vec![]);
    }

    #[test]
    fn handwriting_alternates_and_ligatures_validate() {
        let dir = std::env::temp_dir();
        let names: Vec<String> = ["a", "a.alt1", "a.alt2", "b", "b.alt1", "f", "i", "l", "f_i", "f_f_i", "f_l"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let text = "feature liga {\n  sub f f i by f_f_i;\n  sub f i by f_i;\n  sub f l by f_l;\n} liga;\n\nfeature calt {\n  lookup hw_cycle {\n    sub [a.alt1 b.alt1] [a]' by [a.alt2];\n    sub [a b] [a b]' by [a.alt1 b.alt1];\n  } hw_cycle;\n} calt;";
        let check = check_features(text, &names, &dir, &[]);
        assert_eq!(check.diagnostics, vec![]);
        assert_eq!(check.features, vec!["calt".to_string(), "liga".to_string()]);
    }

    #[test]
    fn syntax_and_glyph_errors_point_at_the_right_characters() {
        let dir = std::env::temp_dir();
        let text = "feature liga {\n  sub f i by fi\n} liga;\n";
        let d = check_features(text, &glyphs(), &dir, &[]).diagnostics;
        assert!(d.iter().any(|d| d.error), "{d:?}");
        let text = "feature smcp { sub a by z.sc; } smcp;\n";
        let d = check_features(text, &glyphs(), &dir, &[]).diagnostics;
        assert_eq!(d.len(), 1, "{d:?}");
        assert!(d[0].error);
        assert_eq!(&text[d[0].start..d[0].end], "z.sc");
    }

    #[test]
    fn offsets_count_utf16_units_after_non_ascii_text() {
        let dir = std::env::temp_dir();
        let text = "# Größe 𝒜\nfeature smcp { sub a by zz; } smcp;\n";
        let d = check_features(text, &glyphs(), &dir, &[]).diagnostics;
        assert_eq!(d.len(), 1, "{d:?}");
        let units: Vec<u16> = text.encode_utf16().collect();
        assert_eq!(String::from_utf16(&units[d[0].start..d[0].end]).unwrap(), "zz");
    }

    #[test]
    fn variable_syntax_is_checked_against_the_designspace_axes() {
        let dir = std::env::temp_dir();
        let text = "conditionset heavy {\n  wght 600 900;\n} heavy;\nvariation rvrn heavy {\n  sub a by a.sc;\n} rvrn;\nfeature kern { pos a b (wght=200:-10 wght=900:-30); } kern;\n";
        let statics = check_features(text, &glyphs(), &dir, &[]).diagnostics;
        assert!(statics.iter().any(|d| d.error && d.message.contains("variable")), "{statics:?}");
        let wght = FeaAxis {
            name: "Weight".into(),
            tag: "wght".into(),
            minimum: 200.0,
            default: 400.0,
            maximum: 900.0,
        };
        assert_eq!(
            check_features(text, &glyphs(), &dir, std::slice::from_ref(&wght)).diagnostics,
            vec![]
        );
        let out = "conditionset heavy {\n  wght 600 1000;\n} heavy;\n";
        let d = check_features(out, &glyphs(), &dir, &[wght]).diagnostics;
        assert_eq!(d.len(), 1, "{d:?}");
        assert_eq!(&out[d[0].start..d[0].end], "1000");
    }

    #[test]
    #[ignore = "needs ZFS_CORPUS pointing at a folder of real UFO sources"]
    fn real_feature_files_check_clean() {
        let root = PathBuf::from(std::env::var("ZFS_CORPUS").expect("set ZFS_CORPUS"));
        let mut stack = vec![root];
        let mut checked = 0;
        while let Some(dir) = stack.pop() {
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                if path.extension().is_some_and(|e| e == "ufo") {
                    let fea = path.join("features.fea");
                    let Ok(text) = std::fs::read_to_string(&fea) else { continue };
                    let font = norad::Font::load(&path).unwrap();
                    let glyphs: Vec<String> = font.default_layer().iter().map(|g| g.name().to_string()).collect();
                    let started = std::time::Instant::now();
                    let check = check_features(&text, &glyphs, &path, &[]);
                    let found = check.diagnostics;
                    let errors: Vec<_> = found.iter().filter(|d| d.error).collect();
                    eprintln!(
                        "{} {} ms, {} warnings, defines {}",
                        path.display(),
                        started.elapsed().as_millis(),
                        found.len() - errors.len(),
                        check.features.join(" ")
                    );
                    assert!(errors.is_empty(), "{}: {errors:?}", path.display());
                    checked += 1;
                } else {
                    stack.push(path);
                }
            }
        }
        assert!(checked > 0);
    }

    #[test]
    fn defined_features_include_the_ones_in_included_files() {
        let dir = std::env::temp_dir().join(format!("zfs-fea-tags-{}", std::process::id()));
        let ufo = dir.join("Font.ufo");
        std::fs::create_dir_all(&ufo).unwrap();
        std::fs::write(dir.join("shared.fea"), "feature smcp { sub a by a.sc; } smcp;\n").unwrap();
        let text = "include(shared.fea);\nfeature liga { sub f i by f_i; } liga;\nfeature mark { } mark;\n";
        let check = check_features(text, &glyphs(), &ufo, &[]);
        assert_eq!(check.features, ["liga", "mark", "smcp"]);
        let broken = check_features(
            "feature liga { sub f i by ; } liga;\nfeature smcp { sub a by a.sc; } smcp;\n",
            &glyphs(),
            &ufo,
            &[],
        );
        assert!(!broken.diagnostics.is_empty());
        assert_eq!(broken.features, ["liga", "smcp"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn includes_resolve_from_the_folder_holding_the_ufo() {
        let dir = std::env::temp_dir().join(format!("zfs-fea-{}", std::process::id()));
        let ufo = dir.join("Font.ufo");
        std::fs::create_dir_all(&ufo).unwrap();
        std::fs::write(dir.join("shared.fea"), "@shared = [a b];\n").unwrap();
        let ok = check_features(
            "include(shared.fea);\nfeature smcp { sub @shared by a.sc; } smcp;\n",
            &glyphs(),
            &ufo,
            &[],
        )
        .diagnostics;
        assert_eq!(ok, vec![]);
        let from_file = check_features(
            "include(../shared.fea);\nfeature smcp { sub @shared by a.sc; } smcp;\n",
            &glyphs(),
            &ufo,
            &[],
        )
        .diagnostics;
        assert_eq!(from_file, vec![]);
        let missing = check_features("include(../nothing.fea);\n", &glyphs(), &ufo, &[]).diagnostics;
        assert!(missing.iter().any(|d| d.error), "{missing:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
