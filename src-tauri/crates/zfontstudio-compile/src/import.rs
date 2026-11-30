use norad::{AffineTransform, Component, Contour, ContourPoint, Font, Glyph, Name, PointType};
use read_fonts::tables::glyf::{Anchor, Glyph as TtGlyph};
use read_fonts::{FileRef, FontRef, TableProvider};
use serde::Serialize;
use skrifa::instance::{LocationRef, Size};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::string::StringId;
use skrifa::{GlyphId, GlyphNames, MetadataProvider};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

#[derive(Debug, thiserror::Error, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ImportError {
    #[error("{path} could not be read: {message}")]
    Io { path: String, message: String },
    #[error("{path} is not a font this app can open: {message}")]
    NotAFont { path: String, message: String },
    #[error("{path} could not be written: {message}")]
    Write { path: String, message: String },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Licence {
    pub fs_type: u16,
    pub restricted: bool,
    pub preview_print: bool,
    pub editable: bool,
    pub no_subsetting: bool,
    pub bitmap_only: bool,
    pub ofl: bool,
    pub open: bool,
    pub reserved_names: Vec<String>,
    pub licence: Option<String>,
    pub licence_url: Option<String>,
    pub copyright: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontSummary {
    pub path: String,
    pub family: String,
    pub style: String,
    pub glyphs: usize,
    pub variable: bool,
    pub outlines: &'static str,
    pub licence: Licence,
    pub index: u32,
    pub faces: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub ufo: String,
    pub glyphs: usize,
    pub kerning: usize,
    pub features: bool,
    pub variable: bool,
    pub point_anchored: usize,
}

const OPEN_LICENCES: &[&str] = &[
    "open font license",
    "openfontlicense",
    "scripts.sil.org/ofl",
    "apache license",
    "apache.org/licenses",
    "mit license",
    "bsd 3-clause",
    "bsd 2-clause",
    "bsd-3-clause",
    "bsd license",
    "bitstream vera",
    "opensource.org/licenses/mit",
    "ubuntu font licence",
    "ubuntu font license",
    "gnu general public license",
    "gnu.org/licenses",
    "creative commons zero",
    "cc0",
    "public domain",
];

fn reserved_names(text: &str) -> Vec<String> {
    let lower = text.to_lowercase();
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(i) = lower[from..].find("reserved font name") {
        let start = from + i + "reserved font name".len();
        let rest = &text[start..];
        let mut chars = rest.char_indices().peekable();
        let mut current: Option<(char, usize)> = None;
        let mut end = rest.len();
        while let Some((at, c)) = chars.next() {
            match current {
                Some((close, open_at)) if c == close => {
                    let name = rest[open_at..at].trim();
                    if !name.is_empty() && !out.iter().any(|n: &String| n == name) {
                        out.push(name.to_string());
                    }
                    current = None;
                }
                Some(_) => {}
                None => {
                    let close = match c {
                        '\'' => Some('\''),
                        '"' => Some('"'),
                        '\u{201c}' => Some('\u{201d}'),
                        '\u{2018}' => Some('\u{2019}'),
                        _ => None,
                    };
                    if let Some(close) = close {
                        current = Some((close, at + c.len_utf8()));
                    } else if c == '.' && chars.peek().is_none_or(|(_, n)| n.is_whitespace()) {
                        end = at;
                        break;
                    }
                }
            }
        }
        from = start + end.min(rest.len());
        if from >= text.len() {
            break;
        }
    }
    out
}

pub fn analyse_licence(fs_type: u16, copyright: Option<&str>, licence: Option<&str>, licence_url: Option<&str>) -> Licence {
    let all = [copyright, licence, licence_url]
        .iter()
        .flatten()
        .copied()
        .collect::<Vec<_>>()
        .join("\n");
    let lower = all.to_lowercase();
    let ofl = lower.contains("open font license") || lower.contains("scripts.sil.org/ofl") || lower.contains("openfontlicense");
    let open = OPEN_LICENCES.iter().any(|l| lower.contains(l));
    let usage = fs_type & 0x000f;
    Licence {
        fs_type,
        restricted: usage == 0x0002,
        preview_print: usage & 0x0004 != 0,
        editable: usage & 0x0008 != 0,
        no_subsetting: fs_type & 0x0100 != 0,
        bitmap_only: fs_type & 0x0200 != 0,
        ofl,
        open,
        reserved_names: reserved_names(&all),
        licence: licence.map(str::to_string),
        licence_url: licence_url.map(str::to_string),
        copyright: copyright.map(str::to_string),
    }
}

fn io(path: &Path) -> impl Fn(std::io::Error) -> ImportError + '_ {
    move |e| ImportError::Io {
        path: path.display().to_string(),
        message: e.to_string(),
    }
}

fn not_a_font(path: &Path, message: impl ToString) -> ImportError {
    ImportError::NotAFont {
        path: path.display().to_string(),
        message: message.to_string(),
    }
}

fn name_string(font: &FontRef, id: StringId) -> Option<String> {
    font.localized_strings(id)
        .english_or_first()
        .map(|s| s.to_string())
        .filter(|s| !s.trim().is_empty())
}

fn font_licence(font: &FontRef) -> Licence {
    let fs_type = font.os2().map(|t| t.fs_type()).unwrap_or(0);
    analyse_licence(
        fs_type,
        name_string(font, StringId::COPYRIGHT_NOTICE).as_deref(),
        name_string(font, StringId::LICENSE_DESCRIPTION).as_deref(),
        name_string(font, StringId::LICENSE_URL).as_deref(),
    )
}

fn family_and_style(font: &FontRef) -> (String, String) {
    let family = name_string(font, StringId::TYPOGRAPHIC_FAMILY_NAME)
        .or_else(|| name_string(font, StringId::FAMILY_NAME))
        .unwrap_or_else(|| "Untitled".into());
    let style = name_string(font, StringId::TYPOGRAPHIC_SUBFAMILY_NAME)
        .or_else(|| name_string(font, StringId::SUBFAMILY_NAME))
        .unwrap_or_else(|| "Regular".into());
    (family, style)
}

fn read_font(path: &Path) -> Result<Vec<u8>, ImportError> {
    let bytes = std::fs::read(path).map_err(io(path))?;
    match crate::webfont::to_sfnt(&bytes) {
        Ok(Some(sfnt)) => Ok(sfnt),
        Ok(None) => Ok(bytes),
        Err(message) => Err(not_a_font(path, message)),
    }
}

fn parse<'a>(path: &Path, bytes: &'a [u8], index: u32) -> Result<FontRef<'a>, ImportError> {
    FontRef::from_index(bytes, index).map_err(|e| not_a_font(path, e))
}

fn face_names(bytes: &[u8]) -> Vec<String> {
    let Ok(FileRef::Collection(collection)) = FileRef::new(bytes) else {
        return Vec::new();
    };
    collection
        .iter()
        .enumerate()
        .map(|(i, face)| match face {
            Ok(font) => {
                let (family, style) = family_and_style(&font);
                format!("{family} {style}").trim().to_string()
            }
            Err(_) => format!("#{}", i + 1),
        })
        .collect()
}

pub fn inspect_font(path: &Path, index: u32) -> Result<FontSummary, ImportError> {
    let bytes = read_font(path)?;
    let font = parse(path, &bytes, index)?;
    let (family, style) = family_and_style(&font);
    Ok(FontSummary {
        path: path.display().to_string(),
        family,
        style,
        glyphs: font.maxp().map(|m| m.num_glyphs() as usize).unwrap_or(0),
        variable: font.fvar().is_ok(),
        outlines: if font.glyf().is_ok() {
            "truetype"
        } else if font.cff().is_ok() || font.cff2().is_ok() {
            "postscript"
        } else {
            "none"
        },
        licence: font_licence(&font),
        index,
        faces: face_names(&bytes),
    })
}

fn clean(v: f32) -> f64 {
    let v = v as f64;
    let r = v.round();
    if (v - r).abs() < 1e-3 {
        r
    } else {
        (v * 1000.0).round() / 1000.0
    }
}

fn point(x: f64, y: f64, typ: PointType) -> ContourPoint {
    ContourPoint::new(x, y, typ, false, None, None)
}

#[derive(Default)]
struct CubicPen {
    contours: Vec<Contour>,
    current: Vec<ContourPoint>,
    start: Option<(f64, f64)>,
}

impl CubicPen {
    fn finish(&mut self) {
        let mut points = std::mem::take(&mut self.current);
        let Some(start) = self.start.take() else { return };
        if points.len() > 1 {
            let last = points.last().map(|p| (p.x, p.y));
            if last == Some(start) {
                let closing = points.pop().map(|p| p.typ).unwrap_or(PointType::Line);
                points[0].typ = closing;
            } else {
                points[0].typ = PointType::Line;
            }
            self.contours.push(Contour::new(points, None));
        }
    }
}

impl OutlinePen for CubicPen {
    fn move_to(&mut self, x: f32, y: f32) {
        self.finish();
        let (x, y) = (clean(x), clean(y));
        self.start = Some((x, y));
        self.current.push(point(x, y, PointType::Line));
    }

    fn line_to(&mut self, x: f32, y: f32) {
        self.current.push(point(clean(x), clean(y), PointType::Line));
    }

    fn quad_to(&mut self, cx0: f32, cy0: f32, x: f32, y: f32) {
        self.current.push(point(clean(cx0), clean(cy0), PointType::OffCurve));
        self.current.push(point(clean(x), clean(y), PointType::QCurve));
    }

    fn curve_to(&mut self, cx0: f32, cy0: f32, cx1: f32, cy1: f32, x: f32, y: f32) {
        self.current.push(point(clean(cx0), clean(cy0), PointType::OffCurve));
        self.current.push(point(clean(cx1), clean(cy1), PointType::OffCurve));
        self.current.push(point(clean(x), clean(y), PointType::Curve));
    }

    fn close(&mut self) {
        self.finish();
    }
}

fn truetype_contours(glyph: &read_fonts::tables::glyf::SimpleGlyph) -> Vec<Contour> {
    let points: Vec<_> = glyph.points().collect();
    let mut out = Vec::new();
    let mut start = 0usize;
    for end in glyph.end_pts_of_contours() {
        let end = end.get() as usize;
        if end < start || end >= points.len() {
            break;
        }
        let mut slice: Vec<_> = points[start..=end].to_vec();
        slice[1..].reverse();
        let slice = &slice[..];
        let n = slice.len();
        let all_off = slice.iter().all(|p| !p.on_curve);
        let converted = slice
            .iter()
            .enumerate()
            .map(|(i, p)| {
                let typ = if !p.on_curve {
                    PointType::OffCurve
                } else if all_off || slice[(i + n - 1) % n].on_curve {
                    PointType::Line
                } else {
                    PointType::QCurve
                };
                point(p.x as f64, p.y as f64, typ)
            })
            .collect();
        out.push(Contour::new(converted, None));
        start = end + 1;
    }
    out
}

fn unique_names(font: &FontRef, count: u32) -> Vec<String> {
    let names = GlyphNames::new(font);
    let mut seen = HashSet::new();
    (0..count)
        .map(|gid| {
            let raw = names.get(GlyphId::new(gid)).map(|n| n.as_str().to_string()).unwrap_or_default();
            let base: String = raw.chars().filter(|c| !c.is_control()).collect();
            let base = if base.is_empty() { format!("glyph{gid:05}") } else { base };
            let mut name = base.clone();
            let mut n = 1;
            while !seen.insert(name.clone()) {
                name = format!("{base}.{n}");
                n += 1;
            }
            name
        })
        .collect()
}

pub fn free_ufo_path(font: &Path) -> PathBuf {
    free_ufo_path_in(font.parent().unwrap_or(Path::new(".")), font)
}

pub fn free_ufo_path_in(dir: &Path, font: &Path) -> PathBuf {
    let stem = font
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Font".into());
    let mut candidate = dir.join(format!("{stem}.ufo"));
    let mut n = 2;
    while candidate.exists() {
        candidate = dir.join(format!("{stem} {n}.ufo"));
        n += 1;
    }
    candidate
}

fn fill_info(font: &FontRef, ufo: &mut Font) {
    let info = &mut ufo.font_info;
    let (family, style) = family_and_style(font);
    info.family_name = Some(family);
    info.style_name = Some(style);
    info.style_map_family_name = name_string(font, StringId::FAMILY_NAME);
    info.copyright = name_string(font, StringId::COPYRIGHT_NOTICE);
    info.trademark = name_string(font, StringId::TRADEMARK);
    info.open_type_name_designer = name_string(font, StringId::DESIGNER);
    info.open_type_name_designer_url = name_string(font, StringId::DESIGNER_URL);
    info.open_type_name_manufacturer = name_string(font, StringId::MANUFACTURER);
    info.open_type_name_manufacturer_url = name_string(font, StringId::VENDOR_URL);
    info.open_type_name_license = name_string(font, StringId::LICENSE_DESCRIPTION);
    info.open_type_name_license_url = name_string(font, StringId::LICENSE_URL);
    info.open_type_name_description = name_string(font, StringId::DESCRIPTION);
    info.postscript_font_name = name_string(font, StringId::POSTSCRIPT_NAME);
    if let Ok(head) = font.head() {
        info.units_per_em = norad::fontinfo::NonNegativeIntegerOrFloat::new(head.units_per_em() as f64);
        let revision = head.font_revision().to_f64();
        let major = revision.trunc();
        info.version_major = Some(major as i32);
        info.version_minor = Some(((revision - major) * 1000.0).round().max(0.0) as u32);
    }
    if let Ok(hhea) = font.hhea() {
        info.open_type_hhea_ascender = Some(hhea.ascender().to_i16() as i32);
        info.open_type_hhea_descender = Some(hhea.descender().to_i16() as i32);
        info.open_type_hhea_line_gap = Some(hhea.line_gap().to_i16() as i32);
    }
    if let Ok(os2) = font.os2() {
        info.ascender = Some(os2.s_typo_ascender() as f64);
        info.descender = Some(os2.s_typo_descender() as f64);
        info.open_type_os2_typo_ascender = Some(os2.s_typo_ascender() as i32);
        info.open_type_os2_typo_descender = Some(os2.s_typo_descender() as i32);
        info.open_type_os2_typo_line_gap = Some(os2.s_typo_line_gap() as i32);
        info.open_type_os2_win_ascent = Some(os2.us_win_ascent() as u32);
        info.open_type_os2_win_descent = Some(os2.us_win_descent() as u32);
        info.open_type_os2_weight_class = Some(os2.us_weight_class() as u32);
        info.x_height = os2.sx_height().map(|v| v as f64);
        info.cap_height = os2.s_cap_height().map(|v| v as f64);
        let vendor = os2.ach_vend_id().to_string();
        let vendor = vendor.trim_end();
        if !vendor.is_empty() {
            info.open_type_os2_vendor_id = Some(vendor.to_string());
        }
        let fs_type = os2.fs_type();
        info.open_type_os2_type = Some((0..16u8).filter(|b| fs_type & (1 << b) != 0).collect());
        let selection = os2.fs_selection();
        let bold = selection.bits() & 0x20 != 0;
        let italic = selection.bits() & 0x01 != 0;
        info.style_map_style_name = Some(match (bold, italic) {
            (true, true) => norad::fontinfo::StyleMapStyle::BoldItalic,
            (true, false) => norad::fontinfo::StyleMapStyle::Bold,
            (false, true) => norad::fontinfo::StyleMapStyle::Italic,
            (false, false) => norad::fontinfo::StyleMapStyle::Regular,
        });
    }
    if let Ok(post) = font.post() {
        info.italic_angle = Some(post.italic_angle().to_f64());
        info.postscript_underline_position = Some(post.underline_position().to_i16() as f64);
        info.postscript_underline_thickness = Some(post.underline_thickness().to_i16() as f64);
    }
}

pub fn import_font(path: &Path, index: u32, target: &Path) -> Result<ImportReport, ImportError> {
    let bytes = read_font(path)?;
    let font = parse(path, &bytes, index)?;
    let count = font.maxp().map_err(|e| not_a_font(path, e))?.num_glyphs() as u32;
    let names = unique_names(&font, count);
    let mut unicodes: HashMap<u32, Vec<char>> = HashMap::new();
    for (cp, gid) in font.charmap().mappings() {
        if let Some(c) = char::from_u32(cp) {
            unicodes.entry(gid.to_u32()).or_default().push(c);
        }
    }
    let metrics = font.glyph_metrics(Size::unscaled(), LocationRef::default());
    let glyf = font.glyf().ok();
    let loca = font.loca(None).ok();
    let outlines = font.outline_glyphs();
    let mut ufo = Font::new();
    fill_info(&font, &mut ufo);
    let mut point_anchored = 0usize;
    let layer = ufo.default_layer_mut();
    for gid in 0..count {
        let name = &names[gid as usize];
        let mut glyph = Glyph::new(name);
        glyph.width = metrics.advance_width(GlyphId::new(gid)).map(|w| w as f64).unwrap_or(0.0);
        let mut codes = unicodes.remove(&gid).unwrap_or_default();
        codes.sort_unstable();
        codes.dedup();
        glyph.codepoints = codes.into_iter().collect();
        if let (Some(glyf), Some(loca)) = (glyf.as_ref(), loca.as_ref()) {
            match loca.get_glyf(GlyphId::new(gid), glyf) {
                Ok(Some(TtGlyph::Simple(simple))) => glyph.contours = truetype_contours(&simple),
                Ok(Some(TtGlyph::Composite(composite))) => {
                    for c in composite.components() {
                        let (dx, dy) = match c.anchor {
                            Anchor::Offset { x, y } => (x as f64, y as f64),
                            Anchor::Point { .. } => {
                                point_anchored += 1;
                                (0.0, 0.0)
                            }
                        };
                        let Some(base) = names.get(c.glyph.to_u32() as usize) else {
                            continue;
                        };
                        let Ok(base) = Name::new(base) else { continue };
                        let t = c.transform;
                        let transform = AffineTransform {
                            x_scale: t.xx.to_f32() as f64,
                            xy_scale: t.yx.to_f32() as f64,
                            yx_scale: t.xy.to_f32() as f64,
                            y_scale: t.yy.to_f32() as f64,
                            x_offset: dx,
                            y_offset: dy,
                        };
                        glyph.components.push(Component::new(base, transform, None));
                    }
                }
                _ => {}
            }
        } else if let Some(outline) = outlines.get(GlyphId::new(gid)) {
            let mut pen = CubicPen::default();
            if outline
                .draw(DrawSettings::unhinted(Size::unscaled(), LocationRef::default()), &mut pen)
                .is_ok()
            {
                pen.finish();
                glyph.contours = pen.contours;
            }
        }
        layer.insert_glyph(glyph);
    }
    let kerning = crate::import_kerning::gpos_kerning(&font, &names);
    let pairs = kerning.pairs.values().map(BTreeMap::len).sum();
    for (group, members) in kerning.groups {
        let Ok(group) = Name::new(&group) else { continue };
        ufo.groups.insert(group, members.iter().filter_map(|m| Name::new(m).ok()).collect());
    }
    for (first, row) in kerning.pairs {
        let Ok(first) = Name::new(&first) else { continue };
        let row: BTreeMap<Name, f64> = row
            .into_iter()
            .filter_map(|(second, v)| Name::new(&second).ok().map(|n| (n, v)))
            .collect();
        ufo.kerning.insert(first, row);
    }
    ufo.lib.insert(
        "public.glyphOrder".into(),
        plist::Value::Array(names.iter().map(|n| plist::Value::String(n.clone())).collect()),
    );
    ufo.save(target).map_err(|e| ImportError::Write {
        path: target.display().to_string(),
        message: e.to_string(),
    })?;
    Ok(ImportReport {
        ufo: target.display().to_string(),
        glyphs: count as usize,
        kerning: pairs,
        features: font.gsub().is_ok() || font.gpos().is_ok(),
        variable: font.fvar().is_ok(),
        point_anchored,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_imported_font_can_land_in_another_folder_without_clobbering() {
        let dir = std::env::temp_dir().join(format!("zfs-free-ufo-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Vera.ufo")).unwrap();
        let font = std::path::Path::new("/usr/share/fonts/TTF/Vera.ttf");
        assert_eq!(free_ufo_path_in(&dir, font), dir.join("Vera 2.ufo"));
        assert_eq!(free_ufo_path(font), std::path::Path::new("/usr/share/fonts/TTF/Vera.ufo"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reserved_font_names_are_read_from_the_copyright_line() {
        assert_eq!(
            reserved_names("Copyright 2014 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'."),
            ["Source"]
        );
        assert_eq!(reserved_names("Copyright 2012 The Fira Project Authors, with Reserved Font Names \u{201c}Fira\u{201d} and \"Fira Sans\". Next sentence 'x'."), ["Fira", "Fira Sans"]);
        assert_eq!(
            reserved_names("Copyright 2020 Somebody. All rights reserved."),
            Vec::<String>::new()
        );
    }

    #[test]
    fn licences_are_sorted_into_open_and_restricted() {
        let ofl = analyse_licence(
            0,
            Some("Copyright 2014 Adobe, with Reserved Font Name 'Source'."),
            Some("This Font Software is licensed under the SIL Open Font License, Version 1.1."),
            Some("https://openfontlicense.org"),
        );
        assert!(ofl.ofl && ofl.open && !ofl.restricted);
        assert_eq!(ofl.reserved_names, ["Source"]);
        let shop = analyse_licence(
            0x0002,
            Some("(c) 2019 Some Foundry. All rights reserved."),
            Some("End user licence agreement."),
            None,
        );
        assert!(shop.restricted && !shop.open && !shop.ofl);
        let print = analyse_licence(0x0004 | 0x0100, None, None, None);
        assert!(print.preview_print && print.no_subsetting && !print.restricted);
        let apache = analyse_licence(0x0008, None, Some("Licensed under the Apache License, Version 2.0"), None);
        assert!(apache.open && !apache.ofl && apache.editable);
    }

    #[test]
    #[ignore = "needs ZFS_FONTS pointing at a folder of real fonts"]
    fn real_fonts_import() {
        let root = PathBuf::from(std::env::var("ZFS_FONTS").expect("set ZFS_FONTS"));
        let out = std::env::temp_dir().join(format!("zfs-real-{}", std::process::id()));
        std::fs::create_dir_all(&out).unwrap();
        let mut entries: Vec<_> = std::fs::read_dir(&root).unwrap().flatten().map(|e| e.path()).collect();
        entries.sort();
        for path in entries
            .into_iter()
            .filter(|p| p.extension().is_some_and(|e| e == "ttf" || e == "otf"))
        {
            let summary = inspect_font(&path, 0).unwrap();
            let started = std::time::Instant::now();
            let report = import_font(&path, 0, &out.join(format!("{}.ufo", path.file_stem().unwrap().to_string_lossy()))).unwrap();
            eprintln!(
                "{} | {} {} | {} glyphs {} kern pairs {} ms | ofl {} open {} restricted {} reserved {:?}",
                path.file_name().unwrap().to_string_lossy(),
                summary.family,
                summary.style,
                report.glyphs,
                report.kerning,
                started.elapsed().as_millis(),
                summary.licence.ofl,
                summary.licence.open,
                summary.licence.restricted,
                summary.licence.reserved_names
            );
            norad::Font::load(&report.ufo).unwrap();
        }
        let _ = std::fs::remove_dir_all(&out);
    }

    #[test]
    fn a_new_ufo_never_overwrites_an_existing_one() {
        let dir = std::env::temp_dir().join(format!("zfs-free-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("Font.ufo")).unwrap();
        assert_eq!(free_ufo_path(&dir.join("Font.ttf")), dir.join("Font 2.ufo"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
