import { useEffect, useMemo, useState } from "react";
import { shortPath } from "../lib/sources/folders";
import { withoutSecrets } from "../lib/sources/noise";
import { chosenPrompts } from "../lib/sources/plan";
import type { SourceReader } from "../lib/sources/types";
import { fold, titleOf } from "../lib/text";
import { INBOX } from "../lib/types";
import type { FolderChoice, Review, SourcesApi } from "../useSources";
import { Modal } from "./Modal";

interface Props {
  reader: SourceReader;
  sources: SourcesApi;
  projects: string[];
  /** Called with the number of prompts added, once they are in the library. */
  onDone: (added: number) => void;
  onClose: () => void;
}

/** How many prompts of a folder are listed when it is opened: enough to recognise it. */
const LISTED = 40;

const many = (count: number, one: string, more = one + "s") => `${count.toLocaleString()} ${count === 1 ? one : more}`;
const day = (date: number) => new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/**
 * The review of an import from another tool: the prompts it typed, by folder, each folder with the project
 * its prompts will go to. Nothing is written before "Import".
 */
export function SourceImportDialog({ reader, sources, projects, onDone, onClose }: Props) {
  const [review, setReview] = useState<Review | null>(null);
  const [problem, setProblem] = useState("");
  const [choices, setChoices] = useState<FolderChoice[]>([]);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [keepImporting, setKeepImporting] = useState(sources.settings.sources[reader.id].auto);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let closed = false;
    sources.review(reader.id).then(
      (read) => {
        if (closed) return;
        setReview(read);
        setChoices(read.folders.map((folder) => ({ cwd: folder.cwd, project: folder.project, included: !folder.excluded })));
      },
      (e) => closed || setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      closed = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader.id]);

  const choose = (cwd: string, patch: Partial<FolderChoice>) =>
    setChoices((all) => all.map((choice) => (choice.cwd === cwd ? { ...choice, ...patch } : choice)));

  const included = choices.filter((choice) => choice.included);
  const includedKey = JSON.stringify(included.map((choice) => choice.cwd));
  // A text sent several times is kept once: the count is of what will be written, whatever the projects are named.
  const count = useMemo(() => {
    const cwds = new Set<string>(JSON.parse(includedKey));
    return review ? chosenPrompts(reader.id, review.folders.filter((folder) => cwds.has(folder.cwd))).length : 0;
  }, [review, includedKey, reader.id]);
  const projectCount = new Set(included.map((choice) => fold(choice.project.trim() || INBOX))).size;

  const runImport = async () => {
    if (!review) return;
    setProgress({ done: 0, total: count });
    const added = await sources.confirm(reader.id, review, choices, keepImporting, (done, total) => setProgress({ done, total }));
    setProgress(null);
    if (added === undefined) return; // the library said why in a toast
    onDone(added);
    onClose();
  };

  const found = review ? review.folders.reduce((sum, folder) => sum + folder.prompts.length, 0) : 0;
  const left = review?.leftOut;
  const leftOut = left
    ? [
        left.known > 0 && `${many(left.known, "prompt")} already imported or deleted since`,
        left.repeats > 0 && `${many(left.repeats, "prompt")} you already have, word for word`,
        left.commands > 0 && many(left.commands, "command"),
        left.short > 0 && `${many(left.short, "reply", "replies")} shorter than ${sources.settings.minLength} characters`,
        left.injected > 0 && `${many(left.injected, "text")} written by the tool itself`,
      ].filter((part): part is string => !!part)
    : [];

  return (
    <Modal className="source-import" labelledBy="source-import-title" onClose={onClose}>
      <header className="settings-head">
        <h2 id="source-import-title">Import from {reader.label}</h2>
        <button className="btn quiet" onClick={onClose}>
          Close
        </button>
      </header>

      {problem ? (
        <p className="form-problem">
          {reader.label} could not be read: {problem}
        </p>
      ) : !review || !left ? (
        <p className="setting-note">Reading {reader.reads}…</p>
      ) : (
        <>
          <div className="source-summary">
            <p>
              {found === 0
                ? "Nothing new to import."
                : `${many(found, "prompt")} typed in ${reader.label}, in ${many(review.folders.length, "folder")}. Choose the project of each folder, and untick the folders to leave out.`}
            </p>
            {leftOut.length > 0 && <p className="setting-note">Left out: {leftOut.join(", ")}.</p>}
            {review.unreadable > 0 && (
              <p className="setting-note">
                {many(review.unreadable, "line or file", "lines or files")} of {reader.reads} could not be read, and{" "}
                {review.unreadable === 1 ? "was" : "were"} passed over.
              </p>
            )}
            {review.notes.map((note) => (
              <p key={note} className="setting-note">
                {note}
              </p>
            ))}
            {left.secrets.length > 0 && (
              <details className="source-secrets">
                <summary>
                  {many(left.secrets.length, "prompt")} left out: {left.secrets.length === 1 ? "it looks" : "they look"} like{" "}
                  {left.secrets.length === 1 ? "it holds" : "they hold"} a key or a password
                </summary>
                <ul>
                  {left.secrets.slice(0, LISTED).map((prompt) => (
                    <li key={prompt.sourceId}>
                      <span className="count">{day(prompt.date)}</span> {titleOf(withoutSecrets(prompt.text), 80)}
                    </li>
                  ))}
                  {left.secrets.length > LISTED && <li className="setting-note">and {many(left.secrets.length - LISTED, "other")}</li>}
                </ul>
              </details>
            )}
          </div>

          {found > 0 && (
            <div className="source-folders">
              <datalist id="source-projects">
                {projects.map((project) => (
                  <option key={project} value={project} />
                ))}
              </datalist>
              {review.folders.map((folder, i) => {
                const choice = choices[i];
                if (!choice) return null;
                const name = folder.cwd === "" ? "No folder recorded" : shortPath(folder.cwd);
                // Excluded through a folder above it: only Settings can change that.
                const locked = folder.excluded && !sources.settings.excluded.includes(folder.cwd);
                const first = folder.prompts[0].date;
                const last = folder.prompts[folder.prompts.length - 1].date;
                const isNew = !projects.some((project) => fold(project) === fold(choice.project.trim() || INBOX));
                return (
                  <section key={folder.cwd} className={"source-folder" + (choice.included ? "" : " is-out")}>
                    <label className="check source-folder-name" title={locked ? "Excluded in Settings, with the folder it is in" : folder.cwd}>
                      <input
                        type="checkbox"
                        checked={choice.included}
                        disabled={locked}
                        onChange={(e) => choose(folder.cwd, { included: e.target.checked })}
                      />
                      <span className="path">{name}</span>
                    </label>
                    <span className="count">
                      {many(folder.prompts.length, "prompt")}, {day(first) === day(last) ? day(first) : `${day(first)} to ${day(last)}`}
                    </span>
                    <label className="field source-folder-project">
                      <span className="field-label">Project</span>
                      <input
                        className="group-name"
                        list="source-projects"
                        aria-label={`Project for ${name}`}
                        value={choice.project}
                        disabled={!choice.included}
                        onChange={(e) => choose(folder.cwd, { project: e.target.value })}
                      />
                      {choice.included && isNew && <span className="hint">new project</span>}
                    </label>
                    <details
                      className="source-folder-prompts"
                      onToggle={(e) => {
                        const open = e.currentTarget.open;
                        setOpened((all) => {
                          const next = new Set(all);
                          if (open) next.add(folder.cwd);
                          else next.delete(folder.cwd);
                          return next;
                        });
                      }}
                    >
                      <summary>Show the newest</summary>
                      {opened.has(folder.cwd) && (
                        <ul>
                          {folder.prompts
                            .slice(-LISTED)
                            .reverse()
                            .map((prompt) => (
                              <li key={prompt.sourceId} title={prompt.text.slice(0, 600)}>
                                <span className="count">{day(prompt.date)}</span> {titleOf(prompt.text, 110)}
                              </li>
                            ))}
                          {folder.prompts.length > LISTED && (
                            <li className="setting-note">and {many(folder.prompts.length - LISTED, "older one")}</li>
                          )}
                        </ul>
                      )}
                    </details>
                  </section>
                );
              })}
            </div>
          )}

          <footer className="source-foot">
            {found > 0 && (
              <div className="source-foot-notes">
                <label className="check">
                  <input type="checkbox" checked={keepImporting} onChange={(e) => setKeepImporting(e.target.checked)} />
                  Keep importing what I type in {reader.label}
                </label>
                <p className="setting-note">
                  They arrive as used, at the date they were typed. A folder you untick stays out of later imports too: the
                  list is in Settings.
                </p>
              </div>
            )}
            <span className="spacer" />
            {found > 0 ? (
              <button className="btn primary" disabled={!!progress || (count === 0 && included.length > 0)} onClick={() => void runImport()}>
                {progress
                  ? `Importing ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}…`
                  : count === 0
                    ? "Leave them all out"
                    : `Import ${many(count, "prompt")} into ${many(projectCount, "project")}`}
              </button>
            ) : (
              <button className="btn" onClick={onClose}>
                Close
              </button>
            )}
          </footer>
        </>
      )}
    </Modal>
  );
}
