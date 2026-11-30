use read_fonts::tables::glyf::{Anchor, Glyph};
use read_fonts::{FontRef, TableProvider};
use skrifa::{GlyphId, GlyphNames};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use zfontstudio_compile::compile_ttf;
use zfontstudio_compile::import::{free_ufo_path, import_font, inspect_font};
use zfontstudio_compile::otf::{compile_otf, OtfOptions};

fn light() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans/MutatorSansLightCondensed.ufo")
}

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("zfs-import-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn bounds(glyph: &norad::Glyph, font: &norad::Font) -> Option<(f64, f64, f64, f64)> {
    let mut b: Option<(f64, f64, f64, f64)> = None;
    let mut add = |x: f64, y: f64| {
        b = Some(match b {
            None => (x, y, x, y),
            Some((a, c, d, e)) => (a.min(x), c.min(y), d.max(x), e.max(y)),
        })
    };
    for c in &glyph.contours {
        for p in &c.points {
            if p.typ != norad::PointType::OffCurve {
                add(p.x, p.y);
            }
        }
    }
    for comp in &glyph.components {
        if let Some(base) = font.default_layer().get_glyph(&comp.base) {
            if let Some((x0, y0, x1, y1)) = bounds(base, font) {
                let t = comp.transform;
                for (x, y) in [(x0, y0), (x1, y1)] {
                    add(
                        t.x_scale * x + t.yx_scale * y + t.x_offset,
                        t.xy_scale * x + t.y_scale * y + t.y_offset,
                    );
                }
            }
        }
    }
    b
}

fn flat_kerning(font: &norad::Font) -> BTreeMap<(String, String), f64> {
    let names: Vec<String> = font.default_layer().iter().map(|g| g.name().to_string()).collect();
    let group_of = |prefix: &str, glyph: &str| {
        font.groups
            .iter()
            .find(|(n, members)| n.starts_with(prefix) && members.iter().any(|m| m.as_str() == glyph))
            .map(|(n, _)| n.to_string())
    };
    let get = |a: &str, b: &str| font.kerning.get(a).and_then(|row| row.get(b)).copied();
    let mut out = BTreeMap::new();
    for l in &names {
        for r in &names {
            let g1 = group_of("public.kern1.", l);
            let g2 = group_of("public.kern2.", r);
            let v = get(l, r)
                .or_else(|| g2.as_deref().and_then(|g| get(l, g)))
                .or_else(|| g1.as_deref().and_then(|g| get(g, r)))
                .or_else(|| g1.as_deref().zip(g2.as_deref()).and_then(|(a, b)| get(a, b)));
            if let Some(v) = v.filter(|v| *v != 0.0) {
                out.insert((l.clone(), r.clone()), v);
            }
        }
    }
    out
}

#[derive(Debug, PartialEq)]
enum Outline {
    Points(Vec<Vec<(i16, i16, bool)>>),
    Parts(Vec<(String, i16, i16)>),
    Empty,
}

fn outlines(bytes: &[u8]) -> BTreeMap<String, Outline> {
    let font = FontRef::new(bytes).unwrap();
    let names = GlyphNames::new(&font);
    let glyf = font.glyf().unwrap();
    let loca = font.loca(None).unwrap();
    let count = font.maxp().unwrap().num_glyphs() as u32;
    let name = |gid: u32| names.get(GlyphId::new(gid)).unwrap().as_str().to_string();
    (0..count)
        .map(|gid| {
            let outline = match loca.get_glyf(GlyphId::new(gid), &glyf).unwrap() {
                Some(Glyph::Simple(g)) => {
                    let points: Vec<_> = g.points().map(|p| (p.x, p.y, p.on_curve)).collect();
                    let mut start = 0;
                    let mut contours = Vec::new();
                    for end in g.end_pts_of_contours() {
                        let end = end.get() as usize;
                        contours.push(points[start..=end].to_vec());
                        start = end + 1;
                    }
                    Outline::Points(contours)
                }
                Some(Glyph::Composite(g)) => Outline::Parts(
                    g.components()
                        .map(|c| match c.anchor {
                            Anchor::Offset { x, y } => (name(c.glyph.to_u32()), x, y),
                            Anchor::Point { .. } => (name(c.glyph.to_u32()), i16::MIN, i16::MIN),
                        })
                        .collect(),
                ),
                None => Outline::Empty,
            };
            (name(gid), outline)
        })
        .collect()
}

#[test]
fn truetype_outlines_survive_the_way_to_a_ufo_and_back_point_for_point() {
    let dir = scratch("back");
    let ttf = dir.join("Light.ttf");
    let original = compile_ttf(&light(), None).unwrap();
    std::fs::write(&ttf, &original).unwrap();
    let target = dir.join("Light.ufo");
    import_font(&ttf, 0, &target).unwrap();
    let again = compile_ttf(&target, None).unwrap();
    let (a, b) = (outlines(&original), outlines(&again));
    assert_eq!(a.len(), b.len());
    for (name, outline) in &a {
        assert_eq!(Some(outline), b.get(name), "{name}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_compiled_truetype_font_comes_back_with_its_glyphs_metrics_and_kerning() {
    let dir = scratch("ttf");
    let ttf = dir.join("MutatorSansLightCondensed.ttf");
    std::fs::write(&ttf, compile_ttf(&light(), None).unwrap()).unwrap();
    let summary = inspect_font(&ttf, 0).unwrap();
    assert_eq!(summary.outlines, "truetype");
    assert!(!summary.variable);
    let target = free_ufo_path(&ttf);
    let report = import_font(&ttf, 0, &target).unwrap();
    let source = norad::Font::load(light()).unwrap();
    let imported = norad::Font::load(&target).unwrap();
    assert_eq!(report.glyphs, imported.default_layer().len());
    for g in source.default_layer().iter() {
        let got = imported
            .default_layer()
            .get_glyph(g.name())
            .unwrap_or_else(|| panic!("{} missing", g.name()));
        assert_eq!(got.width, g.width, "{}", g.name());
        assert_eq!(got.codepoints, g.codepoints, "{}", g.name());
    }
    assert_eq!(flat_kerning(&imported), flat_kerning(&source));
    assert_eq!(report.kerning, imported.kerning.values().map(|r| r.len()).sum::<usize>());
    assert_eq!(imported.font_info.units_per_em.map(|u| u.as_f64()), Some(1000.0));
    assert_eq!(imported.font_info.family_name, source.font_info.family_name);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_compiled_postscript_font_comes_back_with_cubic_outlines() {
    let dir = scratch("otf");
    let otf = dir.join("Light.otf");
    std::fs::write(
        &otf,
        compile_otf(
            &light(),
            OtfOptions {
                remove_overlaps: false,
                keep_fractions: true,
                hint: false,
            },
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(inspect_font(&otf, 0).unwrap().outlines, "postscript");
    let target = dir.join("Light.ufo");
    import_font(&otf, 0, &target).unwrap();
    let source = norad::Font::load(light()).unwrap();
    let imported = norad::Font::load(&target).unwrap();
    let a = imported.default_layer().get_glyph("A").unwrap();
    assert!(a
        .contours
        .iter()
        .all(|c| c.points.iter().all(|p| p.typ != norad::PointType::QCurve)));
    let s = source.default_layer().get_glyph("S").unwrap();
    let got = imported.default_layer().get_glyph("S").unwrap();
    let count = |g: &norad::Glyph| g.contours.iter().map(|c| c.points.len()).sum::<usize>();
    assert_eq!(count(got), count(s));
    assert_eq!(bounds(got, &imported), bounds(s, &source));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn files_that_are_not_fonts_are_refused_with_a_reason() {
    let dir = scratch("bad");
    let bad = dir.join("notes.ttf");
    std::fs::write(&bad, b"not a font").unwrap();
    let err = inspect_font(&bad, 0).unwrap_err();
    assert!(matches!(err, zfontstudio_compile::import::ImportError::NotAFont { .. }), "{err:?}");
    let _ = std::fs::remove_dir_all(&dir);
}
