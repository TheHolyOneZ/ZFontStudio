use kurbo::{BezPath, Shape};
use read_fonts::tables::glyf::{CompositeGlyphFlags, Glyph};
use read_fonts::types::{GlyphId, Tag};
use read_fonts::{FontRef, TableProvider};
use skrifa::instance::{LocationRef, Size};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::MetadataProvider;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use zfontstudio_compile::compile_ttf;
use zfontstudio_compile::export::{export, ExportError, ExportKind, ExportRequest, InstanceBuild};
use zfontstudio_core::booleans::remove_overlap;
use zfontstudio_core::outline::glyph_path;
use zfontstudio_core::project::{load_project, load_ufo_tolerant};
use zfontstudio_core::save::{GlyphChange, SourceChanges};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans")
}

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn workspace(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("zfs-export-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    copy_dir(&fixtures(), &dir.join("src"));
    dir
}

fn files(dir: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut out = BTreeMap::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for entry in fs::read_dir(&d).unwrap().flatten() {
            let p = entry.path();
            if p.is_dir() {
                stack.push(p);
            } else {
                out.insert(p.strip_prefix(dir).unwrap().to_path_buf(), fs::read(&p).unwrap());
            }
        }
    }
    out
}

fn request(project: PathBuf, kind: ExportKind, folder: PathBuf, sources: Vec<SourceChanges>) -> ExportRequest {
    ExportRequest {
        project: project.display().to_string(),
        sources,
        designspace: None,
        instances: Vec::new(),
        kind,
        folder: folder.display().to_string(),
        hint: false,
        web: false,
    }
}

fn scratch(dir: &Path) -> PathBuf {
    dir.join("staging")
}

fn tool(name: &str) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if let Some(home) = std::env::var_os("HOME") {
        dirs.push(PathBuf::from(home).join(".cargo/bin"));
    }
    dirs.into_iter().map(|d| d.join(name)).find(|p| p.is_file())
}

fn sanitize(path: &Path) {
    let Some(ots) = tool("ots-sanitize") else {
        eprintln!("ots-sanitize is not on PATH, so {} was not sanitized", path.display());
        return;
    };
    let out = Command::new(ots).arg(path).output().unwrap();
    assert!(
        out.status.success(),
        "OTS rejected {}: {}",
        path.display(),
        String::from_utf8_lossy(&out.stderr)
    );
}

fn fontspector_failures(path: &Path) -> Option<String> {
    let bin = tool("fontspector")?;
    let out = Command::new(bin)
        .env("NO_COLOR", "1")
        .args(["--profile", "opentype"])
        .arg(path)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
    let summary = text.lines().rev().find(|l| l.contains("PASS:"))?;
    let count = |label: &str| -> u32 {
        summary
            .split(label)
            .nth(1)
            .and_then(|rest| rest.split_whitespace().next())
            .and_then(|n| n.parse().ok())
            .unwrap_or(0)
    };
    let bad = count("FAIL:") + count("FATAL:") + count("ERROR:");
    Some(if bad == 0 { String::new() } else { text })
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

fn outline(font: &FontRef, ch: char) -> BezPath {
    let gid = font.charmap().map(ch).unwrap();
    let mut pen = PathPen(BezPath::new());
    font.outline_glyphs()
        .get(gid)
        .unwrap()
        .draw(DrawSettings::unhinted(Size::unscaled(), LocationRef::default()), &mut pen)
        .unwrap();
    pen.0
}

#[test]
fn static_export_writes_one_clean_font_per_master_and_leaves_the_sources_alone() {
    let dir = workspace("static");
    let before = files(&dir.join("src"));
    let out = dir.join("fonts");
    let summary = export(
        &request(
            dir.join("src/MutatorSans-weight-only.designspace"),
            ExportKind::StaticTtf,
            out.clone(),
            vec![],
        ),
        &scratch(&dir),
    )
    .unwrap();
    let light_font = fs::read(&summary.fonts[0].path).unwrap();
    let light_ref = FontRef::new(&light_font).unwrap();
    let family: Vec<String> = light_ref
        .localized_strings(read_fonts::types::NameId::FAMILY_NAME)
        .map(|s| s.chars().collect())
        .collect();
    assert_eq!(
        family,
        vec!["MutatorSans LightCondensed".to_string()],
        "name ID 1 must survive an empty styleMapFamilyName"
    );
    let names: Vec<String> = summary
        .fonts
        .iter()
        .map(|f| Path::new(&f.path).file_name().unwrap().to_string_lossy().to_string())
        .collect();
    assert_eq!(names, vec!["MutatorMathTest-LightCondensed.ttf", "MutatorSans-BoldCondensed.ttf"]);
    assert_eq!(files(&dir.join("src")), before, "exporting must not touch the sources");
    assert!(!scratch(&dir).exists(), "the staging copy must be removed");

    let light = load_ufo_tolerant(&dir.join("src/MutatorSansLightCondensed.ufo")).unwrap().0;
    let bytes = fs::read(&summary.fonts[0].path).unwrap();
    assert_eq!(summary.fonts[0].bytes, bytes.len() as u64);
    let font = FontRef::new(&bytes).unwrap();
    let mut overlapping = 0;
    for glyph in light.default_layer().iter() {
        let Some(ch) = glyph.codepoints.iter().next() else { continue };
        if glyph.contours.is_empty() {
            continue;
        }
        let source = glyph_path(&light, glyph).unwrap();
        let union = remove_overlap(&source).unwrap();
        if source.area().abs() > union.area().abs() * 1.01 {
            overlapping += 1;
        }
        let compiled = outline(&font, ch).area().abs();
        let expected = union.area().abs();
        assert!(
            (compiled - expected).abs() < expected * 0.01 + 50.0,
            "{}: the compiled glyph covers {compiled} but the merged outline covers {expected}",
            glyph.name()
        );
    }
    assert!(overlapping > 0, "the fixture should contain overlapping glyphs");
    for f in &summary.fonts {
        sanitize(Path::new(&f.path));
    }
}

fn sfnt_tables(font: &[u8]) -> Vec<([u8; 4], Vec<u8>)> {
    let count = u16::from_be_bytes([font[4], font[5]]) as usize;
    let mut out: Vec<([u8; 4], Vec<u8>)> = (0..count)
        .map(|i| {
            let rec = 12 + 16 * i;
            let at = |o: usize| u32::from_be_bytes(font[rec + o..rec + o + 4].try_into().unwrap()) as usize;
            (font[rec..rec + 4].try_into().unwrap(), font[at(8)..at(8) + at(12)].to_vec())
        })
        .collect();
    out.sort();
    out
}

fn without_timestamps(mut tables: Vec<([u8; 4], Vec<u8>)>) -> Vec<([u8; 4], Vec<u8>)> {
    for (tag, data) in tables.iter_mut() {
        if tag == b"head" && data.len() >= 36 {
            data[8..12].fill(0);
            data[20..36].fill(0);
        }
    }
    tables
}

fn woff2_tables(woff: &[u8]) -> Vec<([u8; 4], Vec<u8>)> {
    let count = u16::from_be_bytes([woff[12], woff[13]]) as usize;
    let compressed = u32::from_be_bytes(woff[20..24].try_into().unwrap()) as usize;
    let known = [
        b"cmap", b"head", b"hhea", b"hmtx", b"maxp", b"name", b"OS/2", b"post", b"cvt ", b"fpgm", b"glyf", b"loca", b"prep", b"CFF ",
        b"VORG", b"EBDT", b"EBLC", b"gasp", b"hdmx", b"kern", b"LTSH", b"PCLT", b"VDMX", b"vhea", b"vmtx", b"BASE", b"GDEF", b"GPOS",
        b"GSUB",
    ];
    let mut at = 48;
    let mut dir = Vec::new();
    for _ in 0..count {
        let flags = woff[at];
        at += 1;
        let tag: [u8; 4] = if flags & 63 == 63 {
            at += 4;
            woff[at - 4..at].try_into().unwrap()
        } else {
            *known[(flags & 63) as usize]
        };
        let mut len = 0usize;
        loop {
            let b = woff[at];
            at += 1;
            len = (len << 7) | usize::from(b & 0x7f);
            if b & 0x80 == 0 {
                break;
            }
        }
        dir.push((tag, len));
    }
    let mut stream = Vec::new();
    brotli::BrotliDecompress(&mut &woff[at..at + compressed], &mut stream).unwrap();
    let mut offset = 0;
    let mut out: Vec<([u8; 4], Vec<u8>)> = dir
        .into_iter()
        .map(|(tag, len)| {
            offset += len;
            (tag, stream[offset - len..offset].to_vec())
        })
        .collect();
    out.sort();
    out
}

#[test]
fn web_export_writes_woff2_files_that_hold_the_same_tables() {
    let dir = workspace("woff2");
    let project = dir.join("src/MutatorSans-weight-only.designspace");
    let ttf = export(
        &request(project.clone(), ExportKind::StaticTtf, dir.join("ttf"), vec![]),
        &scratch(&dir),
    )
    .unwrap();
    let mut web_request = request(project, ExportKind::StaticTtf, dir.join("web"), vec![]);
    web_request.web = true;
    let web = export(&web_request, &scratch(&dir)).unwrap();
    let names: Vec<String> = web
        .fonts
        .iter()
        .map(|f| Path::new(&f.path).file_name().unwrap().to_string_lossy().to_string())
        .collect();
    assert_eq!(
        names,
        vec!["MutatorMathTest-LightCondensed.woff2", "MutatorSans-BoldCondensed.woff2"]
    );
    for (plain, packed) in ttf.fonts.iter().zip(&web.fonts) {
        let plain = fs::read(&plain.path).unwrap();
        let packed_bytes = fs::read(&packed.path).unwrap();
        assert!(packed_bytes.len() < plain.len());
        assert_eq!(
            without_timestamps(woff2_tables(&packed_bytes)),
            without_timestamps(sfnt_tables(&plain))
        );
        sanitize(Path::new(&packed.path));
    }
}

#[test]
fn static_otf_export_decomposes_merges_and_compacts_every_master() {
    let dir = workspace("otf");
    let before = files(&dir.join("src"));
    let ds = dir.join("src/MutatorSans-weight-only.designspace");
    let summary = export(
        &request(ds.clone(), ExportKind::StaticOtf, dir.join("fonts"), vec![]),
        &scratch(&dir),
    )
    .unwrap();
    let names: Vec<String> = summary
        .fonts
        .iter()
        .map(|f| Path::new(&f.path).file_name().unwrap().to_string_lossy().to_string())
        .collect();
    assert_eq!(names, vec!["MutatorMathTest-LightCondensed.otf", "MutatorSans-BoldCondensed.otf"]);
    assert_eq!(files(&dir.join("src")), before, "exporting must not touch the sources");
    assert!(!scratch(&dir).exists(), "the staging copy must be removed");

    let ttf = export(&request(ds, ExportKind::StaticTtf, dir.join("ttf"), vec![]), &scratch(&dir)).unwrap();
    for (otf, ttf) in summary.fonts.iter().zip(&ttf.fonts) {
        let otf_bytes = fs::read(&otf.path).unwrap();
        let ttf_bytes = fs::read(&ttf.path).unwrap();
        let (o, t) = (FontRef::new(&otf_bytes).unwrap(), FontRef::new(&ttf_bytes).unwrap());
        assert_eq!(&otf_bytes[0..4], b"OTTO");
        assert!(o.table_data(Tag::new(b"glyf")).is_none());
        let cff = o.table_data(Tag::new(b"CFF ")).unwrap().len();
        let glyf = t.table_data(Tag::new(b"glyf")).unwrap().len();
        assert!(cff < glyf, "the CFF table ({cff} bytes) should be smaller than glyf ({glyf} bytes)");
        for ch in "AÄBOQRSaZ".chars() {
            let Some(_) = t.charmap().map(ch) else { continue };
            let (a, b) = (outline(&o, ch).area().abs(), outline(&t, ch).area().abs());
            assert!((a - b).abs() < b * 0.01 + 50.0, "{ch}: CFF covers {a}, TrueType covers {b}");
        }
        sanitize(Path::new(&otf.path));
    }
}

#[test]
fn instances_export_as_their_own_fonts_with_their_own_names_and_outlines() {
    let dir = workspace("instances");
    let ds = dir.join("src/MutatorSans-weight-only.designspace");
    let light = dir.join("src/MutatorSansLightCondensed.ufo");
    let before = files(&dir.join("src"));
    let src = load_project(&light).unwrap().sources.remove(0);
    let layer = src.layers.iter().find(|l| l.is_default).unwrap();
    let build = |style: &str, shift: f64| {
        let mut glyph = layer.glyphs.iter().find(|g| g.name == "I").unwrap().clone();
        for contour in &mut glyph.contours {
            for p in &mut contour.points {
                p.x += shift;
            }
        }
        let mut info = src.info.clone();
        info.insert("styleName".into(), serde_json::json!({"t": "string", "v": style}));
        info.insert(
            "postscriptFontName".into(),
            serde_json::json!({"t": "string", "v": format!("MutatorMathTest-{style}")}),
        );
        InstanceBuild {
            stem: format!("MutatorMathTest-{style}"),
            changes: SourceChanges {
                path: light.display().to_string(),
                glyphs: vec![GlyphChange {
                    layer: layer.name.clone(),
                    name: "I".into(),
                    glyph: Some(glyph),
                }],
                info: Some(info),
                ..Default::default()
            },
        }
    };
    let mut req = request(ds.clone(), ExportKind::InstancesTtf, dir.join("fonts"), Vec::new());
    req.instances = vec![build("Medium", 20.0), build("Semibold", 40.0)];
    let summary = export(&req, &scratch(&dir)).unwrap();
    let names: Vec<String> = summary
        .fonts
        .iter()
        .map(|f| Path::new(&f.path).file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, ["MutatorMathTest-Medium.ttf", "MutatorMathTest-Semibold.ttf"]);
    let base_bytes = compile_ttf(&light, None).unwrap();
    let base = FontRef::new(&base_bytes).unwrap();
    let x_min = |font: &FontRef| {
        font.glyph_metrics(Size::unscaled(), LocationRef::default())
            .bounds(font.charmap().map('I').unwrap())
            .unwrap()
            .x_min
    };
    for (font, shift) in summary.fonts.iter().zip([20.0, 40.0]) {
        sanitize(Path::new(&font.path));
        let bytes = fs::read(&font.path).unwrap();
        let f = FontRef::new(&bytes).unwrap();
        assert_eq!(x_min(&f) - x_min(&base), shift);
    }
    let mut otf = request(ds, ExportKind::InstancesOtf, dir.join("otf"), Vec::new());
    otf.instances = vec![build("Medium", 20.0)];
    let summary = export(&otf, &scratch(&dir)).unwrap();
    let bytes = fs::read(&summary.fonts[0].path).unwrap();
    assert!(FontRef::new(&bytes).unwrap().cff().is_ok());
    assert_eq!(files(&dir.join("src")), before);
    let empty = request(
        dir.join("src/MutatorSans-weight-only.designspace"),
        ExportKind::InstancesTtf,
        dir.join("none"),
        Vec::new(),
    );
    assert!(matches!(export(&empty, &scratch(&dir)), Err(ExportError::NoInstances { .. })));
}

#[test]
fn unsaved_changes_reach_the_exported_font_without_being_saved() {
    let dir = workspace("unsaved");
    let ufo = dir.join("src/MutatorSansLightCondensed.ufo");
    let before = files(&dir.join("src"));
    let src = load_project(&ufo).unwrap().sources.remove(0);
    let layer = src.layers.iter().find(|l| l.is_default).unwrap();
    let mut glyph = layer.glyphs.iter().find(|g| g.name == "I").unwrap().clone();
    for contour in &mut glyph.contours {
        for p in &mut contour.points {
            p.x += 37.0;
        }
    }
    let change = SourceChanges {
        path: ufo.display().to_string(),
        glyphs: vec![GlyphChange {
            layer: layer.name.clone(),
            name: "I".into(),
            glyph: Some(glyph),
        }],
        ..Default::default()
    };
    let before_bytes = compile_ttf(&ufo, None).unwrap();
    let before_font = FontRef::new(&before_bytes).unwrap();
    let original = before_font
        .glyph_metrics(Size::unscaled(), LocationRef::default())
        .bounds(before_font.charmap().map('I').unwrap());
    let summary = export(
        &request(ufo.clone(), ExportKind::StaticTtf, dir.join("fonts"), vec![change]),
        &scratch(&dir),
    )
    .unwrap();
    assert_eq!(summary.fonts.len(), 1);
    let bytes = fs::read(&summary.fonts[0].path).unwrap();
    let font = FontRef::new(&bytes).unwrap();
    let moved = font
        .glyph_metrics(Size::unscaled(), LocationRef::default())
        .bounds(font.charmap().map('I').unwrap());
    let (a, b) = (original.unwrap(), moved.unwrap());
    assert_eq!(b.x_min - a.x_min, 37.0);
    assert_eq!(files(&dir.join("src")), before);
}

#[test]
fn variable_export_keeps_every_point_and_marks_overlaps_for_apple_rasterizers() {
    let dir = workspace("variable");
    let ds = dir.join("src/MutatorSans-weight-only.designspace");
    let plain = compile_ttf(&ds, None).unwrap();
    let summary = export(
        &request(ds.clone(), ExportKind::Variable, dir.join("fonts"), vec![]),
        &scratch(&dir),
    )
    .unwrap();
    assert_eq!(summary.fonts.len(), 1);
    let path = PathBuf::from(&summary.fonts[0].path);
    assert_eq!(path.file_name().unwrap(), "MutatorSans[wght].ttf");
    let bytes = fs::read(&path).unwrap();
    let flagged = FontRef::new(&bytes).unwrap();
    let plain = FontRef::new(&plain).unwrap();
    assert_eq!(
        flagged.table_data(Tag::new(b"gvar")).unwrap().as_bytes(),
        plain.table_data(Tag::new(b"gvar")).unwrap().as_bytes()
    );

    let (fg, fl) = (flagged.glyf().unwrap(), flagged.loca(None).unwrap());
    let (pg, pl) = (plain.glyf().unwrap(), plain.loca(None).unwrap());
    let (mut simple, mut composite) = (0, 0);
    for gid in 0..flagged.maxp().unwrap().num_glyphs() {
        let gid = GlyphId::new(u32::from(gid));
        match (fl.get_glyf(gid, &fg).unwrap(), pl.get_glyf(gid, &pg).unwrap()) {
            (Some(Glyph::Simple(f)), Some(Glyph::Simple(p))) => {
                assert!(f.has_overlapping_contours());
                assert_eq!(f.points().collect::<Vec<_>>(), p.points().collect::<Vec<_>>());
                assert_eq!(f.end_pts_of_contours(), p.end_pts_of_contours());
                simple += 1;
            }
            (Some(Glyph::Composite(f)), Some(Glyph::Composite(p))) => {
                let fc: Vec<_> = f.components().collect();
                let pc: Vec<_> = p.components().collect();
                assert!(fc[0].flags.contains(CompositeGlyphFlags::OVERLAP_COMPOUND));
                assert_eq!(
                    fc.iter().map(|c| (c.glyph, c.anchor)).collect::<Vec<_>>(),
                    pc.iter().map(|c| (c.glyph, c.anchor)).collect::<Vec<_>>()
                );
                composite += 1;
            }
            (None, None) => {}
            _ => panic!("glyph {gid} changed between simple and composite"),
        }
    }
    assert!(simple > 0 && composite > 0);
    sanitize(&path);
}

#[test]
fn a_single_ufo_cannot_become_a_variable_font() {
    let dir = workspace("single");
    let ufo = dir.join("src/MutatorSansLightCondensed.ufo");
    let err = export(
        &request(ufo.clone(), ExportKind::Variable, dir.join("fonts"), vec![]),
        &scratch(&dir),
    )
    .unwrap_err();
    assert_eq!(
        err,
        ExportError::NotVariable {
            path: ufo.display().to_string()
        }
    );
    assert!(!dir.join("fonts").exists());
}

#[test]
fn feature_files_included_from_outside_the_ufo_come_along() {
    let dir = workspace("includes");
    let ufo = dir.join("src/MutatorSansLightCondensed.ufo");
    fs::create_dir_all(dir.join("shared")).unwrap();
    fs::write(dir.join("shared/extra.fea"), "feature ss01 {\n    sub A by B;\n} ss01;\n").unwrap();
    let fea = ufo.join("features.fea");
    let mut text = fs::read_to_string(&fea).unwrap_or_default();
    text.push_str("\ninclude(../shared/extra.fea);\n");
    fs::write(&fea, text).unwrap();
    let summary = export(&request(ufo, ExportKind::StaticTtf, dir.join("fonts"), vec![]), &scratch(&dir)).unwrap();
    let bytes = fs::read(&summary.fonts[0].path).unwrap();
    let font = FontRef::new(&bytes).unwrap();
    let gsub = font.gsub().unwrap();
    let features = gsub.feature_list().unwrap();
    assert!(features.feature_records().iter().any(|r| r.feature_tag() == Tag::new(b"ss01")));
}

const WELL_FORMED: &str = r#"<?xml version='1.0' encoding='UTF-8'?>
<designspace format="5.0">
  <axes>
    <axis tag="wght" name="Weight" minimum="100" default="100" maximum="900"/>
  </axes>
  <sources>
    <source filename="MutatorSansLightCondensed.ufo" name="Light">
      <location><dimension name="Weight" xvalue="100"/></location>
    </source>
    <source filename="MutatorSansBoldCondensed.ufo" name="Bold">
      <location><dimension name="Weight" xvalue="900"/></location>
    </source>
  </sources>
  <instances>
    <instance familyname="MutatorSans" stylename="LightCondensed" name="LightCondensed">
      <location><dimension name="Weight" xvalue="100"/></location>
    </instance>
    <instance familyname="MutatorSans" stylename="Regular" name="Regular">
      <location><dimension name="Weight" xvalue="400"/></location>
    </instance>
    <instance familyname="MutatorSans" stylename="Black" name="Black">
      <location><dimension name="Weight" xvalue="900"/></location>
    </instance>
  </instances>
</designspace>
"#;

#[test]
fn exported_fonts_pass_fontspector() {
    let dir = workspace("fontspector");
    let ds = dir.join("src/MutatorSans-wellformed.designspace");
    fs::write(&ds, WELL_FORMED).unwrap();
    let mut paths = Vec::new();
    for kind in [ExportKind::StaticTtf, ExportKind::StaticOtf, ExportKind::Variable] {
        let summary = export(&request(ds.clone(), kind, dir.join("fonts"), vec![]), &scratch(&dir)).unwrap();
        paths.extend(summary.fonts.into_iter().map(|f| PathBuf::from(f.path)));
    }
    for path in paths {
        let Some(fails) = fontspector_failures(&path) else {
            eprintln!("fontspector is not installed, so {} was not checked", path.display());
            return;
        };
        assert!(fails.is_empty(), "fontspector found problems in {}:\n{fails}", path.display());
    }
}
