use crate::plist_json::dict_to_json;
use serde_json::{Map, Value as Json};
use std::collections::HashMap;

pub const DEFAULT_DECL: &str = "<?xml version='1.0' encoding='UTF-8'?>";

const NUMERIC_ATTRS: &[&str] = &[
    "x", "y", "width", "height", "angle", "xScale", "xyScale", "yxScale", "yScale", "xOffset", "yOffset",
];

type Position = (String, usize, String);

#[derive(Debug, Clone, PartialEq)]
pub struct XmlStyle {
    pub decl: Option<String>,
    pub indent: String,
    pub numbers: HashMap<String, Option<String>>,
    pub positions: HashMap<Position, String>,
    pub lib: Option<(String, Map<String, Json>)>,
    pub order: Vec<String>,
    pub empty_outline: bool,
    pub attr_order: HashMap<String, Vec<String>>,
    pub note: Option<(String, String)>,
}

impl Default for XmlStyle {
    fn default() -> Self {
        XmlStyle {
            decl: Some(DEFAULT_DECL.into()),
            indent: "  ".into(),
            numbers: HashMap::new(),
            positions: HashMap::new(),
            lib: None,
            order: Vec::new(),
            empty_outline: true,
            attr_order: HashMap::new(),
            note: None,
        }
    }
}

fn elements(text: &str) -> Vec<(&str, Vec<(&str, &str)>)> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(off) = text[i..].find('<') {
        let start = i + off + 1;
        i = start;
        if start >= bytes.len() || !bytes[start].is_ascii_alphabetic() {
            continue;
        }
        let name_end = text[start..]
            .find(|c: char| !c.is_ascii_alphanumeric())
            .map_or(text.len(), |n| start + n);
        let name = &text[start..name_end];
        let mut attrs = Vec::new();
        let mut j = name_end;
        loop {
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j >= bytes.len() || bytes[j] == b'>' || bytes[j] == b'/' {
                break;
            }
            let Some(eq) = text[j..].find('=') else { break };
            let attr = text[j..j + eq].trim();
            let q = j + eq + 1;
            let Some(&quote) = bytes.get(q) else { break };
            if quote != b'"' && quote != b'\'' {
                break;
            }
            let Some(close) = text[q + 1..].find(quote as char) else { break };
            attrs.push((attr, &text[q + 1..q + 1 + close]));
            j = q + 1 + close + 1;
        }
        out.push((name, attrs));
        i = j.max(start);
    }
    out
}

pub fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let Some(end) = rest.find(';') else { break };
        let entity = &rest[1..end];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => entity
                .strip_prefix("#x")
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| entity.strip_prefix('#').and_then(|d| d.parse().ok()))
                .and_then(char::from_u32),
        };
        match decoded {
            Some(c) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn note_block(text: &str) -> Option<(String, String)> {
    let open = text.find("<note>")?;
    let line_start = text[..open].rfind('\n').map_or(0, |n| n + 1);
    let close = text.find("</note>")?;
    let line_end = close + text[close..].find('\n').map_or(text.len() - close, |n| n + 1);
    let inner = &text[open + "<note>".len()..close];
    let note = unescape(inner).trim_matches([' ', '\t', '\r', '\n']).to_string();
    Some((text[line_start..line_end].to_string(), note))
}

fn lib_block(text: &str) -> Option<(String, Map<String, Json>)> {
    let open = text.find("<lib>")?;
    let body_start = open + text[open..].find('\n')? + 1;
    let close = text.rfind("</lib>")?;
    let body_end = text[..close].rfind('\n')? + 1;
    if body_end < body_start {
        return None;
    }
    let raw = &text[body_start..body_end];
    let doc = format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\">\n{raw}</plist>\n");
    let dict = plist::Value::from_reader_xml(doc.as_bytes()).ok()?.into_dictionary()?;
    Some((raw.to_string(), dict_to_json(&dict)))
}

fn numeric_attributes(text: &str) -> impl Iterator<Item = &str> {
    text.split("=\"").zip(text.split("=\"").skip(1)).filter_map(|(before, after)| {
        let name = before.rsplit(|c: char| c.is_whitespace()).next()?;
        let value = after.split('"').next()?;
        NUMERIC_ATTRS.contains(&name).then_some(value)
    })
}

impl XmlStyle {
    pub fn sniff(text: &str) -> XmlStyle {
        let mut style = XmlStyle::default();
        let mut lines = text.lines();
        if let Some(first) = lines.next() {
            style.decl = first.starts_with("<?xml").then(|| first.trim_end().to_string());
        }
        if let Some(indent) = lines.map(|l| &l[..l.len() - l.trim_start().len()]).find(|w| !w.is_empty()) {
            style.indent = if indent.starts_with('\t') {
                "\t".into()
            } else {
                indent.to_string()
            };
        }
        for lexical in numeric_attributes(text) {
            let Ok(value) = lexical.parse::<f64>() else { continue };
            let canonical = number(value);
            if canonical == lexical {
                continue;
            }
            style
                .numbers
                .entry(canonical)
                .and_modify(|seen| {
                    if seen.as_deref() != Some(lexical) {
                        *seen = None;
                    }
                })
                .or_insert_with(|| Some(lexical.to_string()));
        }
        for lexical in numeric_attributes(text) {
            if let Ok(value) = lexical.parse::<f64>() {
                let canonical = number(value);
                if canonical == lexical {
                    if let Some(seen) = style.numbers.get_mut(&canonical) {
                        *seen = None;
                    }
                }
            }
        }
        let mut counts: HashMap<&str, usize> = HashMap::new();
        for (name, attrs) in elements(text.split("<lib>").next().unwrap_or(text)) {
            let seen = style.attr_order.entry(name.to_string()).or_default();
            if seen.is_empty() {
                seen.extend(attrs.iter().map(|(a, _)| a.to_string()));
            }
            for (i, (attr, _)) in attrs.iter().enumerate() {
                if seen.iter().any(|a| a == attr) {
                    continue;
                }
                let next_known = attrs[i + 1..].iter().find_map(|(next, _)| seen.iter().position(|a| a == next));
                let previous_known = attrs[..i].iter().rev().find_map(|(prev, _)| seen.iter().position(|a| a == prev));
                match (next_known, previous_known) {
                    (Some(at), _) => seen.insert(at, attr.to_string()),
                    (None, Some(at)) if at + 1 == seen.len() => seen.push(attr.to_string()),
                    _ => {}
                }
            }
            let index = counts.entry(name).or_insert(0);
            for (attr, value) in attrs {
                if NUMERIC_ATTRS.contains(&attr) {
                    style
                        .positions
                        .insert((name.to_string(), *index, attr.to_string()), value.to_string());
                }
            }
            *index += 1;
        }
        style.lib = lib_block(text);
        style.note = note_block(text);
        for line in text.lines() {
            let Some(rest) = line.strip_prefix(style.indent.as_str()) else {
                continue;
            };
            if rest.starts_with(char::is_whitespace) || !rest.starts_with('<') || rest.starts_with("</") {
                continue;
            }
            let name: String = rest[1..].chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
            if !name.is_empty() && !style.order.contains(&name) {
                style.order.push(name);
            }
        }
        style.empty_outline = style.order.iter().any(|n| n == "outline") || !text.contains("<glyph");
        style
    }

    pub fn num_at(&self, element: &str, index: usize, attr: &str, v: f64) -> String {
        let key = (element.to_string(), index, attr.to_string());
        match self.positions.get(&key) {
            Some(lexical) if lexical.parse::<f64>().ok() == Some(v) => lexical.clone(),
            _ => self.num(v),
        }
    }

    pub fn pad(&self, depth: usize) -> String {
        self.indent.repeat(depth)
    }

    pub fn num(&self, v: f64) -> String {
        let canonical = number(v);
        match self.numbers.get(&canonical) {
            Some(Some(lexical)) => lexical.clone(),
            _ => canonical,
        }
    }
}

pub fn escape_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(c),
        }
    }
    out
}

pub fn escape_attr(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\n' => out.push_str("&#10;"),
            '\r' => out.push_str("&#13;"),
            '\t' => out.push_str("&#09;"),
            _ => out.push(c),
        }
    }
    out
}

pub fn python_float(v: f64) -> String {
    if v.is_nan() {
        return "nan".into();
    }
    if v.is_infinite() {
        return if v > 0.0 { "inf".into() } else { "-inf".into() };
    }
    if v == 0.0 {
        return if v.is_sign_negative() { "-0.0".into() } else { "0.0".into() };
    }
    let abs = v.abs();
    if (1e-4..1e16).contains(&abs) {
        let s = format!("{v}");
        if s.contains('.') {
            s
        } else {
            format!("{s}.0")
        }
    } else {
        let s = format!("{v:e}");
        let (mantissa, exp) = s.split_once('e').unwrap_or((&s, "0"));
        let exp: i32 = exp.parse().unwrap_or(0);
        let sign = if exp < 0 { '-' } else { '+' };
        format!("{mantissa}e{sign}{:02}", exp.abs())
    }
}

pub fn number(v: f64) -> String {
    if v.fract() == 0.0 && v.abs() < 9.007_199_254_740_992e15 {
        format!("{}", v as i64)
    } else {
        python_float(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floats_print_like_python_repr() {
        let cases = [
            (1.5, "1.5"),
            (1.0, "1.0"),
            (-0.0, "-0.0"),
            (1e-5, "1e-05"),
            (1e17, "1e+17"),
            (123456789.123, "123456789.123"),
            (597.7076399036216, "597.7076399036216"),
            (0.0001, "0.0001"),
            (1.2345e-7, "1.2345e-07"),
        ];
        for (v, expected) in cases {
            assert_eq!(python_float(v), expected, "{v}");
        }
    }

    #[test]
    fn coordinates_drop_the_fraction_only_when_there_is_none() {
        assert_eq!(number(401.0), "401");
        assert_eq!(number(-12.0), "-12");
        assert_eq!(number(100.5), "100.5");
        assert_eq!(number(1e-7), "1e-07");
    }

    #[test]
    fn styles_are_read_from_existing_files() {
        let tabs = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<glyph name=\"a\" format=\"2\">\n\t<advance width=\"1\"/>\n</glyph>\n";
        let style = XmlStyle::sniff(tabs);
        assert_eq!(style.decl.as_deref(), Some("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
        assert_eq!(style.indent, "\t");
        assert_eq!(XmlStyle::sniff("<glyph name=\"a\"/>").decl, None);
    }

    #[test]
    fn number_spellings_from_the_old_file_are_reused() {
        let text = "<glyph>\n  <advance width=\"500.0\"/>\n  <unicode hex=\"0041\"/>\n  <point x=\"364.0\" y=\"93\"/>\n  <point x=\"93.0\" y=\"41\"/>\n</glyph>\n";
        let style = XmlStyle::sniff(text);
        assert_eq!(style.num(364.0), "364.0");
        assert_eq!(style.num(500.0), "500.0");
        assert_eq!(style.num(93.0), "93");
        assert_eq!(style.num(41.0), "41");
        assert_eq!(style.num(12.0), "12");
    }

    #[test]
    fn spellings_are_kept_per_position_when_a_file_mixes_them() {
        let text = "<glyph>\n  <outline>\n    <contour>\n      <point x=\"364\" y=\"0\"/>\n      <point x=\"364.0\" y=\"93.0\"/>\n    </contour>\n  </outline>\n</glyph>\n";
        let style = XmlStyle::sniff(text);
        assert_eq!(style.num_at("point", 0, "x", 364.0), "364");
        assert_eq!(style.num_at("point", 1, "x", 364.0), "364.0");
        assert_eq!(style.num_at("point", 1, "y", 93.0), "93.0");
        assert_eq!(style.num_at("point", 1, "y", 94.0), "94");
    }

    #[test]
    fn an_unchanged_lib_block_is_recognised() {
        let text = "<glyph>\n  <lib>\n    <dict>\n\t<key>a</key>\n\t<integer>1</integer>\n</dict>\n  </lib>\n</glyph>\n";
        let (raw, parsed) = XmlStyle::sniff(text).lib.unwrap();
        assert_eq!(raw, "    <dict>\n\t<key>a</key>\n\t<integer>1</integer>\n</dict>\n");
        assert_eq!(parsed["a"], serde_json::json!({"t": "integer", "v": 1}));
    }

    #[test]
    fn markup_characters_are_escaped() {
        assert_eq!(escape_text("a<b & c>"), "a&lt;b &amp; c&gt;");
        assert_eq!(escape_attr("say \"hi\"\n"), "say &quot;hi&quot;&#10;");
    }
}
