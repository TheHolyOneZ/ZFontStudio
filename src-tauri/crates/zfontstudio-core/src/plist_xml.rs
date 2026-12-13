use crate::xml::{escape_text, python_float, DEFAULT_DECL};
use serde_json::{Map, Value as Json};

pub const DEFAULT_DOCTYPE: &str =
    r#"<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">"#;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("a plist value is malformed: {0}")]
pub struct PlistShapeError(pub String);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlistStyle {
    pub decl: String,
    pub doctype: String,
    pub indent: String,
    pub nested: bool,
}

impl Default for PlistStyle {
    fn default() -> Self {
        PlistStyle {
            decl: DEFAULT_DECL.into(),
            doctype: DEFAULT_DOCTYPE.into(),
            indent: "  ".into(),
            nested: true,
        }
    }
}

impl PlistStyle {
    pub fn sniff(text: &str) -> PlistStyle {
        let mut style = PlistStyle::default();
        let lines: Vec<&str> = text.lines().collect();
        if let Some(first) = lines.first().filter(|l| l.starts_with("<?xml")) {
            style.decl = first.trim_end().to_string();
        }
        if let Some(doctype) = lines.iter().find(|l| l.starts_with("<!DOCTYPE")) {
            style.doctype = doctype.trim_end().to_string();
        }
        if let Some(at) = lines.iter().position(|l| l.trim_start().starts_with("<plist")) {
            if let Some(next) = lines.get(at + 1) {
                let lead = &next[..next.len() - next.trim_start().len()];
                style.nested = !lead.is_empty();
            }
        }
        let indented = lines
            .iter()
            .skip_while(|l| !l.trim_start().starts_with("<plist"))
            .skip(1)
            .map(|l| &l[..l.len() - l.trim_start().len()])
            .filter(|w| !w.is_empty())
            .min_by_key(|w| w.len());
        if let Some(w) = indented {
            style.indent = if w.starts_with('\t') { "\t".into() } else { w.to_string() };
        }
        style
    }
}

fn tagged(v: &Json) -> Result<(&str, &Json), PlistShapeError> {
    let t = v.get("t").and_then(Json::as_str).ok_or_else(|| PlistShapeError(v.to_string()))?;
    let value = v.get("v").ok_or_else(|| PlistShapeError(v.to_string()))?;
    Ok((t, value))
}

pub fn write_dict(out: &mut String, dict: &Map<String, Json>, depth: usize, indent: &str) -> Result<(), PlistShapeError> {
    let pad = indent.repeat(depth);
    if dict.is_empty() {
        out.push_str(&format!("{pad}<dict/>\n"));
        return Ok(());
    }
    out.push_str(&format!("{pad}<dict>\n"));
    let mut keys: Vec<&String> = dict.keys().collect();
    keys.sort();
    let inner = indent.repeat(depth + 1);
    for key in keys {
        out.push_str(&format!("{inner}<key>{}</key>\n", escape_text(key)));
        write_value(out, &dict[key], depth + 1, indent)?;
    }
    out.push_str(&format!("{pad}</dict>\n"));
    Ok(())
}

pub fn write_value(out: &mut String, value: &Json, depth: usize, indent: &str) -> Result<(), PlistShapeError> {
    let pad = indent.repeat(depth);
    let (t, v) = tagged(value)?;
    let bad = || PlistShapeError(value.to_string());
    match t {
        "dict" => write_dict(out, v.as_object().ok_or_else(bad)?, depth, indent)?,
        "array" => {
            let items = v.as_array().ok_or_else(bad)?;
            if items.is_empty() {
                out.push_str(&format!("{pad}<array/>\n"));
            } else {
                out.push_str(&format!("{pad}<array>\n"));
                for item in items {
                    write_value(out, item, depth + 1, indent)?;
                }
                out.push_str(&format!("{pad}</array>\n"));
            }
        }
        "string" => out.push_str(&format!("{pad}<string>{}</string>\n", escape_text(v.as_str().ok_or_else(bad)?))),
        "integer" => {
            let n = v
                .as_i64()
                .map(|n| n.to_string())
                .or_else(|| v.as_u64().map(|n| n.to_string()))
                .ok_or_else(bad)?;
            out.push_str(&format!("{pad}<integer>{n}</integer>\n"));
        }
        "real" => out.push_str(&format!("{pad}<real>{}</real>\n", python_float(v.as_f64().ok_or_else(bad)?))),
        "bool" => out.push_str(&format!(
            "{pad}<{}/>\n",
            if v.as_bool().ok_or_else(bad)? { "true" } else { "false" }
        )),
        "date" => out.push_str(&format!("{pad}<date>{}</date>\n", escape_text(v.as_str().ok_or_else(bad)?))),
        "data" => {
            let encoded = v.as_str().ok_or_else(bad)?;
            if encoded.is_empty() {
                out.push_str(&format!("{pad}<data></data>\n"));
            } else {
                let width = 76usize.saturating_sub(1 + pad.len()).max(16);
                out.push_str(&format!("{pad}<data>\n"));
                for chunk in encoded.as_bytes().chunks(width) {
                    out.push_str(&pad);
                    out.push_str(std::str::from_utf8(chunk).map_err(|_| bad())?);
                    out.push('\n');
                }
                out.push_str(&format!("{pad}</data>\n"));
            }
        }
        _ => return Err(bad()),
    }
    Ok(())
}

pub fn plist_document(root: &Map<String, Json>, style: &PlistStyle) -> Result<String, PlistShapeError> {
    let mut out = format!("{}\n{}\n<plist version=\"1.0\">\n", style.decl, style.doctype);
    write_dict(&mut out, root, usize::from(style.nested), &style.indent)?;
    out.push_str("</plist>\n");
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn obj(v: Json) -> Map<String, Json> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn documents_match_fonttools_output() {
        let root = obj(json!({
            "b": {"t": "array", "v": [{"t": "integer", "v": 1}, {"t": "real", "v": 2.5}, {"t": "string", "v": "x<&>\""}]},
            "a": {"t": "dict", "v": {"z": {"t": "bool", "v": true}, "y": {"t": "data", "v": "A".repeat(80)}}},
            "c": {"t": "string", "v": ""},
            "d": {"t": "date", "v": "2020-01-02T03:04:05Z"},
            "e": {"t": "array", "v": []},
            "f": {"t": "dict", "v": {}}
        }));
        let expected = format!(
            "<?xml version='1.0' encoding='UTF-8'?>\n{DEFAULT_DOCTYPE}\n<plist version=\"1.0\">\n  <dict>\n    <key>a</key>\n    <dict>\n      <key>y</key>\n      <data>\n      {}\n      {}\n      </data>\n      <key>z</key>\n      <true/>\n    </dict>\n    <key>b</key>\n    <array>\n      <integer>1</integer>\n      <real>2.5</real>\n      <string>x&lt;&amp;&gt;\"</string>\n    </array>\n    <key>c</key>\n    <string></string>\n    <key>d</key>\n    <date>2020-01-02T03:04:05Z</date>\n    <key>e</key>\n    <array/>\n    <key>f</key>\n    <dict/>\n  </dict>\n</plist>\n",
            "A".repeat(69),
            "A".repeat(11)
        );
        assert_eq!(plist_document(&root, &PlistStyle::default()).unwrap(), expected);
    }

    #[test]
    fn old_tab_style_plists_keep_their_look() {
        let old = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple Computer//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n\t<key>a</key>\n\t<integer>1</integer>\n</dict>\n</plist>\n";
        let style = PlistStyle::sniff(old);
        assert!(!style.nested);
        assert_eq!(style.indent, "\t");
        let root = obj(json!({"a": {"t": "integer", "v": 1}}));
        assert_eq!(plist_document(&root, &style).unwrap(), old);
    }

    #[test]
    fn malformed_values_are_rejected() {
        let root = obj(json!({"a": {"t": "colour", "v": 1}}));
        assert!(plist_document(&root, &PlistStyle::default()).is_err());
    }
}
