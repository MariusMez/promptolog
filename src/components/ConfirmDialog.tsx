import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  title: string;
  /** What will happen, in a sentence or two. */
  children: ReactNode;
  /** Names the action, for example "Delete project". */
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * A yes-or-no question asked before an action that is not undone in one click.
 * A native modal <dialog>: the rest of the window cannot be reached while it is open, and Escape cancels.
 */
export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    // Strict mode runs effects twice in development, and an open dialog cannot be opened again.
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="confirm"
      aria-labelledby="confirm-title"
      onClose={onCancel}
      // A click on the backdrop lands on the <dialog> itself; its content is in the inner box.
      onMouseDown={(e) => e.target === e.currentTarget && onCancel()}
    >
      <div className="confirm-box">
        <h2 id="confirm-title">{title}</h2>
        <div className="confirm-text">{children}</div>
        <div className="confirm-actions">
          <button className="btn" autoFocus onClick={onCancel}>
            Cancel
          </button>
          <button className="btn danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
