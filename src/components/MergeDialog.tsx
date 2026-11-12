import { useState } from "react";
import { INBOX, type Library } from "../lib/types";
import { Modal } from "./Modal";

interface Props {
  lib: Library;
  /** The project that stays, and takes the prompts of the others. */
  into: string;
  /** True when folders of other tools have a project: those of a merged project follow it. */
  imports: boolean;
  /** Resolves once the projects are merged, or the merge has failed (a toast says why). */
  onMerge: (projects: string[]) => Promise<unknown>;
  onClose: () => void;
}

const many = (count: number, one: string, more = one + "s") => `${count.toLocaleString()} ${count === 1 ? one : more}`;

/**
 * Merge other projects into the one whose list is shown: the same project under several names, after an import.
 * Nothing moves before "Merge".
 */
export function MergeDialog({ lib, into, imports, onMerge, onClose }: Props) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [merging, setMerging] = useState(false);

  const counts = new Map<string, number>();
  for (const prompt of lib.prompts) counts.set(prompt.project, (counts.get(prompt.project) ?? 0) + 1);
  // The Inbox is always there: it can take projects in, and goes into none.
  const others = lib.projects.filter((project) => project !== INBOX && project !== into);
  const chosen = others.filter((project) => ticked.has(project));
  const moving = chosen.reduce((sum, project) => sum + (counts.get(project) ?? 0), 0);

  const tick = (project: string, on: boolean) =>
    setTicked((all) => {
      const next = new Set(all);
      if (on) next.add(project);
      else next.delete(project);
      return next;
    });

  const merge = async () => {
    setMerging(true);
    await onMerge(chosen);
    onClose();
  };

  return (
    <Modal className="merge" labelledBy="merge-title" onClose={onClose}>
      <h2 id="merge-title">Merge into “{into}”</h2>
      <p className="merge-text">
        Tick the projects whose prompts belong in “{into}”. They move there with their dates, and the ticked projects
        leave the list.
      </p>
      <ul className="merge-list">
        {others.map((project) => (
          <li key={project}>
            <label className="check">
              <input type="checkbox" checked={ticked.has(project)} disabled={merging} onChange={(e) => tick(project, e.target.checked)} />
              <span className="merge-name">{project}</span>
              <span className="count">{many(counts.get(project) ?? 0, "prompt")}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="setting-note">
        Nothing is erased: the emptied folders go to <span className="path">_trash</span> in your library folder.
        {imports && ` What is imported later from the folders of these projects goes to “${into}” too.`}
      </p>
      <div className="confirm-actions">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" disabled={chosen.length === 0 || merging} onClick={() => void merge()}>
          {merging
            ? "Merging…"
            : chosen.length === 0
              ? "Merge"
              : `Merge ${many(chosen.length, "project")}, ${many(moving, "prompt")}`}
        </button>
      </div>
    </Modal>
  );
}
