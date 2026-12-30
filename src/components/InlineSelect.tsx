import { ChevronDown } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";

/** The decoder dropdown treatment sized to its options for inline controls. */
export function InlineSelect(props: ComponentPropsWithoutRef<"select">) {
  return (
    <span className="select-wrap inline">
      <select {...props} />
      <ChevronDown size={13} aria-hidden="true" />
    </span>
  );
}
