use crate::plist_xml::{write_dict, PlistShapeError};
use crate::project::{GlyphSnapshot, PointKind};
use crate::xml::{escape_attr, escape_text, XmlStyle};
use std::collections::HashSet;

const IDENTITY: [f64; 6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
const TRANSFORM_ATTRS: [&str; 6] = ["xScale", "xyScale", "yxScale", "yScale", "xOffset", "yOffset"];

fn merge_order<'a>(seen: &[&'a str], defaults: &[&'a str]) -> Vec<&'a str> {
    let mut order: Vec<&str> = seen.iter().copied().filter(|s| defaults.contains(s)).collect();
    for (i, d) in defaults.iter().enumerate() {
        if order.contains(d) {
            continue;
        }
        let at = defaults[..i]
            .iter()
            .rev()
            .find_map(|prev| order.iter().position(|o| o == prev))
            .map_or(0, |p| p + 1);
        order.insert(at, d);
    }
    order
}

fn attrs(style: &XmlStyle, element: &str, pairs: &[(&str, Option<String>)]) -> String {
    let defaults: Vec<&str> = pairs.iter().map(|(k, _)| *k).collect();
    let seen: Vec<&str> = style
        .attr_order
        .get(element)
        .map(|v| v.iter().map(String::as_str).collect())
        .unwrap_or_default();
    let order = merge_order(&seen, &defaults);
    order
        .iter()
        .filter_map(|k| {
            pairs
                .iter()
                .find(|(p, _)| p == k)
                .and_then(|(_, v)| v.as_ref())
                .map(|v| format!(" {k}=\"{}\"", escape_attr(v)))
        })
        .collect()
}

fn transform_attrs(t: &[f64; 6], style: &XmlStyle, element: &str, index: usize) -> Vec<(&'static str, Option<String>)> {
    TRANSFORM_ATTRS
        .iter()
        .enumerate()
        .map(|(i, k)| (*k, (t[i] != IDENTITY[i]).then(|| style.num_at(element, index, k, t[i]))))
        .collect()
}

fn kind_attr(k: PointKind) -> Option<String> {
    match k {
        PointKind::Move => Some("move".into()),
        PointKind::Line => Some("line".into()),
        PointKind::Offcurve => None,
        PointKind::Curve => Some("curve".into()),
        PointKind::Qcurve => Some("qcurve".into()),
    }
}

const DEFAULT_ORDER: [&str; 8] = ["advance", "unicode", "note", "image", "guideline", "anchor", "outline", "lib"];

fn element_order(style: &XmlStyle) -> Vec<&str> {
    let seen: Vec<&str> = style.order.iter().map(String::as_str).collect();
    merge_order(&seen, &DEFAULT_ORDER)
}

pub fn write_glif(g: &GlyphSnapshot, style: &XmlStyle) -> Result<String, PlistShapeError> {
    let p1 = style.pad(1);
    let p2 = style.pad(2);
    let p3 = style.pad(3);
    let mut parts: std::collections::HashMap<&str, String> = std::collections::HashMap::new();
    let mut body = String::new();

    if g.width != 0.0 || g.height != 0.0 {
        let pairs = [
            ("height", (g.height != 0.0).then(|| style.num_at("advance", 0, "height", g.height))),
            ("width", (g.width != 0.0).then(|| style.num_at("advance", 0, "width", g.width))),
        ];
        body.push_str(&format!("{p1}<advance{}/>\n", attrs(style, "advance", &pairs)));
    }
    parts.insert("advance", std::mem::take(&mut body));
    for u in &g.unicodes {
        body.push_str(&format!("{p1}<unicode hex=\"{u:04X}\"/>\n"));
    }
    parts.insert("unicode", std::mem::take(&mut body));
    if let Some(note) = &g.note {
        match &style.note {
            Some((raw, old)) if old == note => body.push_str(raw),
            _ => body.push_str(&format!("{p1}<note>\n{}\n</note>\n", escape_text(note))),
        }
    }
    parts.insert("note", std::mem::take(&mut body));
    if let Some(image) = &g.image {
        let mut pairs = vec![("fileName", Some(image.file_name.clone()))];
        pairs.extend(transform_attrs(&image.transform, style, "image", 0));
        pairs.push(("color", image.color.clone()));
        body.push_str(&format!("{p1}<image{}/>\n", attrs(style, "image", &pairs)));
    }
    parts.insert("image", std::mem::take(&mut body));
    for (i, gl) in g.guidelines.iter().enumerate() {
        let pairs = [
            ("x", gl.x.map(|v| style.num_at("guideline", i, "x", v))),
            ("y", gl.y.map(|v| style.num_at("guideline", i, "y", v))),
            ("angle", gl.angle.map(|v| style.num_at("guideline", i, "angle", v))),
            ("name", gl.name.clone()),
            ("color", gl.color.clone()),
            ("identifier", gl.identifier.clone()),
        ];
        body.push_str(&format!("{p1}<guideline{}/>\n", attrs(style, "guideline", &pairs)));
    }
    parts.insert("guideline", std::mem::take(&mut body));
    for (i, a) in g.anchors.iter().enumerate() {
        let pairs = [
            ("x", Some(style.num_at("anchor", i, "x", a.x))),
            ("y", Some(style.num_at("anchor", i, "y", a.y))),
            ("name", a.name.clone()),
            ("color", a.color.clone()),
            ("identifier", a.identifier.clone()),
        ];
        body.push_str(&format!("{p1}<anchor{}/>\n", attrs(style, "anchor", &pairs)));
    }
    parts.insert("anchor", std::mem::take(&mut body));
    let has_outline = !g.contours.is_empty() || !g.components.is_empty();
    if has_outline || style.empty_outline {
        body.push_str(&format!("{p1}<outline>\n"));
    }
    let mut point_index = 0;
    for c in &g.contours {
        body.push_str(&format!(
            "{p2}<contour{}>\n",
            attrs(style, "contour", &[("identifier", c.identifier.clone())])
        ));
        for p in &c.points {
            let pairs = [
                ("x", Some(style.num_at("point", point_index, "x", p.x))),
                ("y", Some(style.num_at("point", point_index, "y", p.y))),
                ("type", kind_attr(p.kind)),
                ("smooth", p.smooth.then(|| "yes".to_string())),
                ("name", p.name.clone()),
                ("identifier", p.identifier.clone()),
            ];
            body.push_str(&format!("{p3}<point{}/>\n", attrs(style, "point", &pairs)));
            point_index += 1;
        }
        body.push_str(&format!("{p2}</contour>\n"));
    }
    for (i, c) in g.components.iter().enumerate() {
        let mut pairs = vec![("base", Some(c.base.clone()))];
        pairs.extend(transform_attrs(&c.transform, style, "component", i));
        pairs.push(("identifier", c.identifier.clone()));
        body.push_str(&format!("{p2}<component{}/>\n", attrs(style, "component", &pairs)));
    }
    if has_outline || style.empty_outline {
        body.push_str(&format!("{p1}</outline>\n"));
    }
    parts.insert("outline", std::mem::take(&mut body));
    if !g.lib.is_empty() {
        body.push_str(&format!("{p1}<lib>\n"));
        match &style.lib {
            Some((raw, parsed)) if parsed == &g.lib => body.push_str(raw),
            _ => write_dict(&mut body, &g.lib, 2, &style.indent)?,
        }
        body.push_str(&format!("{p1}</lib>\n"));
    }
    parts.insert("lib", std::mem::take(&mut body));
    for name in element_order(style) {
        if let Some(part) = parts.remove(name) {
            body.push_str(&part);
        }
    }
    let decl = style.decl.as_ref().map(|d| format!("{d}\n")).unwrap_or_default();
    Ok(format!(
        "{decl}<glyph name=\"{}\" format=\"2\">\n{body}</glyph>\n",
        escape_attr(&g.name)
    ))
}

const ILLEGAL: &[char] = &['"', '*', '+', '/', ':', '<', '>', '?', '[', '\\', ']', '(', ')', '|', '\x7f'];
const RESERVED: &[&str] = &[
    "aux", "clock$", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "con", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5",
    "lpt6", "lpt7", "lpt8", "lpt9", "nul", "prn",
];
const MAX_FILE_NAME: usize = 255;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("no file name could be made for the glyph {0}")]
pub struct FileNameError(pub String);

fn clip(chars: &[char], len: isize) -> String {
    let n = if len < 0 {
        (chars.len() as isize + len).max(0) as usize
    } else {
        (len as usize).min(chars.len())
    };
    chars[..n].iter().collect()
}

pub fn user_name_to_file_name(user_name: &str, existing_lower: &HashSet<String>, suffix: &str) -> Result<String, FileNameError> {
    let mut chars: Vec<char> = user_name.chars().collect();
    if chars.first() == Some(&'.') {
        chars[0] = '_';
    }
    let mut filtered = String::new();
    for c in chars {
        if (c as u32) < 0x20 || ILLEGAL.contains(&c) {
            filtered.push('_');
        } else if c.to_lowercase().collect::<String>() != c.to_string() {
            filtered.push(c);
            filtered.push('_');
        } else {
            filtered.push(c);
        }
    }
    let suffix_len = suffix.chars().count();
    let filtered: Vec<char> = filtered.chars().collect();
    let clipped = clip(&filtered, (MAX_FILE_NAME - suffix_len) as isize);
    let name = clipped
        .split('.')
        .map(|part| {
            if RESERVED.contains(&part.to_lowercase().as_str()) {
                format!("_{part}")
            } else {
                part.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(".");
    let full = format!("{name}{suffix}");
    if !existing_lower.contains(&full.to_lowercase()) {
        return Ok(full);
    }
    let chars: Vec<char> = name.chars().collect();
    let total = chars.len() + suffix_len + 15;
    let base = if total > MAX_FILE_NAME {
        clip(&chars, MAX_FILE_NAME as isize - total as isize)
    } else {
        name.clone()
    };
    for counter in 1u64..999_999_999_999_999 {
        let candidate = format!("{base}{counter:015}{suffix}");
        if !existing_lower.contains(&candidate.to_lowercase()) {
            return Ok(candidate);
        }
    }
    Err(FileNameError(user_name.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{AnchorSnapshot, ComponentSnapshot, ContourSnapshot, GuidelineSnapshot, ImageSnapshot, PointSnapshot};
    use serde_json::json;

    fn pt(x: f64, y: f64, kind: PointKind) -> PointSnapshot {
        PointSnapshot {
            x,
            y,
            kind,
            smooth: false,
            name: None,
            identifier: None,
        }
    }

    #[test]
    fn the_full_glyph_matches_fonttools_output() {
        let mut corner = pt(100.5, 0., PointKind::Line);
        corner.name = Some("corner".into());
        let mut smooth = pt(100., 200., PointKind::Curve);
        smooth.smooth = true;
        smooth.identifier = Some("p1".into());
        let g = GlyphSnapshot {
            name: "A".into(),
            width: 500.,
            height: 0.,
            unicodes: vec![0x41, 0x391],
            contours: vec![
                ContourSnapshot {
                    points: vec![pt(60., 0., PointKind::Line), corner, pt(200., 50., PointKind::Offcurve), pt(200., 150., PointKind::Offcurve), smooth],
                    identifier: Some("c1".into()),
                },
                ContourSnapshot {
                    points: vec![pt(0., 0., PointKind::Move), pt(10., 10., PointKind::Line)],
                    identifier: None,
                },
                ContourSnapshot {
                    points: vec![pt(0., 0., PointKind::Qcurve), pt(5., 5., PointKind::Offcurve), pt(10., 0., PointKind::Qcurve)],
                    identifier: None,
                },
            ],
            components: vec![
                ComponentSnapshot {
                    base: "B".into(),
                    transform: IDENTITY,
                    identifier: None,
                },
                ComponentSnapshot {
                    base: "C".into(),
                    transform: [0.5, 0., 0., 0.5, 10., -20.5],
                    identifier: Some("k1".into()),
                },
            ],
            anchors: vec![
                AnchorSnapshot {
                    x: 250.,
                    y: 700.,
                    name: Some("top".into()),
                    color: None,
                    identifier: None,
                },
                AnchorSnapshot {
                    x: 250.25,
                    y: -10.,
                    name: Some("bottom".into()),
                    color: Some("1,0,0,1".into()),
                    identifier: Some("a1".into()),
                },
            ],
            guidelines: vec![
                GuidelineSnapshot {
                    x: Some(100.),
                    y: None,
                    angle: None,
                    name: Some("stem".into()),
                    color: None,
                    identifier: None,
                },
                GuidelineSnapshot {
                    x: None,
                    y: Some(500.5),
                    angle: None,
                    name: None,
                    color: None,
                    identifier: None,
                },
                GuidelineSnapshot {
                    x: Some(10.),
                    y: Some(20.),
                    angle: Some(45.),
                    name: None,
                    color: Some("0,0,1,1".into()),
                    identifier: Some("g1".into()),
                },
            ],
            image: Some(ImageSnapshot {
                file_name: "a.png".into(),
                transform: [0.5, 0., 0., 0.5, 10., 20.],
                color: Some("1,0,0,0.5".into()),
            }),
            note: Some("first line\nsecond line".into()),
            lib: json!({
                "com.example.data": {"t": "data", "v": "AAE="},
                "com.example.dict": {"t": "dict", "v": {"b": {"t": "string", "v": "x"}, "a": {"t": "dict", "v": {"nested": {"t": "real", "v": 1.0}}}}},
                "com.example.int": {"t": "integer", "v": 5},
                "com.example.list": {"t": "array", "v": [{"t": "string", "v": "a"}, {"t": "integer", "v": 2}, {"t": "bool", "v": true}]},
                "com.example.real": {"t": "real", "v": 1.5},
                "public.markColor": {"t": "string", "v": "1,0,0,1"}
            })
            .as_object()
            .unwrap()
            .clone(),
        };
        let expected = include_str!("../tests/reference/full.glif");
        assert_eq!(write_glif(&g, &XmlStyle::default()).unwrap(), expected);
    }

    #[test]
    fn the_old_element_order_and_missing_outline_are_kept() {
        let old = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<glyph name=\"space\" format=\"2\">\n\t<unicode hex=\"0020\"/>\n\t<advance width=\"233\"/>\n</glyph>\n";
        let g = GlyphSnapshot {
            name: "space".into(),
            width: 233.,
            height: 0.,
            unicodes: vec![0x20],
            contours: vec![],
            components: vec![],
            anchors: vec![],
            guidelines: vec![],
            image: None,
            note: None,
            lib: Default::default(),
        };
        assert_eq!(write_glif(&g, &XmlStyle::sniff(old)).unwrap(), old);
        let fresh = write_glif(&g, &XmlStyle::default()).unwrap();
        assert!(fresh.contains("  <advance width=\"233\"/>\n  <unicode hex=\"0020\"/>\n  <outline>\n  </outline>\n"));
    }

    #[test]
    fn file_names_follow_ufolib() {
        let none = HashSet::new();
        let cases = [
            ("a", "a"),
            ("A", "A_"),
            ("AE", "A_E_"),
            ("Ae", "A_e"),
            ("aE", "aE_"),
            ("a.alt", "a.alt"),
            ("A.Alt", "A_.A_lt"),
            ("T_H", "T__H_"),
            (".notdef", "_notdef"),
            ("con", "_con"),
            ("con.alt", "_con.alt"),
            ("a/b", "a_b"),
            ("Ä", "Ä_"),
        ];
        for (name, expected) in cases {
            assert_eq!(
                user_name_to_file_name(name, &none, ".glif").unwrap(),
                format!("{expected}.glif"),
                "{name}"
            );
        }
        let taken: HashSet<String> = ["a_.glif".to_string()].into();
        assert_eq!(user_name_to_file_name("A", &taken, ".glif").unwrap(), "A_000000000000001.glif");
        let long = "x".repeat(300);
        assert_eq!(user_name_to_file_name(&long, &none, ".glif").unwrap().chars().count(), 255);
    }
}
