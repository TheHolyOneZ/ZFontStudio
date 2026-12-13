use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use zsync_font_bridge::{
    bridge_dir, check_path, parse_deep_link, peers, send, BridgeError, Message, Refusal, Server, MANAGER_APP, STUDIO_APP,
    STUDIO_CAPABILITIES,
};

#[derive(Default)]
pub struct Bridge {
    server: Mutex<Option<Server>>,
    pending: Mutex<Option<Vec<String>>>,
}

impl Bridge {
    pub fn new() -> Bridge {
        Bridge {
            server: Mutex::new(None),
            pending: Mutex::new(Some(Vec::new())),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Peer {
    pub app: String,
    pub version: String,
    pub capabilities: Vec<String>,
}

fn version(app: &AppHandle) -> String {
    app.package_info().version.to_string()
}

fn checked(paths: &[String]) -> Option<Vec<String>> {
    let out: Vec<String> = paths
        .iter()
        .filter_map(|p| check_path(p).ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    (!out.is_empty() && out.len() == paths.len()).then_some(out)
}

fn focus(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn deliver(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Some(waiting) = app.state::<Bridge>().pending.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        waiting.extend(paths);
        return;
    }
    focus(app);
    let _ = app.emit("bridge-open", paths);
}

pub fn link_paths(urls: impl IntoIterator<Item = String>) -> Vec<String> {
    urls.into_iter()
        .filter_map(|url| match parse_deep_link(&url) {
            Some(Message::OpenFont { paths }) => checked(&paths),
            _ => None,
        })
        .flatten()
        .collect()
}

pub fn answer(app: &AppHandle, message: Message) -> Message {
    match message {
        Message::Hello { .. } => Message::Capabilities {
            app: STUDIO_APP.into(),
            version: version(app),
            capabilities: STUDIO_CAPABILITIES.iter().map(|c| c.to_string()).collect(),
        },
        Message::OpenFont { paths } => match checked(&paths) {
            Some(good) => {
                deliver(app, good);
                Message::Ack
            }
            None => Message::Refused { reason: Refusal::BadPath },
        },
        Message::FontChanged { path } => match check_path(&path) {
            Ok(real) => {
                let _ = app.emit("bridge-changed", real.to_string_lossy().into_owned());
                Message::Ack
            }
            Err(_) => Message::Refused { reason: Refusal::BadPath },
        },
        _ => Message::Refused {
            reason: Refusal::Unsupported,
        },
    }
}

#[tauri::command]
pub fn bridge_start(app: AppHandle, state: State<'_, Bridge>) -> Result<bool, String> {
    let mut slot = state.server.lock().map_err(|e| e.to_string())?;
    if slot.is_some() {
        return Ok(true);
    }
    let handle = app.clone();
    match Server::start(STUDIO_APP, &version(&app), move |m: Message| answer(&handle, m)) {
        Ok(server) => {
            *slot = Some(server);
            Ok(true)
        }
        Err(BridgeError::AlreadyRunning { .. }) => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

pub fn shutdown(app: &AppHandle) {
    if let Ok(mut slot) = app.state::<Bridge>().server.lock() {
        *slot = None;
    }
}

#[tauri::command]
pub fn bridge_stop(state: State<'_, Bridge>) {
    if let Ok(mut slot) = state.server.lock() {
        *slot = None;
    }
}

#[tauri::command]
pub fn bridge_take_pending(app: AppHandle, state: State<'_, Bridge>) -> Vec<String> {
    let taken = state.pending.lock().map(|mut p| p.take().unwrap_or_default()).unwrap_or_default();
    if !taken.is_empty() {
        focus(&app);
    }
    taken
}

fn find_manager() -> Option<zsync_font_bridge::Presence> {
    peers(&bridge_dir()?).into_iter().find(|p| p.app == MANAGER_APP)
}

fn greet(app: &AppHandle) -> Option<Peer> {
    let peer = find_manager()?;
    let hello = Message::Hello {
        app: STUDIO_APP.into(),
        version: version(app),
        capabilities: STUDIO_CAPABILITIES.iter().map(|c| c.to_string()).collect(),
    };
    match send(&peer, hello) {
        Ok(Message::Capabilities {
            app,
            version,
            capabilities,
        }) => Some(Peer {
            app,
            version,
            capabilities,
        }),
        _ => None,
    }
}

#[tauri::command]
pub async fn bridge_manager(app: AppHandle) -> Option<Peer> {
    tauri::async_runtime::spawn_blocking(move || greet(&app)).await.ok().flatten()
}

fn allowed(message: &Message) -> bool {
    match message {
        Message::TestInstall { path, .. } | Message::FontChanged { path } => check_path(path).is_ok(),
        Message::EndTest { .. } | Message::RevealInLibrary { .. } => true,
        _ => false,
    }
}

#[tauri::command]
pub async fn bridge_send(message: Message) -> Result<Message, String> {
    if !allowed(&message) {
        return Err("the bridge does not send that message".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let peer = find_manager().ok_or_else(|| "ZFontManager is not running".to_string())?;
        send(&peer, message).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn bridge_test_folder() -> Result<String, String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or_default();
    let dir: PathBuf = std::env::temp_dir().join("ZFontStudio-tests").join(stamp.to_string());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_from_the_command_line_open_only_real_fonts() {
        let dir = std::env::temp_dir().join(format!("zfs-bridge-link-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("A.ufo")).unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        let ufo = dir.join("A.ufo").to_string_lossy().into_owned();
        let txt = dir.join("notes.txt").to_string_lossy().into_owned();
        let real = dir.join("A.ufo").canonicalize().unwrap().to_string_lossy().into_owned();
        assert_eq!(link_paths([zsync_font_bridge::studio_link(&[&ufo])]), vec![real]);
        assert!(link_paths([zsync_font_bridge::studio_link(&[&ufo, &txt])]).is_empty());
        assert!(link_paths(["https://example.com".to_string(), "--flag".to_string()]).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_messages_the_studio_should_send_leave_it() {
        assert!(allowed(&Message::EndTest { family: "A".into() }));
        assert!(allowed(&Message::RevealInLibrary { family: "A".into() }));
        assert!(!allowed(&Message::TestInstall {
            path: "/nowhere/A.otf".into(),
            family: "A".into()
        }));
        assert!(!allowed(&Message::OpenFont { paths: vec![] }));
        assert!(!allowed(&Message::Ack));
    }
}
