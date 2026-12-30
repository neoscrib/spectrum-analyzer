import {
  useId,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode
} from "react";
import {ChevronRight, type LucideIcon} from "lucide-react";

/** Keep decoder state, form drafts and active sessions mounted while folded. */
interface ICollapsibleSectionProps extends Omit<
  ComponentPropsWithoutRef<"section">,
  "title"
> {
  title: string;
  header?: ReactNode;
  icon?: LucideIcon;
  defaultOpen?: boolean;
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
  toggleDisabled?: boolean;
}

export const CollapsibleSection: React.FC<ICollapsibleSectionProps> = ({
  title,
  header,
  icon: Icon,
  defaultOpen = true,
  expanded,
  onExpandedChange,
  toggleDisabled = false,
  children,
  className = "",
  ...props
}) => {
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const id = useId();
  const open = expanded ?? localOpen;

  return (
    <section
      {...props}
      className={
        "collapsible-section " +
        className +
        (open ? " is-expanded" : " is-collapsed")
      }
    >
      <div className="collapsible-heading">
        <button
          className="section-toggle"
          type="button"
          aria-label={title}
          title={(open ? "Collapse " : "Expand ") + title}
          aria-expanded={open}
          aria-controls={id}
          disabled={toggleDisabled}
          onClick={() => {
            if (expanded === undefined) {
              setLocalOpen(!open);
            }
            onExpandedChange?.(!open);
          }}
        >
          <ChevronRight className="disclosure-chevron" size={16} aria-hidden />
        </button>
        {Icon && <Icon className="section-icon" size={18} aria-hidden />}
        {header ?? <h2>{title}</h2>}
      </div>
      <div id={id} className="collapsible-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
};
