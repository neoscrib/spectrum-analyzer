import {ChevronRight} from "lucide-react";

interface ISummaryProps {
  children: React.ReactNode;
}

/** Keep the native disclosure's keyboard interaction and focus behavior. */
export const Summary: React.FC<ISummaryProps> = ({children}) => {
  return (
    <summary>
      <ChevronRight className="disclosure-chevron" size={16} aria-hidden />
      <span className="summary-content">{children}</span>
    </summary>
  );
};
