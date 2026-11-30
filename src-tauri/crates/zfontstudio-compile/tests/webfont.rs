use read_fonts::tables::glyf::Glyph;
use read_fonts::types::{GlyphId, Tag};
use read_fonts::{FontRef, TableProvider};
use std::path::{Path, PathBuf};
use zfontstudio_compile::import::{import_font, inspect_font};
use zfontstudio_compile::webfont::{to_sfnt, web_format, WebFormat};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/web").join(name)
}

fn read(name: &str) -> Vec<u8> {
    std::fs::read(fixture(name)).unwrap()
}

fn assert_same_tables(decoded: &[u8], reference: &[u8], rebuilt: &[&[u8; 4]]) {
    let a = FontRef::new(decoded).unwrap();
    let b = FontRef::new(reference).unwrap();
    let tags = |f: &FontRef| f.table_directory.table_records().iter().map(|r| r.tag()).collect::<Vec<Tag>>();
    assert_eq!(tags(&a), tags(&b));
    for tag in tags(&b) {
        if rebuilt.iter().any(|t| Tag::new(t) == tag) {
            continue;
        }
        let x = a.table_data(tag).unwrap();
        let y = b.table_data(tag).unwrap();
        if tag == Tag::new(b"head") {
            let (x, y) = (x.as_bytes(), y.as_bytes());
            assert_eq!(&x[..8], &y[..8]);
            assert_eq!(&x[12..16], &y[12..16]);
            let flags = |h: &[u8]| u16::from_be_bytes([h[16], h[17]]) & !0x0800;
            assert_eq!(flags(x), flags(y));
            assert_eq!(&x[18..28], &y[18..28]);
            assert_eq!(&x[36..], &y[36..]);
        } else {
            assert_eq!(x.as_bytes(), y.as_bytes(), "table {tag} differs");
        }
    }
}

fn assert_same_glyphs(decoded: &[u8], reference: &[u8]) {
    let a = FontRef::new(decoded).unwrap();
    let b = FontRef::new(reference).unwrap();
    let (ga, la) = (a.glyf().unwrap(), a.loca(None).unwrap());
    let (gb, lb) = (b.glyf().unwrap(), b.loca(None).unwrap());
    let count = b.maxp().unwrap().num_glyphs();
    assert_eq!(a.maxp().unwrap().num_glyphs(), count);
    let mut simple = 0;
    for id in 0..count {
        let gid = GlyphId::new(id as u32);
        let x = la.get_glyf(gid, &ga).unwrap();
        let y = lb.get_glyf(gid, &gb).unwrap();
        match (x, y) {
            (None, None) => {}
            (Some(Glyph::Simple(p)), Some(Glyph::Simple(q))) => {
                simple += 1;
                assert_eq!(
                    (p.x_min(), p.y_min(), p.x_max(), p.y_max()),
                    (q.x_min(), q.y_min(), q.x_max(), q.y_max())
                );
                assert_eq!(p.end_pts_of_contours(), q.end_pts_of_contours());
                assert_eq!(p.instructions(), q.instructions());
                let pts = |g: &read_fonts::tables::glyf::SimpleGlyph| g.points().map(|c| (c.x, c.y, c.on_curve)).collect::<Vec<_>>();
                assert_eq!(pts(&p), pts(&q), "glyph {id}");
            }
            (Some(Glyph::Composite(p)), Some(Glyph::Composite(q))) => {
                assert_eq!(p.offset_data().as_bytes()[..10], q.offset_data().as_bytes()[..10]);
                let parts =
                    |g: &read_fonts::tables::glyf::CompositeGlyph| g.components().map(|c| (c.glyph, c.anchor, c.flags)).collect::<Vec<_>>();
                assert_eq!(parts(&p), parts(&q));
            }
            (x, y) => panic!("glyph {id} differs in kind: {} vs {}", x.is_some(), y.is_some()),
        }
    }
    assert!(simple > 40);
}

#[test]
fn woff_files_unpack_to_the_original_tables() {
    let woff = read("MutatorSansLightCondensed.woff");
    assert_eq!(web_format(&woff), Some(WebFormat::Woff));
    let sfnt = to_sfnt(&woff).unwrap().unwrap();
    assert_same_tables(&sfnt, &read("MutatorSansLightCondensed.ttf"), &[]);
}

#[test]
fn woff2_with_transformed_glyf_rebuilds_every_outline() {
    let reference = read("MutatorSansLightCondensed.ttf");
    for name in ["MutatorSansLightCondensed.woff2", "MutatorSansLightCondensed-hmtx.woff2"] {
        let packed = read(name);
        assert_eq!(web_format(&packed), Some(WebFormat::Woff2));
        let sfnt = to_sfnt(&packed).unwrap().unwrap();
        assert_same_tables(&sfnt, &reference, &[b"glyf", b"loca"]);
        assert_same_glyphs(&sfnt, &reference);
    }
}

#[test]
fn woff2_of_a_cff_font_unpacks_to_the_original_tables() {
    let sfnt = to_sfnt(&read("MutatorSansLightCondensed.otf.woff2")).unwrap().unwrap();
    assert_eq!(&sfnt[..4], b"OTTO");
    assert_same_tables(&sfnt, &read("MutatorSansLightCondensed.otf"), &[]);
}

#[test]
fn plain_fonts_pass_through_and_broken_web_fonts_are_refused() {
    assert_eq!(to_sfnt(&read("MutatorSansLightCondensed.ttf")).unwrap(), None);
    let mut broken = read("MutatorSansLightCondensed.woff2");
    broken.truncate(60);
    assert!(to_sfnt(&broken).is_err());
}

#[test]
fn damaged_web_fonts_never_panic_or_balloon() {
    let mut seed: u64 = 0x5A46_5354_5544_494F;
    let mut random = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed as usize
    };
    let mut refused = 0;
    for name in [
        "MutatorSansLightCondensed.woff",
        "MutatorSansLightCondensed.woff2",
        "MutatorSansLightCondensed-hmtx.woff2",
        "MutatorSansLightCondensed.otf.woff2",
    ] {
        let good = read(name);
        for end in 0..good.len() {
            refused += usize::from(to_sfnt(&good[..end]).is_err());
        }
        for _ in 0..4000 {
            let mut bad = good.clone();
            for _ in 0..1 + random() % 4 {
                let at = 4 + random() % (bad.len() - 4);
                bad[at] = random() as u8;
            }
            match to_sfnt(&bad) {
                Ok(Some(sfnt)) => assert!(sfnt.len() < 1 << 20),
                Ok(None) => {}
                Err(_) => refused += 1,
            }
        }
    }
    assert!(refused > 10_000, "{refused}");
}

#[test]
fn a_huge_claimed_size_is_refused_before_anything_is_allocated() {
    let mut bomb = read("MutatorSansLightCondensed.woff");
    let orig = 44 + 12;
    bomb[orig..orig + 4].copy_from_slice(&u32::MAX.to_be_bytes());
    assert!(to_sfnt(&bomb).unwrap_err().contains("256 MB"));
}

#[test]
fn web_fonts_can_be_inspected_like_any_other_font() {
    let ttf = inspect_font(&fixture("MutatorSansLightCondensed.ttf"), 0).unwrap();
    for name in [
        "MutatorSansLightCondensed.woff",
        "MutatorSansLightCondensed.woff2",
        "MutatorSansLightCondensed.otf.woff2",
    ] {
        let web = inspect_font(&fixture(name), 0).unwrap();
        assert_eq!((web.family.as_str(), web.glyphs), (ttf.family.as_str(), ttf.glyphs));
    }
}

#[test]
#[ignore = "needs ZFS_WEB_CORPUS pointing at a folder of .woff and .woff2 files, and ZFS_WEB_OUT for the unpacked fonts"]
fn every_web_font_in_the_corpus_unpacks() {
    let dir = PathBuf::from(std::env::var("ZFS_WEB_CORPUS").unwrap());
    let out = PathBuf::from(std::env::var("ZFS_WEB_OUT").unwrap());
    let mut count = 0;
    for entry in std::fs::read_dir(&dir).unwrap().flatten() {
        let path = entry.path();
        let bytes = std::fs::read(&path).unwrap();
        if web_format(&bytes).is_none() {
            continue;
        }
        let sfnt = to_sfnt(&bytes).unwrap_or_else(|e| panic!("{}: {e}", path.display())).unwrap();
        FontRef::new(&sfnt).unwrap();
        std::fs::write(out.join(path.file_name().unwrap()).with_extension("ttf"), sfnt).unwrap();
        count += 1;
    }
    assert!(count > 0);
}

fn collection(fonts: &[Vec<u8>]) -> Vec<u8> {
    let header = 12 + 4 * fonts.len();
    let mut out = Vec::new();
    out.extend_from_slice(b"ttcf\0\x01\0\0");
    out.extend_from_slice(&(fonts.len() as u32).to_be_bytes());
    let mut at = header.next_multiple_of(4);
    for f in fonts {
        out.extend_from_slice(&(at as u32).to_be_bytes());
        at += f.len().next_multiple_of(4);
    }
    out.resize(header.next_multiple_of(4), 0);
    for f in fonts {
        let base = out.len() as u32;
        let mut f = f.clone();
        let tables = u16::from_be_bytes([f[4], f[5]]) as usize;
        for i in 0..tables {
            let o = 12 + 16 * i + 8;
            let offset = u32::from_be_bytes(f[o..o + 4].try_into().unwrap()) + base;
            f[o..o + 4].copy_from_slice(&offset.to_be_bytes());
        }
        out.extend_from_slice(&f);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    out
}

#[test]
fn every_face_of_a_collection_can_be_listed_and_opened() {
    let dir = std::env::temp_dir().join(format!("zfs-ttc-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let ttc = dir.join("Both.ttc");
    std::fs::write(
        &ttc,
        collection(&[read("MutatorSansLightCondensed.ttf"), read("MutatorSansLightCondensed.otf")]),
    )
    .unwrap();
    let first = inspect_font(&ttc, 0).unwrap();
    assert_eq!((first.faces.len(), first.outlines, first.index), (2, "truetype", 0));
    let second = inspect_font(&ttc, 1).unwrap();
    assert_eq!((second.outlines, second.index), ("postscript", 1));
    let ufo = dir.join("Second.ufo");
    let report = import_font(&ttc, 1, &ufo).unwrap();
    assert_eq!(report.glyphs, second.glyphs);
    assert!(ufo.join("glyphs/A_.glif").is_file());
    assert!(inspect_font(&ttc, 2).is_err());
    assert!(inspect_font(&fixture("MutatorSansLightCondensed.ttf"), 0).unwrap().faces.is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}
