import type { ReactNode } from "react";
import { Modal } from "./Modal";

interface Props {
  title: string;
  /** What will happen, in a sentence or two. */
  children: ReactNode;
  /** Names the action, for example "Delete project". */
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** A yes-or-no question asked before an action that is not undone in one click. Escape cancels. */
export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel }: Props) {
  return (
    <Modal className="confirm" labelledBy="confirm-title" onClose={onCancel}>
      <h2 id="confirm-title">{title}</h2>
      <div className="confirm-text">{children}</div>
      <div className="confirm-actions">
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
