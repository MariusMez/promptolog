import { useEffect, useMemo, useState } from "react";
import { sourceLabel } from "../lib/sources";
import { projectFor, shortPath, type ToolFolder } from "../lib/sources/folders";
import { INBOX, type Library } from "../lib/types";
import type { SourcesApi } from "../useSources";
import { Modal } from "./Modal";

interface Props {
  lib: Library;
  /** The project whose AI projects are chosen. */
  project: string;
  sources: SourcesApi;
  /** `changes`: the project of each folder that changes; `uids`: the prompts of the Inbox to move to `project`. */
  onSave: (changes: Record<string, string>, uids: string[]) => void;
  onClose: () => void;
}

const many = (count: number, one: string, more = one + "s") => `${count.toLocaleString()} ${count === 1 ? one : more}`;
const day = (date: number) => new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/**
 * Which projects of the AI tools send their prompts to a project: as many as wanted, whatever they are called.
 * For Claude Code, the application of Claude, Codex and Gemini CLI, a project is the folder they work in. Nothing changes before "Save".
 */
export function LinksDialog({ lib, project, sources, onSave, onClose }: Props) {
  const [found, setFound] = useState<ToolFolder[] | null>(null);
  const [problem, setProblem] = useState("");
  // Only what was clicked: the others are as the links say.
  const [clicked, setClicked] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [bring, setBring] = useState(true);

  const { survey } = sources;
  useEffect(() => {
    let closed = false;
    survey().then(
      (folders) => closed || setFound(folders),
      (e) => closed || setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      closed = true;
    };
  }, [survey]);

  const rows = useMemo(() => {
    if (!found) return [];
    const inInbox = new Map(lib.prompts.flatMap((p) => (p.project === INBOX && p.sourceId ? [[p.sourceId, p.uid]] : [])));
    // A linked folder can be missing from the history: used on another computer, or too long ago.
    const known = new Set(found.map((folder) => folder.cwd));
    const others = Object.keys(lib.links).filter((cwd) => lib.links[cwd] === project && !known.has(cwd));
    return [...found, ...others.map((cwd): ToolFolder => ({ cwd, sources: [], last: 0, sourceIds: [] }))]
      .map((folder) => ({
        ...folder,
        goesTo: projectFor(folder.cwd, lib.projects, lib.links) ?? INBOX,
        waiting: folder.sourceIds.flatMap((id) => inInbox.get(id) ?? []),
      }))
      .sort((a, b) => Number(b.goesTo === project) - Number(a.goesTo === project)); // otherwise the one used last first
  }, [found, lib, project]);

  const isOn = (row: (typeof rows)[number]) => clicked.get(row.cwd) ?? row.goesTo === project;
  const changed = rows.filter((row) => isOn(row) !== (row.goesTo === project));
  const waiting = rows.filter(isOn).flatMap((row) => row.waiting);
  const moving = bring ? waiting : [];

  const save = () => {
    // A ticked folder that only came here by its name, or by the folder above it, is linked for good.
    const links = rows.flatMap((row) => (isOn(row) ? (lib.links[row.cwd] === project ? [] : [[row.cwd, project]]) : row.goesTo === project ? [[row.cwd, INBOX]] : []));
    onSave(Object.fromEntries(links), moving);
    onClose();
  };

  return (
    <Modal className="merge links" labelledBy="links-title" onClose={onClose}>
      <h2 id="links-title">AI projects of “{project}”</h2>
      <p className="merge-text">
        Tick the projects of your AI tools whose prompts belong here, as many as you like. “{project}” is only a label:
        it does not have to be their name, and you can change it without losing them.
      </p>
      {problem ? (
        <p className="form-problem">The history of your AI tools could not be read: {problem}</p>
      ) : !found ? (
        <p className="setting-note">Reading the history of your AI tools…</p>
      ) : rows.length === 0 ? (
        <p className="setting-note">Nothing was typed yet in the AI tools that are turned on in Settings, Sources.</p>
      ) : (
        <ul className="merge-list">
          {rows.map((row) => (
            <li key={row.cwd}>
              <label className="check" title={row.cwd}>
                <input type="checkbox" checked={isOn(row)} onChange={(e) => setClicked(new Map(clicked).set(row.cwd, e.target.checked))} />
                <span className="merge-name">
                  <span className="path">{shortPath(row.cwd)}</span>
                  <span className="link-about">
                    {[
                      row.sources.length > 0 ? `${row.sources.map(sourceLabel).join(", ")}, last used ${day(row.last)}` : "Not in the history of this computer",
                      row.goesTo !== project && `goes to ${row.goesTo === INBOX ? "the Inbox" : `“${row.goesTo}”`}`,
                      row.waiting.length > 0 && `${many(row.waiting.length, "prompt")} in the Inbox`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <label className="check">
          <input type="checkbox" checked={bring} onChange={(e) => setBring(e.target.checked)} />
          Also move here the {many(waiting.length, "prompt")} from the ticked projects that {waiting.length === 1 ? "is" : "are"} in the Inbox
        </label>
      )}
      <p className="setting-note">What is typed later in a project you untick goes to the Inbox. Prompts already filed in another project stay there.</p>
      <div className="confirm-actions">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" disabled={changed.length === 0 && moving.length === 0} onClick={save}>
          Save
        </button>
      </div>
    </Modal>
  );
}
