use kurbo::{BezPath, CubicBez, ParamCurve, ParamCurveDeriv, PathSeg, Point, Shape};

pub const MAX_STEMS: usize = 23;
const GHOST_TOP: f64 = -20.0;
const GHOST_BOTTOM: f64 = -21.0;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct GlobalHints {
    pub blue_values: Vec<f64>,
    pub other_blues: Vec<f64>,
    pub std_hw: Option<f64>,
    pub std_vw: Option<f64>,
    pub stem_snap_h: Vec<f64>,
    pub stem_snap_v: Vec<f64>,
    pub blue_scale: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct GlyphHints {
    pub h: Vec<(f64, f64)>,
    pub v: Vec<(f64, f64)>,
}

impl GlyphHints {
    pub fn is_empty(&self) -> bool {
        self.h.is_empty() && self.v.is_empty()
    }
}

pub struct Reference<'a> {
    pub ch: char,
    pub path: &'a BezPath,
}

#[derive(Debug, Clone, Copy)]
struct Edge {
    pos: f64,
    lo: f64,
    hi: f64,
    ink_after: bool,
}

fn bounds(path: &BezPath) -> Option<kurbo::Rect> {
    (!path.elements().is_empty()).then(|| path.bounding_box())
}

fn extent_near(seg: &PathSeg, axis: usize, at: f64, fuzz: f64) -> Option<(f64, f64)> {
    let mut lo = f64::INFINITY;
    let mut hi = f64::NEG_INFINITY;
    for i in 0..=24 {
        let p = seg.eval(i as f64 / 24.0);
        let (along, across) = if axis == 1 { (p.y, p.x) } else { (p.x, p.y) };
        if (along - at).abs() <= fuzz {
            lo = lo.min(across);
            hi = hi.max(across);
        }
    }
    (lo <= hi).then_some((lo, hi))
}

fn tangent(seg: &PathSeg, t: f64) -> Point {
    let d = match seg {
        PathSeg::Line(l) => l.p1 - l.p0,
        PathSeg::Quad(q) => q.deriv().eval(t).to_vec2(),
        PathSeg::Cubic(c) => {
            let v = c.deriv().eval(t).to_vec2();
            if v.hypot() >= 1e-9 {
                v
            } else if t < 0.5 {
                c.p2 - c.p0
            } else {
                c.p3 - c.p1
            }
        }
    };
    Point::new(d.x, d.y)
}

fn edges(path: &BezPath, axis: usize, min_len: f64, fuzz: f64) -> Vec<Edge> {
    let mut out = Vec::new();
    let pick = |p: Point| if axis == 1 { p.y } else { p.x };
    let cross = |p: Point| if axis == 1 { p.x } else { p.y };
    for seg in path.segments() {
        match seg {
            PathSeg::Line(l) => {
                if (pick(l.p0) - pick(l.p1)).abs() < 0.5 {
                    let (a, b) = (cross(l.p0), cross(l.p1));
                    if (a - b).abs() >= min_len {
                        let forward = b > a;
                        out.push(Edge {
                            pos: (pick(l.p0) + pick(l.p1)) / 2.0,
                            lo: a.min(b),
                            hi: a.max(b),
                            ink_after: if axis == 1 { forward } else { !forward },
                        });
                    }
                }
            }
            _ => {
                let s = match seg {
                    PathSeg::Quad(q) => PathSeg::Cubic(q.raise()),
                    other => other,
                };
                let c: CubicBez = match s {
                    PathSeg::Cubic(c) => c,
                    _ => continue,
                };
                let mut ts = vec![0.0, 1.0];
                let (a, b, cc, d) = (pick(c.p0), pick(c.p1), pick(c.p2), pick(c.p3));
                let qa = -a + 3.0 * b - 3.0 * cc + d;
                let qb = 2.0 * (a - 2.0 * b + cc);
                let qc = b - a;
                if qa.abs() < 1e-9 {
                    if qb.abs() > 1e-9 {
                        ts.push(-qc / qb);
                    }
                } else {
                    let disc = qb * qb - 4.0 * qa * qc;
                    if disc >= 0.0 {
                        let r = disc.sqrt();
                        ts.push((-qb + r) / (2.0 * qa));
                        ts.push((-qb - r) / (2.0 * qa));
                    }
                }
                for t in ts {
                    if !(0.0..=1.0).contains(&t) {
                        continue;
                    }
                    let d = tangent(&s, t);
                    let along = if axis == 1 { d.y } else { d.x };
                    let acr = if axis == 1 { d.x } else { d.y };
                    if acr.abs() < 1e-9 || along.abs() > acr.abs() * 0.02 {
                        continue;
                    }
                    let pos = pick(c.eval(t));
                    let Some((lo, hi)) = extent_near(&s, axis, pos, fuzz) else {
                        continue;
                    };
                    if hi - lo < min_len * 0.5 {
                        continue;
                    }
                    let forward = acr > 0.0;
                    out.push(Edge {
                        pos,
                        lo,
                        hi,
                        ink_after: if axis == 1 { forward } else { !forward },
                    });
                }
            }
        }
    }
    out.sort_by(|a, b| a.pos.total_cmp(&b.pos).then(a.lo.total_cmp(&b.lo)));
    let mut merged: Vec<Edge> = Vec::new();
    for e in out {
        if let Some(m) = merged
            .iter_mut()
            .find(|m| m.ink_after == e.ink_after && (m.pos - e.pos).abs() <= 0.5 && e.lo <= m.hi + 1.0 && e.hi >= m.lo - 1.0)
        {
            m.lo = m.lo.min(e.lo);
            m.hi = m.hi.max(e.hi);
        } else {
            merged.push(e);
        }
    }
    merged
}

fn overlap(a: &Edge, b: &Edge) -> f64 {
    (a.hi.min(b.hi) - a.lo.max(b.lo)).max(0.0)
}

fn in_zone(y: f64, zones: &[f64], fuzz: f64) -> bool {
    zones.chunks(2).any(|z| z.len() == 2 && y >= z[0] - fuzz && y <= z[1] + fuzz)
}

#[derive(Debug, Clone, Copy)]
struct Candidate {
    start: f64,
    width: f64,
    score: f64,
}

impl Candidate {
    fn span(&self) -> (f64, f64) {
        if self.width == GHOST_TOP {
            (self.start - 20.0, self.start)
        } else if self.width == GHOST_BOTTOM {
            (self.start - 21.0, self.start)
        } else {
            (self.start, self.start + self.width)
        }
    }
}

fn choose(mut cands: Vec<Candidate>) -> Vec<(f64, f64)> {
    cands.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut chosen: Vec<Candidate> = Vec::new();
    for c in cands {
        if chosen.len() >= MAX_STEMS {
            break;
        }
        let (a0, a1) = c.span();
        if chosen.iter().all(|o| {
            let (b0, b1) = o.span();
            a1 < b0 || a0 > b1
        }) {
            chosen.push(c);
        }
    }
    chosen.sort_by(|a, b| a.span().0.total_cmp(&b.span().0));
    chosen.into_iter().map(|c| (c.start, c.width)).collect()
}

fn stems(es: &[Edge], max_stem: f64, snaps: &[f64], zones: Option<(&[f64], &[f64])>, fuzz: f64) -> Vec<(f64, f64)> {
    let mut cands = Vec::new();
    let mut paired = vec![false; es.len()];
    for (i, low) in es.iter().enumerate() {
        if !low.ink_after {
            continue;
        }
        let mut best: Option<(usize, f64)> = None;
        for (j, high) in es.iter().enumerate() {
            if high.ink_after || high.pos <= low.pos {
                continue;
            }
            let w = high.pos - low.pos;
            if w > max_stem || w < 1.0 {
                continue;
            }
            let ov = overlap(low, high);
            if ov < 0.3 * (low.hi - low.lo).min(high.hi - high.lo) || ov <= 0.0 {
                continue;
            }
            if best.is_none_or(|(k, _)| w < es[k].pos - low.pos) {
                best = Some((j, ov));
            }
        }
        if let Some((j, ov)) = best {
            let w = es[j].pos - low.pos;
            let snap = snaps.iter().any(|s| (s - w).abs() <= 2.0);
            cands.push(Candidate {
                start: low.pos,
                width: w,
                score: ov * if snap { 1.5 } else { 1.0 },
            });
            paired[i] = true;
            paired[j] = true;
        }
    }
    if let Some((top, bottom)) = zones {
        for (i, e) in es.iter().enumerate() {
            if paired[i] {
                continue;
            }
            let len = e.hi - e.lo;
            if !e.ink_after && in_zone(e.pos, top, fuzz) {
                cands.push(Candidate {
                    start: e.pos,
                    width: GHOST_TOP,
                    score: len * 0.5,
                });
            } else if e.ink_after && in_zone(e.pos, bottom, fuzz) {
                cands.push(Candidate {
                    start: e.pos + 21.0,
                    width: GHOST_BOTTOM,
                    score: len * 0.5,
                });
            }
        }
    }
    choose(cands)
}

pub fn glyph_hints(path: &BezPath, global: &GlobalHints, upm: f64) -> GlyphHints {
    if path.elements().is_empty() {
        return GlyphHints::default();
    }
    let min_len = (upm * 0.008).max(3.0);
    let fuzz = (upm * 0.002).max(1.0);
    let max_h = upm * 0.3;
    let max_v = upm * 0.4;
    let mut top = Vec::new();
    let mut bottom = Vec::new();
    for (i, z) in global.blue_values.chunks(2).enumerate() {
        if z.len() == 2 {
            if i == 0 {
                bottom.extend_from_slice(z);
            } else {
                top.extend_from_slice(z);
            }
        }
    }
    bottom.extend_from_slice(&global.other_blues);
    let h = stems(
        &edges(path, 1, min_len, fuzz),
        max_h,
        &global.stem_snap_h,
        Some((&top, &bottom)),
        fuzz,
    );
    let v = stems(&edges(path, 0, min_len, fuzz), max_v, &global.stem_snap_v, None, fuzz);
    GlyphHints { h, v }
}

fn run_at(path: &BezPath, axis: usize, at: f64, from: f64, upward: bool) -> Option<f64> {
    let mut hits = Vec::new();
    for seg in path.segments() {
        let cubic = match seg {
            PathSeg::Line(l) => CubicBez::new(l.p0, l.p0.lerp(l.p1, 1.0 / 3.0), l.p0.lerp(l.p1, 2.0 / 3.0), l.p1),
            PathSeg::Quad(q) => q.raise(),
            PathSeg::Cubic(c) => c,
        };
        let steps = 64;
        let mut prev = cubic.eval(0.0);
        for i in 1..=steps {
            let p = cubic.eval(i as f64 / steps as f64);
            let (a, b) = if axis == 1 { (prev.x, p.x) } else { (prev.y, p.y) };
            if (a - at) * (b - at) <= 0.0 && (a - b).abs() > 1e-9 {
                let t = (at - a) / (b - a);
                let v = if axis == 1 {
                    prev.y + (p.y - prev.y) * t
                } else {
                    prev.x + (p.x - prev.x) * t
                };
                hits.push(v);
            }
            prev = p;
        }
    }
    hits.sort_by(f64::total_cmp);
    hits.dedup_by(|a, b| (*a - *b).abs() < 0.01);
    if upward {
        let start = hits.iter().position(|&v| v >= from - 0.5)?;
        let end = hits.get(start + 1)?;
        Some(end - hits[start])
    } else {
        let idx = hits.iter().rposition(|&v| v <= from + 0.5)?;
        let below = hits.get(idx.checked_sub(1)?)?;
        Some(hits[idx] - below)
    }
}

fn rounded(v: f64) -> f64 {
    v.round()
}

fn push_zone(out: &mut Vec<(f64, f64)>, flat: Option<f64>, overshoot: Option<f64>) {
    let (Some(f), Some(o)) = (flat, overshoot) else {
        if let Some(f) = flat {
            out.push((rounded(f), rounded(f)));
        }
        return;
    };
    let (a, b) = if o < f { (o, f) } else { (f, o) };
    out.push((rounded(a), rounded(b)));
}

fn snap_list(values: Vec<f64>, standard: Option<f64>) -> Vec<f64> {
    let mut v: Vec<f64> = values.into_iter().filter(|x| *x > 0.0).map(rounded).collect();
    if let Some(s) = standard {
        v.push(s);
    }
    v.sort_by(f64::total_cmp);
    v.dedup();
    v.truncate(12);
    v
}

pub fn global_hints(refs: &[Reference], upm: f64) -> GlobalHints {
    let get = |c: char| refs.iter().find(|r| r.ch == c).map(|r| r.path);
    let ymin = |c: char| get(c).and_then(bounds).map(|b| b.y0);
    let ymax = |c: char| get(c).and_then(bounds).map(|b| b.y1);
    let first = |cs: &[char], f: &dyn Fn(char) -> Option<f64>| cs.iter().find_map(|&c| f(c));

    let mut bottom_zones = Vec::new();
    let mut top_zones = Vec::new();
    let flat_base = first(&['H', 'x', 'n', 'E', 'z'], &ymin);
    let round_base = first(&['o', 'O'], &ymin);
    push_zone(&mut bottom_zones, flat_base.or(Some(0.0)), round_base);
    let x_height = first(&['x', 'z', 'v'], &ymax);
    push_zone(&mut top_zones, x_height, first(&['o', 'e'], &ymax));
    let cap = first(&['H', 'E', 'I'], &ymax);
    push_zone(&mut top_zones, cap, first(&['O', 'C'], &ymax));
    let asc = first(&['d', 'h', 'l', 'k', 'b'], &ymax);
    push_zone(&mut top_zones, asc, None);
    if let (Some(round), Some(c)) = (ymax('0'), cap) {
        if (round - c).abs() > upm * 0.02 {
            push_zone(&mut top_zones, first(&['1', '4', '7'], &ymax), Some(round));
        }
    }
    let mut other = Vec::new();
    let desc_flat = first(&['p', 'q'], &ymin);
    let desc_round = first(&['g', 'j'], &ymin);
    if desc_flat.is_some() {
        push_zone(&mut other, desc_flat, desc_round.filter(|r| desc_flat.is_some_and(|f| r < &f)));
    }

    let mut zones: Vec<(f64, f64)> = top_zones;
    zones.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut tops: Vec<(f64, f64)> = Vec::new();
    let base = bottom_zones.first().copied();
    for z in zones {
        let clash = |o: &(f64, f64)| z.0 <= o.1 + 3.0 && z.1 >= o.0 - 3.0;
        if tops.iter().any(clash) || base.is_some_and(|b| clash(&b)) {
            continue;
        }
        tops.push(z);
    }
    tops.truncate(6);
    let mut blue_values = Vec::new();
    if let Some(b) = base {
        blue_values.extend([b.0, b.1]);
    }
    for t in &tops {
        blue_values.extend([t.0, t.1]);
    }
    let mut other_blues = Vec::new();
    for o in other.iter().take(5) {
        if o.1 < base.map(|b| b.0 - 3.0).unwrap_or(f64::INFINITY) {
            other_blues.extend([o.0, o.1]);
        }
    }
    let max_zone = blue_values
        .chunks(2)
        .chain(other_blues.chunks(2))
        .map(|z| z[1] - z[0])
        .fold(0.0, f64::max);
    let blue_scale = (max_zone * 0.039625 >= 1.0).then(|| (0.99 / max_zone * 1e6).floor() / 1e6);

    let mid_x = x_height.unwrap_or(upm * 0.5) / 2.0;
    let mid_cap = cap.unwrap_or(upm * 0.7) / 2.0;
    let vstem = |c: char, at: f64| get(c).and_then(|p| bounds(p).and_then(|b| run_at(p, 0, at, b.x0, true)));
    let mut verticals = Vec::new();
    for (c, at) in [('l', mid_x), ('n', mid_x), ('i', mid_x * 0.8), ('I', mid_cap), ('H', mid_cap * 0.6)] {
        if let Some(w) = vstem(c, at) {
            if w > 1.0 && w < upm * 0.4 {
                verticals.push(w);
            }
        }
    }
    let hstem = |c: char| {
        get(c).and_then(|p| {
            let b = bounds(p)?;
            run_at(p, 1, (b.x0 + b.x1) / 2.0, b.y1, false)
        })
    };
    let mut horizontals = Vec::new();
    let mut crossbar = None;
    for c in ['o', 'O', 'e', 'z'] {
        if let Some(w) = hstem(c) {
            if w > 1.0 && w < upm * 0.3 {
                horizontals.push(w);
            }
        }
    }
    if let Some(p) = get('H') {
        if let Some(b) = bounds(p) {
            if let Some(w) = run_at(p, 1, (b.x0 + b.x1) / 2.0, (b.y0 + b.y1) / 2.0 + (b.y1 - b.y0) * 0.25, false) {
                if w > 1.0 && w < upm * 0.3 {
                    horizontals.insert(0, w);
                    crossbar = Some(rounded(w));
                }
            }
        }
    }
    let median = |v: &[f64]| {
        let mut s: Vec<f64> = v.iter().map(|x| rounded(*x)).collect();
        s.sort_by(f64::total_cmp);
        s.get(s.len() / 2).copied()
    };
    let std_vw = median(&verticals);
    let std_hw = crossbar.or_else(|| median(&horizontals));
    GlobalHints {
        blue_values,
        other_blues,
        std_hw,
        std_vw,
        stem_snap_h: snap_list(horizontals, std_hw),
        stem_snap_v: snap_list(verticals, std_vw),
        blue_scale,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kurbo::{Circle, Rect};

    fn rect(path: &mut BezPath, x0: f64, y0: f64, x1: f64, y1: f64) {
        path.move_to((x0, y0));
        path.line_to((x1, y0));
        path.line_to((x1, y1));
        path.line_to((x0, y1));
        path.close_path();
    }

    fn letter_h() -> BezPath {
        let mut p = BezPath::new();
        rect(&mut p, 50.0, 0.0, 130.0, 700.0);
        rect(&mut p, 470.0, 0.0, 550.0, 700.0);
        rect(&mut p, 130.0, 320.0, 470.0, 380.0);
        p
    }

    fn letter_o() -> BezPath {
        let outer = Circle::new((300.0, 250.0), 262.0).to_path(0.1);
        let mut inner = Circle::new((300.0, 250.0), 192.0).to_path(0.1);
        inner.apply_affine(kurbo::Affine::FLIP_X.then_translate((600.0, 0.0).into()));
        let mut p = outer;
        p.extend(inner);
        p
    }

    fn letter_x() -> BezPath {
        let mut p = BezPath::new();
        rect(&mut p, 40.0, 0.0, 120.0, 500.0);
        p
    }

    #[test]
    fn zones_and_standard_stems_come_from_reference_letters() {
        let (h, o, x) = (letter_h(), letter_o(), letter_x());
        let refs = [
            Reference { ch: 'H', path: &h },
            Reference { ch: 'o', path: &o },
            Reference { ch: 'x', path: &x },
        ];
        let g = global_hints(&refs, 1000.0);
        assert_eq!(&g.blue_values[0..2], &[-12.0, 0.0], "baseline zone from the o overshoot");
        assert!(
            g.blue_values.chunks(2).any(|z| z == [500.0, 512.0]),
            "x-height zone, got {:?}",
            g.blue_values
        );
        assert!(
            g.blue_values.chunks(2).any(|z| z == [700.0, 700.0]),
            "flat cap height, got {:?}",
            g.blue_values
        );
        assert_eq!(g.std_vw, Some(80.0));
        assert_eq!(g.std_hw, Some(60.0));
        assert!(
            g.blue_values.windows(2).all(|w| w[0] <= w[1]),
            "zones are sorted and do not overlap"
        );
    }

    #[test]
    fn stems_are_found_paired_and_never_overlap() {
        let h = letter_h();
        let global = GlobalHints {
            blue_values: vec![-12.0, 0.0, 700.0, 712.0],
            stem_snap_v: vec![80.0],
            ..Default::default()
        };
        let hints = glyph_hints(&h, &global, 1000.0);
        assert_eq!(hints.v, vec![(50.0, 80.0), (470.0, 80.0)]);
        assert!(hints.h.contains(&(320.0, 60.0)), "the crossbar, got {:?}", hints.h);
        let spans: Vec<(f64, f64)> = hints
            .h
            .iter()
            .map(|&(s, w)| if w < 0.0 { (s + w, s) } else { (s, s + w) })
            .collect();
        assert!(spans.windows(2).all(|w| w[0].1 < w[1].0), "hstems overlap: {:?}", hints.h);
        assert!(
            hints.h.iter().any(|&(s, w)| w == -21.0 && s == 21.0),
            "a ghost hint on the baseline, got {:?}",
            hints.h
        );
        assert!(
            hints.h.iter().any(|&(s, w)| w == -20.0 && s == 700.0),
            "a ghost hint on the cap height, got {:?}",
            hints.h
        );
    }

    #[test]
    fn round_shapes_get_their_bowls_and_empty_glyphs_get_nothing() {
        let o = letter_o();
        let global = GlobalHints {
            blue_values: vec![-12.0, 0.0, 500.0, 512.0],
            ..Default::default()
        };
        let hints = glyph_hints(&o, &global, 1000.0);
        assert!(
            hints.v.iter().any(|&(s, w)| (s - 38.0).abs() <= 1.0 && (w - 70.0).abs() <= 1.0),
            "left bowl, got {:?}",
            hints.v
        );
        assert!(
            hints.h.iter().any(|&(s, w)| (s + 12.0).abs() <= 1.0 && (w - 70.0).abs() <= 1.0),
            "bottom of the bowl, got {:?}",
            hints.h
        );
        assert!(glyph_hints(&BezPath::new(), &global, 1000.0).is_empty());
        let _ = Rect::ZERO;
    }
}
