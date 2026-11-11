import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  /** Sets the width and the look of what is inside. */
  className: string;
  /** The id of the heading that names the window. */
  labelledBy: string;
  /** Called on Escape and on a click outside. */
  onClose: () => void;
  children: ReactNode;
}

/** A native modal <dialog>: the rest of the app cannot be reached while it is open. */
export function Modal({ className, labelledBy, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    // Strict mode runs effects twice in development, and an open dialog cannot be opened again.
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`modal ${className}`}
      aria-labelledby={labelledBy}
      onClose={onClose}
      // A click on the backdrop lands on the <dialog> itself; its content is in the inner box.
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-box">{children}</div>
    </dialog>
  );
}
