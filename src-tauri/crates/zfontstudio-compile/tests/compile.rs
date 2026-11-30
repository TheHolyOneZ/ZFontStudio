use kurbo::{BezPath, Shape};
use read_fonts::ps::cff::CffFontRef;
use read_fonts::ps::charstring::CommandSink;
use read_fonts::types::{Fixed, GlyphId, Tag};
use read_fonts::{FontRef, TableProvider};
use std::path::{Path, PathBuf};
use std::process::Command;
use zfontstudio_compile::compile_ttf;
use zfontstudio_compile::otf::{compile_otf, OtfOptions};
use zfontstudio_core::booleans::remove_overlap;
use zfontstudio_core::outline::glyph_path;

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans")
}

fn light() -> PathBuf {
    fixtures().join("MutatorSansLightCondensed.ufo")
}

fn has(font: &FontRef, tag: &[u8; 4]) -> bool {
    font.table_data(Tag::new(tag)).is_some()
}

fn out_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("zfs-compile-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn ots() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join("ots-sanitize")).find(|p| p.is_file())
}

fn sanitize(bytes: &[u8], name: &str) {
    let Some(ots) = ots() else {
        eprintln!("ots-sanitize is not on PATH, so {name} was not sanitized");
        return;
    };
    let file = out_dir().join(name);
    std::fs::write(&file, bytes).unwrap();
    let out = Command::new(ots).arg(&file).output().unwrap();
    assert!(
        out.status.success(),
        "{name} fails OpenType Sanitizer: {}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
}

struct ExactPen {
    path: BezPath,
    open: bool,
}

impl ExactPen {
    fn close_open(&mut self) {
        if self.open {
            self.path.close_path();
            self.open = false;
        }
    }
}

impl CommandSink for ExactPen {
    fn move_to(&mut self, x: Fixed, y: Fixed) {
        self.close_open();
        self.path.move_to((x.to_f64(), y.to_f64()));
        self.open = true;
    }
    fn line_to(&mut self, x: Fixed, y: Fixed) {
        self.path.line_to((x.to_f64(), y.to_f64()));
    }
    fn curve_to(&mut self, ax: Fixed, ay: Fixed, bx: Fixed, by: Fixed, x: Fixed, y: Fixed) {
        self.path
            .curve_to((ax.to_f64(), ay.to_f64()), (bx.to_f64(), by.to_f64()), (x.to_f64(), y.to_f64()));
    }
    fn close(&mut self) {
        self.close_open();
    }
}

fn decode_cff(otf: &FontRef, gid: u16) -> BezPath {
    let data = otf.table_data(Tag::new(b"CFF ")).unwrap();
    let cff = CffFontRef::new(data.as_bytes(), 0, None).unwrap();
    let gid = GlyphId::new(u32::from(gid));
    let subfont = cff.subfont(cff.subfont_index(gid).unwrap_or(0), &[]).unwrap();
    let mut pen = ExactPen {
        path: BezPath::new(),
        open: false,
    };
    cff.evaluate_charstring(&subfont, gid, &[], &mut pen).unwrap();
    pen.close_open();
    pen.path
}

fn bbox_and_area(p: &BezPath) -> Option<([f64; 4], f64)> {
    if p.elements().is_empty() {
        return None;
    }
    let b = p.bounding_box();
    Some(([b.x0, b.y0, b.x1, b.y1], p.area()))
}

fn same_outline(name: &str, expected: &BezPath, got: &BezPath) {
    match (bbox_and_area(expected), bbox_and_area(got)) {
        (None, None) => {}
        (Some((eb, ea)), Some((gb, ga))) => {
            for i in 0..4 {
                assert!((eb[i] - gb[i]).abs() <= 1e-4, "{name}: bounding box {eb:?} became {gb:?}");
            }
            assert!((ea - ga).abs() <= 1e-6 * ea.abs().max(1.0), "{name}: signed area {ea} became {ga}");
        }
        (e, g) => panic!("{name}: outline presence changed, {e:?} vs {g:?}"),
    }
}

#[test]
fn a_static_ttf_compiles_and_passes_ots() {
    let ttf = compile_ttf(&light(), None).unwrap();
    let font = FontRef::new(&ttf).unwrap();
    assert!(has(&font, b"glyf") && has(&font, b"GPOS") && !has(&font, b"fvar"));
    sanitize(&ttf, "light.ttf");
}

#[test]
fn a_designspace_compiles_to_a_variable_ttf() {
    let vf = compile_ttf(&fixtures().join("MutatorSans-weight-only.designspace"), None).unwrap();
    let font = FontRef::new(&vf).unwrap();
    assert!(has(&font, b"gvar"));
    let fvar = font.fvar().unwrap();
    let axes = fvar.axes().unwrap();
    assert_eq!(axes.len(), 1);
    assert_eq!(axes[0].axis_tag(), Tag::new(b"wght"));
    sanitize(&vf, "weight.ttf");
}

#[test]
fn the_otf_carries_the_source_outlines_exactly() {
    let options = OtfOptions {
        remove_overlaps: false,
        keep_fractions: true,
        hint: false,
    };
    let otf = compile_otf(&light(), options).unwrap();
    assert_eq!(&otf[0..4], b"OTTO");
    let font = FontRef::new(&otf).unwrap();
    assert!(has(&font, b"CFF ") && !has(&font, b"glyf") && !has(&font, b"loca"));
    assert_eq!(font.maxp().unwrap().version(), read_fonts::types::Version16Dot16::VERSION_0_5);
    assert_eq!(
        font.hhea().unwrap().number_of_h_metrics(),
        font.maxp().unwrap().num_glyphs(),
        "CFF fonts carry one full metric per glyph"
    );
    let ufo = norad::Font::load(light()).unwrap();
    let post_ttf = compile_ttf(&light(), None).unwrap();
    let ttf = FontRef::new(&post_ttf).unwrap();
    let names = ttf.post().unwrap();
    let mut checked = 0;
    for gid in 0..font.maxp().unwrap().num_glyphs() {
        let name = names.glyph_name(read_fonts::types::GlyphId16::new(gid)).unwrap().to_string();
        let Some(glyph) = ufo.get_glyph(name.as_str()) else { continue };
        same_outline(&name, &glyph_path(&ufo, glyph).unwrap(), &decode_cff(&font, gid));
        checked += 1;
    }
    assert!(checked > 40, "only {checked} glyphs could be matched by name");
    sanitize(&otf, "light.otf");
}

#[test]
fn overlaps_can_be_removed_on_export() {
    let options = OtfOptions {
        remove_overlaps: true,
        keep_fractions: true,
        hint: false,
    };
    let otf = compile_otf(&light(), options).unwrap();
    let font = FontRef::new(&otf).unwrap();
    let ufo = norad::Font::load(light()).unwrap();
    let ttf_bytes = compile_ttf(&light(), None).unwrap();
    let names = FontRef::new(&ttf_bytes).unwrap().post().unwrap().clone();
    let mut changed = 0;
    for gid in 0..font.maxp().unwrap().num_glyphs() {
        let name = names.glyph_name(read_fonts::types::GlyphId16::new(gid)).unwrap().to_string();
        let Some(glyph) = ufo.get_glyph(name.as_str()) else { continue };
        let source = glyph_path(&ufo, glyph).unwrap();
        if source.elements().is_empty() {
            continue;
        }
        let expected = remove_overlap(&source).unwrap();
        let got = decode_cff(&font, gid);
        same_outline(&name, &expected, &got);
        assert!(
            got.area() > 0.0,
            "{name}: filled area must be positive with outer contours counter-clockwise"
        );
        if (expected.area() - source.area()).abs() > 1.0 {
            changed += 1;
        }
    }
    assert!(changed > 0, "the fixture has overlapping glyphs, so some outlines must change");
    sanitize(&otf, "light-no-overlaps.otf");
}

#[test]
fn exported_outlines_sit_on_whole_units_and_shrink_with_subroutines() {
    let options = OtfOptions {
        remove_overlaps: true,
        keep_fractions: false,
        hint: false,
    };
    let otf = compile_otf(&light(), options).unwrap();
    let font = FontRef::new(&otf).unwrap();
    let data = font.table_data(Tag::new(b"CFF ")).unwrap();
    let cff = CffFontRef::new(data.as_bytes(), 0, None).unwrap();
    assert!(cff.global_subrs().count() > 0, "the CFF table should use global subroutines");
    let ufo = norad::Font::load(light()).unwrap();
    let ttf_bytes = compile_ttf(&light(), None).unwrap();
    let names = FontRef::new(&ttf_bytes).unwrap().post().unwrap().clone();
    for gid in 0..font.maxp().unwrap().num_glyphs() {
        let got = decode_cff(&font, gid);
        for el in got.elements() {
            for p in el.end_point().into_iter() {
                assert!(
                    p.x.fract() == 0.0 && p.y.fract() == 0.0,
                    "glyph {gid} has a point off the unit grid: {p:?}"
                );
            }
        }
        let name = names.glyph_name(read_fonts::types::GlyphId16::new(gid)).unwrap().to_string();
        let Some(glyph) = ufo.get_glyph(name.as_str()) else { continue };
        let source = glyph_path(&ufo, glyph).unwrap();
        if source.elements().is_empty() {
            continue;
        }
        let expected = remove_overlap(&source).unwrap();
        let (e, g) = (expected.bounding_box(), got.bounding_box());
        for (a, b) in [(e.x0, g.x0), (e.y0, g.y0), (e.x1, g.x1), (e.y1, g.y1)] {
            assert!((a - b).abs() <= 1.0, "{name}: rounding moved the bounding box from {e:?} to {g:?}");
        }
    }
    sanitize(&otf, "light-rounded.otf");
}

#[test]
fn a_broken_source_names_the_file() {
    let err = compile_ttf(&fixtures().join("missing.ufo"), None).unwrap_err();
    assert!(err.to_string().contains("missing.ufo"));
}

struct Stems {
    h: Vec<(f64, f64)>,
    v: Vec<(f64, f64)>,
}

impl CommandSink for Stems {
    fn move_to(&mut self, _x: Fixed, _y: Fixed) {}
    fn line_to(&mut self, _x: Fixed, _y: Fixed) {}
    fn curve_to(&mut self, _a: Fixed, _b: Fixed, _c: Fixed, _d: Fixed, _x: Fixed, _y: Fixed) {}
    fn close(&mut self) {}
    fn hstem(&mut self, a: Fixed, b: Fixed) {
        self.h.push((a.to_f64(), b.to_f64()));
    }
    fn vstem(&mut self, a: Fixed, b: Fixed) {
        self.v.push((a.to_f64(), b.to_f64()));
    }
}

fn spans(edges: &[(f64, f64)]) -> Vec<(f64, f64)> {
    edges.iter().map(|&(a, b)| (a.min(b), a.max(b))).collect()
}

#[test]
fn hinted_otf_keeps_the_outlines_and_adds_zones_and_stems() {
    let plain = compile_otf(
        &light(),
        OtfOptions {
            remove_overlaps: true,
            keep_fractions: false,
            hint: false,
        },
    )
    .unwrap();
    let hinted = compile_otf(
        &light(),
        OtfOptions {
            remove_overlaps: true,
            keep_fractions: false,
            hint: true,
        },
    )
    .unwrap();
    let a = FontRef::new(&plain).unwrap();
    let b = FontRef::new(&hinted).unwrap();
    let count = b.maxp().unwrap().num_glyphs();
    let data = b.table_data(Tag::new(b"CFF ")).unwrap();
    let cff = CffFontRef::new(data.as_bytes(), 0, None).unwrap();
    let (subfont, params) = cff.subfont_hinted(0, &[]).unwrap();
    assert!(
        params.blues.values().len() >= 2,
        "baseline and cap height zones at least, got {:?}",
        params.blues.values()
    );
    let mut hinted_glyphs = 0;
    for gid in 0..count {
        let original = decode_cff(&a, gid);
        let with_hints = decode_cff(&b, gid);
        assert_eq!(
            format!("{:?}", original.elements()),
            format!("{:?}", with_hints.elements()),
            "glyph {gid} changed shape"
        );
        let mut stems = Stems {
            h: Vec::new(),
            v: Vec::new(),
        };
        cff.evaluate_charstring(&subfont, GlyphId::new(u32::from(gid)), &[], &mut stems)
            .unwrap();
        for list in [&stems.h, &stems.v] {
            let s = spans(list);
            assert!(s.windows(2).all(|w| w[0].1 < w[1].0), "glyph {gid} has overlapping stems {list:?}");
        }
        if !stems.h.is_empty() || !stems.v.is_empty() {
            hinted_glyphs += 1;
        }
    }
    assert!(
        hinted_glyphs as f64 > f64::from(count) * 0.7,
        "only {hinted_glyphs} of {count} glyphs got hints"
    );
    use skrifa::instance::{LocationRef, Size};
    use skrifa::outline::{DrawSettings, HintingInstance, HintingOptions};
    use skrifa::MetadataProvider;
    let outlines = b.outline_glyphs();
    let instance = HintingInstance::new(&outlines, Size::new(12.0), LocationRef::default(), HintingOptions::default()).unwrap();
    let mut pen = skrifa::outline::pen::NullPen;
    for gid in 0..count {
        if let Some(glyph) = outlines.get(GlyphId::new(u32::from(gid))) {
            glyph.draw(DrawSettings::hinted(&instance, false), &mut pen).unwrap();
        }
    }
    sanitize(&hinted, "light-hinted.otf");
}
