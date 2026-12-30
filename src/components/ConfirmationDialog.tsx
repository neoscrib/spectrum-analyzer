import {useId, useLayoutEffect, useRef} from "react";
import {createPortal} from "react-dom";
import {TriangleAlert} from "lucide-react";

export interface ConfirmationRequest {
  title: string;
  message: string;
  action: string;
  onConfirm: () => void;
}

interface IConfirmationDialogProps {
  request: ConfirmationRequest | undefined;
  onDismiss: () => void;
}

export const ConfirmationDialog: React.FC<IConfirmationDialogProps> = ({
  request,
  onDismiss
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const description = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }
    element.showModal();
    return () => element.close();
  }, [request]);

  if (!request) {
    return null;
  }
  const finish = (accepted: boolean) => {
    if (!dialog.current?.open) {
      return;
    }
    // Return focus to the opener before the action can remove it.
    dialog.current.close();
    onDismiss();
    if (accepted) {
      request.onConfirm();
    }
  };

  // The library and notebook can already be modal. Keep their styling and
  // keyboard shortcuts out of the topmost dialog.
  return createPortal(
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={heading}
      aria-describedby={description}
      className="app-access-dialog confirmation-dialog"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) {
          finish(false);
        }
      }}
    >
      <div>
        <h2 id={heading}>
          <TriangleAlert size={19} aria-hidden />
          {request.title}
        </h2>
        <p id={description}>{request.message}</p>
        <footer>
          <button
            type="button"
            className="button"
            onClick={() => finish(false)}
          >
            Cancel
          </button>
          <button type="button" className="button" onClick={() => finish(true)}>
            {request.action}
          </button>
        </footer>
      </div>
    </dialog>,
    document.body
  );
};
