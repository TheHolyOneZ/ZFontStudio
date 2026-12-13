import { looksLikeSvg, type ModuleManifest, type StudioApi } from "../../core/api.ts";
import { placeSvg } from "./place.ts";
import { SvgNotice } from "./SvgNotice.tsx";

const GLYPH_VIEW = "glyphs.editor";

const canImport = (api: StudioApi) => api.view.get() === GLYPH_VIEW && api.glyph.get() !== null;

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

const manifest: ModuleManifest = {
  id: "svg",
  name: "module.svg",
  modes: ["designer", "beginner"],
  activate(api) {
    if (typeof window === "undefined") return;
    window.addEventListener("paste", (e) => {
      if (!canImport(api) || typing(e.target)) return;
      const data = e.clipboardData;
      const text = data?.getData("image/svg+xml") || data?.getData("text/plain") || "";
      if (!looksLikeSvg(text)) return;
      e.preventDefault();
      void placeSvg(api, text);
    });
  },
  contributes: {
    commands: [
      {
        id: "svg.import",
        title: "command.importSvg",
        enabled: (api) => canImport(api) && api.files.available(),
        run: async (api) => {
          const file = await api.files.openText(api.t("svg.pick"), ["svg"]);
          if (file) await placeSvg(api, file.text);
        },
      },
    ],
    notices: [{ id: "svg.result", component: SvgNotice, order: 3 }],
  },
};

export default manifest;
