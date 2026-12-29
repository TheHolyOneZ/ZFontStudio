use crate::designspace::DesignspaceEdit;
use crate::save::{save_designspace, save_source, SaveError, SourceChanges};
use norad::designspace::DesignSpaceDocument;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, thiserror::Error)]
pub enum StageError {
    #[error("{path} is not a UFO or designspace")]
    NotAProject { path: String },
    #[error("the designspace {path} could not be read: {message}")]
    Designspace { path: String, message: String },
    #[error("the sources of {path} do not share a common folder")]
    Scattered { path: String },
    #[error("{path} could not be copied: {message}")]
    Io { path: String, message: String },
    #[error(transparent)]
    Save(#[from] SaveError),
}

#[derive(Debug, Clone)]
pub struct StagedSource {
    pub original: PathBuf,
    pub staged: PathBuf,
    pub master: bool,
}

#[derive(Debug)]
pub struct Staged {
    root: PathBuf,
    original_root: PathBuf,
    original_dir: PathBuf,
    absolute: bool,
    pub project: PathBuf,
    pub designspace: bool,
    pub sources: Vec<StagedSource>,
}

impl Staged {
    pub fn original_path(&self, staged: &Path) -> PathBuf {
        match staged.strip_prefix(&self.root) {
            Ok(rel) => self.original_root.join(rel),
            Err(_) => staged.to_path_buf(),
        }
    }

    pub fn masters(&self) -> impl Iterator<Item = &StagedSource> {
        self.sources.iter().filter(|s| s.master)
    }

    pub fn apply(&self, change: &SourceChanges) -> Result<(), StageError> {
        let original = normalize(Path::new(&change.path));
        let source = self.sources.iter().find(|s| s.original == original).ok_or_else(|| StageError::Io {
            path: change.path.clone(),
            message: "this source is not part of the project".into(),
        })?;
        let mut moved = change.clone();
        moved.path = source.staged.display().to_string();
        save_source(&moved, None)?;
        Ok(())
    }
}

impl Staged {
    pub fn instance_copy(&self, change: &SourceChanges, n: usize) -> Result<PathBuf, StageError> {
        let original = normalize(Path::new(&change.path));
        let source = self.sources.iter().find(|s| s.original == original).ok_or_else(|| StageError::Io {
            path: change.path.clone(),
            message: "this source is not part of the project".into(),
        })?;
        let stem = source
            .staged
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let target = source.staged.with_file_name(format!("{stem}.instance{n}.ufo"));
        copy_dir(&source.staged, &target)?;
        let mut moved = change.clone();
        moved.path = target.display().to_string();
        save_source(&moved, None)?;
        Ok(target)
    }

    pub fn apply_designspace(&mut self, edit: &DesignspaceEdit) -> Result<(), StageError> {
        if !self.designspace {
            return Err(StageError::NotAProject {
                path: self.project.display().to_string(),
            });
        }
        save_designspace(&self.project, edit, None)?;
        let mut doc = read_designspace(&self.project, &self.project)?;
        if self.absolute {
            self.rebase(&mut doc)?;
        }
        let dir = self.project.parent().unwrap_or(Path::new("")).to_path_buf();
        let known = std::mem::take(&mut self.sources);
        for s in &doc.sources {
            let staged = normalize(&dir.join(&s.filename));
            let master = s.layer.is_none();
            if let Some(entry) = self.sources.iter_mut().find(|e| e.staged == staged) {
                entry.master |= master;
                continue;
            }
            let original = known
                .iter()
                .find(|k| k.staged == staged)
                .map(|k| k.original.clone())
                .unwrap_or_else(|| self.original_path(&staged));
            self.sources.push(StagedSource { original, staged, master });
        }
        Ok(())
    }

    fn rebase(&self, doc: &mut DesignSpaceDocument) -> Result<(), StageError> {
        let dir = self.project.parent().unwrap_or(Path::new(""));
        for s in &mut doc.sources {
            let file = Path::new(&s.filename);
            if !file.is_absolute() {
                continue;
            }
            let original = normalize(&self.original_dir.join(file));
            let staged = self.root.join(original.strip_prefix(&self.original_root).unwrap_or(&original));
            s.filename = relative(dir, &staged).to_string_lossy().replace('\\', "/");
        }
        doc.save(&self.project).map_err(|e| StageError::Designspace {
            path: self.project.display().to_string(),
            message: e.to_string(),
        })
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

pub fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                if out.file_name().is_some() {
                    out.pop();
                } else if !out.has_root() {
                    out.push("..");
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn common_ancestor(paths: &[PathBuf]) -> Option<PathBuf> {
    let mut iter = paths.iter();
    let mut acc: Vec<Component> = iter.next()?.components().collect();
    for p in iter {
        let n = acc.iter().zip(p.components()).take_while(|(a, b)| **a == *b).count();
        acc.truncate(n);
    }
    let path: PathBuf = acc.iter().collect();
    path.has_root().then_some(path)
}

fn relative(from_dir: &Path, to: &Path) -> PathBuf {
    let from: Vec<Component> = from_dir.components().collect();
    let target: Vec<Component> = to.components().collect();
    let shared = from.iter().zip(&target).take_while(|(a, b)| a == b).count();
    let mut out = PathBuf::new();
    for _ in shared..from.len() {
        out.push("..");
    }
    for c in &target[shared..] {
        out.push(c.as_os_str());
    }
    out
}

pub fn include_targets(fea: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in fea.lines() {
        let mut rest = line.split('#').next().unwrap_or("");
        while let Some(i) = rest.find("include") {
            let after = rest[i + 7..].trim_start();
            if let Some(inner) = after.strip_prefix('(') {
                if let Some(end) = inner.find(')') {
                    let target = inner[..end].trim();
                    if !target.is_empty() {
                        out.push(target.to_string());
                    }
                    rest = &inner[end + 1..];
                    continue;
                }
            }
            rest = &rest[i + 7..];
        }
    }
    out
}

fn feature_includes(ufo: &Path, out: &mut BTreeSet<PathBuf>) {
    let Some(root) = ufo.parent() else { return };
    let mut queue = vec![ufo.join("features.fea")];
    let mut seen = BTreeSet::new();
    while let Some(file) = queue.pop() {
        if !seen.insert(file.clone()) {
            continue;
        }
        let Ok(text) = fs::read_to_string(&file) else { continue };
        for target in include_targets(&text) {
            let target = Path::new(&target);
            if target.is_absolute() {
                continue;
            }
            let here = file.parent().unwrap_or(root);
            for candidate in [root.join(target), here.join(target)] {
                let candidate = normalize(&candidate);
                if candidate.is_file() && !candidate.starts_with(ufo) {
                    out.insert(candidate.clone());
                    queue.push(candidate);
                }
            }
        }
    }
}

fn io(path: &Path) -> impl Fn(std::io::Error) -> StageError + '_ {
    move |e| StageError::Io {
        path: path.display().to_string(),
        message: e.to_string(),
    }
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), StageError> {
    fs::create_dir_all(to).map_err(io(to))?;
    for entry in fs::read_dir(from).map_err(io(from))? {
        let entry = entry.map_err(io(from))?;
        let source = entry.path();
        let target = to.join(entry.file_name());
        if source.is_dir() {
            copy_dir(&source, &target)?;
        } else {
            fs::copy(&source, &target).map_err(io(&source))?;
        }
    }
    Ok(())
}

fn copy_file(from: &Path, to: &Path) -> Result<(), StageError> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(io(parent))?;
    }
    fs::copy(from, to).map_err(io(from))?;
    Ok(())
}

fn read_designspace(path: &Path, shown: &Path) -> Result<DesignSpaceDocument, StageError> {
    DesignSpaceDocument::load(path).map_err(|e| StageError::Designspace {
        path: shown.display().to_string(),
        message: e.to_string(),
    })
}

pub fn stage_project(project: &Path, into: &Path) -> Result<Staged, StageError> {
    let project = normalize(project);
    let display = project.display().to_string();
    let is_designspace = project.extension().is_some_and(|e| e.eq_ignore_ascii_case("designspace"));
    let mut doc = None;
    let mut ufos: Vec<(PathBuf, bool)> = Vec::new();
    let mut absolute = false;
    if is_designspace {
        let d = read_designspace(&project, &project)?;
        let dir = project.parent().unwrap_or(Path::new(""));
        for s in &d.sources {
            let file = Path::new(&s.filename);
            absolute |= file.is_absolute();
            let path = normalize(&dir.join(file));
            let master = s.layer.is_none();
            match ufos.iter_mut().find(|(p, _)| *p == path) {
                Some(entry) => entry.1 |= master,
                None => ufos.push((path, master)),
            }
        }
        doc = Some(d);
    } else if project.is_dir() {
        ufos.push((project.clone(), true));
    } else {
        return Err(StageError::NotAProject { path: display });
    }

    let mut includes = BTreeSet::new();
    for (ufo, _) in &ufos {
        feature_includes(ufo, &mut includes);
    }
    let mut anchors: Vec<PathBuf> = vec![project.parent().map(Path::to_path_buf).unwrap_or_default()];
    anchors.extend(ufos.iter().filter_map(|(u, _)| u.parent().map(Path::to_path_buf)));
    anchors.extend(includes.iter().filter_map(|f| f.parent().map(Path::to_path_buf)));
    let original_root = common_ancestor(&anchors).ok_or_else(|| StageError::Scattered { path: display.clone() })?;

    let staged_of = |p: &Path| into.join(p.strip_prefix(&original_root).unwrap_or(p));
    fs::create_dir_all(into).map_err(io(into))?;
    let mut staged = Staged {
        root: into.to_path_buf(),
        original_root: original_root.clone(),
        original_dir: project.parent().unwrap_or(Path::new("")).to_path_buf(),
        absolute,
        project: staged_of(&project),
        designspace: is_designspace,
        sources: Vec::new(),
    };
    for (ufo, master) in &ufos {
        let target = staged_of(ufo);
        copy_dir(ufo, &target)?;
        staged.sources.push(StagedSource {
            original: ufo.clone(),
            staged: target,
            master: *master,
        });
    }
    for file in &includes {
        copy_file(file, &staged_of(file))?;
    }
    if let Some(mut d) = doc {
        if absolute {
            staged.rebase(&mut d)?;
        } else {
            copy_file(&project, &staged.project)?;
        }
    }
    Ok(staged)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_are_normalized_without_touching_the_disk() {
        assert_eq!(normalize(Path::new("/a/b/../c/./d")), PathBuf::from("/a/c/d"));
        assert_eq!(normalize(Path::new("/../a")), PathBuf::from("/a"));
        assert_eq!(normalize(Path::new("a/../../b")), PathBuf::from("../b"));
    }

    #[test]
    fn common_folders_and_relative_paths() {
        let paths = [
            PathBuf::from("/f/src/ds"),
            PathBuf::from("/f/src/masters"),
            PathBuf::from("/f/features"),
        ];
        assert_eq!(common_ancestor(&paths), Some(PathBuf::from("/f")));
        assert_eq!(
            relative(Path::new("/f/src/ds"), Path::new("/f/src/masters/A.ufo")),
            PathBuf::from("../masters/A.ufo")
        );
    }

    #[test]
    fn include_statements_are_found_outside_comments() {
        let fea = "include(../shared/kern.fea);\n# include(ignored.fea)\nfeature liga { include( liga.fea ) ; } liga;\nlanguage TRK include_dflt;";
        assert_eq!(include_targets(fea), vec!["../shared/kern.fea", "liga.fea"]);
    }
}
