import {ChevronDown} from "lucide-react";
import type {ComponentPropsWithoutRef} from "react";

/** The decoder dropdown treatment sized to its options for inline controls. */
interface IInlineSelectProps extends ComponentPropsWithoutRef<"select"> {}

export const InlineSelect: React.FC<IInlineSelectProps> = (props) => {
  return (
    <span className="select-wrap inline">
      <select {...props} />
      <ChevronDown size={13} aria-hidden="true" />
    </span>
  );
};
