use crate::project::piecewise_map;
use crate::xml::{escape_attr, number, unescape};
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum PatchError {
    #[error("the designspace is not well-formed XML near byte {0}")]
    Malformed(usize),
    #[error("the designspace has no <{0}> element where one is needed")]
    Missing(&'static str),
    #[error("the edit names {0}, which the designspace does not have")]
    OutOfRange(String),
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct AxisEdit {
    pub index: usize,
    pub minimum: f64,
    pub default: f64,
    pub maximum: f64,
    pub hidden: bool,
    pub map: Vec<(f64, f64)>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct MasterEdit {
    pub index: usize,
    pub location: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceEdit {
    pub index: Option<usize>,
    pub name: String,
    pub family_name: Option<String>,
    pub style_name: Option<String>,
    pub filename: Option<String>,
    pub postscript_name: Option<String>,
    pub location: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Default)]
pub struct DesignspaceEdit {
    pub axes: Vec<AxisEdit>,
    pub masters: Vec<MasterEdit>,
    pub instances: Vec<InstanceEdit>,
}

#[derive(Debug, Clone)]
struct Attr {
    name: String,
    value: String,
    value_start: usize,
    value_end: usize,
}

#[derive(Debug, Clone)]
struct Node {
    name: String,
    start: usize,
    tag_end: usize,
    end: usize,
    close_start: usize,
    self_closing: bool,
    attrs: Vec<Attr>,
    children: Vec<Node>,
}

impl Node {
    fn attr(&self, name: &str) -> Option<&Attr> {
        self.attrs.iter().find(|a| a.name == name)
    }
    fn child(&self, name: &str) -> Option<&Node> {
        self.children.iter().find(|c| c.name == name)
    }
    fn children_named<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Node> + 'a {
        self.children.iter().filter(move |c| c.name == name)
    }
}

fn find(text: &str, from: usize, needle: &str) -> Option<usize> {
    text.get(from..)?.find(needle).map(|i| i + from)
}

fn parse(text: &str) -> Result<Node, PatchError> {
    let bytes = text.as_bytes();
    let mut stack: Vec<Node> = Vec::new();
    let mut root: Option<Node> = None;
    let mut i = 0;
    while let Some(lt) = find(text, i, "<") {
        if text[lt..].starts_with("<!--") {
            i = find(text, lt, "-->").ok_or(PatchError::Malformed(lt))? + 3;
        } else if text[lt..].starts_with("<?") {
            i = find(text, lt, "?>").ok_or(PatchError::Malformed(lt))? + 2;
        } else if text[lt..].starts_with("<![CDATA[") {
            i = find(text, lt, "]]>").ok_or(PatchError::Malformed(lt))? + 3;
        } else if text[lt..].starts_with("<!") {
            i = find(text, lt, ">").ok_or(PatchError::Malformed(lt))? + 1;
        } else if text[lt..].starts_with("</") {
            let gt = find(text, lt, ">").ok_or(PatchError::Malformed(lt))?;
            let mut node = stack.pop().ok_or(PatchError::Malformed(lt))?;
            if text[lt + 2..gt].trim() != node.name {
                return Err(PatchError::Malformed(lt));
            }
            node.close_start = lt;
            node.end = gt + 1;
            match stack.last_mut() {
                Some(parent) => parent.children.push(node),
                None => root = Some(node),
            }
            i = gt + 1;
        } else {
            let mut j = lt + 1;
            while j < bytes.len() && !bytes[j].is_ascii_whitespace() && bytes[j] != b'>' && bytes[j] != b'/' {
                j += 1;
            }
            let name = text[lt + 1..j].to_string();
            let mut attrs = Vec::new();
            loop {
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j >= bytes.len() {
                    return Err(PatchError::Malformed(lt));
                }
                if bytes[j] == b'>' || (bytes[j] == b'/' && bytes.get(j + 1) == Some(&b'>')) {
                    break;
                }
                let name_start = j;
                while j < bytes.len() && bytes[j] != b'=' && !bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                let attr_name = text[name_start..j].to_string();
                while j < bytes.len() && bytes[j] != b'=' {
                    j += 1;
                }
                j += 1;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                let quote = *bytes.get(j).ok_or(PatchError::Malformed(lt))?;
                if quote != b'"' && quote != b'\'' {
                    return Err(PatchError::Malformed(j));
                }
                let value_start = j + 1;
                let value_end = value_start + text[value_start..].find(quote as char).ok_or(PatchError::Malformed(j))?;
                attrs.push(Attr {
                    name: attr_name,
                    value: unescape(&text[value_start..value_end]),
                    value_start,
                    value_end,
                });
                j = value_end + 1;
            }
            let self_closing = bytes[j] == b'/';
            let tag_end = if self_closing { j + 2 } else { j + 1 };
            let node = Node {
                name,
                start: lt,
                tag_end,
                end: tag_end,
                close_start: tag_end,
                self_closing,
                attrs,
                children: Vec::new(),
            };
            if self_closing {
                match stack.last_mut() {
                    Some(parent) => parent.children.push(node),
                    None => root = Some(node),
                }
            } else {
                stack.push(node);
            }
            i = tag_end;
        }
    }
    if !stack.is_empty() {
        return Err(PatchError::Malformed(text.len()));
    }
    root.ok_or(PatchError::Malformed(0))
}

struct Style {
    quote: char,
    unit: String,
    newline: &'static str,
}

fn style_of(text: &str, root: &Node) -> Style {
    let quote = text[root.start..root.tag_end]
        .chars()
        .find(|c| *c == '"' || *c == '\'')
        .unwrap_or('"');
    let unit = root
        .children
        .first()
        .map(|c| line_indent(text, c.start).to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "    ".into());
    Style {
        quote,
        unit,
        newline: if text.contains("\r\n") { "\r\n" } else { "\n" },
    }
}

fn line_indent(text: &str, at: usize) -> &str {
    let line_start = text[..at].rfind('\n').map(|i| i + 1).unwrap_or(0);
    let lead = &text[line_start..at];
    if lead.chars().all(|c| c == ' ' || c == '\t') {
        lead
    } else {
        ""
    }
}

struct Patches(Vec<(usize, usize, String)>);

impl Patches {
    fn replace(&mut self, start: usize, end: usize, with: String) {
        self.0.push((start, end, with));
    }
    fn apply(mut self, text: &str) -> String {
        self.0.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)));
        let mut out = text.to_string();
        for (start, end, with) in self.0 {
            out.replace_range(start..end, &with);
        }
        out
    }
}

fn set_attr(p: &mut Patches, node: &Node, name: &str, value: Option<&str>, style: &Style) {
    match (node.attr(name), value) {
        (Some(a), Some(v)) if a.value != v => p.replace(a.value_start, a.value_end, escape_attr(v)),
        (Some(a), None) => p.replace(attr_start(node, a), a.value_end + 1, String::new()),
        (None, Some(v)) => {
            let at = if node.self_closing { node.tag_end - 2 } else { node.tag_end - 1 };
            p.replace(at, at, format!(" {name}={q}{}{q}", escape_attr(v), q = style.quote));
        }
        _ => {}
    }
}

fn attr_start(node: &Node, attr: &Attr) -> usize {
    match node.attrs.iter().position(|a| a.value_start == attr.value_start) {
        Some(0) | None => node.start + 1 + node.name.len(),
        Some(i) => node.attrs[i - 1].value_end + 1,
    }
}

fn same_number(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

fn attr_number(node: &Node, name: &str) -> Option<f64> {
    node.attr(name).and_then(|a| a.value.trim().parse().ok())
}

fn element_line_span(text: &str, node: &Node) -> (usize, usize) {
    let indent = line_indent(text, node.start);
    let start = node.start - indent.len();
    let mut end = node.end;
    if text[end..].starts_with("\r\n") {
        end += 2;
    } else if text[end..].starts_with('\n') {
        end += 1;
    }
    (start, end)
}

fn before_close(text: &str, parent: &Node) -> usize {
    parent.close_start - line_indent(text, parent.close_start).len()
}

fn dimension_text(name: &str, value: f64, user: bool, indent: &str, style: &Style) -> String {
    let q = style.quote;
    let key = if user { "uservalue" } else { "xvalue" };
    format!(
        "{indent}<dimension name={q}{}{q} {key}={q}{}{q}/>{}",
        escape_attr(name),
        number(value),
        style.newline
    )
}

fn location_block(location: &BTreeMap<String, f64>, axes: &[(String, Vec<(f64, f64)>)], indent: &str, style: &Style) -> String {
    let mut out = format!("{indent}<location>{}", style.newline);
    let inner = format!("{indent}{}", style.unit);
    for (name, _) in axes {
        if let Some(v) = location.get(name) {
            out.push_str(&dimension_text(name, *v, false, &inner, style));
        }
    }
    for (name, v) in location {
        if !axes.iter().any(|(a, _)| a == name) {
            out.push_str(&dimension_text(name, *v, false, &inner, style));
        }
    }
    out.push_str(&format!("{indent}</location>{}", style.newline));
    out
}

fn patch_location(
    text: &str,
    p: &mut Patches,
    owner: &Node,
    location: &BTreeMap<String, f64>,
    axes: &[(String, Vec<(f64, f64)>)],
    style: &Style,
) {
    let Some(loc) = owner.child("location") else {
        let indent = format!("{}{}", line_indent(text, owner.start), style.unit);
        let block = location_block(location, axes, &indent, style);
        if owner.self_closing {
            let outer = line_indent(text, owner.start);
            p.replace(
                owner.tag_end - 2,
                owner.tag_end,
                format!(">{}{block}{outer}</{}>", style.newline, owner.name),
            );
        } else {
            let mut at = owner.tag_end;
            if text[at..].starts_with("\r\n") {
                at += 2;
            } else if text[at..].starts_with('\n') {
                at += 1;
            }
            p.replace(at, at, block);
        }
        return;
    };
    let map_of = |name: &str| axes.iter().find(|(a, _)| a == name).map(|(_, m)| m.clone()).unwrap_or_default();
    let mut seen = Vec::new();
    for dim in loc.children_named("dimension") {
        let Some(name) = dim.attr("name").map(|a| a.value.clone()) else {
            continue;
        };
        seen.push(name.clone());
        let Some(&want) = location.get(&name) else {
            continue;
        };
        if let Some(x) = attr_number(dim, "xvalue") {
            if !same_number(x, want) {
                set_attr(p, dim, "xvalue", Some(&number(want)), style);
            }
        } else if let Some(u) = attr_number(dim, "uservalue") {
            let map = map_of(&name);
            let inverse: Vec<(f64, f64)> = map.iter().map(|(a, b)| (*b, *a)).collect();
            if !same_number(piecewise_map(u, &map), want) {
                set_attr(p, dim, "uservalue", Some(&number(piecewise_map(want, &inverse))), style);
            }
        } else {
            set_attr(p, dim, "xvalue", Some(&number(want)), style);
        }
    }
    let inner = loc
        .children
        .first()
        .map(|c| line_indent(text, c.start).to_string())
        .unwrap_or_else(|| format!("{}{}", line_indent(text, loc.start), style.unit));
    let mut added = String::new();
    for (name, v) in location {
        if !seen.contains(name) {
            added.push_str(&dimension_text(name, *v, false, &inner, style));
        }
    }
    if !added.is_empty() {
        if loc.self_closing {
            let outer = line_indent(text, loc.start);
            p.replace(loc.tag_end - 2, loc.tag_end, format!(">{}{added}{outer}</location>", style.newline));
        } else {
            let at = before_close(text, loc);
            p.replace(at, at, added);
        }
    }
}

fn instance_text(edit: &InstanceEdit, axes: &[(String, Vec<(f64, f64)>)], indent: &str, style: &Style) -> String {
    let q = style.quote;
    let mut attrs = String::new();
    let mut push = |name: &str, value: &Option<String>| {
        if let Some(v) = value {
            attrs.push_str(&format!(" {name}={q}{}{q}", escape_attr(v)));
        }
    };
    push("name", &Some(edit.name.clone()));
    push("familyname", &edit.family_name);
    push("stylename", &edit.style_name);
    push("filename", &edit.filename);
    push("postscriptfontname", &edit.postscript_name);
    let inner = format!("{indent}{}", style.unit);
    format!(
        "{indent}<instance{attrs}>{nl}{loc}{indent}</instance>{nl}",
        nl = style.newline,
        loc = location_block(&edit.location, axes, &inner, style)
    )
}

fn instance_location(node: &Node, axes: &[(String, Vec<(f64, f64)>)]) -> BTreeMap<String, f64> {
    let mut out = BTreeMap::new();
    if let Some(loc) = node.child("location") {
        for dim in loc.children_named("dimension") {
            let Some(name) = dim.attr("name").map(|a| a.value.clone()) else {
                continue;
            };
            let map = axes.iter().find(|(a, _)| *a == name).map(|(_, m)| m.clone()).unwrap_or_default();
            if let Some(x) = attr_number(dim, "xvalue") {
                out.insert(name, x);
            } else if let Some(u) = attr_number(dim, "uservalue") {
                out.insert(name, piecewise_map(u, &map));
            }
        }
    }
    out
}

fn instance_label(node: &Node, index: usize) -> String {
    node.attr("name")
        .or_else(|| node.attr("stylename"))
        .map(|a| a.value.clone())
        .unwrap_or_else(|| format!("Instance {}", index + 1))
}

fn axes_of(root: &Node) -> Vec<(String, Vec<(f64, f64)>)> {
    root.child("axes")
        .map(|a| {
            a.children_named("axis")
                .map(|a| {
                    let maps = a
                        .children_named("map")
                        .filter_map(|m| Some((attr_number(m, "input")?, attr_number(m, "output")?)))
                        .collect();
                    (a.attr("name").map(|n| n.value.clone()).unwrap_or_default(), maps)
                })
                .collect()
        })
        .unwrap_or_default()
}

pub fn read_edit(text: &str) -> Result<DesignspaceEdit, PatchError> {
    let root = parse(text)?;
    let axes = axes_of(&root);
    let axis_nodes: Vec<&Node> = root.child("axes").map(|a| a.children_named("axis").collect()).unwrap_or_default();
    let attr = |n: &Node, k: &str| n.attr(k).map(|a| a.value.clone());
    Ok(DesignspaceEdit {
        axes: axis_nodes
            .iter()
            .enumerate()
            .map(|(index, a)| AxisEdit {
                index,
                minimum: attr_number(a, "minimum").unwrap_or(0.0),
                default: attr_number(a, "default").unwrap_or(0.0),
                maximum: attr_number(a, "maximum").unwrap_or(0.0),
                hidden: a.attr("hidden").is_some_and(|h| matches!(h.value.as_str(), "1" | "true")),
                map: axes[index].1.clone(),
            })
            .collect(),
        masters: root
            .child("sources")
            .map(|s| {
                s.children_named("source")
                    .enumerate()
                    .map(|(index, n)| MasterEdit {
                        index,
                        location: instance_location(n, &axes),
                    })
                    .collect()
            })
            .unwrap_or_default(),
        instances: root
            .child("instances")
            .map(|s| {
                s.children_named("instance")
                    .enumerate()
                    .map(|(index, n)| InstanceEdit {
                        index: Some(index),
                        name: instance_label(n, index),
                        family_name: attr(n, "familyname"),
                        style_name: attr(n, "stylename"),
                        filename: attr(n, "filename"),
                        postscript_name: attr(n, "postscriptfontname"),
                        location: instance_location(n, &axes),
                    })
                    .collect()
            })
            .unwrap_or_default(),
    })
}

pub fn patch_designspace(text: &str, edit: &DesignspaceEdit) -> Result<String, PatchError> {
    let root = parse(text)?;
    let style = style_of(text, &root);
    let mut p = Patches(Vec::new());
    let axes_node = root.child("axes");
    let axis_nodes: Vec<&Node> = axes_node.map(|a| a.children_named("axis").collect()).unwrap_or_default();
    let mut axes = axes_of(&root);

    for e in &edit.axes {
        let node = axis_nodes
            .get(e.index)
            .ok_or_else(|| PatchError::OutOfRange(format!("axis {}", e.index)))?;
        for (name, value) in [("minimum", e.minimum), ("default", e.default), ("maximum", e.maximum)] {
            if node.attr("values").is_some() && name != "default" {
                continue;
            }
            match attr_number(node, name) {
                Some(v) if same_number(v, value) => {}
                _ => set_attr(&mut p, node, name, Some(&number(value)), &style),
            }
        }
        let hidden_now = node.attr("hidden").is_some_and(|a| matches!(a.value.as_str(), "1" | "true"));
        if hidden_now != e.hidden {
            set_attr(&mut p, node, "hidden", if e.hidden { Some("1") } else { None }, &style);
        }
        let old: Vec<(f64, f64)> = axes[e.index].1.clone();
        let changed = old.len() != e.map.len()
            || old
                .iter()
                .zip(&e.map)
                .any(|(a, b)| !same_number(a.0, b.0) || !same_number(a.1, b.1));
        if changed {
            let maps: Vec<&Node> = node.children_named("map").collect();
            for m in &maps {
                let (s, en) = element_line_span(text, m);
                p.replace(s, en, String::new());
            }
            let inner = maps
                .first()
                .map(|m| line_indent(text, m.start).to_string())
                .unwrap_or_else(|| format!("{}{}", line_indent(text, node.start), style.unit));
            let q = style.quote;
            let block: String = e
                .map
                .iter()
                .map(|(i, o)| {
                    format!(
                        "{inner}<map input={q}{}{q} output={q}{}{q}/>{}",
                        number(*i),
                        number(*o),
                        style.newline
                    )
                })
                .collect();
            if node.self_closing {
                if !block.is_empty() {
                    let outer = line_indent(text, node.start);
                    p.replace(node.tag_end - 2, node.tag_end, format!(">{}{block}{outer}</axis>", style.newline));
                }
            } else if !block.is_empty() {
                let at = match maps.first() {
                    Some(m) => element_line_span(text, m).0,
                    None => before_close(text, node),
                };
                p.replace(at, at, block);
            }
            axes[e.index].1 = e.map.clone();
        }
    }

    let source_nodes: Vec<&Node> = root
        .child("sources")
        .map(|s| s.children_named("source").collect())
        .unwrap_or_default();
    for m in &edit.masters {
        let node = source_nodes
            .get(m.index)
            .ok_or_else(|| PatchError::OutOfRange(format!("source {}", m.index)))?;
        if instance_location(node, &axes) != m.location {
            patch_location(text, &mut p, node, &m.location, &axes, &style);
        }
    }

    let instances_node = root.child("instances");
    let instance_nodes: Vec<&Node> = instances_node.map(|s| s.children_named("instance").collect()).unwrap_or_default();
    let kept: Vec<usize> = edit.instances.iter().filter_map(|i| i.index).collect();
    for (i, node) in instance_nodes.iter().enumerate() {
        if !kept.contains(&i) {
            let (s, e) = element_line_span(text, node);
            p.replace(s, e, String::new());
        }
    }
    let mut fresh = String::new();
    let indent = instance_nodes
        .first()
        .map(|n| line_indent(text, n.start).to_string())
        .unwrap_or_else(|| format!("{}{}", style.unit, style.unit));
    for e in &edit.instances {
        match e.index {
            Some(i) => {
                let node = instance_nodes
                    .get(i)
                    .ok_or_else(|| PatchError::OutOfRange(format!("instance {i}")))?;
                if instance_label(node, i) != e.name {
                    set_attr(&mut p, node, "name", Some(&e.name), &style);
                }
                for (attr, value) in [
                    ("familyname", &e.family_name),
                    ("stylename", &e.style_name),
                    ("filename", &e.filename),
                    ("postscriptfontname", &e.postscript_name),
                ] {
                    set_attr(&mut p, node, attr, value.as_deref(), &style);
                }
                if instance_location(node, &axes) != e.location {
                    patch_location(text, &mut p, node, &e.location, &axes, &style);
                }
            }
            None => fresh.push_str(&instance_text(e, &axes, &indent, &style)),
        }
    }
    if !fresh.is_empty() {
        match instances_node {
            Some(node) if !node.self_closing => {
                let at = before_close(text, node);
                p.replace(at, at, fresh);
            }
            Some(node) => {
                let outer = line_indent(text, node.start);
                p.replace(
                    node.tag_end - 2,
                    node.tag_end,
                    format!(">{}{fresh}{outer}</instances>", style.newline),
                );
            }
            None => {
                let sources = root.child("sources").ok_or(PatchError::Missing("sources"))?;
                let outer = line_indent(text, sources.start);
                let block = format!("{outer}<instances>{nl}{fresh}{outer}</instances>{nl}", nl = style.newline);
                let (_, after) = element_line_span(text, sources);
                p.replace(after, after, block);
            }
        }
    }
    Ok(p.apply(text))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    const DS5: &str = r#"<?xml version='1.0' encoding='UTF-8'?>
<designspace format="5.0">
  <!-- keep this comment -->
  <axes>
    <axis tag="wght" name="Weight" minimum="100" maximum="900" default="400">
      <map input="100" output="20"/>
      <map input="900" output="200"/>
    </axis>
    <axis tag="wdth" name="Width" minimum="75" maximum="100" default="100"/>
  </axes>
  <sources>
    <source filename="Light.ufo" stylename="Light">
      <features copy="1"/>
      <location>
        <dimension name="Weight" uservalue="100"/>
      </location>
    </source>
    <source filename="Bold.ufo"><location><dimension name="Weight" xvalue="200"/></location></source>
  </sources>
  <instances>
    <instance name="Medium" stylename="Medium" filename="instances/Medium.ufo">
      <location>
        <dimension name="Weight" xvalue="110"/>
        <dimension name="Width" xvalue="100"/>
      </location>
      <kerning/>
    </instance>
    <instance stylename="Black">
      <location>
        <dimension name="Weight" xvalue="200"/>
      </location>
    </instance>
  </instances>
  <lib>
    <dict>
      <key>com.example.keep</key>
      <string>yes</string>
    </dict>
  </lib>
</designspace>
"#;

    fn fixture() -> String {
        std::fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans/MutatorSans-weight-only.designspace"),
        )
        .unwrap()
    }

    #[test]
    fn the_unchanged_edit_writes_the_same_bytes() {
        for text in [DS5.to_string(), fixture()] {
            let edit = read_edit(&text).unwrap();
            assert_eq!(patch_designspace(&text, &edit).unwrap(), text);
        }
        let edit = read_edit(DS5).unwrap();
        assert_eq!(edit.masters[0].location.get("Weight"), Some(&20.0));
        assert_eq!(edit.instances[1].name, "Black");
    }

    #[test]
    fn moving_an_instance_changes_only_that_value() {
        let mut edit = read_edit(DS5).unwrap();
        edit.instances[0].location.insert("Weight".into(), 150.0);
        let out = patch_designspace(DS5, &edit).unwrap();
        assert_eq!(out, DS5.replace(r#"name="Weight" xvalue="110""#, r#"name="Weight" xvalue="150""#));
    }

    #[test]
    fn user_value_locations_stay_user_values() {
        let mut edit = read_edit(DS5).unwrap();
        edit.masters[0].location.insert("Weight".into(), 50.0);
        let out = patch_designspace(DS5, &edit).unwrap();
        assert!(out.contains(r#"<dimension name="Weight" uservalue="233.33"#), "{out}");
        assert!(!out.contains(r#"name="Weight" xvalue="50""#));
        let back = read_edit(&out).unwrap().masters[0].location["Weight"];
        assert!((back - 50.0).abs() < 1e-9, "{back}");
    }

    #[test]
    fn instances_can_be_added_renamed_and_removed_in_the_file_style() {
        let mut edit = read_edit(DS5).unwrap();
        edit.instances.remove(1);
        edit.instances[0].style_name = Some("Book".into());
        edit.instances[0].name = "Book".into();
        edit.instances.push(InstanceEdit {
            index: None,
            name: "Semi & Bold".into(),
            family_name: Some("Test".into()),
            style_name: Some("Semibold".into()),
            filename: None,
            postscript_name: None,
            location: BTreeMap::from([("Weight".into(), 140.0), ("Width".into(), 87.5)]),
        });
        let out = patch_designspace(DS5, &edit).unwrap();
        assert!(!out.contains("Black"));
        assert!(
            out.contains(r#"<instance name="Book" stylename="Book" filename="instances/Medium.ufo">"#),
            "{out}"
        );
        assert!(out.contains(
            "    <instance name=\"Semi &amp; Bold\" familyname=\"Test\" stylename=\"Semibold\">\n      <location>\n        <dimension name=\"Weight\" xvalue=\"140\"/>\n        <dimension name=\"Width\" xvalue=\"87.5\"/>\n      </location>\n    </instance>\n  </instances>"
        ), "{out}");
        assert!(out.contains("<!-- keep this comment -->") && out.contains("<features copy=\"1\"/>") && out.contains("com.example.keep"));
        let back = read_edit(&out).unwrap();
        assert_eq!(back.instances.len(), 2);
        assert_eq!(back.instances[1].location.get("Width"), Some(&87.5));
    }

    #[test]
    fn axis_ranges_flags_and_maps_are_written_back() {
        let mut edit = read_edit(DS5).unwrap();
        edit.axes[0].default = 350.0;
        edit.axes[0].map = vec![(100.0, 20.0), (350.0, 70.0), (900.0, 200.0)];
        edit.axes[1].hidden = true;
        edit.axes[1].map = vec![(75.0, 50.0), (100.0, 100.0)];
        let out = patch_designspace(DS5, &edit).unwrap();
        assert!(
            out.contains(r#"<axis tag="wght" name="Weight" minimum="100" maximum="900" default="350">"#),
            "{out}"
        );
        assert!(out.contains("      <map input=\"350\" output=\"70\"/>\n"), "{out}");
        assert!(out.contains("    <axis tag=\"wdth\" name=\"Width\" minimum=\"75\" maximum=\"100\" default=\"100\" hidden=\"1\">\n      <map input=\"75\" output=\"50\"/>\n      <map input=\"100\" output=\"100\"/>\n    </axis>"), "{out}");
        let back = read_edit(&out).unwrap();
        assert_eq!(back.axes, edit.axes);
        edit.axes[1].hidden = false;
        let shown = patch_designspace(&out, &edit).unwrap();
        assert!(shown.contains(r#"default="100">"#) && !shown.contains("hidden"), "{shown}");
    }

    #[test]
    fn a_designspace_without_instances_gets_an_instances_block() {
        let text = fixture();
        let start = text.find("    <instances>").unwrap();
        let end = text.find("</instances>").unwrap() + "</instances>\n".len();
        let bare = format!("{}{}", &text[..start], &text[end..]);
        let mut edit = read_edit(&bare).unwrap();
        assert!(edit.instances.is_empty());
        edit.instances.push(InstanceEdit {
            index: None,
            name: "Regular".into(),
            family_name: None,
            style_name: Some("Regular".into()),
            filename: None,
            postscript_name: None,
            location: BTreeMap::from([("weight".into(), 400.0)]),
        });
        let out = patch_designspace(&bare, &edit).unwrap();
        let back = read_edit(&out).unwrap();
        assert_eq!(back.instances.len(), 1);
        assert!(
            out.contains("    </sources>\n    <instances>\n        <instance name=\"Regular\" stylename=\"Regular\">"),
            "{out}"
        );
    }

    #[test]
    fn broken_xml_is_refused() {
        assert!(matches!(
            patch_designspace("<designspace><axes></designspace>", &DesignspaceEdit::default()),
            Err(PatchError::Malformed(_))
        ));
        let mut edit = read_edit(DS5).unwrap();
        edit.instances[0].index = Some(9);
        assert!(matches!(patch_designspace(DS5, &edit), Err(PatchError::OutOfRange(_))));
    }
}
