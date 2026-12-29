use crate::designspace::{patch_designspace, DesignspaceEdit};
use crate::glif::{user_name_to_file_name, write_glif};
use crate::plist_json::dict_to_json;
use crate::plist_xml::{plist_document, write_value, PlistStyle};
use crate::project::GlyphSnapshot;
use crate::xml::XmlStyle;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value as Json};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphChange {
    pub layer: String,
    pub name: String,
    pub glyph: Option<GlyphSnapshot>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerChange {
    pub name: String,
    pub color: Option<String>,
    pub lib: Map<String, Json>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceChanges {
    pub path: String,
    #[serde(default)]
    pub create_from: Option<String>,
    #[serde(default)]
    pub glyphs: Vec<GlyphChange>,
    pub info: Option<Map<String, Json>>,
    pub lib: Option<Map<String, Json>>,
    pub features: Option<String>,
    pub groups: Option<BTreeMap<String, Vec<String>>>,
    pub kerning: Option<Vec<(String, String, f64)>>,
    #[serde(default)]
    pub layers: Vec<LayerChange>,
}

#[derive(Debug, thiserror::Error, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SaveError {
    #[error("{path} is a UFO {version} source; only UFO 3 can be saved")]
    NotUfo3 { path: String, version: String },
    #[error("{path} has no layer called {layer}")]
    MissingLayer { path: String, layer: String },
    #[error("{path} could not be written: {message}")]
    Io { path: String, message: String },
    #[error("{path} is malformed: {message}")]
    Malformed { path: String, message: String },
    #[error("no file name could be made for the glyph {glyph}")]
    FileName { glyph: String },
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SaveReport {
    pub written: Vec<String>,
    pub removed: Vec<String>,
}

fn io(path: &Path, e: impl std::fmt::Display) -> SaveError {
    SaveError::Io {
        path: path.display().to_string(),
        message: e.to_string(),
    }
}

fn malformed(path: &Path, message: impl Into<String>) -> SaveError {
    SaveError::Malformed {
        path: path.display().to_string(),
        message: message.into(),
    }
}

pub struct Backup {
    dir: PathBuf,
    root: PathBuf,
    kept: HashSet<PathBuf>,
}

impl Backup {
    pub fn new(dir: PathBuf, root: PathBuf) -> Self {
        Backup {
            dir,
            root,
            kept: HashSet::new(),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn is_empty(&self) -> bool {
        self.kept.is_empty()
    }

    fn keep(&mut self, file: &Path) -> Result<(), SaveError> {
        if !file.is_file() || self.kept.contains(file) {
            return Ok(());
        }
        let relative = file.strip_prefix(&self.root).unwrap_or(file);
        let relative: PathBuf = relative
            .components()
            .filter(|c| matches!(c, std::path::Component::Normal(_)))
            .collect();
        let target = self.dir.join(relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| io(parent, e))?;
        }
        fs::copy(file, &target).map_err(|e| io(&target, e))?;
        self.kept.insert(file.to_path_buf());
        Ok(())
    }
}

pub fn prune_backups(dir: &Path, keep: usize) -> std::io::Result<usize> {
    if !dir.is_dir() {
        return Ok(0);
    }
    let mut sets: Vec<PathBuf> = fs::read_dir(dir)?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    sets.sort();
    let extra = sets.len().saturating_sub(keep);
    for old in &sets[..extra] {
        fs::remove_dir_all(old)?;
    }
    Ok(extra)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupSet {
    pub id: String,
    pub files: usize,
    pub bytes: u64,
}

fn is_stamp(name: &str) -> bool {
    let b = name.as_bytes();
    b.len() == 15 && b[8] == b'-' && b.iter().enumerate().all(|(i, c)| i == 8 || c.is_ascii_digit())
}

fn backup_files(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut open = vec![dir.to_path_buf()];
    while let Some(d) = open.pop() {
        for entry in fs::read_dir(&d).into_iter().flatten().flatten() {
            match entry.file_type() {
                Ok(t) if t.is_dir() => open.push(entry.path()),
                Ok(t) if t.is_file() => out.push(entry.path()),
                _ => {}
            }
        }
    }
    out.sort();
    out
}

fn backup_ids(dir: &Path) -> Vec<String> {
    let mut ids: Vec<String> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| is_stamp(n))
        .collect();
    ids.sort();
    ids.reverse();
    ids
}

pub fn list_backups(dir: &Path) -> Vec<BackupSet> {
    backup_ids(dir)
        .into_iter()
        .map(|id| {
            let files = backup_files(&dir.join(&id));
            let bytes = files.iter().filter_map(|f| f.metadata().ok()).map(|m| m.len()).sum();
            BackupSet {
                id,
                files: files.len(),
                bytes,
            }
        })
        .collect()
}

fn restore_target(root: &Path, relative: &Path) -> Option<PathBuf> {
    let inside = root.join(relative);
    if inside.parent().is_some_and(Path::is_dir) {
        return Some(inside);
    }
    let outside = Path::new("/").join(relative);
    (cfg!(unix) && outside.is_file()).then_some(outside)
}

pub fn restore_backup(dir: &Path, root: &Path, id: &str, safety: &mut Backup) -> Result<usize, SaveError> {
    let ids = backup_ids(dir);
    if !ids.iter().any(|known| known == id) {
        return Err(malformed(&dir.join(id), "there is no backup with this name"));
    }
    let mut plan: Vec<(PathBuf, PathBuf)> = Vec::new();
    for set in ids.iter().take_while(|known| known.as_str() >= id) {
        let base = dir.join(set);
        for file in backup_files(&base) {
            let relative = file.strip_prefix(&base).unwrap_or(&file).to_path_buf();
            if let Some(target) = restore_target(root, &relative) {
                plan.retain(|(_, t)| *t != target);
                plan.push((file, target));
            }
        }
    }
    for (_, target) in &plan {
        safety.keep(target)?;
    }
    for (file, target) in &plan {
        let tmp = target.with_extension("zfs-tmp");
        fs::copy(file, &tmp).map_err(|e| io(&tmp, e))?;
        fs::rename(&tmp, target).map_err(|e| io(target, e))?;
    }
    Ok(plan.len())
}

struct Writer<'a> {
    backup: Option<&'a mut Backup>,
    report: SaveReport,
}

impl Writer<'_> {
    fn write(&mut self, path: &Path, text: &str) -> Result<(), SaveError> {
        if fs::read(path).ok().as_deref() == Some(text.as_bytes()) {
            return Ok(());
        }
        if let Some(b) = self.backup.as_deref_mut() {
            b.keep(path)?;
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| io(parent, e))?;
        }
        let tmp = path.with_extension("zfs-tmp");
        fs::write(&tmp, text).map_err(|e| io(&tmp, e))?;
        fs::rename(&tmp, path).map_err(|e| io(path, e))?;
        self.report.written.push(path.display().to_string());
        Ok(())
    }

    fn remove(&mut self, path: &Path) -> Result<(), SaveError> {
        if !path.exists() {
            return Ok(());
        }
        if let Some(b) = self.backup.as_deref_mut() {
            b.keep(path)?;
        }
        fs::remove_file(path).map_err(|e| io(path, e))?;
        self.report.removed.push(path.display().to_string());
        Ok(())
    }

    fn plist(&mut self, path: &Path, root: &Map<String, Json>) -> Result<(), SaveError> {
        if root.is_empty() {
            return self.remove(path);
        }
        let style = fs::read_to_string(path).map(|t| PlistStyle::sniff(&t)).unwrap_or_default();
        let text = plist_document(root, &style).map_err(|e| malformed(path, e.to_string()))?;
        self.write(path, &text)
    }
}

fn read_dict(path: &Path) -> Result<plist::Dictionary, SaveError> {
    if !path.is_file() {
        return Ok(plist::Dictionary::new());
    }
    plist::Value::from_file(path)
        .map_err(|e| malformed(path, e.to_string()))?
        .into_dictionary()
        .ok_or_else(|| malformed(path, "the top level is not a dictionary"))
}

fn plain_file_name(path: &Path, name: &str) -> Result<(), SaveError> {
    if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\']) {
        return Err(malformed(path, format!("the file name {name:?} points outside its folder")));
    }
    Ok(())
}

fn layer_dirs(ufo: &Path) -> Result<HashMap<String, String>, SaveError> {
    let path = ufo.join("layercontents.plist");
    let value = plist::Value::from_file(&path).map_err(|e| malformed(&path, e.to_string()))?;
    let mut out = HashMap::new();
    for entry in value
        .into_array()
        .ok_or_else(|| malformed(&path, "the top level is not an array"))?
    {
        let pair = entry.into_array().ok_or_else(|| malformed(&path, "an entry is not a pair"))?;
        let mut it = pair.into_iter().map(|v| v.into_string());
        match (it.next().flatten(), it.next().flatten()) {
            (Some(name), Some(dir)) => {
                plain_file_name(&path, &dir)?;
                out.insert(name, dir);
            }
            _ => return Err(malformed(&path, "an entry is not a pair of strings")),
        }
    }
    Ok(out)
}

fn create_layers<'a>(
    ufo: &Path,
    dirs: &mut HashMap<String, String>,
    wanted: impl Iterator<Item = &'a str>,
    w: &mut Writer,
) -> Result<(), SaveError> {
    let mut missing: Vec<&str> = Vec::new();
    for name in wanted {
        if !dirs.contains_key(name) && !missing.contains(&name) {
            missing.push(name);
        }
    }
    if missing.is_empty() {
        return Ok(());
    }
    let path = ufo.join("layercontents.plist");
    let text = fs::read_to_string(&path).map_err(|e| io(&path, e))?;
    let mut pairs: Vec<Json> = plist::Value::from_reader_xml(text.as_bytes())
        .map_err(|e| malformed(&path, e.to_string()))?
        .into_array()
        .ok_or_else(|| malformed(&path, "the top level is not an array"))?
        .into_iter()
        .filter_map(|v| v.into_array())
        .map(|pair| {
            let items: Vec<Json> = pair
                .into_iter()
                .filter_map(|v| v.into_string())
                .map(|s| json!({"t": "string", "v": s}))
                .collect();
            json!({"t": "array", "v": items})
        })
        .collect();
    let mut taken: HashSet<String> = dirs.values().map(|d| d.to_lowercase()).collect();
    for name in missing {
        let stem = user_name_to_file_name(name, &HashSet::new(), "")
            .map_err(|_| malformed(&path, format!("the layer name {name:?} cannot become a folder name")))?;
        let mut dir = format!("glyphs.{stem}");
        let mut n = 2;
        while taken.contains(&dir.to_lowercase()) || ufo.join(&dir).exists() {
            dir = format!("glyphs.{stem}{n}");
            n += 1;
        }
        taken.insert(dir.to_lowercase());
        let style = PlistStyle::sniff(&text);
        let empty = plist_document(&Map::new(), &style).map_err(|e| malformed(&path, e.to_string()))?;
        w.write(&ufo.join(&dir).join("contents.plist"), &empty)?;
        pairs.push(json!({"t": "array", "v": [{"t": "string", "v": name}, {"t": "string", "v": dir}]}));
        dirs.insert(name.to_string(), dir);
    }
    let style = PlistStyle::sniff(&text);
    let mut out = format!("{}\n{}\n<plist version=\"1.0\">\n", style.decl, style.doctype);
    write_value(
        &mut out,
        &json!({"t": "array", "v": pairs}),
        usize::from(style.nested),
        &style.indent,
    )
    .map_err(|e| malformed(&path, e.to_string()))?;
    out.push_str("</plist>\n");
    w.write(&path, &out)
}

pub fn check_format(ufo: &Path) -> Result<(), SaveError> {
    let path = ufo.join("metainfo.plist");
    let meta = read_dict(&path)?;
    let version = meta.get("formatVersion").and_then(|v| v.as_signed_integer()).unwrap_or(0);
    if version != 3 {
        return Err(SaveError::NotUfo3 {
            path: ufo.display().to_string(),
            version: version.to_string(),
        });
    }
    Ok(())
}

fn groups_plist(groups: &BTreeMap<String, Vec<String>>) -> Map<String, Json> {
    groups
        .iter()
        .map(|(k, members)| {
            let v: Vec<Json> = members.iter().map(|m| json!({"t": "string", "v": m})).collect();
            (k.clone(), json!({"t": "array", "v": v}))
        })
        .collect()
}

fn number_value(v: f64) -> Json {
    if v.fract() == 0.0 && v.abs() < 9.0e15 {
        json!({"t": "integer", "v": v as i64})
    } else {
        json!({"t": "real", "v": v})
    }
}

fn kerning_plist(pairs: &[(String, String, f64)]) -> Map<String, Json> {
    let mut nested: BTreeMap<&str, Map<String, Json>> = BTreeMap::new();
    for (first, second, value) in pairs {
        nested
            .entry(first.as_str())
            .or_default()
            .insert(second.clone(), number_value(*value));
    }
    nested
        .into_iter()
        .map(|(k, v)| (k.to_string(), json!({"t": "dict", "v": v})))
        .collect()
}

fn save_layer_glyphs(ufo: &Path, dir: &str, changes: &[&GlyphChange], w: &mut Writer) -> Result<(), SaveError> {
    let layer_dir = ufo.join(dir);
    let contents_path = layer_dir.join("contents.plist");
    let mut contents = read_dict(&contents_path)?;
    let original = contents.clone();
    let mut existing_lower: HashSet<String> = contents.values().filter_map(|v| v.as_string()).map(str::to_lowercase).collect();
    if let Ok(entries) = fs::read_dir(&layer_dir) {
        existing_lower.extend(entries.flatten().map(|e| e.file_name().to_string_lossy().to_lowercase()));
    }
    let sample_style = contents
        .values()
        .filter_map(|v| v.as_string())
        .find_map(|f| fs::read_to_string(layer_dir.join(f)).ok())
        .map(|t| XmlStyle::sniff(&t))
        .unwrap_or_default();
    for change in changes {
        let known = contents.get(&change.name).and_then(|v| v.as_string()).map(str::to_string);
        if let Some(file) = &known {
            plain_file_name(&contents_path, file)?;
        }
        match (&change.glyph, known) {
            (Some(glyph), Some(file)) => {
                let path = layer_dir.join(&file);
                let style = fs::read_to_string(&path)
                    .map(|t| XmlStyle::sniff(&t))
                    .unwrap_or_else(|_| sample_style.clone());
                let text = write_glif(glyph, &style).map_err(|e| malformed(&path, e.to_string()))?;
                w.write(&path, &text)?;
            }
            (Some(glyph), None) => {
                let file = user_name_to_file_name(&change.name, &existing_lower, ".glif").map_err(|_| SaveError::FileName {
                    glyph: change.name.clone(),
                })?;
                existing_lower.insert(file.to_lowercase());
                let path = layer_dir.join(&file);
                let text = write_glif(glyph, &sample_style).map_err(|e| malformed(&path, e.to_string()))?;
                w.write(&path, &text)?;
                contents.insert(change.name.clone(), plist::Value::String(file));
            }
            (None, Some(file)) => {
                w.remove(&layer_dir.join(&file))?;
                contents.remove(&change.name);
            }
            (None, None) => {}
        }
    }
    if contents != original {
        let style = fs::read_to_string(&contents_path)
            .map(|t| PlistStyle::sniff(&t))
            .unwrap_or_default();
        let text = plist_document(&dict_to_json(&contents), &style).map_err(|e| malformed(&contents_path, e.to_string()))?;
        w.write(&contents_path, &text)?;
    }
    Ok(())
}

pub fn save_designspace(path: &Path, edit: &DesignspaceEdit, backup: Option<&mut Backup>) -> Result<SaveReport, SaveError> {
    let text = match &edit.base {
        Some(base) => base.clone(),
        None => fs::read_to_string(path).map_err(|e| io(path, e))?,
    };
    let patched = patch_designspace(&text, edit).map_err(|e| malformed(path, e.to_string()))?;
    let mut w = Writer {
        backup,
        report: SaveReport::default(),
    };
    w.write(path, &patched)?;
    Ok(w.report)
}

fn copy_folder(from: &Path, to: &Path) -> Result<(), SaveError> {
    fs::create_dir_all(to).map_err(|e| io(to, e))?;
    for entry in fs::read_dir(from).map_err(|e| io(from, e))? {
        let source = entry.map_err(|e| io(from, e))?.path();
        let Some(name) = source.file_name() else { continue };
        let target = to.join(name);
        if source.is_dir() {
            copy_folder(&source, &target)?;
        } else {
            fs::copy(&source, &target).map_err(|e| io(&source, e))?;
        }
    }
    Ok(())
}

fn copy_ufo(from: &Path, ufo: &Path) -> Result<(), SaveError> {
    if ufo.exists() {
        return Ok(());
    }
    check_format(from)?;
    let half = ufo.with_extension("zfs-tmp");
    if half.exists() {
        fs::remove_dir_all(&half).map_err(|e| io(&half, e))?;
    }
    let copied = copy_folder(from, &half).and_then(|()| fs::rename(&half, ufo).map_err(|e| io(ufo, e)));
    if copied.is_err() {
        let _ = fs::remove_dir_all(&half);
    }
    copied
}

fn leftover_glyphs(ufo: &Path, dirs: &HashMap<String, String>, glyphs: &[GlyphChange]) -> Result<Vec<GlyphChange>, SaveError> {
    let wanted: HashSet<(&str, &str)> = glyphs.iter().map(|g| (g.layer.as_str(), g.name.as_str())).collect();
    let mut out = Vec::new();
    for (layer, dir) in dirs {
        for name in read_dict(&ufo.join(dir).join("contents.plist"))?.keys() {
            if !wanted.contains(&(layer.as_str(), name.as_str())) {
                out.push(GlyphChange {
                    layer: layer.clone(),
                    name: name.clone(),
                    glyph: None,
                });
            }
        }
    }
    Ok(out)
}

pub fn save_source(changes: &SourceChanges, backup: Option<&mut Backup>) -> Result<SaveReport, SaveError> {
    let ufo = Path::new(&changes.path);
    if let Some(from) = &changes.create_from {
        copy_ufo(Path::new(from), ufo)?;
    }
    check_format(ufo)?;
    let mut dirs = layer_dirs(ufo)?;
    let leftovers = match changes.create_from {
        Some(_) => leftover_glyphs(ufo, &dirs, &changes.glyphs)?,
        None => Vec::new(),
    };
    let mut by_layer: BTreeMap<&str, Vec<&GlyphChange>> = BTreeMap::new();
    for change in changes.glyphs.iter().chain(&leftovers) {
        by_layer.entry(change.layer.as_str()).or_default().push(change);
    }
    let mut w = Writer {
        backup,
        report: SaveReport::default(),
    };
    let wanted = changes
        .layers
        .iter()
        .map(|l| l.name.as_str())
        .chain(changes.glyphs.iter().filter(|g| g.glyph.is_some()).map(|g| g.layer.as_str()));
    create_layers(ufo, &mut dirs, wanted, &mut w)?;
    for layer in by_layer.keys().copied() {
        if !dirs.contains_key(layer) {
            return Err(SaveError::MissingLayer {
                path: ufo.display().to_string(),
                layer: layer.to_string(),
            });
        }
    }
    for (layer, list) in &by_layer {
        save_layer_glyphs(ufo, &dirs[*layer], list, &mut w)?;
    }
    for layer in &changes.layers {
        let mut info = Map::new();
        if let Some(color) = &layer.color {
            info.insert("color".into(), json!({"t": "string", "v": color}));
        }
        if !layer.lib.is_empty() {
            info.insert("lib".into(), json!({"t": "dict", "v": layer.lib}));
        }
        w.plist(&ufo.join(&dirs[&layer.name]).join("layerinfo.plist"), &info)?;
    }
    if let Some(info) = &changes.info {
        w.plist(&ufo.join("fontinfo.plist"), info)?;
    }
    if let Some(lib) = &changes.lib {
        w.plist(&ufo.join("lib.plist"), lib)?;
    }
    if let Some(groups) = &changes.groups {
        w.plist(&ufo.join("groups.plist"), &groups_plist(groups))?;
    }
    if let Some(kerning) = &changes.kerning {
        w.plist(&ufo.join("kerning.plist"), &kerning_plist(kerning))?;
    }
    if let Some(features) = &changes.features {
        let path = ufo.join("features.fea");
        if features.is_empty() {
            w.remove(&path)?;
        } else {
            w.write(&path, features)?;
        }
    }
    Ok(w.report)
}
