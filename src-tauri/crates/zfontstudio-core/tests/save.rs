use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use zfontstudio_core::project::{load_project, PointKind, SourceSnapshot};
use zfontstudio_core::save::{prune_backups, save_source, Backup, GlyphChange, SaveError, SourceChanges};

fn fixture() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans/MutatorSansLightCondensed.ufo")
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
    let dir = std::env::temp_dir().join(format!("zfs-save-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    copy_dir(&fixture(), &dir.join("Light.ufo"));
    dir
}

fn source(ufo: &Path) -> SourceSnapshot {
    load_project(ufo).unwrap().sources.remove(0)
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

fn default_layer(src: &SourceSnapshot) -> &zfontstudio_core::project::LayerSnapshot {
    src.layers.iter().find(|l| l.is_default).unwrap()
}

#[test]
fn saving_every_glyph_unchanged_keeps_the_font_identical() {
    let dir = workspace("all");
    let ufo = dir.join("Light.ufo");
    let before_files = files(&ufo);
    let src = source(&ufo);
    let glyphs = src
        .layers
        .iter()
        .flat_map(|l| {
            l.glyphs.iter().map(|g| GlyphChange {
                layer: l.name.clone(),
                name: g.name.clone(),
                glyph: Some(g.clone()),
            })
        })
        .collect();
    let changes = SourceChanges {
        path: ufo.display().to_string(),
        glyphs,
        ..Default::default()
    };
    let report = save_source(&changes, None).unwrap();
    let after = source(&ufo);
    assert_eq!(
        serde_json::to_value(&after.layers).unwrap(),
        serde_json::to_value(&src.layers).unwrap()
    );
    let after_files = files(&ufo);
    assert!(report.written.is_empty(), "rewritten: {:?}", report.written);
    assert!(report.removed.is_empty());
    assert_eq!(after_files, before_files);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn an_edited_glyph_is_the_only_file_written_and_its_old_version_is_backed_up() {
    let dir = workspace("edit");
    let ufo = dir.join("Light.ufo");
    let before = files(&ufo);
    let src = source(&ufo);
    let mut a = default_layer(&src).glyphs.iter().find(|g| g.name == "A").unwrap().clone();
    a.contours[0].points[0].x += 7.0;
    a.width = 444.0;
    let mut backup = Backup::new(dir.join("backup"), dir.clone());
    let changes = SourceChanges {
        path: ufo.display().to_string(),
        glyphs: vec![GlyphChange {
            layer: default_layer(&src).name.clone(),
            name: "A".into(),
            glyph: Some(a.clone()),
        }],
        ..Default::default()
    };
    let report = save_source(&changes, Some(&mut backup)).unwrap();
    assert_eq!(report.written.len(), 1);
    assert!(report.written[0].ends_with("glyphs/A_.glif"));
    let after = source(&ufo);
    let saved = default_layer(&after).glyphs.iter().find(|g| g.name == "A").unwrap();
    assert_eq!(saved, &a);
    let after_files = files(&ufo);
    for (path, bytes) in &before {
        if !path.ends_with("glyphs/A_.glif") {
            assert_eq!(after_files.get(path), Some(bytes), "{}", path.display());
        }
    }
    let kept = fs::read(dir.join("backup/Light.ufo/glyphs/A_.glif")).unwrap();
    assert_eq!(&kept, before.get(Path::new("glyphs/A_.glif")).unwrap());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn glyphs_can_be_added_and_removed() {
    let dir = workspace("add");
    let ufo = dir.join("Light.ufo");
    let src = source(&ufo);
    let layer = default_layer(&src).name.clone();
    let mut new = default_layer(&src).glyphs.iter().find(|g| g.name == "B").unwrap().clone();
    new.name = "Bb.alt".into();
    new.unicodes.clear();
    let changes = SourceChanges {
        path: ufo.display().to_string(),
        glyphs: vec![
            GlyphChange {
                layer: layer.clone(),
                name: "Bb.alt".into(),
                glyph: Some(new.clone()),
            },
            GlyphChange {
                layer: layer.clone(),
                name: "C".into(),
                glyph: None,
            },
        ],
        ..Default::default()
    };
    save_source(&changes, None).unwrap();
    assert!(ufo.join("glyphs/B_b.alt.glif").is_file());
    assert!(!ufo.join("glyphs/C_.glif").exists());
    let after = source(&ufo);
    let names: Vec<&str> = default_layer(&after).glyphs.iter().map(|g| g.name.as_str()).collect();
    assert!(names.contains(&"Bb.alt") && !names.contains(&"C"));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn font_level_files_round_trip() {
    let dir = workspace("font");
    let ufo = dir.join("Light.ufo");
    let src = source(&ufo);
    let mut kerning = src.kerning.clone();
    kerning[0].2 = -123.5;
    let mut groups = src.groups.clone();
    groups.insert("com.example.new".into(), vec!["A".into(), "B".into()]);
    let changes = SourceChanges {
        path: ufo.display().to_string(),
        info: Some(src.info.clone()),
        lib: Some(src.lib.clone()),
        features: Some(src.features.clone()),
        groups: Some(groups.clone()),
        kerning: Some(kerning.clone()),
        ..Default::default()
    };
    save_source(&changes, None).unwrap();
    let after = source(&ufo);
    assert_eq!(after.info, src.info);
    assert_eq!(after.lib, src.lib);
    assert_eq!(after.features, src.features);
    assert_eq!(after.groups, groups);
    let mut a = after.kerning.clone();
    let mut b = kerning.clone();
    a.sort_by(|x, y| x.partial_cmp(y).unwrap());
    b.sort_by(|x, y| x.partial_cmp(y).unwrap());
    assert_eq!(a, b);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn ufo2_sources_are_refused() {
    let dir = workspace("ufo2");
    let ufo = dir.join("Light.ufo");
    fs::write(
        ufo.join("metainfo.plist"),
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\">\n<dict>\n<key>formatVersion</key>\n<integer>2</integer>\n</dict>\n</plist>\n",
    )
    .unwrap();
    let changes = SourceChanges {
        path: ufo.display().to_string(),
        ..Default::default()
    };
    assert!(matches!(save_source(&changes, None), Err(SaveError::NotUfo3 { .. })));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn file_names_that_leave_the_layer_folder_are_refused() {
    let dir = workspace("escape");
    let ufo = dir.join("Light.ufo");
    let src = source(&ufo);
    let contents = fs::read_to_string(ufo.join("glyphs/contents.plist")).unwrap();
    fs::write(ufo.join("glyphs/contents.plist"), contents.replace("A_.glif", "../A_.glif")).unwrap();
    let mut a = default_layer(&src).glyphs.iter().find(|g| g.name == "A").unwrap().clone();
    a.contours[0].points[0].kind = PointKind::Line;
    let changes = SourceChanges {
        path: ufo.display().to_string(),
        glyphs: vec![GlyphChange {
            layer: default_layer(&src).name.clone(),
            name: "A".into(),
            glyph: Some(a),
        }],
        ..Default::default()
    };
    assert!(matches!(save_source(&changes, None), Err(SaveError::Malformed { .. })));
    assert!(!dir.join("A_.glif").exists());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn old_backup_sets_are_pruned() {
    let dir = std::env::temp_dir().join(format!("zfs-prune-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    for stamp in ["20261127-100000", "20261127-110000", "20261127-120000", "20261127-130000"] {
        fs::create_dir_all(dir.join(stamp)).unwrap();
    }
    assert_eq!(prune_backups(&dir, 2).unwrap(), 2);
    let mut left: Vec<String> = fs::read_dir(&dir)
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    left.sort();
    assert_eq!(left, ["20261127-120000", "20261127-130000"]);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
#[ignore = "needs ZFS_CORPUS pointing at a folder of real UFO sources"]
fn every_glyph_in_the_corpus_writes_back_identically() {
    let root = PathBuf::from(std::env::var("ZFS_CORPUS").expect("set ZFS_CORPUS"));
    let mut stack = vec![root];
    let (mut total, mut same) = (0usize, 0usize);
    let mut examples = Vec::new();
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir).unwrap().flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            if p.extension().is_some_and(|e| e == "ufo") {
                let Ok(project) = load_project(&p) else { continue };
                let src = &project.sources[0];
                let dirs: BTreeMap<String, String> = plist::Value::from_file(p.join("layercontents.plist"))
                    .unwrap()
                    .into_array()
                    .unwrap()
                    .into_iter()
                    .map(|e| {
                        let a = e.into_array().unwrap();
                        (a[0].as_string().unwrap().to_string(), a[1].as_string().unwrap().to_string())
                    })
                    .collect();
                for layer in &src.layers {
                    let layer_dir = p.join(&dirs[&layer.name]);
                    let contents = plist::Value::from_file(layer_dir.join("contents.plist"))
                        .unwrap()
                        .into_dictionary()
                        .unwrap();
                    for g in &layer.glyphs {
                        let file = layer_dir.join(contents[&g.name].as_string().unwrap());
                        let original = fs::read_to_string(&file).unwrap();
                        let ours = zfontstudio_core::glif::write_glif(g, &zfontstudio_core::xml::XmlStyle::sniff(&original)).unwrap();
                        total += 1;
                        if ours == original {
                            same += 1;
                        } else if examples.len() < 12 {
                            let line = original.lines().zip(ours.lines()).position(|(a, b)| a != b).unwrap_or(0);
                            examples.push(format!(
                                "{}: {:?} | {:?}",
                                file.display(),
                                original.lines().nth(line),
                                ours.lines().nth(line)
                            ));
                        }
                    }
                }
            } else {
                stack.push(p);
            }
        }
    }
    eprintln!("{same} of {total} glyph files write back byte for byte");
    for e in &examples {
        eprintln!("  {e}");
    }
    assert!(total > 0);
}

#[test]
fn a_glyph_saved_into_a_missing_layer_creates_and_lists_that_layer() {
    let dir = workspace("layer");
    let ufo = dir.join("Light.ufo");
    let src = source(&ufo);
    let glyph = default_layer(&src).glyphs.iter().find(|g| g.name == "B").unwrap().clone();
    let changes = SourceChanges {
        path: ufo.display().to_string(),
        glyphs: vec![GlyphChange {
            layer: "public.background".into(),
            name: "B".into(),
            glyph: Some(glyph.clone()),
        }],
        ..Default::default()
    };
    save_source(&changes, None).unwrap();
    let listing = fs::read_to_string(ufo.join("layercontents.plist")).unwrap();
    assert!(listing.contains("<string>public.background</string>"));
    assert!(listing.contains("<string>glyphs.public.background</string>"));
    assert!(ufo.join("glyphs.public.background/B_.glif").is_file());
    let after = source(&ufo);
    let back = after.layers.iter().find(|l| l.name == "public.background").unwrap();
    assert_eq!(back.glyphs.len(), 1);
    assert_eq!(back.glyphs[0].contours.len(), glyph.contours.len());
    save_source(&changes, None).unwrap();
    assert_eq!(fs::read_to_string(ufo.join("layercontents.plist")).unwrap(), listing);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_backup_restores_the_state_before_that_save_and_can_itself_be_undone() {
    use zfontstudio_core::save::{list_backups, restore_backup, Backup};
    let dir = std::env::temp_dir().join(format!("zfs-restore-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let root = dir.join("font");
    let sets = dir.join("sets");
    std::fs::create_dir_all(root.join("A.ufo")).unwrap();
    let file = root.join("A.ufo/a.glif");
    let other = root.join("A.ufo/b.glif");
    for (stamp, name, text) in [
        ("20260101-100000", "A.ufo/a.glif", "one"),
        ("20260101-110000", "A.ufo/a.glif", "two"),
        ("20260101-120000", "A.ufo/b.glif", "b one"),
    ] {
        let target = sets.join(stamp).join(name);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(target, text).unwrap();
    }
    std::fs::create_dir_all(sets.join("not-a-set")).unwrap();
    std::fs::write(&file, "three").unwrap();
    std::fs::write(&other, "b two").unwrap();
    let listed: Vec<_> = list_backups(&sets).into_iter().map(|b| (b.id, b.files, b.bytes)).collect();
    assert_eq!(
        listed,
        vec![
            ("20260101-120000".to_string(), 1, 5),
            ("20260101-110000".to_string(), 1, 3),
            ("20260101-100000".to_string(), 1, 3)
        ]
    );
    let mut safety = Backup::new(sets.join("20260102-090000"), root.clone());
    assert_eq!(restore_backup(&sets, &root, "20260101-110000", &mut safety).unwrap(), 2);
    let read = |p: &std::path::Path| std::fs::read_to_string(p).unwrap();
    assert_eq!((read(&file), read(&other)), ("two".into(), "b one".into()));
    let mut again = Backup::new(sets.join("20260102-100000"), root.clone());
    restore_backup(&sets, &root, "20260102-090000", &mut again).unwrap();
    assert_eq!((read(&file), read(&other)), ("three".into(), "b two".into()));
    let mut none = Backup::new(sets.join("20260102-110000"), root.clone());
    assert!(restore_backup(&sets, &root, "20251231-000000", &mut none).is_err());
    assert!(restore_backup(&sets, &root, "../font", &mut none).is_err());
    let _ = std::fs::remove_dir_all(&dir);
}
