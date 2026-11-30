import { OFF, contourEnd, type Glyph } from "./glyph.ts";

export interface View {
  scale: number;
  ox: number;
  oy: number;
  width: number;
  height: number;
  dpr: number;
}

export interface Renderer {
  name: string;
  frame(dirty: Set<number> | "all"): void;
  destroy(): void;
}

const COLORS = {
  fill: "#e9e7ef",
  outline: "#9d8ff4",
  handle: "#5d566f",
  node: "#e9e7ef",
  off: "#8e88a3",
  selected: "#f0b45b",
  preview: "#c9c4d6",
};

export function makeView(stage: HTMLElement): View {
  const dpr = window.devicePixelRatio || 1;
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const scale = (height * 0.62) / 1000;
  return { scale, ox: width / 2 - 500 * scale, oy: height * 0.72, width, height, dpr };
}

function canvas(stage: HTMLElement, v: View): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.round(v.width * v.dpr);
  c.height = Math.round(v.height * v.dpr);
  stage.appendChild(c);
  return c;
}

function contourPath(g: Glyph, c: number, path: Path2D, tx: (x: number) => number, ty: (y: number) => number) {
  const s = g.starts[c];
  const e = contourEnd(g, c);
  const n = e - s;
  const last = e - 1;
  path.moveTo(tx(g.xs[last]), ty(g.ys[last]));
  let i = s;
  while (i < e) {
    if (g.types[i] === OFF) {
      const a = i;
      const b = i + 1;
      const d = i + 2 < e ? i + 2 : s;
      path.bezierCurveTo(tx(g.xs[a]), ty(g.ys[a]), tx(g.xs[b]), ty(g.ys[b]), tx(g.xs[d]), ty(g.ys[d]));
      i += 3;
    } else {
      path.lineTo(tx(g.xs[i]), ty(g.ys[i]));
      i += 1;
    }
  }
  if (n > 0) path.closePath();
}

export function anchorOf(g: Glyph, i: number, s: number, e: number): number {
  const prev = i === s ? e - 1 : i - 1;
  if (g.types[prev] !== OFF) return prev;
  return i + 1 < e ? i + 1 : s;
}

function nodesPath(g: Glyph, c: number, on: Path2D, off: Path2D, handles: Path2D, sel: Uint8Array, selOn: Path2D, tx: (x: number) => number, ty: (y: number) => number, px: number) {
  const s = g.starts[c];
  const e = contourEnd(g, c);
  const h = px / 2;
  for (let i = s; i < e; i++) {
    const x = tx(g.xs[i]);
    const y = ty(g.ys[i]);
    if (g.types[i] === OFF) {
      const target = anchorOf(g, i, s, e);
      handles.moveTo(x, y);
      handles.lineTo(tx(g.xs[target]), ty(g.ys[target]));
      off.moveTo(x + h * 0.8, y);
      off.arc(x, y, h * 0.8, 0, Math.PI * 2);
    } else {
      (sel[i] ? selOn : on).rect(x - h, y - h, px, px);
    }
  }
}

export class Canvas2DFull implements Renderer {
  name = "c2d-full";
  private c: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private g: Glyph;
  private v: View;
  private sel: Uint8Array;
  private full: boolean;
  constructor(stage: HTMLElement, g: Glyph, v: View, sel: Uint8Array, full: boolean) {
    this.g = g;
    this.v = v;
    this.sel = sel;
    this.full = full;
    this.c = canvas(stage, v);
    this.ctx = this.c.getContext("2d", { alpha: false })!;
  }
  frame() {
    const { ctx, g, v } = this;
    const d = v.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0e0d12";
    ctx.fillRect(0, 0, this.c.width, this.c.height);
    const tx = (x: number) => (v.ox + x * v.scale) * d;
    const ty = (y: number) => (v.oy - y * v.scale) * d;
    const outline = new Path2D();
    for (let c = 0; c < g.starts.length; c++) contourPath(g, c, outline, tx, ty);
    if (this.full) {
      ctx.fillStyle = COLORS.fill;
      ctx.globalAlpha = 0.18;
      ctx.fill(outline);
      ctx.globalAlpha = 1;
      drawPreview(ctx, g, v);
    }
    ctx.lineWidth = d;
    ctx.strokeStyle = COLORS.outline;
    ctx.stroke(outline);
    const on = new Path2D();
    const off = new Path2D();
    const handles = new Path2D();
    const selOn = new Path2D();
    for (let c = 0; c < g.starts.length; c++) nodesPath(g, c, on, off, handles, this.sel, selOn, tx, ty, 5 * d);
    ctx.strokeStyle = COLORS.handle;
    ctx.stroke(handles);
    ctx.fillStyle = COLORS.off;
    ctx.fill(off);
    ctx.fillStyle = COLORS.node;
    ctx.fill(on);
    ctx.fillStyle = COLORS.selected;
    ctx.fill(selOn);
  }
  destroy() {
    this.c.remove();
  }
}

function drawPreview(ctx: CanvasRenderingContext2D, g: Glyph, v: View) {
  const d = v.dpr;
  const s = v.scale * 0.09;
  const p = new Path2D();
  const tx = (x: number) => x;
  const ty = (y: number) => -y;
  for (let c = 0; c < g.starts.length; c++) contourPath(g, c, p, tx, ty);
  ctx.fillStyle = COLORS.preview;
  for (let k = 0; k < 10; k++) {
    ctx.setTransform(s * d, 0, 0, s * d, (40 + k * 1050 * s) * d, (v.height - 30) * d);
    ctx.fill(p);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export class Canvas2DRetained implements Renderer {
  name = "c2d-retained";
  private base: HTMLCanvasElement;
  private over: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private octx: CanvasRenderingContext2D;
  private staticOutline = new Path2D();
  private dirtyContours: number[] = [];
  private g: Glyph;
  private v: View;
  private sel: Uint8Array;
  private full: boolean;
  constructor(stage: HTMLElement, g: Glyph, v: View, sel: Uint8Array, full: boolean, dirty: Set<number> | "all") {
    this.g = g;
    this.v = v;
    this.sel = sel;
    this.full = full;
    this.base = canvas(stage, v);
    this.over = canvas(stage, v);
    this.bctx = this.base.getContext("2d", { alpha: false })!;
    this.octx = this.over.getContext("2d")!;
    this.dirtyContours = dirty === "all" ? Array.from(g.starts, (_, i) => i) : [...dirty];
    this.paintBase(new Set(this.dirtyContours));
  }
  private tx = (x: number) => (this.v.ox + x * this.v.scale) * this.v.dpr;
  private ty = (y: number) => (this.v.oy - y * this.v.scale) * this.v.dpr;
  private paintBase(dirty: Set<number>) {
    const { bctx: ctx, g, v } = this;
    const d = v.dpr;
    ctx.fillStyle = "#0e0d12";
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    const outline = new Path2D();
    const on = new Path2D();
    const off = new Path2D();
    const handles = new Path2D();
    const selOn = new Path2D();
    for (let c = 0; c < g.starts.length; c++) {
      if (dirty.has(c)) continue;
      contourPath(g, c, outline, this.tx, this.ty);
      nodesPath(g, c, on, off, handles, this.sel, selOn, this.tx, this.ty, 5 * d);
    }
    this.staticOutline = outline;
    if (!this.full) {
      ctx.lineWidth = d;
      ctx.strokeStyle = COLORS.outline;
      ctx.stroke(outline);
    }
    ctx.lineWidth = d;
    ctx.strokeStyle = COLORS.handle;
    ctx.stroke(handles);
    ctx.fillStyle = COLORS.off;
    ctx.fill(off);
    ctx.fillStyle = COLORS.node;
    ctx.fill(on);
  }
  frame() {
    const { octx: ctx, g, v } = this;
    const d = v.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.over.width, this.over.height);
    const outline = new Path2D();
    const on = new Path2D();
    const off = new Path2D();
    const handles = new Path2D();
    const selOn = new Path2D();
    for (const c of this.dirtyContours) {
      contourPath(g, c, outline, this.tx, this.ty);
      nodesPath(g, c, on, off, handles, this.sel, selOn, this.tx, this.ty, 5 * d);
    }
    if (this.full) {
      const all = new Path2D(this.staticOutline);
      all.addPath(outline);
      ctx.fillStyle = COLORS.fill;
      ctx.globalAlpha = 0.18;
      ctx.fill(all);
      ctx.globalAlpha = 1;
      ctx.lineWidth = d;
      ctx.strokeStyle = COLORS.outline;
      ctx.stroke(all);
      drawPreview(ctx, g, v);
    } else {
      ctx.lineWidth = d;
      ctx.strokeStyle = COLORS.outline;
      ctx.stroke(outline);
    }
    ctx.lineWidth = d;
    ctx.strokeStyle = COLORS.handle;
    ctx.stroke(handles);
    ctx.fillStyle = COLORS.off;
    ctx.fill(off);
    ctx.fillStyle = COLORS.node;
    ctx.fill(on);
    ctx.fillStyle = COLORS.selected;
    ctx.fill(selOn);
  }
  destroy() {
    this.base.remove();
    this.over.remove();
  }
}

const VS_POINTS = `#version 300 es
in vec2 corner; in vec2 pos; in float kind;
uniform vec2 scale; uniform vec2 offset; uniform vec2 viewport; uniform float px;
out float vKind; out vec2 vCorner;
void main(){ vec2 p = pos*scale + offset; vec2 s = p + corner*px*(kind>1.5?0.8:1.0); gl_Position = vec4(s/viewport*2.0-1.0, 0.0, 1.0); gl_Position.y = -gl_Position.y; vKind = kind; vCorner = corner; }`;
const FS_POINTS = `#version 300 es
precision mediump float; in float vKind; in vec2 vCorner; out vec4 o;
void main(){ if (vKind>1.5 && dot(vCorner,vCorner)>0.25) discard; o = vKind>2.5 ? vec4(0.94,0.71,0.36,1.0) : vKind>1.5 ? vec4(0.56,0.53,0.64,1.0) : vec4(0.91,0.9,0.94,1.0); }`;
const VS_LINES = `#version 300 es
in vec2 pos; uniform vec2 scale; uniform vec2 offset; uniform vec2 viewport;
void main(){ vec2 p = pos*scale + offset; gl_Position = vec4(p/viewport*2.0-1.0, 0.0, 1.0); gl_Position.y = -gl_Position.y; }`;
const FS_COLOR = `#version 300 es
precision mediump float; uniform vec4 color; out vec4 o; void main(){ o = color; }`;

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  return p;
}

const SEGS = 12;

export class WebGL2Renderer implements Renderer {
  name = "webgl2";
  private c: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private pProg: WebGLProgram;
  private lProg: WebGLProgram;
  private pointBuf: WebGLBuffer;
  private handleBuf: WebGLBuffer;
  private lineBuf: WebGLBuffer;
  private fanBuf: WebGLBuffer;
  private quadBuf: WebGLBuffer;
  private pointData: Float32Array;
  private handleData: Float32Array;
  private lineData: Float32Array;
  private fanData: Float32Array;
  private lineOffsets: Uint32Array;
  private fanOffsets: Uint32Array;
  private handleCount = 0;
  private pVao: WebGLVertexArrayObject;
  private lVao: WebGLVertexArrayObject;
  private hVao: WebGLVertexArrayObject;
  private fVao: WebGLVertexArrayObject;
  private qVao: WebGLVertexArrayObject;
  private bbox = [0, 0, 0, 0];
  renderer = "";
  private g: Glyph;
  private v: View;
  private sel: Uint8Array;
  private full: boolean;
  constructor(stage: HTMLElement, g: Glyph, v: View, sel: Uint8Array, full: boolean) {
    this.g = g;
    this.v = v;
    this.sel = sel;
    this.full = full;
    this.c = canvas(stage, v);
    const gl = this.c.getContext("webgl2", { antialias: true, stencil: true, alpha: false });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    this.renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    this.pProg = program(gl, VS_POINTS, FS_POINTS);
    this.lProg = program(gl, VS_LINES, FS_COLOR);
    const n = g.count;
    this.pointData = new Float32Array(n * 3);
    this.handleData = new Float32Array(n * 4);
    this.lineOffsets = new Uint32Array(g.starts.length + 1);
    this.fanOffsets = new Uint32Array(g.starts.length + 1);
    let lines = 0;
    let fans = 0;
    for (let c = 0; c < g.starts.length; c++) {
      this.lineOffsets[c] = lines;
      this.fanOffsets[c] = fans;
      const len = contourEnd(g, c) - g.starts[c];
      const curves = Math.ceil(len / 3);
      const verts = curves * SEGS + len;
      lines += verts * 2;
      fans += verts + 2;
    }
    this.lineOffsets[g.starts.length] = lines;
    this.fanOffsets[g.starts.length] = fans;
    this.lineData = new Float32Array(lines * 2);
    this.fanData = new Float32Array(fans * 2);
    const corner = new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
    const cornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, corner, gl.STATIC_DRAW);
    this.pointBuf = gl.createBuffer()!;
    this.handleBuf = gl.createBuffer()!;
    this.lineBuf = gl.createBuffer()!;
    this.fanBuf = gl.createBuffer()!;
    this.quadBuf = gl.createBuffer()!;
    this.pVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.pVao);
    const aCorner = gl.getAttribLocation(this.pProg, "corner");
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.enableVertexAttribArray(aCorner);
    gl.vertexAttribPointer(aCorner, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.pointData.byteLength, gl.DYNAMIC_DRAW);
    const aPos = gl.getAttribLocation(this.pProg, "pos");
    const aKind = gl.getAttribLocation(this.pProg, "kind");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 12, 0);
    gl.vertexAttribDivisor(aPos, 1);
    gl.enableVertexAttribArray(aKind);
    gl.vertexAttribPointer(aKind, 1, gl.FLOAT, false, 12, 8);
    gl.vertexAttribDivisor(aKind, 1);
    const linePos = gl.getAttribLocation(this.lProg, "pos");
    const mk = (buf: WebGLBuffer, bytes: number) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(linePos);
      gl.vertexAttribPointer(linePos, 2, gl.FLOAT, false, 0, 0);
      return vao;
    };
    this.lVao = mk(this.lineBuf, this.lineData.byteLength);
    this.hVao = mk(this.handleBuf, this.handleData.byteLength);
    this.fVao = mk(this.fanBuf, this.fanData.byteLength);
    this.qVao = mk(this.quadBuf, 8 * 4);
    gl.bindVertexArray(null);
    this.rebuild("all");
  }
  private rebuild(dirty: Set<number> | "all") {
    const { g, gl } = this;
    const contours = dirty === "all" ? Array.from(g.starts, (_, i) => i) : [...dirty];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of contours) {
      const s = g.starts[c];
      const e = contourEnd(g, c);
      for (let i = s; i < e; i++) {
        const x = g.xs[i], y = -g.ys[i];
        this.pointData[i * 3] = x;
        this.pointData[i * 3 + 1] = y;
        this.pointData[i * 3 + 2] = this.sel[i] ? 3 : g.types[i] === OFF ? 2 : 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      this.flattenContour(c);
    }
    if (dirty === "all") this.bbox = [minX, minY, maxX, maxY];
    else this.bbox = [Math.min(this.bbox[0], minX), Math.min(this.bbox[1], minY), Math.max(this.bbox[2], maxX), Math.max(this.bbox[3], maxY)];
    this.handleCount = 0;
    for (let i = 0; i < g.count; i++) {
      if (g.types[i] !== OFF) continue;
      const c = g.contourOf[i];
      const s = g.starts[c];
      const e = contourEnd(g, c);
      const j = anchorOf(g, i, s, e);
      const h = this.handleCount * 4;
      this.handleData[h] = g.xs[i];
      this.handleData[h + 1] = -g.ys[i];
      this.handleData[h + 2] = g.xs[j];
      this.handleData[h + 3] = -g.ys[j];
      this.handleCount++;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
    if (dirty === "all") gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pointData);
    else for (const c of contours) gl.bufferSubData(gl.ARRAY_BUFFER, g.starts[c] * 12, this.pointData, g.starts[c] * 3, (contourEnd(g, c) - g.starts[c]) * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.handleBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.handleData, 0, this.handleCount * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    if (dirty === "all") gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.lineData);
    else for (const c of contours) gl.bufferSubData(gl.ARRAY_BUFFER, this.lineOffsets[c] * 8, this.lineData, this.lineOffsets[c] * 2, (this.lineOffsets[c + 1] - this.lineOffsets[c]) * 2);
    if (this.full) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.fanBuf);
      if (dirty === "all") gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.fanData);
      else for (const c of contours) gl.bufferSubData(gl.ARRAY_BUFFER, this.fanOffsets[c] * 8, this.fanData, this.fanOffsets[c] * 2, (this.fanOffsets[c + 1] - this.fanOffsets[c]) * 2);
    }
  }
  private flattenContour(c: number) {
    const { g } = this;
    const s = g.starts[c];
    const e = contourEnd(g, c);
    let lo = this.lineOffsets[c] * 2;
    const loEnd = this.lineOffsets[c + 1] * 2;
    let fo = this.fanOffsets[c] * 2;
    const foEnd = this.fanOffsets[c + 1] * 2;
    let px = g.xs[e - 1], py = -g.ys[e - 1];
    const fx = px, fy = py;
    this.fanData[fo++] = fx;
    this.fanData[fo++] = fy;
    const emit = (x: number, y: number) => {
      this.lineData[lo++] = px;
      this.lineData[lo++] = py;
      this.lineData[lo++] = x;
      this.lineData[lo++] = y;
      this.fanData[fo++] = x;
      this.fanData[fo++] = y;
      px = x;
      py = y;
    };
    let i = s;
    while (i < e) {
      if (g.types[i] === OFF) {
        const ax = g.xs[i], ay = -g.ys[i], bx = g.xs[i + 1], by = -g.ys[i + 1];
        const d = i + 2 < e ? i + 2 : s;
        const dx = g.xs[d], dy = -g.ys[d];
        const x0 = px, y0 = py;
        for (let k = 1; k <= SEGS; k++) {
          const t = k / SEGS, u = 1 - t;
          emit(u * u * u * x0 + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * dx, u * u * u * y0 + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * dy);
        }
        i += 3;
      } else {
        emit(g.xs[i], -g.ys[i]);
        i += 1;
      }
    }
    while (lo < loEnd) {
      this.lineData[lo++] = px;
      this.lineData[lo++] = py;
    }
    while (fo < foEnd) {
      this.fanData[fo++] = px;
      this.fanData[fo++] = py;
    }
  }
  frame(dirty: Set<number> | "all") {
    const { gl, v, g } = this;
    this.rebuild(dirty);
    gl.viewport(0, 0, this.c.width, this.c.height);
    gl.clearColor(0.055, 0.051, 0.071, 1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const vp = [v.width * v.dpr, v.height * v.dpr];
    const setLineU = (sc: number, ox: number, oy: number, color: number[]) => {
      gl.useProgram(this.lProg);
      gl.uniform2f(gl.getUniformLocation(this.lProg, "scale"), sc, sc);
      gl.uniform2f(gl.getUniformLocation(this.lProg, "offset"), ox, oy);
      gl.uniform2f(gl.getUniformLocation(this.lProg, "viewport"), vp[0], vp[1]);
      gl.uniform4fv(gl.getUniformLocation(this.lProg, "color"), color);
    };
    const sc = v.scale * v.dpr;
    const ox = v.ox * v.dpr;
    const oy = v.oy * v.dpr;
    if (this.full) {
      const fillWith = (s: number, x: number, y: number, color: number[]) => {
        gl.enable(gl.STENCIL_TEST);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
        gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
        setLineU(s, x, y, color);
        gl.bindVertexArray(this.fVao);
        for (let c = 0; c < g.starts.length; c++) gl.drawArrays(gl.TRIANGLE_FAN, this.fanOffsets[c], this.fanOffsets[c + 1] - this.fanOffsets[c]);
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
        const [x0, y0, x1, y1] = this.bbox;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array([x0, y0, x1, y0, x0, y1, x1, y1]));
        gl.bindVertexArray(this.qVao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disable(gl.STENCIL_TEST);
      };
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      fillWith(sc, ox, oy, [0.91, 0.9, 0.94, 0.18]);
      const ps = v.scale * 0.09 * v.dpr;
      for (let k = 0; k < 10; k++) fillWith(ps, (40 + k * 1050 * v.scale * 0.09) * v.dpr, (v.height - 30) * v.dpr, [0.79, 0.77, 0.84, 1]);
    }
    setLineU(sc, ox, oy, [0.62, 0.56, 0.96, 1]);
    gl.bindVertexArray(this.lVao);
    gl.drawArrays(gl.LINES, 0, this.lineOffsets[g.starts.length]);
    setLineU(sc, ox, oy, [0.36, 0.34, 0.44, 1]);
    gl.bindVertexArray(this.hVao);
    gl.drawArrays(gl.LINES, 0, this.handleCount * 2);
    gl.useProgram(this.pProg);
    gl.uniform2f(gl.getUniformLocation(this.pProg, "scale"), sc, sc);
    gl.uniform2f(gl.getUniformLocation(this.pProg, "offset"), ox, oy);
    gl.uniform2f(gl.getUniformLocation(this.pProg, "viewport"), vp[0], vp[1]);
    gl.uniform1f(gl.getUniformLocation(this.pProg, "px"), 5 * v.dpr);
    gl.bindVertexArray(this.pVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.count);
    gl.bindVertexArray(null);
  }
  destroy() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.c.remove();
  }
}
