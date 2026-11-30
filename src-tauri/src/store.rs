use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub const APP_DIR: &str = "ZFontStudio";
pub const PORTABLE_MARKER: &str = "portable.txt";

pub fn portable_data_for(exe_dir: &Path) -> Option<PathBuf> {
    if !exe_dir.join(PORTABLE_MARKER).is_file() {
        return None;
    }
    let data = exe_dir.join("data");
    fs::create_dir_all(&data).ok()?;
    let probe = data.join(".zfs-write-test");
    fs::write(&probe, b"").ok()?;
    let _ = fs::remove_file(&probe);
    Some(data)
}

pub fn portable_dir() -> Option<&'static Path> {
    static DIR: OnceLock<Option<PathBuf>> = OnceLock::new();
    DIR.get_or_init(|| {
        let exe = std::env::current_exe().ok()?;
        portable_data_for(exe.parent()?)
    })
    .as_deref()
}

pub fn config_dir() -> PathBuf {
    if let Some(p) = portable_dir() {
        return p.to_path_buf();
    }
    dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")).join(APP_DIR)
}

pub fn read_json(path: &Path) -> Option<serde_json::Value> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn write_json_atomic(path: &Path, value: &serde_json::Value) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

pub fn prefs_path() -> PathBuf {
    config_dir().join("prefs.json")
}

pub fn project_key(project: &Path) -> String {
    let text = project.to_string_lossy();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.as_bytes() {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    let stem: String = project
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(40)
        .collect();
    format!("{stem}-{hash:016x}")
}

pub fn utc_stamp(time: std::time::SystemTime) -> String {
    let secs = time.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}-{:02}{:02}{:02}", rem / 3600, rem % 3600 / 60, rem % 60)
}

pub fn backups_dir(project: &Path) -> PathBuf {
    config_dir().join("backups").join(project_key(project))
}

pub fn recovery_path(project: &Path) -> PathBuf {
    config_dir().join("recovery").join(format!("{}.json", project_key(project)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("zfs-store-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn portable_mode_needs_the_marker_and_keeps_data_beside_the_app() {
        let dir = temp("portable");
        assert_eq!(portable_data_for(&dir), None);
        fs::write(dir.join(PORTABLE_MARKER), b"").unwrap();
        assert_eq!(portable_data_for(&dir), Some(dir.join("data")));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn timestamps_are_utc_and_sortable() {
        let t = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_795_776_330);
        assert_eq!(utc_stamp(t), "20261127-104530");
        assert_eq!(utc_stamp(std::time::UNIX_EPOCH), "19700101-000000");
    }

    #[test]
    fn project_keys_are_stable_and_safe() {
        let a = project_key(Path::new("/fonts/My Family.designspace"));
        assert_eq!(a, project_key(Path::new("/fonts/My Family.designspace")));
        assert_ne!(a, project_key(Path::new("/other/My Family.designspace")));
        assert!(a.starts_with("My_Family-"));
    }

    #[test]
    fn prefs_are_written_atomically_and_read_back() {
        let dir = temp("prefs");
        let path = dir.join("nested").join("prefs.json");
        let value = serde_json::json!({ "core.theme": "light", "core.radius": 1.5 });
        write_json_atomic(&path, &value).unwrap();
        assert_eq!(read_json(&path), Some(value));
        assert!(!path.with_extension("json.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
