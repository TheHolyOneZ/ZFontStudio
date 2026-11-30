use crate::cff::{build, CffGlyph, CffInfo};
use crate::charstring::Rounding;
use crate::{compile_ttf, CompileError};
use kurbo::BezPath;
use norad::Font;
use read_fonts::types::{GlyphId, GlyphId16, NameId, Tag};
use read_fonts::{FontRef, TableProvider};
use skrifa::instance::{LocationRef, Size};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::MetadataProvider;
use std::collections::HashMap;
use std::path::Path;
use write_fonts::FontBuilder;
use zfontstudio_core::booleans::remove_overlap;
use zfontstudio_core::outline::glyph_path;
use zfontstudio_core::project::load_ufo_tolerant;

#[derive(Debug, Clone, Copy, Default)]
pub struct OtfOptions {
    pub remove_overlaps: bool,
    pub keep_fractions: bool,
    pub hint: bool,
}

pub fn compile_otf(ufo_path: &Path, options: OtfOptions) -> Result<Vec<u8>, CompileError> {
    let (ufo, _) = load_ufo_tolerant(ufo_path).map_err(|e| CompileError::Source(e.to_string()))?;
    let ttf = compile_ttf(ufo_path, None)?;
    ttf_to_otf(&ufo, &ttf, options)
}

struct PathPen(BezPath);

impl OutlinePen for PathPen {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to((f64::from(x), f64::from(y)));
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to((f64::from(x), f64::from(y)));
    }
    fn quad_to(&mut self, cx: f32, cy: f32, x: f32, y: f32) {
        self.0.quad_to((f64::from(cx), f64::from(cy)), (f64::from(x), f64::from(y)));
    }
    fn curve_to(&mut self, ax: f32, ay: f32, bx: f32, by: f32, x: f32, y: f32) {
        self.0.curve_to(
            (f64::from(ax), f64::from(ay)),
            (f64::from(bx), f64::from(by)),
            (f64::from(x), f64::from(y)),
        );
    }
    fn close(&mut self) {
        self.0.close_path();
    }
}

fn draw_compiled(font: &FontRef, gid: u32) -> BezPath {
    let mut pen = PathPen(BezPath::new());
    if let Some(glyph) = font.outline_glyphs().get(GlyphId::new(gid)) {
        let _ = glyph.draw(DrawSettings::unhinted(Size::unscaled(), LocationRef::default()), &mut pen);
    }
    pen.0
}

fn table(font: &FontRef, tag: &[u8; 4]) -> Result<Vec<u8>, CompileError> {
    font.table_data(Tag::new(tag))
        .map(|d| d.as_bytes().to_vec())
        .ok_or_else(|| CompileError::ReadBack(format!("the {} table is missing", String::from_utf8_lossy(tag))))
}

fn postscript_name(font: &FontRef) -> Option<String> {
    let name = font.name().ok()?;
    name.name_record()
        .iter()
        .filter(|r| r.name_id() == NameId::POSTSCRIPT_NAME)
        .find_map(|r| r.string(name.string_data()).ok().map(|s| s.chars().collect()))
}

fn cff_info(ufo: &Font, ps_name: String, hint: bool) -> CffInfo {
    let fi = &ufo.font_info;
    let list = |v: &Option<Vec<f64>>| v.clone().unwrap_or_default();
    let version = fi
        .version_major
        .map(|major| format!("{major}.{:03}", fi.version_minor.unwrap_or(0)));
    CffInfo {
        ps_name,
        version,
        copyright: fi.copyright.clone(),
        full_name: fi.postscript_full_name.clone(),
        family_name: fi.family_name.clone(),
        weight: fi.postscript_weight_name.clone(),
        notice: fi.trademark.clone(),
        italic_angle: fi.italic_angle.unwrap_or(0.0),
        underline_position: fi.postscript_underline_position,
        underline_thickness: fi.postscript_underline_thickness,
        is_fixed_pitch: fi.postscript_is_fixed_pitch.unwrap_or(false),
        units_per_em: fi.units_per_em.map(|u| u.as_f64()).unwrap_or(1000.0),
        blue_values: list(&fi.postscript_blue_values),
        other_blues: list(&fi.postscript_other_blues),
        family_blues: list(&fi.postscript_family_blues),
        family_other_blues: list(&fi.postscript_family_other_blues),
        std_hw: fi.postscript_stem_snap_h.as_ref().and_then(|v| v.first().copied()),
        std_vw: fi.postscript_stem_snap_v.as_ref().and_then(|v| v.first().copied()),
        stem_snap_h: list(&fi.postscript_stem_snap_h),
        stem_snap_v: list(&fi.postscript_stem_snap_v),
        blue_scale: fi.postscript_blue_scale,
        blue_shift: fi.postscript_blue_shift,
        blue_fuzz: fi.postscript_blue_fuzz,
        hint,
    }
}

pub fn ttf_to_otf(ufo: &Font, ttf: &[u8], options: OtfOptions) -> Result<Vec<u8>, CompileError> {
    let read = |e: read_fonts::ReadError| CompileError::ReadBack(e.to_string());
    let fr = FontRef::new(ttf).map_err(read)?;
    let count = fr.maxp().map_err(read)?.num_glyphs();
    let post = fr.post().map_err(read)?;
    let hmtx = fr.hmtx().map_err(read)?;

    let mut source_names: HashMap<String, String> = HashMap::new();
    if let Some(map) = ufo.lib.get("public.postscriptNames").and_then(|v| v.as_dictionary()) {
        for (k, v) in map {
            if let Some(s) = v.as_string() {
                source_names.insert(s.to_string(), k.to_string());
            }
        }
    }

    let mut glyphs = Vec::with_capacity(count as usize);
    for gid in 0..count {
        let name = post.glyph_name(GlyphId16::new(gid)).unwrap_or(".notdef").to_string();
        let source = source_names.get(&name).cloned().unwrap_or_else(|| name.clone());
        let width = f64::from(hmtx.advance(GlyphId::new(u32::from(gid))).unwrap_or(0));
        let unicode = ufo.get_glyph(source.as_str()).and_then(|g| g.codepoints.iter().next());
        let path = match ufo.get_glyph(source.as_str()) {
            Some(g) => {
                let path = glyph_path(ufo, g).map_err(|e| CompileError::Outline {
                    glyph: source.clone(),
                    source: e,
                })?;
                if options.remove_overlaps && !path.elements().is_empty() {
                    remove_overlap(&path).map_err(|e| CompileError::Overlap {
                        glyph: source.clone(),
                        source: e,
                    })?
                } else {
                    path
                }
            }
            None => draw_compiled(&fr, u32::from(gid)),
        };
        glyphs.push(CffGlyph {
            name,
            width,
            path,
            unicode,
        });
    }

    let ps_name = postscript_name(&fr)
        .or_else(|| ufo.font_info.postscript_font_name.clone())
        .unwrap_or_else(|| "Untitled".into());
    let rounding = if options.keep_fractions {
        Rounding::Fixed
    } else {
        Rounding::Integer
    };
    let cff = build(&cff_info(ufo, ps_name, options.hint), &glyphs, rounding).map_err(CompileError::Cff)?;

    let mut hmtx_new = Vec::new();
    let (mut min_lsb, mut min_rsb, mut max_extent) = (i32::MAX, i32::MAX, i32::MIN);
    let mut head_box = [i32::MAX, i32::MAX, i32::MIN, i32::MIN];
    for (gid, g) in glyphs.iter().enumerate() {
        let lsb = match cff.bounds[gid] {
            Some(b) => {
                let (x0, y0, x1, y1) = (b.x0.floor() as i32, b.y0.floor() as i32, b.x1.ceil() as i32, b.y1.ceil() as i32);
                head_box = [head_box[0].min(x0), head_box[1].min(y0), head_box[2].max(x1), head_box[3].max(y1)];
                min_lsb = min_lsb.min(x0);
                min_rsb = min_rsb.min(g.width as i32 - x1);
                max_extent = max_extent.max(x1);
                x0
            }
            None => 0,
        };
        hmtx_new.extend_from_slice(&(g.width as u16).to_be_bytes());
        hmtx_new.extend_from_slice(&(lsb as i16).to_be_bytes());
    }
    if head_box[0] == i32::MAX {
        head_box = [0; 4];
        (min_lsb, min_rsb, max_extent) = (0, 0, 0);
    }

    let mut head = table(&fr, b"head")?;
    for (i, v) in head_box.iter().enumerate() {
        head[36 + i * 2..38 + i * 2].copy_from_slice(&(*v as i16).to_be_bytes());
    }
    let mut hhea = table(&fr, b"hhea")?;
    hhea[12..14].copy_from_slice(&(min_lsb as i16).to_be_bytes());
    hhea[14..16].copy_from_slice(&(min_rsb as i16).to_be_bytes());
    hhea[16..18].copy_from_slice(&(max_extent as i16).to_be_bytes());
    hhea[34..36].copy_from_slice(&count.to_be_bytes());
    let mut maxp = 0x0000_5000u32.to_be_bytes().to_vec();
    maxp.extend_from_slice(&count.to_be_bytes());
    let mut post_new = table(&fr, b"post")?[..32].to_vec();
    post_new[0..4].copy_from_slice(&0x0003_0000u32.to_be_bytes());

    let replaced = [b"glyf", b"loca", b"head", b"hhea", b"hmtx", b"maxp", b"post"];
    let mut builder = FontBuilder::new();
    builder.add_raw(Tag::new(b"CFF "), cff.data);
    builder.add_raw(Tag::new(b"head"), head);
    builder.add_raw(Tag::new(b"hhea"), hhea);
    builder.add_raw(Tag::new(b"hmtx"), hmtx_new);
    builder.add_raw(Tag::new(b"maxp"), maxp);
    builder.add_raw(Tag::new(b"post"), post_new);
    for rec in fr.table_directory().table_records() {
        let tag = rec.tag();
        if replaced.iter().any(|t| tag == Tag::new(t)) {
            continue;
        }
        if let Some(data) = fr.table_data(tag) {
            builder.add_raw(tag, data.as_bytes().to_vec());
        }
    }
    Ok(builder.build())
}
