import { useRef } from "react";
import type { Studio } from "../core/api.ts";
import type { ToolContribution } from "../core/manifest.ts";
import { useIndicator } from "../ui/motion.ts";

interface ToolRailProps {
  studio: Studio;
  tools: ToolContribution[];
  active: string | undefined;
  onTool: (id: string) => void;
  labelled?: boolean;
}

export function ToolRail({ studio, tools, active, onTool, labelled = false }: ToolRailProps) {
  const { api } = studio;
  const rail = useRef<HTMLElement>(null);
  useIndicator(rail, '.tool[aria-pressed="true"]', `${active}|${tools.length}|${labelled}`);
  return (
    <nav ref={rail} className="tool-rail" data-labelled={labelled || undefined} aria-label={api.t("shell.tools")}>
      <span className="zs-indicator tool-indicator" aria-hidden="true" />
      {tools.map((tool) => {
        const command = tool.id.replace(".", ".tool-");
        const keys = api.commands.isEnabled(command) ? api.commands.shortcutLabel(command) : null;
        const label = keys ? `${api.t(tool.title)} (${keys})` : api.t(tool.title);
        return (
          <button key={tool.id} className="tool" aria-pressed={tool.id === active} aria-label={label} title={label} onClick={() => onTool(tool.id)}>
            <tool.icon size={labelled ? 20 : 18} />
            {labelled && <span className="tool-label">{api.t(tool.title)}</span>}
          </button>
        );
      })}
    </nav>
  );
}
