import { MOD } from "../lib/platform";
import { Modal } from "./Modal";

interface Props {
  /** The scratchpad note: what is typed here and not saved stays in the scratchpad. */
  text: string;
  onText: (text: string) => void;
  /** Saves the note as a prompt in the Inbox. Resolves to true when that is done. */
  onSave: () => Promise<boolean>;
  onClose: () => void;
}

/**
 * The scratchpad in a window of its own, with room to write.
 * Opened by the global shortcut and from the menu bar icon, when you come from another application.
 */
export function CaptureDialog({ text, onText, onSave, onClose }: Props) {
  const save = async () => {
    if (await onSave()) onClose();
  };

  return (
    <Modal className="capture" labelledBy="capture-title" onClose={onClose}>
      <h2 id="capture-title">New prompt</h2>
      <textarea
        spellCheck={false}
        aria-labelledby="capture-title"
        placeholder="Write the prompt now, file it into a project later"
        value={text}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void save();
          }
        }}
      />
      <div className="capture-foot">
        <span className="capture-hint">{MOD}↵ saves it to the Inbox</span>
        <button className="btn" onClick={onClose}>
          Close
        </button>
        <button className="btn primary" disabled={text.trim() === ""} onClick={() => void save()}>
          Save to Inbox
        </button>
      </div>
    </Modal>
  );
}
