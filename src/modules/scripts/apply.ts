import type { DocRecord, GlyphRecord, GroupRecord, InfoRecord, LibRecord, PlistValue, ScriptInput, ScriptOutput, StudioApi } from "../../core/api.ts";

const GLYPH_VIEW = "glyphs.editor";

export function scriptInput(api: StudioApi): ScriptInput | null {
  const project = api.project.current();
  if (!project) return null;
  const masters = project.sources.flatMap((sid) => {
    const layer = api.glyphs.defaultLayer(sid);
    if (!layer) return [];
    const glyphs: GlyphRecord[] = [];
    for (const key of api.document.list(api.keys.glyphsOf(sid, layer))) {
      const g = api.document.get<GlyphRecord>(key);
      if (g) glyphs.push(g);
    }
    const kerning: [string, string, number][] = [];
    for (const key of api.document.list(api.keys.kernOf(sid))) {
      const k = api.document.get<DocRecord>(key);
      if (k?.kind === "kern") kerning.push([k.first, k.second, k.value]);
    }
    const groups: [string, string[]][] = [];
    for (const key of api.document.list(api.keys.groupsOf(sid))) {
      const g = api.document.get<GroupRecord>(key);
      if (g) groups.push([g.name, [...g.members]]);
    }
    const ds = api.document.get<DocRecord>(api.keys.designspace());
    const name = (ds?.kind === "designspace" ? ds.masters.find((m) => m.source === sid)?.name : undefined) ?? sid.split("/").pop() ?? sid;
    return [{ id: sid, name, info: api.document.get<InfoRecord>(api.keys.info(sid))?.fields ?? {}, glyphs, order: api.glyphs.ordered(sid, layer).map((r) => r.name), kerning, groups }];
  });
  const current = api.master.get() ?? project.sources[0];
  const ref = api.glyph.get();
  const inGlyphView = api.view.get() === GLYPH_VIEW;
  const selection = inGlyphView && ref ? [ref.glyph] : [...api.glyphSelection.get()];
  return { masters, current, selection, glyph: ref?.glyph ?? null };
}

export interface Applied {
  readonly glyphs: number;
  readonly masters: number;
  readonly other: number;
}

export function applyOutput(api: StudioApi, name: string, out: ScriptOutput): Applied {
  const touchedMasters = new Set<string>();
  let other = 0;
  const changes = out.glyphs.length + out.info.length + out.kerning.length + out.groups.length;
  if (changes === 0) return { glyphs: 0, masters: 0, other: 0 };
  api.transact({ key: "edit.script", vars: { name } }, (tx) => {
    const orderEdits = new Map<string, { add: string[]; remove: Set<string> }>();
    const edit = (sid: string) => {
      let e = orderEdits.get(sid);
      if (!e) {
        e = { add: [], remove: new Set() };
        orderEdits.set(sid, e);
      }
      return e;
    };
    for (const c of out.glyphs) {
      const layer = api.glyphs.defaultLayer(c.source);
      if (!layer) continue;
      const key = api.keys.glyph(c.source, layer, c.name);
      touchedMasters.add(c.source);
      if (c.record) tx.set(key, c.record);
      else {
        tx.delete(key);
        edit(c.source).remove.add(c.name);
      }
    }
    for (const a of out.added) edit(a.source).add.push(a.name);
    for (const [sid, e] of orderEdits) {
      const libKey = api.keys.lib(sid);
      const lib = tx.get<LibRecord>(libKey);
      const order = lib?.value["public.glyphOrder"];
      if (!lib || order?.t !== "array") continue;
      const names = order.v.flatMap((v) => (v.t === "string" && !e.remove.has(v.v) ? [v.v] : []));
      const known = new Set(names);
      const next = [...names, ...e.add.filter((n) => !known.has(n))];
      tx.set(libKey, { ...lib, value: { ...lib.value, "public.glyphOrder": { t: "array", v: next.map((v): PlistValue => ({ t: "string", v })) } } });
    }
    const infoBySource = new Map<string, typeof out.info>();
    for (const i of out.info) infoBySource.set(i.source, [...(infoBySource.get(i.source) ?? []), i]);
    for (const [sid, items] of infoBySource) {
      const key = api.keys.info(sid);
      const info = tx.get<InfoRecord>(key) ?? { kind: "info" as const, fields: {} };
      const fields = { ...info.fields };
      for (const i of items) {
        if (i.value === null) delete fields[i.key];
        else fields[i.key] = i.value;
      }
      tx.set(key, { ...info, fields });
      touchedMasters.add(sid);
      other += items.length;
    }
    for (const k of out.kerning) {
      const key = api.keys.kern(k.source, k.first, k.second);
      if (k.value === null) tx.delete(key);
      else tx.set(key, { kind: "kern", first: k.first, second: k.second, value: k.value });
      touchedMasters.add(k.source);
      other++;
    }
    for (const g of out.groups) {
      const key = api.keys.group(g.source, g.name);
      if (g.members === null) tx.delete(key);
      else tx.set(key, { kind: "group", name: g.name, members: g.members });
      touchedMasters.add(g.source);
      other++;
    }
  });
  return { glyphs: out.glyphs.length, masters: touchedMasters.size, other };
}
