import { test } from "node:test";
import assert from "node:assert/strict";
import { contourPolygon, signedArea } from "../src/core/quality.ts";
import { importSvg, looksLikeSvg, parsePathData, parseTransform, SvgError } from "../src/core/svg.ts";

const target = { bottom: -200, top: 800 };
const onCurve = (c: { points: readonly { x: number; y: number; type: string }[] }) => c.points.filter((p) => p.type !== "offcurve").map((p) => [p.x, p.y]);

test("a square in a 100 unit view box fills the em, flipped so y points up", () => {
  const r = importSvg('<svg viewBox="0 0 100 100"><path d="M10 10 H90 V90 H10 Z"/></svg>', target);
  assert.equal(r.width, 1000);
  assert.equal(r.contours.length, 1);
  assert.deepEqual(new Set(onCurve(r.contours[0]).map(String)), new Set(["100,700", "900,700", "900,-100", "100,-100"]));
  assert.ok(signedArea(contourPolygon(r.contours[0])) > 0, "outer contour runs counter-clockwise");
});

test("relative commands, smooth curves and arcs are read the way browsers do", () => {
  const [p] = parsePathData("m10 10 h20 v20 h-20 z");
  assert.deepEqual(p.segs.map((s) => [s.x, s.y]), [[30, 10], [30, 30], [10, 30]]);
  assert.equal(p.closed, true);
  const [s] = parsePathData("M0 0 C0 10 10 10 10 0 S20 -10 20 0");
  assert.deepEqual(s.segs[1], { kind: "C", x1: 10, y1: -10, x2: 20, y2: -10, x: 20, y: 0 });
  const [q] = parsePathData("M0 0 Q5 10 10 0 T20 0");
  assert.deepEqual(q.segs[1], { kind: "Q", x1: 15, y1: -10, x: 20, y: 0 });
  const [a] = parsePathData("M0 0 A10 10 0 0 1 20 0");
  assert.equal(a.segs.length, 2);
  const mid = a.segs[0];
  assert.ok(mid.kind === "C" && Math.abs(mid.x - 10) < 1e-6 && Math.abs(Math.abs(mid.y) - 10) < 1e-6);
});

test("a circle becomes four curves on the circle, and a ring keeps its hole whatever the fill rule", () => {
  const r = importSvg('<svg viewBox="0 0 100 100"><path fill-rule="evenodd" d="M50 10 A40 40 0 1 1 49.99 10 Z M50 30 A20 20 0 1 1 49.99 30 Z"/></svg>', target);
  assert.equal(r.contours.length, 2);
  const areas = r.contours.map((c) => signedArea(contourPolygon(c)));
  assert.ok(areas[0] > 0 && areas[1] < 0, String(areas));
  const c = importSvg('<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="50"/></svg>', target).contours[0];
  assert.equal(c.points.filter((p) => p.type === "curve").length, 4);
  for (const [x, y] of onCurve(c)) assert.ok(Math.abs(Math.hypot(x - 500, y - 300) - 500) <= 1, `${x},${y}`);
});

test("holes follow each element's fill rule, and separate shapes stay ink", () => {
  const area = (c: Parameters<typeof contourPolygon>[0]) => signedArea(contourPolygon(c));
  const sameWay = '<svg viewBox="0 0 100 100"><path d="M10 10H90V90H10Z M30 30H70V70H30Z"/></svg>';
  const nonzero = importSvg(sameWay, target).contours.map(area);
  assert.ok(nonzero[0] > 0 && nonzero[1] > 0, `nonzero keeps a same-way inner square filled: ${nonzero}`);
  const opposite = importSvg('<svg viewBox="0 0 100 100"><path d="M10 10H90V90H10Z M30 30V70H70V30Z"/></svg>', target).contours.map(area);
  assert.ok(opposite[0] > 0 && opposite[1] < 0, `an opposite inner square is a hole: ${opposite}`);
  const odd = importSvg(sameWay.replace("<path", '<path fill-rule="evenodd"'), target).contours.map(area);
  assert.ok(odd[0] > 0 && odd[1] < 0, `evenodd makes the inner square a hole: ${odd}`);
  const stacked = importSvg('<svg viewBox="0 0 100 100"><rect x="0" y="0" width="100" height="100"/><circle cx="50" cy="50" r="10"/></svg>', target).contours.map(area);
  assert.ok(stacked[0] > 0 && stacked[1] > 0, `a shape drawn on top adds ink: ${stacked}`);
});

test("group transforms, uses of shared shapes and rounded rectangles are applied", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
    <defs><path id="dot" d="M0 0 H10 V10 H0 Z"/></defs>
    <g transform="translate(10 0) scale(2)"><rect x="0" y="0" width="10" height="10"/></g>
    <use xlink:href="#dot" x="50" y="50"/>
    <rect x="60" y="0" width="40" height="20" rx="5"/>
  </svg>`;
  const r = importSvg(svg, target);
  assert.equal(r.contours.length, 3);
  assert.deepEqual(new Set(onCurve(r.contours[0]).map(String)), new Set(["100,800", "300,800", "300,600", "100,600"]));
  assert.deepEqual(new Set(onCurve(r.contours[1]).map(String)), new Set(["500,300", "600,300", "600,200", "500,200"]));
  assert.equal(r.contours[2].points.filter((p) => p.type === "curve").length, 4);
  assert.deepEqual(parseTransform("rotate(90)").map((v) => Math.round(v * 1000) / 1000), [0, 1, -1, 0, 0, 0]);
});

test("strokes are handed over as centre lines with their style, text is counted, and broken input is refused", () => {
  const r = importSvg('<svg viewBox="0 0 10 10" stroke-linecap="round"><g stroke-width="2"><path d="M0 0 L10 10" fill="none" stroke="#000"/></g><line x1="0" y1="0" x2="5" y2="5"/><text>Hi</text><path d="M1 1H9V9H1Z"/></svg>', target);
  assert.equal(r.strokes, 1);
  assert.equal(r.skipped, 1);
  assert.equal(r.contours.length, 1);
  assert.equal(r.strokePaths.length, 1);
  const scale = (target.top - target.bottom) / 10;
  const s = r.strokePaths[0];
  assert.equal(s.cap, "round");
  assert.equal(s.join, "miter");
  assert.equal(s.closed, false);
  assert.ok(Math.abs(s.width - 2 * scale) < 1e-9);
  assert.deepEqual(s.start, [0, target.top]);
  assert.deepEqual(s.segs[0].points[0], [10 * scale, target.bottom]);
  const outlined = importSvg('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/></svg>', target);
  assert.equal(outlined.contours.length, 0);
  assert.equal(outlined.strokePaths.length, 1);
  assert.equal(outlined.strokePaths[0].closed, true);
  assert.equal(outlined.strokePaths[0].join, "round");
  assert.throws(() => importSvg("<html></html>", target), SvgError);
  assert.equal(looksLikeSvg('<?xml version="1.0"?>\n<svg viewBox="0 0 1 1"></svg>'), true);
  assert.equal(looksLikeSvg("just text"), false);
});

test("placing an SVG adds its contours to the glyph in one undo step and sizes an empty glyph", async () => {
  const { createStudio } = await import("../src/core/api.ts");
  type G = import("../src/core/api.ts").GlyphRecord;
  const { placeSvg } = await import("../src/modules/svg/place.ts");
  const studio = createStudio({
    platform: "linux",
    t: (k: string) => k,
    projectBackend: {
      pick: async () => null,
      load: async () => ({
        name: "Icons",
        path: "/fonts/Icons.ufo",
        format: "ufo" as const,
        warnings: [],
        sources: [
          {
            id: "Icons.ufo",
            name: "Icons",
            path: "/fonts/Icons.ufo",
            location: {},
            info: { unitsPerEm: { t: "integer" as const, v: 1000 }, ascender: { t: "integer" as const, v: 800 }, descender: { t: "integer" as const, v: -200 } },
            lib: {},
            features: "",
            groups: {},
            kerning: [],
            layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [{ name: "star", width: 0, height: 0, unicodes: [], contours: [], components: [], anchors: [], guidelines: [], lib: {} }] }],
          },
        ],
      }),
    },
  });
  await studio.api.project.openPath("/fonts/Icons.ufo");
  const layer = studio.api.glyphs.defaultLayer("Icons.ufo")!;
  studio.api.glyph.set({ source: "Icons.ufo", layer, glyph: "star" });
  const key = studio.api.keys.glyph("Icons.ufo", layer, "star");
  assert.equal(await placeSvg(studio.api, '<svg viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>'), true);
  const g = studio.api.document.get<G>(key)!;
  assert.equal(g.contours.length, 1);
  assert.equal(g.width, 1000);
  studio.history.undo(studio.api.fontScope);
  assert.equal(studio.api.document.get<G>(key)!.contours.length, 0);
  assert.equal(await placeSvg(studio.api, "not svg"), false);
});

test("expanded outlines are rounded to whole units and curve joins become smooth points", async () => {
  const { roundExpanded } = await import("../src/core/svg.ts");
  const out = roundExpanded([
    [
      { x: 0.2, y: 0, type: "line" },
      { x: 100.4, y: 0.1, type: "line" },
      { x: 100.4, y: 0.3, type: "line" },
      { x: 155.2, y: 0, type: "offcurve" },
      { x: 200, y: 44.8, type: "offcurve" },
      { x: 200, y: 100, type: "curve" },
      { x: 200, y: 155.2, type: "offcurve" },
      { x: 155.2, y: 200, type: "offcurve" },
      { x: 100, y: 200, type: "curve" },
      { x: 0, y: 200, type: "line" },
    ],
    [
      { x: 1, y: 1, type: "line" },
      { x: 1.2, y: 1.1, type: "line" },
    ],
  ]);
  assert.equal(out.length, 1);
  const pts = out[0].points;
  assert.deepEqual(pts.map((p) => [p.x, p.y]), [[0, 0], [100, 0], [155, 0], [200, 45], [200, 100], [200, 155], [155, 200], [100, 200], [0, 200]]);
  assert.deepEqual(pts.filter((p) => p.smooth).map((p) => [p.x, p.y]), [[100, 0], [200, 100], [100, 200]]);
});

test("expanded arcs get points at their horizontal and vertical extremes", async () => {
  const { withExtremes, roundExpanded } = await import("../src/core/svg.ts");
  const k = 0.5523 * 100;
  const quarter = [
    { x: 100, y: 0, type: "line" as const },
    { x: 100, y: k, type: "offcurve" as const },
    { x: k, y: 100, type: "offcurve" as const },
    { x: 0, y: 100, type: "curve" as const },
    { x: 0, y: 0, type: "line" as const },
  ];
  assert.equal(withExtremes(quarter).length, quarter.length);
  const tilted = [
    { x: 0, y: 0, type: "line" as const },
    { x: 60, y: 120, type: "offcurve" as const },
    { x: 140, y: 120, type: "offcurve" as const },
    { x: 200, y: 0, type: "curve" as const },
  ];
  const split = withExtremes(tilted);
  assert.equal(split.filter((p) => p.type !== "offcurve").length, 3);
  const top = split.find((p) => p.type === "curve" && p.x > 1 && p.x < 199)!;
  assert.ok(Math.abs(top.x - 100) < 1e-9 && Math.abs(top.y - 90) < 1e-9);
  const rounded = roundExpanded([tilted])[0].points;
  const peak = rounded.find((p) => p.x === 100 && p.y === 90)!;
  assert.equal(peak.smooth, true);
  const i = rounded.indexOf(peak);
  assert.equal(rounded[i - 1].y, 90);
  assert.equal(rounded[(i + 1) % rounded.length].y, 90);
});
