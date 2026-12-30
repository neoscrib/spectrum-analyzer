import {
  useId,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode
} from "react";
import {ChevronDown} from "lucide-react";
import {usePhoneLayout} from "./usePhoneLayout";

/** Disclosure hides mounted content, preserving decoder, form and replay state.
 * Phone-only sections remain expanded on desktop regardless of their phone state. */
interface ICollapsibleSectionProps extends Omit<
  ComponentPropsWithoutRef<"section">,
  "title"
> {
  title: string;
  header?: ReactNode;
  mobileOnly?: boolean;
  defaultOpen?: boolean;
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
  toggleDisabled?: boolean;
}

export const CollapsibleSection: React.FC<ICollapsibleSectionProps> = ({
  title,
  header,
  mobileOnly = true,
  defaultOpen = true,
  expanded,
  onExpandedChange,
  toggleDisabled = false,
  children,
  className = "",
  ...props
}) => {
  const mobile = usePhoneLayout();
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const id = useId();
  const canCollapse = !mobileOnly || mobile;
  const open = !canCollapse || (expanded ?? localOpen);

  return (
    <section
      {...props}
      className={`${className} collapsible-section ${canCollapse ? "can-collapse" : ""} ${open ? "is-expanded" : "is-collapsed"}`}
    >
      {(header || canCollapse) && (
        <div className="collapsible-heading">
          {header ?? <h2>{title}</h2>}
          {canCollapse && (
            <button
              className="section-toggle"
              type="button"
              aria-label={title}
              title={`${open ? "Collapse" : "Expand"} ${title}`}
              aria-expanded={open}
              aria-controls={id}
              disabled={toggleDisabled}
              onClick={() => {
                setLocalOpen(!open);
                onExpandedChange?.(!open);
              }}
            >
              <ChevronDown size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      <div id={id} className="collapsible-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
};
