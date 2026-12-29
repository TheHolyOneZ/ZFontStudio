use crate::designspace::{new_designspace, AxisEdit, MasterEdit};
use norad::{Contour, ContourPoint, Font, Glyph, PointType};
use serde::Deserialize;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewGlyph {
    pub name: String,
    pub unicode: Option<u32>,
    pub width: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewFont {
    pub family: String,
    pub style: String,
    pub units_per_em: f64,
    pub ascender: f64,
    pub descender: f64,
    pub x_height: f64,
    pub cap_height: f64,
    pub glyphs: Vec<NewGlyph>,
}

#[derive(Debug, thiserror::Error, serde::Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CreateError {
    #[error("{name} is not a usable glyph name")]
    BadName { name: String },
    #[error("{path}: {message}")]
    Write { path: String, message: String },
}

pub fn safe_stem(s: &str) -> String {
    let cleaned: String = s.chars().filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_').collect();
    if cleaned.is_empty() {
        "Untitled".into()
    } else {
        cleaned
    }
}

pub fn free_path(folder: &Path, family: &str, style: &str) -> PathBuf {
    let stem = format!("{}-{}", safe_stem(family), safe_stem(style));
    let first = folder.join(format!("{stem}.ufo"));
    if !first.exists() {
        return first;
    }
    (2..).map(|n| folder.join(format!("{stem} {n}.ufo"))).find(|p| !p.exists()).unwrap()
}

fn rect(x0: f64, y0: f64, x1: f64, y1: f64, clockwise: bool) -> Contour {
    let mut pts = vec![(x0, y0), (x1, y0), (x1, y1), (x0, y1)];
    if clockwise {
        pts.reverse();
    }
    let points = pts
        .into_iter()
        .map(|(x, y)| ContourPoint::new(x, y, PointType::Line, false, None, None))
        .collect();
    Contour::new(points, None)
}

fn notdef(width: f64, cap: f64, upm: f64) -> Vec<Contour> {
    let side = (upm * 0.05).round();
    let stroke = (upm * 0.05).round();
    let (x0, x1) = (side, width - side);
    vec![
        rect(x0, 0.0, x1, cap, false),
        rect(x0 + stroke, stroke, x1 - stroke, cap - stroke, true),
    ]
}

fn line_extents(upm: f64, ascender: f64, descender: f64) -> (i32, i32) {
    let mut top = ascender.round() as i32;
    let mut bottom = descender.round() as i32;
    let short = (upm * 1.2).round() as i32 - (top - bottom);
    if short > 0 {
        let half = (short + 1) / 2;
        top += half;
        bottom -= short - half;
    }
    (top, bottom)
}

pub fn create_font(folder: &Path, request: &NewFont) -> Result<PathBuf, CreateError> {
    let mut font = Font::new();
    let info = &mut font.font_info;
    info.family_name = Some(request.family.clone());
    info.style_name = Some(request.style.clone());
    info.units_per_em = Some((request.units_per_em as u32).into());
    info.ascender = Some(request.ascender);
    info.descender = Some(request.descender);
    info.x_height = Some(request.x_height);
    info.cap_height = Some(request.cap_height);
    let (top, bottom) = line_extents(request.units_per_em, request.ascender, request.descender);
    info.open_type_os2_typo_ascender = Some(top);
    info.open_type_os2_typo_descender = Some(bottom);
    info.open_type_os2_typo_line_gap = Some(0);
    info.open_type_hhea_ascender = Some(top);
    info.open_type_hhea_descender = Some(bottom);
    info.open_type_hhea_line_gap = Some(0);
    info.open_type_os2_win_ascent = Some(top.max(0) as u32);
    info.open_type_os2_win_descent = Some((-bottom).max(0) as u32);
    info.open_type_os2_selection = Some(vec![7]);
    info.version_major = Some(1);
    info.version_minor = Some(0);
    let mut order = Vec::with_capacity(request.glyphs.len());
    for g in &request.glyphs {
        if g.name.is_empty() || g.name.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err(CreateError::BadName { name: g.name.clone() });
        }
        let mut glyph = Glyph::new(g.name.as_str());
        glyph.width = g.width;
        if let Some(cp) = g.unicode.and_then(char::from_u32) {
            glyph.codepoints.insert(cp);
        }
        if g.name == ".notdef" {
            glyph.contours = notdef(g.width, request.cap_height, request.units_per_em);
        }
        order.push(plist::Value::String(g.name.clone()));
        font.default_layer_mut().insert_glyph(glyph);
    }
    font.lib.insert("public.glyphOrder".into(), plist::Value::Array(order));
    let path = free_path(folder, &request.family, &request.style);
    font.save(&path).map_err(|e| CreateError::Write {
        path: path.display().to_string(),
        message: e.to_string(),
    })?;
    Ok(path)
}

pub fn free_source_path(beside: &Path, family: &str, style: &str, taken: &[String]) -> PathBuf {
    let folder = beside.parent().unwrap_or(Path::new(""));
    let stem = format!("{}-{}", safe_stem(family), safe_stem(style));
    let taken: Vec<String> = taken.iter().map(|t| t.to_lowercase()).collect();
    std::iter::once(format!("{stem}.ufo"))
        .chain((2..).map(|n| format!("{stem} {n}.ufo")))
        .find(|name| !taken.contains(&name.to_lowercase()) && !folder.join(name).exists())
        .map(|name| folder.join(name))
        .unwrap_or_default()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewDesignspace {
    pub ufo: String,
    pub family: String,
    pub axis: AxisEdit,
    pub source: MasterEdit,
}

pub fn create_designspace(request: &NewDesignspace) -> Result<PathBuf, CreateError> {
    let ufo = Path::new(&request.ufo);
    let folder = ufo.parent().unwrap_or(Path::new(""));
    let failed = |path: &Path, message: String| CreateError::Write {
        path: path.display().to_string(),
        message,
    };
    let name = ufo
        .file_name()
        .ok_or_else(|| failed(ufo, "the font has no file name".into()))?
        .to_string_lossy()
        .into_owned();
    let source = MasterEdit {
        filename: name,
        ..request.source.clone()
    };
    let text = new_designspace(&request.axis, &source);
    let stem = safe_stem(&request.family);
    let mut n = 1;
    loop {
        let file = if n == 1 {
            format!("{stem}.designspace")
        } else {
            format!("{stem} {n}.designspace")
        };
        let path = folder.join(file);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut out) => {
                return match out.write_all(text.as_bytes()) {
                    Ok(()) => Ok(path),
                    Err(e) => {
                        let _ = std::fs::remove_file(&path);
                        Err(failed(&path, e.to_string()))
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(failed(&path, e.to_string())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> NewFont {
        NewFont {
            family: "My Hand".into(),
            style: "Regular".into(),
            units_per_em: 1000.0,
            ascender: 750.0,
            descender: -250.0,
            x_height: 500.0,
            cap_height: 700.0,
            glyphs: vec![
                NewGlyph {
                    name: ".notdef".into(),
                    unicode: None,
                    width: 500.0,
                },
                NewGlyph {
                    name: "space".into(),
                    unicode: Some(0x20),
                    width: 250.0,
                },
                NewGlyph {
                    name: "A".into(),
                    unicode: Some(0x41),
                    width: 650.0,
                },
            ],
        }
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("zfs-create-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_new_ufo_has_the_names_metrics_glyphs_and_order_asked_for() {
        let dir = scratch("new");
        let path = create_font(&dir, &request()).unwrap();
        assert_eq!(path.file_name().unwrap(), "MyHand-Regular.ufo");
        let font = Font::load(&path).unwrap();
        assert_eq!(font.font_info.family_name.as_deref(), Some("My Hand"));
        assert_eq!(font.font_info.x_height, Some(500.0));
        let i = &font.font_info;
        assert_eq!(
            (
                i.open_type_os2_typo_ascender,
                i.open_type_os2_typo_descender,
                i.open_type_os2_typo_line_gap
            ),
            (Some(850), Some(-350), Some(0))
        );
        assert_eq!(
            (i.open_type_hhea_ascender, i.open_type_hhea_descender, i.open_type_hhea_line_gap),
            (Some(850), Some(-350), Some(0))
        );
        assert_eq!((i.open_type_os2_win_ascent, i.open_type_os2_win_descent), (Some(850), Some(350)));
        assert_eq!(i.open_type_os2_selection, Some(vec![7]));
        let a = font.get_glyph("A").unwrap();
        assert_eq!(a.width, 650.0);
        assert!(a.codepoints.contains('A'));
        let notdef = font.get_glyph(".notdef").unwrap();
        assert_eq!(notdef.contours.len(), 2);
        let order: Vec<_> = font
            .lib
            .get("public.glyphOrder")
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_string().unwrap().to_string())
            .collect();
        assert_eq!(order, vec![".notdef", "space", "A"]);
        let again = create_font(&dir, &request()).unwrap();
        assert_eq!(again.file_name().unwrap(), "MyHand-Regular 2.ufo");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unusable_names_are_refused() {
        let dir = scratch("bad");
        let mut r = request();
        r.glyphs.push(NewGlyph {
            name: "a b".into(),
            unicode: None,
            width: 1.0,
        });
        assert!(matches!(create_font(&dir, &r), Err(CreateError::BadName { .. })));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
