use kurbo::{BezPath, Line, ParamCurve, ParamCurveArclen, PathEl, PathSeg, Point, Shape, Vec2};
use linesweeper::{BinaryOp, FillRule};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BooleanOp {
    RemoveOverlap,
    Union,
    Subtract,
    Intersect,
    Exclude,
}

#[derive(Debug, thiserror::Error)]
#[error("the shapes could not be combined: {0}")]
pub struct BooleanError(String);

impl BooleanError {
    pub fn unknown(op: &str) -> Self {
        BooleanError(format!("there is no operation called {op}"))
    }
}

pub fn remove_overlap(path: &BezPath) -> Result<BezPath, BooleanError> {
    apply(BooleanOp::RemoveOverlap, path, &BezPath::new())
}

pub fn apply(op: BooleanOp, a: &BezPath, b: &BezPath) -> Result<BezPath, BooleanError> {
    let (second, kind) = match op {
        BooleanOp::RemoveOverlap => (&BezPath::new(), BinaryOp::Union),
        BooleanOp::Union => (b, BinaryOp::Union),
        BooleanOp::Subtract => (b, BinaryOp::Difference),
        BooleanOp::Intersect => (b, BinaryOp::Intersection),
        BooleanOp::Exclude => (b, BinaryOp::Xor),
    };
    let contours = linesweeper::binary_op(a, second, FillRule::NonZero, kind).map_err(|e| BooleanError(e.to_string()))?;
    let pieces: Vec<BezPath> = contours
        .contours()
        .map(|c| tidy(&c.path))
        .filter(|p| !p.elements().is_empty())
        .collect();
    let mut out = BezPath::new();
    for piece in &pieces {
        if left_is_filled(piece, &pieces).unwrap_or(true) {
            out.extend(piece.elements().iter().copied());
        } else {
            out.extend(reversed(piece).elements().iter().copied());
        }
    }
    Ok(out)
}

fn filled(contours: &[BezPath], p: Point) -> bool {
    contours.iter().filter(|c| c.winding(p) != 0).count() % 2 == 1
}

fn left_is_filled(contour: &BezPath, all: &[BezPath]) -> Option<bool> {
    let mut segs: Vec<PathSeg> = contour.segments().collect();
    segs.sort_by(|a, b| b.arclen(0.01).total_cmp(&a.arclen(0.01)));
    for seg in segs.iter().take(6) {
        let mid = seg.eval(0.5);
        let tangent = seg.eval(0.5001) - seg.eval(0.4999);
        if tangent.hypot() == 0.0 {
            continue;
        }
        let normal = Vec2::new(-tangent.y, tangent.x).normalize();
        for eps in [1e-2, 1e-3, 1e-4] {
            let left = filled(all, mid + normal * eps);
            if left != filled(all, mid - normal * eps) {
                return Some(left);
            }
        }
    }
    None
}

fn collinear(a: Line, b: Line) -> bool {
    let d1 = a.p1 - a.p0;
    let d2 = b.p1 - b.p0;
    d1.cross(d2).abs() <= 1e-9 * d1.hypot() * d2.hypot() + 1e-12 && d1.dot(d2) > 0.0
}

fn emit(segs: &[PathSeg], out: &mut BezPath) {
    out.move_to(segs[0].start());
    for s in segs {
        match s {
            PathSeg::Line(l) => out.line_to(l.p1),
            PathSeg::Quad(q) => out.quad_to(q.p1, q.p2),
            PathSeg::Cubic(c) => out.curve_to(c.p1, c.p2, c.p3),
        }
    }
    out.close_path();
}

fn subpaths(p: &BezPath) -> Vec<BezPath> {
    let mut out: Vec<BezPath> = Vec::new();
    for el in p.elements() {
        if matches!(el, PathEl::MoveTo(_)) {
            out.push(BezPath::new());
        }
        if let Some(c) = out.last_mut() {
            c.push(*el);
        }
    }
    out
}

pub fn tidy(p: &BezPath) -> BezPath {
    let mut out = BezPath::new();
    for sub in subpaths(p) {
        let mut merged: Vec<PathSeg> = Vec::new();
        for s in sub.segments() {
            if let PathSeg::Line(l) = s {
                if (l.p1 - l.p0).hypot() < 1e-9 {
                    continue;
                }
                if let Some(PathSeg::Line(prev)) = merged.last().copied() {
                    if collinear(prev, l) {
                        *merged.last_mut().unwrap() = PathSeg::Line(Line::new(prev.p0, l.p1));
                        continue;
                    }
                }
            }
            merged.push(s);
        }
        if merged.len() >= 2 {
            if let (PathSeg::Line(last), PathSeg::Line(first)) = (merged[merged.len() - 1], merged[0]) {
                if collinear(last, first) {
                    merged[0] = PathSeg::Line(Line::new(last.p0, first.p1));
                    merged.pop();
                }
            }
        }
        if merged.len() >= 2 || merged.iter().any(|s| !matches!(s, PathSeg::Line(_))) {
            emit(&merged, &mut out);
        }
    }
    out
}

pub fn reversed(p: &BezPath) -> BezPath {
    let mut out = BezPath::new();
    for sub in subpaths(p) {
        let segs: Vec<PathSeg> = sub.segments().map(|s| s.reverse()).collect::<Vec<_>>().into_iter().rev().collect();
        if !segs.is_empty() {
            emit(&segs, &mut out);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use i_overlay::core::fill_rule::FillRule as IFill;
    use i_overlay::core::overlay_rule::OverlayRule;
    use i_overlay::float::single::SingleFloatOverlay;
    use kurbo::{Affine, Circle, Rect};

    type Shapes = Vec<Vec<Vec<[f64; 2]>>>;

    fn flatten(p: &BezPath) -> Vec<Vec<[f64; 2]>> {
        let mut out: Vec<Vec<[f64; 2]>> = Vec::new();
        kurbo::flatten(p.iter(), 0.001, |el| match el {
            PathEl::MoveTo(a) => out.push(vec![[a.x, a.y]]),
            PathEl::LineTo(a) => {
                if let Some(c) = out.last_mut() {
                    c.push([a.x, a.y]);
                }
            }
            _ => {}
        });
        out.retain(|c| c.len() >= 3);
        out
    }

    fn area(shapes: &Shapes) -> f64 {
        let mut total = 0.0;
        for c in shapes.iter().flatten() {
            let n = c.len();
            total += (0..n)
                .map(|i| c[i][0] * c[(i + 1) % n][1] - c[(i + 1) % n][0] * c[i][1])
                .sum::<f64>()
                / 2.0;
        }
        total
    }

    fn oracle(op: BooleanOp, a: &BezPath, b: &BezPath) -> Shapes {
        let (fa, fb) = (flatten(a), flatten(b));
        let rule = match op {
            BooleanOp::RemoveOverlap => return fa.overlay(&Vec::<Vec<[f64; 2]>>::new(), OverlayRule::Subject, IFill::NonZero),
            BooleanOp::Union => OverlayRule::Union,
            BooleanOp::Subtract => OverlayRule::Difference,
            BooleanOp::Intersect => OverlayRule::Intersect,
            BooleanOp::Exclude => OverlayRule::Xor,
        };
        fa.overlay(&fb, rule, IFill::NonZero)
    }

    fn check(name: &str, op: BooleanOp, a: &BezPath, b: &BezPath) {
        let result = apply(op, a, b).unwrap_or_else(|e| panic!("{name}: {e}"));
        let expected = oracle(op, a, b);
        let got = flatten(&result).overlay(&Vec::<Vec<[f64; 2]>>::new(), OverlayRule::Subject, IFill::EvenOdd);
        let difference: Vec<Vec<[f64; 2]>> = expected.iter().flatten().cloned().collect();
        let ours: Vec<Vec<[f64; 2]>> = got.iter().flatten().cloned().collect();
        let xor = difference.overlay(&ours, OverlayRule::Xor, IFill::NonZero);
        let tolerance = 2.0f64.max(area(&expected).abs() * 1e-4);
        assert!(area(&xor).abs() <= tolerance, "{name}: wrong by {} units²", area(&xor).abs());
        let nonzero = flatten(&result).overlay(&Vec::<Vec<[f64; 2]>>::new(), OverlayRule::Subject, IFill::NonZero);
        assert!(
            (area(&nonzero) - area(&got)).abs() <= tolerance,
            "{name}: contour directions do not nest"
        );
        assert!(
            (result.area() - area(&expected).abs()).abs() <= tolerance,
            "{name}: outer contours must run counter-clockwise and holes clockwise"
        );
    }

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> BezPath {
        Rect::new(x0, y0, x1, y1).to_path(0.1)
    }

    fn circle(cx: f64, cy: f64, r: f64) -> BezPath {
        Circle::new((cx, cy), r).to_path(0.01)
    }

    fn join(parts: &[BezPath]) -> BezPath {
        let mut out = BezPath::new();
        for p in parts {
            out.extend(p.elements().iter().copied());
        }
        out
    }

    fn tricky() -> Vec<(&'static str, BooleanOp, BezPath, BezPath)> {
        use BooleanOp::*;
        let e = BezPath::new;
        let mut eight = BezPath::new();
        eight.move_to((0., 0.));
        eight.line_to((200., 200.));
        eight.line_to((200., 0.));
        eight.line_to((0., 200.));
        eight.close_path();
        let tri = |a: f64| {
            let mut p = BezPath::new();
            p.move_to((0., 0.));
            p.line_to((200.0 * a.cos(), 200.0 * a.sin()));
            p.line_to((200.0 * (a + 0.5).cos(), 200.0 * (a + 0.5).sin()));
            p.close_path();
            p
        };
        let mut handles_on_nodes = BezPath::new();
        handles_on_nodes.move_to((0., 0.));
        handles_on_nodes.curve_to((0., 0.), (200., 0.), (200., 0.));
        handles_on_nodes.curve_to((200., 0.), (200., 200.), (200., 200.));
        handles_on_nodes.line_to((0., 200.));
        handles_on_nodes.close_path();
        let mut zero_len = BezPath::new();
        zero_len.move_to((0., 0.));
        zero_len.line_to((100., 0.));
        zero_len.line_to((100., 0.));
        zero_len.line_to((100., 100.));
        zero_len.line_to((0., 100.));
        zero_len.close_path();
        let mut quad = BezPath::new();
        quad.move_to((0., 0.));
        quad.quad_to((100., 200.), (200., 0.));
        quad.close_path();
        let mut looping = BezPath::new();
        looping.move_to((0., 0.));
        looping.curve_to((300., 300.), (-100., 300.), (200., 0.));
        looping.close_path();
        vec![
            (
                "coincident-edge",
                RemoveOverlap,
                join(&[rect(0., 0., 100., 100.), rect(100., 0., 200., 100.)]),
                e(),
            ),
            (
                "collinear-overlap",
                RemoveOverlap,
                join(&[rect(0., 0., 100., 100.), rect(50., 0., 150., 100.)]),
                e(),
            ),
            (
                "identical-squares",
                RemoveOverlap,
                join(&[rect(0., 0., 100., 100.), rect(0., 0., 100., 100.)]),
                e(),
            ),
            (
                "tangent-circles",
                RemoveOverlap,
                join(&[circle(0., 0., 100.), circle(200., 0., 100.)]),
                e(),
            ),
            (
                "internally-tangent",
                RemoveOverlap,
                join(&[circle(0., 0., 100.), circle(50., 0., 50.)]),
                e(),
            ),
            (
                "counter-opposite",
                RemoveOverlap,
                join(&[rect(0., 0., 300., 300.), reversed(&rect(100., 100., 200., 200.))]),
                e(),
            ),
            (
                "nested-same-direction",
                RemoveOverlap,
                join(&[rect(0., 0., 300., 300.), rect(100., 100., 200., 200.)]),
                e(),
            ),
            ("figure-eight", RemoveOverlap, eight, e()),
            ("three-meet-at-point", RemoveOverlap, join(&[tri(0.), tri(2.1), tri(4.2)]), e()),
            (
                "sliver",
                RemoveOverlap,
                join(&[rect(0., 0., 300., 100.), rect(0., 99.7, 300., 200.)]),
                e(),
            ),
            (
                "handles-on-nodes",
                RemoveOverlap,
                join(&[handles_on_nodes, rect(100., 100., 300., 300.)]),
                e(),
            ),
            (
                "zero-length-segment",
                RemoveOverlap,
                join(&[zero_len, rect(50., 50., 150., 150.)]),
                e(),
            ),
            ("quadratic-overlap", RemoveOverlap, join(&[quad, rect(50., -50., 150., 50.)]), e()),
            ("self-looping-cubic", RemoveOverlap, looping, e()),
            ("union-squares", Union, rect(0., 0., 100., 100.), rect(50., 50., 150., 150.)),
            ("subtract-hole", Subtract, rect(0., 0., 300., 300.), circle(150., 150., 80.)),
            (
                "subtract-coincident",
                Subtract,
                rect(0., 0., 200., 200.),
                rect(100., 0., 200., 200.),
            ),
            ("intersect-circles", Intersect, circle(0., 0., 100.), circle(100., 0., 100.)),
            ("exclude-squares", Exclude, rect(0., 0., 100., 100.), rect(50., 50., 150., 150.)),
            ("subtract-all", Subtract, rect(0., 0., 100., 100.), rect(-10., -10., 110., 110.)),
            (
                "intersect-disjoint",
                Intersect,
                rect(0., 0., 100., 100.),
                rect(200., 0., 300., 100.),
            ),
            (
                "union-touching-corner",
                Union,
                rect(0., 0., 100., 100.),
                rect(100., 100., 200., 200.),
            ),
            (
                "large-coords",
                Union,
                rect(-9000., -9000., 9000., 9000.),
                circle(9000., 9000., 500.),
            ),
            ("tiny-shape", Union, rect(0., 0., 1., 1.), rect(0.5, 0.5, 1.5, 1.5)),
            ("subtract-shared-curve", Subtract, circle(0., 0., 100.), circle(0., 0., 100.)),
        ]
    }

    #[test]
    fn the_tricky_cases_come_out_right() {
        for (name, op, a, b) in tricky() {
            check(name, op, &a, &b);
        }
    }

    struct Lcg(u64);
    impl Lcg {
        fn f(&mut self) -> f64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((self.0 >> 11) as f64) / ((1u64 << 53) as f64)
        }
    }

    fn blob(rng: &mut Lcg, cx: f64, cy: f64, r: f64) -> BezPath {
        let n = 3 + (rng.f() * 6.0) as usize;
        let star = rng.f() < 0.4;
        let pts: Vec<Point> = (0..n)
            .map(|i| {
                let ang = i as f64 / n as f64 * std::f64::consts::TAU + rng.f() * 0.4;
                let rr = if star && i % 2 == 1 { r * 0.45 } else { r * (0.6 + rng.f() * 0.6) };
                Point::new((cx + rr * ang.cos()).round(), (cy + rr * ang.sin()).round())
            })
            .collect();
        let mut p = BezPath::new();
        p.move_to(pts[0]);
        for i in 0..n {
            let (a, b) = (pts[i], pts[(i + 1) % n]);
            if star || rng.f() < 0.3 {
                p.line_to(b);
            } else {
                let d = b - a;
                let nrm = Vec2::new(-d.y, d.x) * (rng.f() - 0.5) * 0.8;
                p.curve_to((a + d * 0.33 + nrm).round(), (a + d * 0.66 + nrm).round(), b);
            }
        }
        p.close_path();
        if rng.f() < 0.5 {
            p.apply_affine(Affine::scale_non_uniform(-1.0, 1.0).then_translate(Vec2::new(2.0 * cx, 0.0)));
        }
        p
    }

    #[test]
    fn seeded_random_shapes_match_the_oracle() {
        use BooleanOp::*;
        let mut rng = Lcg(42);
        let ops = [RemoveOverlap, Union, Subtract, Intersect, Exclude];
        for i in 0..2000 {
            let a = blob(&mut rng, 0.0, 0.0, 300.0);
            let (bx, by) = ((rng.f() - 0.5) * 300.0, (rng.f() - 0.5) * 300.0);
            let b = blob(&mut rng, bx, by, 250.0);
            let op = ops[i % ops.len()];
            let name = format!("fuzz{i}");
            if op == RemoveOverlap {
                check(&name, op, &join(&[a, b]), &BezPath::new());
            } else {
                check(&name, op, &a, &b);
            }
        }
    }

    #[test]
    fn tidy_merges_collinear_lines_and_drops_zero_length_ones() {
        let mut p = BezPath::new();
        p.move_to((0., 0.));
        p.line_to((50., 0.));
        p.line_to((100., 0.));
        p.line_to((100., 0.));
        p.line_to((100., 100.));
        p.line_to((0., 100.));
        p.close_path();
        let t = tidy(&p);
        let lines = t.elements().iter().filter(|e| matches!(e, PathEl::LineTo(_))).count();
        assert_eq!(lines, 4);
        assert!((t.area() - 10_000.0).abs() < 1e-9);
    }

    #[test]
    fn outer_contours_run_counter_clockwise_and_holes_clockwise() {
        let result = apply(
            BooleanOp::Subtract,
            &reversed(&rect(0., 0., 300., 300.)),
            &rect(100., 100., 200., 200.),
        )
        .unwrap();
        let areas: Vec<f64> = subpaths(&result).iter().map(|p| p.area()).collect();
        assert_eq!(areas.len(), 2);
        assert!(areas.iter().any(|a| (*a - 90_000.0).abs() < 1e-6));
        assert!(areas.iter().any(|a| (*a + 10_000.0).abs() < 1e-6));
    }
}
