use norad::{Anchor, Contour, ContourPoint, Font, Glyph, Name, PointType};
use std::path::{Path, PathBuf};
use zfontstudio_compile::compile_ttf;
use zfontstudio_shape::{ShapeError, Shaper};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans")
}

fn advance_sum(shaper: &Shaper, text: &str, features: &[&str]) -> i32 {
    shaper.shape(text, features).unwrap().iter().map(|g| g.x_advance).sum()
}

#[test]
fn kerning_from_the_ufo_reaches_the_shaped_text() {
    let ufo_path = fixtures().join("MutatorSansLightCondensed.ufo");
    let ufo = Font::load(&ufo_path).unwrap();
    let shaper = Shaper::new(compile_ttf(&ufo_path, None).unwrap()).unwrap();
    let resolver = ufo.kerning_resolver();
    let char_of = |name: &str| ufo.get_glyph(name).and_then(|g| g.codepoints.iter().next());
    let members = |name: &str| -> Vec<String> {
        match ufo.groups.get(name) {
            Some(list) => list.iter().map(|n| n.to_string()).collect(),
            None => vec![name.to_string()],
        }
    };
    let mut checked = 0;
    for (first, seconds) in ufo.kerning.iter() {
        for second in seconds.keys() {
            for l in members(first) {
                for r in members(second) {
                    let (Some(cl), Some(cr)) = (char_of(&l), char_of(&r)) else {
                        continue;
                    };
                    let text: String = [cl, cr].iter().collect();
                    let expected = resolver.get(&l, &r).unwrap_or(0.0).round() as i32;
                    let got = advance_sum(&shaper, &text, &[]) - advance_sum(&shaper, &text, &["-kern"]);
                    assert_eq!(got, expected, "{l} {r}");
                    checked += 1;
                }
            }
        }
    }
    assert!(checked >= 3, "only {checked} pairs checked");
}

#[test]
fn a_variable_font_shapes_at_each_master() {
    let light = Font::load(fixtures().join("MutatorSansLightCondensed.ufo")).unwrap();
    let bold = Font::load(fixtures().join("MutatorSansBoldCondensed.ufo")).unwrap();
    let vf = Shaper::new(compile_ttf(&fixtures().join("MutatorSans-weight-only.designspace"), None).unwrap()).unwrap();
    for (weight, master) in [(0.0, &light), (1000.0, &bold)] {
        let at = vf.at(&[("wght", weight)]).unwrap();
        let shaped = at.shape("H", &["-kern"]).unwrap();
        assert_eq!(
            shaped[0].x_advance,
            master.get_glyph("H").unwrap().width.round() as i32,
            "wght {weight}"
        );
    }
    let middle = vf.at(&[("wght", 500.0)]).unwrap().shape("H", &[]).unwrap()[0].x_advance;
    let (l, b) = (light.get_glyph("H").unwrap().width, bold.get_glyph("H").unwrap().width);
    assert!((f64::from(middle) - (l + b) / 2.0).abs() <= 1.0);
}

fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Contour {
    let p = |x, y| ContourPoint::new(x, y, PointType::Line, false, None, None);
    Contour::new(vec![p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)], None)
}

fn glyph(name: &str, width: f64, code: Option<char>, contours: Vec<Contour>, anchors: Vec<(&str, f64, f64)>) -> Glyph {
    let mut g = Glyph::new(name);
    g.width = width;
    if let Some(c) = code {
        g.codepoints.insert(c);
    }
    g.contours = contours;
    g.anchors = anchors
        .into_iter()
        .map(|(n, x, y)| Anchor::new(x, y, Some(Name::new(n).unwrap()), None, None))
        .collect();
    g
}

#[test]
fn marks_attach_to_their_base_anchors() {
    let dir = std::env::temp_dir().join(format!("zfs-marks-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let ufo_path = dir.join("Marks.ufo");
    let mut font = Font::new();
    font.font_info.family_name = Some("Marks Test".into());
    font.font_info.units_per_em = Some(1000u32.into());
    font.font_info.ascender = Some(800.0);
    font.font_info.descender = Some(-200.0);
    let layer = font.default_layer_mut();
    layer.insert_glyph(glyph(".notdef", 500., None, vec![rect(50., 0., 450., 700.)], vec![]));
    layer.insert_glyph(glyph(
        "a",
        520.,
        Some('a'),
        vec![rect(60., 0., 460., 480.)],
        vec![("top", 260., 500.), ("bottom", 260., 0.)],
    ));
    layer.insert_glyph(glyph(
        "acutecomb",
        0.,
        Some('\u{301}'),
        vec![rect(-60., 520., 40., 640.)],
        vec![("_top", -10., 500.), ("top", -10., 660.)],
    ));
    layer.insert_glyph(glyph(
        "gravecomb",
        0.,
        Some('\u{300}'),
        vec![rect(-40., 520., 60., 640.)],
        vec![("_top", 10., 500.)],
    ));
    let mut categories = norad::Plist::new();
    categories.insert("a".into(), "base".into());
    categories.insert("acutecomb".into(), "mark".into());
    categories.insert("gravecomb".into(), "mark".into());
    font.lib.insert("public.openTypeCategories".into(), categories.into());
    let order = [".notdef", "a", "acutecomb", "gravecomb"].map(|s| plist::Value::String(s.into()));
    font.lib.insert("public.glyphOrder".into(), plist::Value::Array(order.to_vec()));
    font.save(&ufo_path).unwrap();

    let shaper = Shaper::new(compile_ttf(&ufo_path, None).unwrap()).unwrap();
    let run = shaper.shape("a\u{301}", &[]).unwrap();
    assert_eq!(run.len(), 2);
    assert_eq!(run[1].x_advance, 0);
    assert_eq!(run[1].x_offset, 260 - (-10) - 520);
    assert_eq!(run[1].y_offset, 500 - 500);

    let stacked = shaper.shape("a\u{301}\u{300}", &[]).unwrap();
    assert_eq!(stacked.len(), 3);
    assert_eq!(stacked[2].x_offset, stacked[1].x_offset + (-10 - 10));
    assert_eq!(stacked[2].y_offset, stacked[1].y_offset + (660 - 500));
    assert!(stacked.iter().all(|g| g.byte_cluster == 0), "marks join the cluster of their base");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn bad_settings_are_reported() {
    let shaper = Shaper::new(compile_ttf(&fixtures().join("MutatorSansLightCondensed.ufo"), None).unwrap()).unwrap();
    assert_eq!(
        shaper.shape("A", &["kern=x=y"]).unwrap_err(),
        ShapeError::BadFeature("kern=x=y".into())
    );
    assert!(matches!(shaper.at(&[("toolong", 1.0)]), Err(ShapeError::BadAxis(_))));
    assert!(Shaper::new(vec![0, 1, 2]).is_err());
}
