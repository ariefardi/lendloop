import { CookingPot, Drill, Shovel, Tent, Wrench } from "lucide-react";
import type { Tool } from "./ToolForm";

const icons = { "power tools": Drill, garden: Shovel, kitchen: CookingPot, camping: Tent, other: Wrench };

/** Tools on loan leave a dashed outline, like the empty spot on a workshop board. */
export function ToolIcon({ category, away = false, size = 60 }: { category: Tool["category"]; away?: boolean; size?: number }) {
  const Icon = icons[category];
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={away ? 1 : 1.75}
      strokeDasharray={away ? "2 2" : undefined}
      className={away ? "text-white/70" : "text-tool"}
    />
  );
}
