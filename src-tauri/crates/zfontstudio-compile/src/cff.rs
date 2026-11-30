use crate::charstring::{hinted_tokens, number_len, rounded, tokens, Rounding};
use crate::hint::{global_hints, glyph_hints, GlobalHints, Reference};
use crate::std_strings::STANDARD_STRINGS;
use crate::subr::subroutinize;
use kurbo::{BezPath, Rect, Shape};
use std::collections::HashMap;
use unicode_normalization::UnicodeNormalization;

pub struct CffGlyph {
    pub name: String,
    pub width: f64,
    pub path: BezPath,
    pub unicode: Option<char>,
}

#[derive(Default)]
pub struct CffInfo {
    pub ps_name: String,
    pub version: Option<String>,
    pub copyright: Option<String>,
    pub full_name: Option<String>,
    pub family_name: Option<String>,
    pub weight: Option<String>,
    pub notice: Option<String>,
    pub italic_angle: f64,
    pub underline_position: Option<f64>,
    pub underline_thickness: Option<f64>,
    pub is_fixed_pitch: bool,
    pub units_per_em: f64,
    pub blue_values: Vec<f64>,
    pub other_blues: Vec<f64>,
    pub family_blues: Vec<f64>,
    pub family_other_blues: Vec<f64>,
    pub std_hw: Option<f64>,
    pub std_vw: Option<f64>,
    pub stem_snap_h: Vec<f64>,
    pub stem_snap_v: Vec<f64>,
    pub blue_scale: Option<f64>,
    pub blue_shift: Option<f64>,
    pub blue_fuzz: Option<f64>,
    pub hint: bool,
}

struct Strings {
    standard: HashMap<&'static str, u16>,
    custom: Vec<String>,
    index: HashMap<String, u16>,
}

impl Strings {
    fn new() -> Self {
        let standard = STANDARD_STRINGS.iter().enumerate().map(|(i, s)| (*s, i as u16)).collect();
        Strings {
            standard,
            custom: Vec::new(),
            index: HashMap::new(),
        }
    }
    fn sid(&mut self, s: &str) -> u16 {
        if let Some(&v) = self.standard.get(s) {
            return v;
        }
        if let Some(&v) = self.index.get(s) {
            return v;
        }
        let v = (STANDARD_STRINGS.len() + self.custom.len()) as u16;
        self.custom.push(s.to_string());
        self.index.insert(s.to_string(), v);
        v
    }
}

fn op(out: &mut Vec<u8>, code: u16) {
    if code >= 1200 {
        out.push(12);
        out.push((code - 1200) as u8);
    } else {
        out.push(code as u8);
    }
}

fn dict_int(out: &mut Vec<u8>, v: i32) {
    match v {
        -107..=107 => out.push((v + 139) as u8),
        108..=1131 => {
            let w = v - 108;
            out.push(((w >> 8) + 247) as u8);
            out.push((w & 0xff) as u8);
        }
        -1131..=-108 => {
            let w = -v - 108;
            out.push(((w >> 8) + 251) as u8);
            out.push((w & 0xff) as u8);
        }
        -32768..=32767 => {
            out.push(28);
            out.extend_from_slice(&(v as i16).to_be_bytes());
        }
        _ => dict_int5(out, v),
    }
}

fn dict_int5(out: &mut Vec<u8>, v: i32) {
    out.push(29);
    out.extend_from_slice(&v.to_be_bytes());
}

fn dict_real(out: &mut Vec<u8>, v: f64) {
    let s = format!("{}", v);
    let mut nibbles: Vec<u8> = Vec::new();
    for c in s.chars() {
        nibbles.push(match c {
            '0'..='9' => c as u8 - b'0',
            '.' => 0xa,
            '-' => 0xe,
            _ => 0xf,
        });
    }
    nibbles.push(0xf);
    if nibbles.len() % 2 == 1 {
        nibbles.push(0xf);
    }
    out.push(30);
    for pair in nibbles.chunks(2) {
        out.push((pair[0] << 4) | pair[1]);
    }
}

fn dict_num(out: &mut Vec<u8>, v: f64) {
    if v.fract() == 0.0 && v.abs() < 2.0e9 {
        dict_int(out, v as i32);
    } else {
        dict_real(out, v);
    }
}

fn dict_delta(out: &mut Vec<u8>, values: &[f64], code: u16) {
    if values.is_empty() {
        return;
    }
    let mut prev = 0.0;
    for v in values {
        dict_num(out, v - prev);
        prev = *v;
    }
    op(out, code);
}

fn index(items: &[Vec<u8>]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&(items.len() as u16).to_be_bytes());
    if items.is_empty() {
        return out;
    }
    let total: usize = items.iter().map(|i| i.len()).sum::<usize>() + 1;
    let off_size: u8 = match total {
        0..=0xff => 1,
        0x100..=0xffff => 2,
        0x1_0000..=0xff_ffff => 3,
        _ => 4,
    };
    out.push(off_size);
    let mut offset = 1usize;
    let push_off = |out: &mut Vec<u8>, o: usize| {
        let b = (o as u32).to_be_bytes();
        out.extend_from_slice(&b[4 - off_size as usize..]);
    };
    push_off(&mut out, offset);
    for item in items {
        offset += item.len();
        push_off(&mut out, offset);
    }
    for item in items {
        out.extend_from_slice(item);
    }
    out
}

pub struct CffOutput {
    pub data: Vec<u8>,
    pub bounds: Vec<Option<Rect>>,
}

struct Offsets {
    charset: i32,
    charstrings: i32,
    private_size: i32,
    private: i32,
}

fn top_dict(info: &CffInfo, sids: &[(u16, u16)], bbox: Rect, at: &Offsets) -> Vec<u8> {
    let mut d = Vec::new();
    for &(sid, code) in sids {
        dict_int(&mut d, sid as i32);
        op(&mut d, code);
    }
    if info.is_fixed_pitch {
        dict_int(&mut d, 1);
        op(&mut d, 1201);
    }
    if info.italic_angle != 0.0 {
        dict_num(&mut d, info.italic_angle);
        op(&mut d, 1202);
    }
    if let Some(v) = info.underline_position {
        dict_num(&mut d, v);
        op(&mut d, 1203);
    }
    if let Some(v) = info.underline_thickness {
        dict_num(&mut d, v);
        op(&mut d, 1204);
    }
    if info.units_per_em != 1000.0 && info.units_per_em > 0.0 {
        let s = 1.0 / info.units_per_em;
        for v in [s, 0.0, 0.0, s, 0.0, 0.0] {
            dict_num(&mut d, v);
        }
        op(&mut d, 1207);
    }
    for v in [bbox.x0, bbox.y0, bbox.x1, bbox.y1] {
        dict_num(&mut d, v);
    }
    op(&mut d, 5);
    dict_int5(&mut d, at.charset);
    op(&mut d, 15);
    dict_int5(&mut d, at.charstrings);
    op(&mut d, 17);
    dict_int5(&mut d, at.private_size);
    dict_int5(&mut d, at.private);
    op(&mut d, 18);
    d
}

pub fn ascii(s: &str) -> String {
    s.nfkd().filter(|c| (' '..='~').contains(c)).collect()
}

pub fn postscript_name(s: &str) -> String {
    let name: String = ascii(s).chars().filter(|c| *c != ' ' && !"[](){}<>/%".contains(*c)).collect();
    if name.is_empty() {
        "Untitled".into()
    } else {
        name.chars().take(63).collect()
    }
}

pub fn widths(advances: &[f64]) -> (f64, f64) {
    let mut counts: HashMap<i64, u64> = HashMap::new();
    for w in advances {
        *counts.entry(w.round() as i64).or_default() += 1;
    }
    let mut hist: Vec<(i64, u64)> = counts.into_iter().collect();
    hist.sort_unstable();
    let (Some(&(lo, _)), Some(&(hi, _))) = (hist.first(), hist.last()) else {
        return (0.0, 0.0);
    };
    let mut best = (u64::MAX, 0i64, 0i64);
    for nominal in (lo - 1131)..=(hi + 1131) {
        let mut total = 0u64;
        let mut saved = (0u64, lo);
        for &(w, n) in &hist {
            let c = number_len(w - nominal) as u64 * n;
            total += c;
            if c > saved.0 {
                saved = (c, w);
            }
        }
        let cost = total - saved.0;
        if cost < best.0 || (cost == best.0 && nominal.abs() < best.1.abs()) {
            best = (cost, nominal, saved.1);
        }
    }
    (best.2 as f64, best.1 as f64)
}

pub fn build(info: &CffInfo, glyphs: &[CffGlyph], rounding: Rounding) -> Result<CffOutput, String> {
    if glyphs.first().map(|g| g.name.as_str()) != Some(".notdef") {
        return Err("glyph 0 must be .notdef".into());
    }
    let mut strings = Strings::new();
    let mut charset = vec![0u8];
    for g in &glyphs[1..] {
        charset.extend_from_slice(&strings.sid(&g.name).to_be_bytes());
    }
    let mut sids = Vec::new();
    for (value, code) in [
        (&info.version, 0),
        (&info.notice, 1),
        (&info.copyright, 1200),
        (&info.full_name, 2),
        (&info.family_name, 3),
        (&info.weight, 4),
    ] {
        if let Some(text) = value.as_deref().map(ascii).filter(|t| !t.trim().is_empty()) {
            sids.push((strings.sid(&text), code));
        }
    }

    let advances: Vec<f64> = glyphs.iter().map(|g| g.width.round()).collect();
    let (default_width, nominal_width) = widths(&advances);

    let paths: Vec<BezPath> = glyphs.iter().map(|g| rounded(&g.path, rounding)).collect();
    let global = info.hint.then(|| hint_globals(info, glyphs, &paths));
    let mut programs = Vec::with_capacity(glyphs.len());
    let mut bounds = Vec::with_capacity(glyphs.len());
    let mut bbox: Option<Rect> = None;
    for (path, &width) in paths.iter().zip(&advances) {
        let width_arg = (width != default_width).then_some(width - nominal_width);
        match &global {
            Some(g) => {
                let hints = glyph_hints(path, g, info.units_per_em);
                programs.push(hinted_tokens(path, width_arg, &hints.h, &hints.v));
            }
            None => programs.push(tokens(path, width_arg)),
        }
        let b = (!path.elements().is_empty()).then(|| path.bounding_box());
        if let Some(b) = b {
            bbox = Some(bbox.map(|x| x.union(b)).unwrap_or(b));
        }
        bounds.push(b);
    }
    let bbox = bbox.unwrap_or(Rect::ZERO);
    let bbox = Rect::new(bbox.x0.floor(), bbox.y0.floor(), bbox.x1.ceil(), bbox.y1.ceil());
    let subrs = subroutinize(&programs);

    let effective = global.clone().unwrap_or_else(|| GlobalHints {
        blue_values: info.blue_values.clone(),
        other_blues: info.other_blues.clone(),
        std_hw: info.std_hw,
        std_vw: info.std_vw,
        stem_snap_h: info.stem_snap_h.clone(),
        stem_snap_v: info.stem_snap_v.clone(),
        blue_scale: info.blue_scale,
    });
    let mut private = Vec::new();
    dict_delta(&mut private, &effective.blue_values, 6);
    dict_delta(&mut private, &effective.other_blues, 7);
    dict_delta(&mut private, &info.family_blues, 8);
    dict_delta(&mut private, &info.family_other_blues, 9);
    if let Some(v) = effective.std_hw {
        dict_num(&mut private, v);
        op(&mut private, 10);
    }
    if let Some(v) = effective.std_vw {
        dict_num(&mut private, v);
        op(&mut private, 11);
    }
    dict_delta(&mut private, &effective.stem_snap_h, 1212);
    dict_delta(&mut private, &effective.stem_snap_v, 1213);
    if let Some(v) = effective.blue_scale {
        dict_real(&mut private, v);
        op(&mut private, 1209);
    }
    if let Some(v) = info.blue_shift {
        dict_num(&mut private, v);
        op(&mut private, 1210);
    }
    if let Some(v) = info.blue_fuzz {
        dict_num(&mut private, v);
        op(&mut private, 1211);
    }
    if default_width != 0.0 {
        dict_num(&mut private, default_width);
        op(&mut private, 20);
    }
    if nominal_width != 0.0 {
        dict_num(&mut private, nominal_width);
        op(&mut private, 21);
    }
    if !subrs.local.is_empty() {
        let at = private.len() as i32 + 6;
        dict_int5(&mut private, at);
        op(&mut private, 19);
        private.extend(index(&subrs.local));
    }
    let private_size = private.len() - if subrs.local.is_empty() { 0 } else { index(&subrs.local).len() };

    let header = vec![1u8, 0, 4, 4];
    let name_index = index(&[postscript_name(&info.ps_name).into_bytes()]);
    let string_index = index(&strings.custom.iter().map(|s| s.as_bytes().to_vec()).collect::<Vec<_>>());
    let gsubrs = index(&subrs.global);
    let cs_index = index(&subrs.charstrings);
    let zero = Offsets {
        charset: 0,
        charstrings: 0,
        private_size: 0,
        private: 0,
    };
    let top_index_len = index(&[top_dict(info, &sids, bbox, &zero)]).len();
    let charset_off = header.len() + name_index.len() + top_index_len + string_index.len() + gsubrs.len();
    let cs_off = charset_off + charset.len();
    let private_off = cs_off + cs_index.len();
    let top = top_dict(
        info,
        &sids,
        bbox,
        &Offsets {
            charset: charset_off as i32,
            charstrings: cs_off as i32,
            private_size: private_size as i32,
            private: private_off as i32,
        },
    );
    let top_index = index(&[top]);
    if top_index.len() != top_index_len {
        return Err("top dict size changed".into());
    }
    let mut data = header;
    data.extend(name_index);
    data.extend(top_index);
    data.extend(string_index);
    data.extend(gsubrs);
    data.extend(charset);
    data.extend(cs_index);
    data.extend(private);
    Ok(CffOutput { data, bounds })
}

fn hint_globals(info: &CffInfo, glyphs: &[CffGlyph], paths: &[BezPath]) -> GlobalHints {
    let refs: Vec<Reference> = glyphs
        .iter()
        .zip(paths)
        .filter_map(|(g, p)| g.unicode.map(|ch| Reference { ch, path: p }))
        .collect();
    let mut computed = global_hints(&refs, info.units_per_em);
    if !info.blue_values.is_empty() {
        computed.blue_values = info.blue_values.clone();
        computed.other_blues = info.other_blues.clone();
        computed.blue_scale = info.blue_scale.or(computed.blue_scale);
    }
    if !info.stem_snap_h.is_empty() || info.std_hw.is_some() {
        computed.std_hw = info.std_hw.or_else(|| info.stem_snap_h.first().copied());
        computed.stem_snap_h = info.stem_snap_h.clone();
    }
    if !info.stem_snap_v.is_empty() || info.std_vw.is_some() {
        computed.std_vw = info.std_vw.or_else(|| info.stem_snap_v.first().copied());
        computed.stem_snap_v = info.stem_snap_v.clone();
    }
    computed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strings_are_kept_to_printable_ascii() {
        assert_eq!(ascii("Copyright © 2026 Zoë"), "Copyright  2026 Zoe");
        assert_eq!(postscript_name("My Font (Bold)/x"), "MyFontBoldx");
        assert_eq!(postscript_name("ÄÖÜ"), "AOU");
        assert_eq!(postscript_name("©"), "Untitled");
    }

    #[test]
    fn widths_pick_the_cheapest_default_and_nominal() {
        let (default, nominal) = widths(&[500.0, 500.0, 500.0, 600.0, 620.0]);
        assert_eq!(default, 500.0);
        assert!(number_len(600 - nominal as i64) == 1 && number_len(620 - nominal as i64) == 1);
        assert_eq!(widths(&[]), (0.0, 0.0));
    }
}
