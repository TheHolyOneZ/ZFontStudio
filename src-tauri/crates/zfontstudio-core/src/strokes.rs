use crate::booleans::{apply, remove_overlap, BooleanError, BooleanOp};
use kurbo::{BezPath, Cap, Join, PathEl, Point, Stroke, StrokeOpts};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
pub struct StrokeSeg {
    pub kind: String,
    pub points: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct StrokedPath {
    pub start: [f64; 2],
    pub segs: Vec<StrokeSeg>,
    pub closed: bool,
    pub width: f64,
    pub cap: String,
    pub join: String,
    pub miter: f64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FillPoint {
    pub x: f64,
    pub y: f64,
    #[serde(rename = "type")]
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct OutPoint {
    pub x: f64,
    pub y: f64,
    #[serde(rename = "type")]
    pub kind: &'static str,
}

const TOLERANCE: f64 = 0.25;

fn pt(p: [f64; 2]) -> Point {
    Point::new(p[0], p[1])
}

fn stroke_style(s: &StrokedPath) -> Stroke {
    let cap = match s.cap.as_str() {
        "round" => Cap::Round,
        "square" => Cap::Square,
        _ => Cap::Butt,
    };
    let join = match s.join.as_str() {
        "round" => Join::Round,
        "bevel" => Join::Bevel,
        _ => Join::Miter,
    };
    Stroke::new(s.width)
        .with_caps(cap)
        .with_join(join)
        .with_miter_limit(if s.miter >= 1.0 { s.miter } else { 4.0 })
}

fn centerline(s: &StrokedPath) -> BezPath {
    let mut path = BezPath::new();
    path.move_to(pt(s.start));
    for seg in &s.segs {
        match (seg.kind.as_str(), seg.points.as_slice()) {
            ("L", [p]) => path.line_to(pt(*p)),
            ("Q", [c, p]) => path.quad_to(pt(*c), pt(*p)),
            ("C", [c1, c2, p]) => path.curve_to(pt(*c1), pt(*c2), pt(*p)),
            _ => {}
        }
    }
    if s.closed {
        path.close_path();
    }
    path
}

fn fill_path(points: &[FillPoint], out: &mut BezPath) {
    let on: Vec<usize> = (0..points.len()).filter(|&i| points[i].kind != "offcurve").collect();
    let Some(&first) = on.first() else { return };
    let n = points.len();
    let at = |i: usize| Point::new(points[i % n].x, points[i % n].y);
    out.move_to(at(first));
    let mut i = first;
    for step in 0..on.len() {
        let next = on[(step + 1) % on.len()];
        let end = if next > i { next } else { next + n };
        let controls: Vec<Point> = (i + 1..end).map(at).collect();
        let target = at(end);
        match (points[end % n].kind.as_str(), controls.as_slice()) {
            (_, []) => out.line_to(target),
            ("qcurve", [c]) => out.quad_to(*c, target),
            (_, [c1, c2]) => out.curve_to(*c1, *c2, target),
            (_, [c]) => out.quad_to(*c, target),
            (_, many) => {
                let mut prev = many[0];
                for c in &many[1..] {
                    let mid = prev.midpoint(*c);
                    out.quad_to(prev, mid);
                    prev = *c;
                }
                out.quad_to(prev, target);
            }
        }
        i = end % n;
    }
    out.close_path();
}

fn to_points(path: &BezPath) -> Vec<Vec<OutPoint>> {
    let mut contours = Vec::new();
    let mut current: Vec<OutPoint> = Vec::new();
    let mut start = Point::ZERO;
    let mut last = Point::ZERO;
    let finish = |current: &mut Vec<OutPoint>, contours: &mut Vec<Vec<OutPoint>>, start: Point| {
        if current.len() > 1 {
            let end = current.last().unwrap();
            if end.kind != "offcurve" && (end.x - start.x).abs() < 1e-9 && (end.y - start.y).abs() < 1e-9 {
                let kind = end.kind;
                current.pop();
                current[0].kind = kind;
            }
        }
        if current.iter().filter(|p| p.kind != "offcurve").count() >= 2 {
            contours.push(std::mem::take(current));
        } else {
            current.clear();
        }
    };
    for el in path.elements() {
        match *el {
            PathEl::MoveTo(p) => {
                finish(&mut current, &mut contours, start);
                start = p;
                last = p;
                current.push(OutPoint {
                    x: p.x,
                    y: p.y,
                    kind: "line",
                });
            }
            PathEl::LineTo(p) => {
                current.push(OutPoint {
                    x: p.x,
                    y: p.y,
                    kind: "line",
                });
                last = p;
            }
            PathEl::QuadTo(c, p) => {
                let c1 = last + (c - last) * (2.0 / 3.0);
                let c2 = p + (c - p) * (2.0 / 3.0);
                current.push(OutPoint {
                    x: c1.x,
                    y: c1.y,
                    kind: "offcurve",
                });
                current.push(OutPoint {
                    x: c2.x,
                    y: c2.y,
                    kind: "offcurve",
                });
                current.push(OutPoint {
                    x: p.x,
                    y: p.y,
                    kind: "curve",
                });
                last = p;
            }
            PathEl::CurveTo(c1, c2, p) => {
                current.push(OutPoint {
                    x: c1.x,
                    y: c1.y,
                    kind: "offcurve",
                });
                current.push(OutPoint {
                    x: c2.x,
                    y: c2.y,
                    kind: "offcurve",
                });
                current.push(OutPoint {
                    x: p.x,
                    y: p.y,
                    kind: "curve",
                });
                last = p;
            }
            PathEl::ClosePath => {
                finish(&mut current, &mut contours, start);
                last = start;
            }
        }
    }
    finish(&mut current, &mut contours, start);
    contours
}

fn close_all(path: &BezPath, out: &mut BezPath) {
    let mut open = false;
    for el in path.elements() {
        match el {
            PathEl::MoveTo(_) => {
                if open {
                    out.close_path();
                }
                open = true;
            }
            PathEl::ClosePath => {
                if !open {
                    continue;
                }
                open = false;
            }
            _ => {}
        }
        out.push(*el);
    }
    if open {
        out.close_path();
    }
}

pub fn combine(op: &str, a: &[Vec<FillPoint>], b: &[Vec<FillPoint>]) -> Result<Vec<Vec<OutPoint>>, BooleanError> {
    let op = match op {
        "union" => BooleanOp::Union,
        "subtract" => BooleanOp::Subtract,
        "intersect" => BooleanOp::Intersect,
        "exclude" => BooleanOp::Exclude,
        other => return Err(BooleanError::unknown(other)),
    };
    let path = |list: &[Vec<FillPoint>]| {
        let mut out = BezPath::new();
        for f in list {
            fill_path(f, &mut out);
        }
        out
    };
    Ok(to_points(&apply(op, &path(a), &path(b))?))
}

pub fn expand(fills: &[Vec<FillPoint>], strokes: &[StrokedPath]) -> Result<Vec<Vec<OutPoint>>, BooleanError> {
    let mut all = BezPath::new();
    for f in fills {
        fill_path(f, &mut all);
    }
    for s in strokes {
        if s.width.is_nan() || s.width <= 0.0 || s.segs.is_empty() {
            continue;
        }
        let outline = kurbo::stroke(centerline(s).iter(), &stroke_style(s), &StrokeOpts::default(), TOLERANCE);
        close_all(&outline, &mut all);
    }
    if all.elements().is_empty() {
        return Ok(Vec::new());
    }
    Ok(to_points(&remove_overlap(&all)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<FillPoint> {
        [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            .iter()
            .map(|&(x, y)| FillPoint { x, y, kind: "line".into() })
            .collect()
    }

    fn signed_area(contours: &[Vec<OutPoint>]) -> f64 {
        contours
            .iter()
            .map(|c| {
                (0..c.len())
                    .map(|i| c[i].x * c[(i + 1) % c.len()].y - c[(i + 1) % c.len()].x * c[i].y)
                    .sum::<f64>()
                    / 2.0
            })
            .sum()
    }

    #[test]
    fn two_shapes_combine_in_every_way() {
        let (a, b) = (vec![rect(0.0, 0.0, 100.0, 100.0)], vec![rect(50.0, 50.0, 150.0, 150.0)]);
        let of = |op| signed_area(&combine(op, &a, &b).unwrap()).round();
        assert_eq!(
            (of("union"), of("subtract"), of("intersect"), of("exclude")),
            (17500.0, 7500.0, 2500.0, 15000.0)
        );
        assert_eq!(combine("subtract", &a, &a).unwrap(), Vec::<Vec<OutPoint>>::new());
        assert!(combine("melt", &a, &b).is_err());
        let hole = combine("subtract", &a, &[rect(25.0, 25.0, 75.0, 75.0)]).unwrap();
        assert_eq!((hole.len(), signed_area(&hole).round()), (2, 7500.0));
    }
    use kurbo::Shape;

    fn line(x0: f64, y0: f64, x1: f64, y1: f64, width: f64, cap: &str) -> StrokedPath {
        StrokedPath {
            start: [x0, y0],
            segs: vec![StrokeSeg {
                kind: "L".into(),
                points: vec![[x1, y1]],
            }],
            closed: false,
            width,
            cap: cap.into(),
            join: "miter".into(),
            miter: 4.0,
        }
    }

    fn area(contours: &[Vec<OutPoint>]) -> f64 {
        let mut path = BezPath::new();
        for c in contours {
            let points: Vec<FillPoint> = c
                .iter()
                .map(|p| FillPoint {
                    x: p.x,
                    y: p.y,
                    kind: p.kind.to_string(),
                })
                .collect();
            fill_path(&points, &mut path);
        }
        path.area()
    }

    #[test]
    fn a_butt_line_becomes_a_rectangle() {
        let out = expand(&[], &[line(0.0, 0.0, 100.0, 0.0, 20.0, "butt")]).unwrap();
        assert_eq!(out.len(), 1);
        assert!(out[0].iter().all(|p| p.kind == "line"));
        let xs: Vec<f64> = out[0].iter().map(|p| p.x).collect();
        let ys: Vec<f64> = out[0].iter().map(|p| p.y).collect();
        assert!((xs.iter().cloned().fold(f64::MAX, f64::min) - 0.0).abs() < 1e-6);
        assert!((xs.iter().cloned().fold(f64::MIN, f64::max) - 100.0).abs() < 1e-6);
        assert!((ys.iter().cloned().fold(f64::MAX, f64::min) + 10.0).abs() < 1e-6);
        assert!((area(&out) - 2000.0).abs() < 1.0, "area {}", area(&out));
        assert!(area(&out) > 0.0, "outer contours run counter-clockwise");
    }

    #[test]
    fn crossing_round_strokes_merge_into_one_clean_outline() {
        let plus = [
            line(0.0, 50.0, 100.0, 50.0, 20.0, "round"),
            line(50.0, 0.0, 50.0, 100.0, 20.0, "round"),
        ];
        let out = expand(&[], &plus).unwrap();
        assert_eq!(out.len(), 1);
        let expected = 2.0 * (100.0 * 20.0 + std::f64::consts::PI * 100.0) - 400.0;
        assert!((area(&out) - expected).abs() < expected * 0.01, "area {} vs {expected}", area(&out));
        assert!(out[0].iter().any(|p| p.kind == "curve"));
    }

    #[test]
    fn a_closed_stroked_square_keeps_its_counter_and_joins_fills() {
        let square = StrokedPath {
            start: [0.0, 0.0],
            segs: [[100.0, 0.0], [100.0, 100.0], [0.0, 100.0]]
                .iter()
                .map(|p| StrokeSeg {
                    kind: "L".into(),
                    points: vec![*p],
                })
                .collect(),
            closed: true,
            width: 10.0,
            cap: "butt".into(),
            join: "miter".into(),
            miter: 4.0,
        };
        let out = expand(&[], std::slice::from_ref(&square)).unwrap();
        assert_eq!(out.len(), 2);
        assert!((area(&out) - (110.0 * 110.0 - 90.0 * 90.0)).abs() < 1.0);
        let dot: Vec<FillPoint> = [[40.0, 40.0], [60.0, 40.0], [60.0, 60.0], [40.0, 60.0]]
            .iter()
            .map(|p| FillPoint {
                x: p[0],
                y: p[1],
                kind: "line".into(),
            })
            .collect();
        let with_dot = expand(&[dot], &[square]).unwrap();
        assert_eq!(with_dot.len(), 3);
        assert!((area(&with_dot) - (110.0 * 110.0 - 90.0 * 90.0 + 400.0)).abs() < 1.0);
    }
}
