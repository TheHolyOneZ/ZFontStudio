import { readSmartFilters, writeSmartFilters, type LibRecord, type SmartFilter, type StudioApi, type TKey } from "../../core/api.ts";

export function smartSource(api: StudioApi): string | null {
  return api.project.current()?.sources[0] ?? null;
}

export function smartFilters(api: StudioApi): SmartFilter[] {
  const sid = smartSource(api);
  const lib = sid ? api.document.get<LibRecord>(api.keys.lib(sid)) : undefined;
  return lib ? readSmartFilters(lib.value) : [];
}

export function saveSmartFilters(api: StudioApi, filters: readonly SmartFilter[], label: TKey, name: string) {
  const sid = smartSource(api);
  if (!sid) return;
  const key = api.keys.lib(sid);
  api.transact({ key: label, vars: { name } }, (tx) => {
    const lib = tx.get<LibRecord>(key) ?? { kind: "lib", value: {} };
    tx.set(key, { ...lib, value: writeSmartFilters(lib.value, filters) });
  });
}
