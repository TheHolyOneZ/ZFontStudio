use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone)]
pub struct Tool {
    pub path: PathBuf,
    pub version: String,
}

#[cfg(windows)]
const NAMES: [&str; 2] = ["ttfautohint.exe", "ttfautohint"];
#[cfg(not(windows))]
const NAMES: [&str; 1] = ["ttfautohint"];

#[cfg(target_os = "macos")]
fn platform_dirs() -> Vec<PathBuf> {
    vec![PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")]
}

#[cfg(windows)]
fn platform_dirs() -> Vec<PathBuf> {
    ["LOCALAPPDATA", "ProgramFiles"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|root| PathBuf::from(root).join("ttfautohint"))
        .collect()
}

#[cfg(not(any(target_os = "macos", windows)))]
fn platform_dirs() -> Vec<PathBuf> {
    Vec::new()
}

fn candidates() -> Vec<PathBuf> {
    let path: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    path.into_iter()
        .chain(platform_dirs())
        .flat_map(|d| NAMES.iter().map(move |n| d.join(n)))
        .collect()
}

pub fn version_of(output: &str) -> Option<String> {
    output
        .split_whitespace()
        .find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit()) && w.contains('.'))
        .map(str::to_string)
}

pub fn find() -> Option<Tool> {
    candidates().into_iter().filter(|p| p.is_file()).find_map(|path| {
        let out = Command::new(&path).arg("--version").output().ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout).to_string();
        Some(Tool {
            version: version_of(&text).unwrap_or_else(|| "?".into()),
            path,
        })
    })
}

pub fn run(tool: &Tool, ttf: &[u8], scratch: &Path) -> Result<Vec<u8>, String> {
    let id = format!("{}-{}", std::process::id(), ttf.len());
    let input = scratch.join(format!("hint-in-{id}.ttf"));
    let output = scratch.join(format!("hint-out-{id}.ttf"));
    std::fs::create_dir_all(scratch).map_err(|e| e.to_string())?;
    std::fs::write(&input, ttf).map_err(|e| e.to_string())?;
    let result = Command::new(&tool.path).arg("--no-info").arg(&input).arg(&output).output();
    let _ = std::fs::remove_file(&input);
    let out = result.map_err(|e| e.to_string())?;
    if !out.status.success() {
        let _ = std::fs::remove_file(&output);
        let message = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if message.is_empty() {
            format!("ttfautohint exited with {}", out.status)
        } else {
            message
        });
    }
    let bytes = std::fs::read(&output).map_err(|e| e.to_string());
    let _ = std::fs::remove_file(&output);
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_read_from_the_banner() {
        assert_eq!(version_of("ttfautohint 1.8.4\nCopyright"), Some("1.8.4".into()));
        assert_eq!(version_of("no version here"), None);
    }
}
