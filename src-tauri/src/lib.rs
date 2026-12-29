mod bridge;
mod store;

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use zfontstudio_compile::export::{export, ExportError, ExportRequest, ExportSummary};
use zfontstudio_compile::features::{check_features as check_fea, FeaAxis, FeaCheck};
use zfontstudio_compile::import::{
    free_ufo_path, free_ufo_path_in, import_font as import_binary, inspect_font as inspect_binary, FontSummary, ImportError, ImportReport,
};
use zfontstudio_core::designspace::DesignspaceEdit;
use zfontstudio_core::project::{load_project, ProjectError, ProjectSnapshot};
use zfontstudio_core::save::{
    check_format, list_backups as stored_backups, prune_backups, restore_backup as restore_set, save_designspace, save_source, Backup, BackupSet,
    SaveError, SourceChanges,
};

const BACKUP_SETS: usize = 20;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveRequest {
    project: String,
    sources: Vec<SourceChanges>,
    #[serde(default)]
    designspace: Option<DesignspaceEdit>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveSummary {
    written: Vec<String>,
    removed: Vec<String>,
    backup: Option<String>,
}

fn project_root(project: &Path) -> PathBuf {
    project.parent().map(Path::to_path_buf).unwrap_or_else(|| project.to_path_buf())
}

fn save_all(request: SaveRequest) -> Result<SaveSummary, SaveError> {
    let project = PathBuf::from(&request.project);
    let sets = store::backups_dir(&project);
    let mut backup = Backup::new(sets.join(store::utc_stamp(std::time::SystemTime::now())), project_root(&project));
    let mut summary = SaveSummary {
        written: Vec::new(),
        removed: Vec::new(),
        backup: None,
    };
    for source in &request.sources {
        let report = save_source(source, Some(&mut backup))?;
        summary.written.extend(report.written);
        summary.removed.extend(report.removed);
    }
    if let Some(edit) = &request.designspace {
        let report = save_designspace(&project, edit, Some(&mut backup))?;
        summary.written.extend(report.written);
    }
    if !backup.is_empty() {
        summary.backup = Some(backup.dir().display().to_string());
        let _ = prune_backups(&sets, BACKUP_SETS);
    }
    Ok(summary)
}

#[tauri::command]
async fn save_project(request: SaveRequest) -> Result<SaveSummary, SaveError> {
    let path = request.project.clone();
    tauri::async_runtime::spawn_blocking(move || save_all(request))
        .await
        .unwrap_or_else(|e| {
            Err(SaveError::Io {
                path,
                message: e.to_string(),
            })
        })
}

#[tauri::command]
async fn list_backups(project: String) -> Result<Vec<BackupSet>, String> {
    tauri::async_runtime::spawn_blocking(move || stored_backups(&store::backups_dir(Path::new(&project))))
        .await
        .map_err(|e| e.to_string())
}

fn restore(project: &Path, id: &str) -> Result<usize, SaveError> {
    let sets = store::backups_dir(project);
    let root = project_root(project);
    let mut safety = Backup::new(sets.join(store::utc_stamp(std::time::SystemTime::now())), root.clone());
    restore_set(&sets, &root, id, &mut safety)
}

#[tauri::command]
async fn restore_backup(project: String, id: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || restore(Path::new(&project), &id).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

fn export_scratch() -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    std::env::temp_dir().join(format!("ZFontStudio-export-{}-{nanos}", std::process::id()))
}

#[tauri::command]
async fn export_fonts(request: ExportRequest) -> Result<ExportSummary, ExportError> {
    let path = request.project.clone();
    tauri::async_runtime::spawn_blocking(move || export(&request, &export_scratch()))
        .await
        .unwrap_or_else(|e| {
            Err(ExportError::Io {
                path,
                message: e.to_string(),
            })
        })
}

#[tauri::command]
async fn check_features(text: String, glyphs: Vec<String>, ufo: String, axes: Vec<FeaAxis>) -> FeaCheck {
    tauri::async_runtime::spawn_blocking(move || check_fea(&text, &glyphs, Path::new(&ufo), &axes))
        .await
        .unwrap_or_default()
}

const MAX_TEXT_FILE: u64 = 20 * 1024 * 1024;

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    let file = Path::new(&path);
    let size = std::fs::metadata(file).map_err(|e| e.to_string())?.len();
    if size > MAX_TEXT_FILE {
        return Err(format!("{path} is larger than 20 MB"));
    }
    std::fs::read_to_string(file).map_err(|e| e.to_string())
}

const MAX_BINARY_FILE: u64 = 64 * 1024 * 1024;

#[tauri::command]
fn read_binary_file(path: String) -> Result<tauri::ipc::Response, String> {
    let file = Path::new(&path);
    let size = std::fs::metadata(file).map_err(|e| e.to_string())?.len();
    if size > MAX_BINARY_FILE {
        return Err(format!("{path} is larger than 64 MB"));
    }
    std::fs::read(file).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

const MAX_FOLDER_FILES: usize = 4000;
const MAX_FOLDER_TEXT: u64 = 4 * 1024 * 1024;

#[derive(serde::Serialize)]
struct FolderText {
    path: String,
    text: String,
}

fn has_extension(path: &Path, extensions: &[String]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| extensions.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

#[tauri::command]
async fn read_folder_texts(folder: String, extensions: Vec<String>) -> Result<Vec<FolderText>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut paths: Vec<std::path::PathBuf> = std::fs::read_dir(&folder)
            .map_err(|e| format!("{folder}: {e}"))?
            .filter_map(|entry| entry.ok().map(|e| e.path()))
            .filter(|p| p.is_file() && has_extension(p, &extensions))
            .collect();
        paths.sort();
        paths.truncate(MAX_FOLDER_FILES);
        let mut out = Vec::with_capacity(paths.len());
        for path in paths {
            let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(u64::MAX);
            if size > MAX_FOLDER_TEXT {
                continue;
            }
            if let Ok(text) = std::fs::read_to_string(&path) {
                out.push(FolderText {
                    path: path.display().to_string(),
                    text,
                });
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn percent_decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn write_replacing(path: &Path, data: &[u8]) -> Result<(), String> {
    if path.is_dir() {
        return Err(format!("{} is a folder", path.display()));
    }
    let name = path.file_name().ok_or_else(|| format!("{} has no file name", path.display()))?;
    let tmp = path.with_file_name(format!(".{}.zfontstudio-tmp", name.to_string_lossy()));
    std::fs::write(&tmp, data).map_err(|e| format!("{}: {e}", path.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("{}: {e}", path.display())
    })
}

#[tauri::command]
fn write_binary_file(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("the file data is missing".into());
    };
    let path = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .and_then(percent_decode)
        .ok_or_else(|| "the file path is missing".to_string())?;
    write_replacing(Path::new(&path), data)
}

#[tauri::command]
async fn expand_strokes(
    fills: Vec<Vec<zfontstudio_core::strokes::FillPoint>>,
    strokes: Vec<zfontstudio_core::strokes::StrokedPath>,
) -> Result<Vec<Vec<zfontstudio_core::strokes::OutPoint>>, String> {
    tauri::async_runtime::spawn_blocking(move || zfontstudio_core::strokes::expand(&fills, &strokes).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn combine_outlines(
    op: String,
    a: Vec<Vec<zfontstudio_core::strokes::FillPoint>>,
    b: Vec<Vec<zfontstudio_core::strokes::FillPoint>>,
) -> Result<Vec<Vec<zfontstudio_core::strokes::OutPoint>>, String> {
    tauri::async_runtime::spawn_blocking(move || zfontstudio_core::strokes::combine(&op, &a, &b).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn write_text_file(path: String, text: String) -> Result<(), String> {
    write_replacing(Path::new(&path), text.as_bytes())
}

#[tauri::command]
async fn inspect_font(path: String, index: Option<u32>) -> Result<FontSummary, ImportError> {
    let shown = path.clone();
    tauri::async_runtime::spawn_blocking(move || inspect_binary(Path::new(&path), index.unwrap_or(0)))
        .await
        .unwrap_or_else(|e| {
            Err(ImportError::Io {
                path: shown,
                message: e.to_string(),
            })
        })
}

fn writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".zfontstudio-write-{}", std::process::id()));
    match std::fs::File::create(&probe) {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn import_target(source: &Path) -> PathBuf {
    if source.parent().is_some_and(writable) {
        return free_ufo_path(source);
    }
    let fallback = dirs::document_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir)
        .join("ZFontStudio");
    let _ = std::fs::create_dir_all(&fallback);
    free_ufo_path_in(&fallback, source)
}

#[tauri::command]
async fn import_font(path: String, index: Option<u32>) -> Result<ImportReport, ImportError> {
    let shown = path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let source = Path::new(&path);
        import_binary(source, index.unwrap_or(0), &import_target(source))
    })
    .await
    .unwrap_or_else(|e| {
        Err(ImportError::Io {
            path: shown,
            message: e.to_string(),
        })
    })
}

#[tauri::command]
async fn create_font(folder: String, request: zfontstudio_core::create::NewFont) -> Result<String, zfontstudio_core::create::CreateError> {
    let shown = folder.clone();
    tauri::async_runtime::spawn_blocking(move || {
        zfontstudio_core::create::create_font(Path::new(&folder), &request).map(|p| p.display().to_string())
    })
    .await
    .unwrap_or_else(|e| {
        Err(zfontstudio_core::create::CreateError::Write {
            path: shown,
            message: e.to_string(),
        })
    })
}

#[tauri::command]
fn create_designspace(request: zfontstudio_core::create::NewDesignspace) -> Result<String, zfontstudio_core::create::CreateError> {
    zfontstudio_core::create::create_designspace(&request).map(|p| p.display().to_string())
}

#[tauri::command]
fn free_source_path(beside: String, family: String, style: String, taken: Vec<String>) -> Result<String, SaveError> {
    let beside = Path::new(&beside);
    if beside.exists() {
        check_format(beside)?;
    }
    let path = zfontstudio_core::create::free_source_path(beside, &family, &style, &taken);
    Ok(path.display().to_string())
}

#[tauri::command]
fn write_recovery(project: String, payload: serde_json::Value) -> Result<(), String> {
    store::write_json_atomic(&store::recovery_path(Path::new(&project)), &payload)
}

#[tauri::command]
fn read_recovery(project: String) -> Option<serde_json::Value> {
    store::read_json(&store::recovery_path(Path::new(&project)))
}

#[tauri::command]
fn clear_recovery(project: String) -> Result<(), String> {
    let path = store::recovery_path(Path::new(&project));
    match std::fs::remove_file(&path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[tauri::command]
fn get_prefs() -> Option<serde_json::Value> {
    store::read_json(&store::prefs_path())
}

#[tauri::command]
fn set_prefs(prefs: serde_json::Value) -> Result<(), String> {
    store::write_json_atomic(&store::prefs_path(), &prefs)
}

#[tauri::command]
async fn open_project(path: String) -> Result<ProjectSnapshot, ProjectError> {
    let target = path.clone();
    tauri::async_runtime::spawn_blocking(move || load_project(&PathBuf::from(target)))
        .await
        .unwrap_or_else(|e| {
            Err(ProjectError::Interrupted {
                path,
                message: e.to_string(),
            })
        })
}

#[tauri::command]
fn startup_path() -> Option<String> {
    let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
    bridge::link_paths(args.iter().cloned()).into_iter().next().or_else(|| {
        args.iter()
            .map(PathBuf::from)
            .find(|p| p.exists())
            .map(|p| p.to_string_lossy().into_owned())
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    if let Some(dir) = store::portable_dir() {
        unsafe { std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", dir.join("WebView2")) };
    }
    let app = tauri::Builder::default()
        .manage(bridge::Bridge::new())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_prefs,
            set_prefs,
            open_project,
            save_project,
            export_fonts,
            check_features,
            inspect_font,
            read_text_file,
            read_binary_file,
            read_folder_texts,
            write_binary_file,
            write_text_file,
            expand_strokes,
            combine_outlines,
            list_backups,
            restore_backup,
            create_font,
            create_designspace,
            free_source_path,
            import_font,
            write_recovery,
            read_recovery,
            clear_recovery,
            startup_path,
            bridge::bridge_start,
            bridge::bridge_stop,
            bridge::bridge_take_pending,
            bridge::bridge_manager,
            bridge::bridge_send,
            bridge::bridge_test_folder
        ])
        .build(tauri::generate_context!())
        .expect("error while running ZFontStudio");
    app.run(|handle, event| {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &event {
            bridge::deliver(handle, bridge::link_paths(urls.iter().map(|u| u.to_string())));
        }
        if let tauri::RunEvent::Exit = &event {
            bridge::shutdown(handle);
        }
    });
}
