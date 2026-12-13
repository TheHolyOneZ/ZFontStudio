use read_fonts::tables::gpos::{PairPos, PositionSubtables};
use read_fonts::types::Tag;
use read_fonts::{FontRef, TableProvider};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

type Kerning = BTreeMap<String, BTreeMap<String, f64>>;

fn kern_lookups(font: &FontRef) -> Option<BTreeSet<u16>> {
    let gpos = font.gpos().ok()?;
    let features = gpos.feature_list().ok()?;
    let mut out = BTreeSet::new();
    let kern = Tag::new(b"kern");
    for record in features.feature_records() {
        if record.feature_tag() != kern {
            continue;
        }
        if let Ok(feature) = record.feature(features.offset_data()) {
            out.extend(feature.lookup_list_indices().iter().map(|i| i.get()));
        }
    }
    Some(out)
}

fn apply_pair_pos(
    sub: &PairPos,
    sums: &mut HashMap<(u32, u32), i64>,
    claimed_first: &mut HashSet<u32>,
    claimed_pair: &mut HashSet<(u32, u32)>,
) {
    match sub {
        PairPos::Format1(table) => {
            let Ok(coverage) = table.coverage() else { return };
            let sets = table.pair_sets();
            for (i, first) in coverage.iter().enumerate() {
                let first = first.to_u32();
                if claimed_first.contains(&first) {
                    continue;
                }
                let Ok(set) = sets.get(i) else { continue };
                for record in set.pair_value_records().iter().flatten() {
                    let second = record.second_glyph().to_u32();
                    if !claimed_pair.insert((first, second)) {
                        continue;
                    }
                    if let Some(v) = record.value_record1().x_advance() {
                        *sums.entry((first, second)).or_default() += v as i64;
                    }
                }
            }
        }
        PairPos::Format2(table) => {
            let (Ok(coverage), Ok(class1), Ok(class2)) = (table.coverage(), table.class_def1(), table.class_def2()) else {
                return;
            };
            let mut members: HashMap<u32, Vec<u32>> = HashMap::new();
            for (glyph, class) in class2.iter() {
                members.entry(class).or_default().push(glyph.to_u32());
            }
            let records = table.class1_records();
            let count = table.class2_count();
            for first in coverage.iter() {
                let first32 = first.to_u32();
                if !claimed_first.insert(first32) {
                    continue;
                }
                let c1 = class1.get(first);
                let Ok(row) = records.get(c1 as usize) else { continue };
                let cells = row.class2_records();
                for c2 in 1..count {
                    let Ok(cell) = cells.get(c2 as usize) else { continue };
                    let Some(v) = cell.value_record1().x_advance() else { continue };
                    if v == 0 {
                        continue;
                    }
                    for &second in members.get(&(c2 as u32)).map(Vec::as_slice).unwrap_or(&[]) {
                        if claimed_pair.insert((first32, second)) {
                            *sums.entry((first32, second)).or_default() += v as i64;
                        }
                    }
                }
            }
        }
        _ => {}
    }
}

#[derive(Debug, Default, PartialEq)]
pub struct ImportedKerning {
    pub groups: BTreeMap<String, Vec<String>>,
    pub pairs: Kerning,
}

fn group_by_signature(signatures: BTreeMap<u32, Vec<(u32, i64)>>) -> Vec<Vec<u32>> {
    let mut by: HashMap<Vec<(u32, i64)>, Vec<u32>> = HashMap::new();
    for (glyph, mut signature) in signatures {
        signature.sort_unstable();
        by.entry(signature).or_default().push(glyph);
    }
    let mut out: Vec<Vec<u32>> = by.into_values().collect();
    for g in &mut out {
        g.sort_unstable();
    }
    out.sort();
    out
}

pub fn compress(sums: &HashMap<(u32, u32), i64>, names: &[String]) -> ImportedKerning {
    let mut rows: BTreeMap<u32, Vec<(u32, i64)>> = BTreeMap::new();
    let mut cols: BTreeMap<u32, Vec<(u32, i64)>> = BTreeMap::new();
    for (&(l, r), &v) in sums {
        if v == 0 || names.get(l as usize).is_none() || names.get(r as usize).is_none() {
            continue;
        }
        rows.entry(l).or_default().push((r, v));
        cols.entry(r).or_default().push((l, v));
    }
    let left = group_by_signature(rows);
    let right = group_by_signature(cols);
    let mut out = ImportedKerning::default();
    let label = |members: &[u32], prefix: &str, out: &mut ImportedKerning| -> String {
        let first = &names[members[0] as usize];
        if members.len() == 1 {
            return first.clone();
        }
        let mut name = format!("{prefix}{first}");
        let mut n = 2;
        while out.groups.contains_key(&name) {
            name = format!("{prefix}{first}.{n}");
            n += 1;
        }
        out.groups
            .insert(name.clone(), members.iter().map(|&g| names[g as usize].clone()).collect());
        name
    };
    let left_names: Vec<String> = left.iter().map(|m| label(m, "public.kern1.", &mut out)).collect();
    let right_names: Vec<String> = right.iter().map(|m| label(m, "public.kern2.", &mut out)).collect();
    let right_of: HashMap<u32, usize> = right.iter().enumerate().flat_map(|(i, m)| m.iter().map(move |&g| (g, i))).collect();
    for (i, members) in left.iter().enumerate() {
        let lead = members[0];
        let mut row: BTreeMap<String, f64> = BTreeMap::new();
        for (&(l, r), &v) in sums {
            if l != lead || v == 0 {
                continue;
            }
            if let Some(&j) = right_of.get(&r) {
                row.insert(right_names[j].clone(), v as f64);
            }
        }
        if !row.is_empty() {
            out.pairs.insert(left_names[i].clone(), row);
        }
    }
    out
}

pub fn gpos_kerning(font: &FontRef, names: &[String]) -> ImportedKerning {
    let empty = ImportedKerning::default();
    let Some(indices) = kern_lookups(font) else { return empty };
    let Ok(gpos) = font.gpos() else { return empty };
    let Ok(list) = gpos.lookup_list() else { return empty };
    let lookups = list.lookups();
    let mut sums: HashMap<(u32, u32), i64> = HashMap::new();
    for index in indices {
        let Ok(lookup) = lookups.get(index as usize) else { continue };
        let Ok(PositionSubtables::Pair(subtables)) = lookup.subtables() else {
            continue;
        };
        let mut claimed_first = HashSet::new();
        let mut claimed_pair = HashSet::new();
        for sub in subtables.iter().flatten() {
            apply_pair_pos(&sub, &mut sums, &mut claimed_first, &mut claimed_pair);
        }
    }
    compress(&sums, names)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identical_rows_and_columns_become_groups_and_the_values_stay_exact() {
        let names: Vec<String> = ["A", "Aacute", "V", "W", "T", "o", "oacute"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let mut sums = HashMap::new();
        for l in [0, 1] {
            for r in [2, 3] {
                sums.insert((l, r), -80);
            }
        }
        sums.insert((4, 5), -60);
        sums.insert((4, 6), -60);
        sums.insert((0, 5), 0);
        let k = compress(&sums, &names);
        assert_eq!(k.groups.get("public.kern1.A"), Some(&vec!["A".to_string(), "Aacute".to_string()]));
        assert_eq!(k.groups.get("public.kern2.V"), Some(&vec!["V".to_string(), "W".to_string()]));
        assert_eq!(k.groups.get("public.kern2.o"), Some(&vec!["o".to_string(), "oacute".to_string()]));
        assert_eq!(k.pairs["public.kern1.A"]["public.kern2.V"], -80.0);
        assert_eq!(k.pairs["T"]["public.kern2.o"], -60.0);
        assert_eq!(k.pairs.values().map(BTreeMap::len).sum::<usize>(), 2);
    }

    #[test]
    fn an_exception_splits_its_glyph_into_its_own_row() {
        let names: Vec<String> = ["A", "Aacute", "V"].iter().map(|s| s.to_string()).collect();
        let sums = HashMap::from([((0, 2), -80), ((1, 2), -40)]);
        let k = compress(&sums, &names);
        assert!(k.groups.is_empty());
        assert_eq!(k.pairs["A"]["V"], -80.0);
        assert_eq!(k.pairs["Aacute"]["V"], -40.0);
    }
}
