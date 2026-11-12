import { useEffect, useMemo, useRef, useState } from "react";
import { suggestGroups, type SuggestedGroup } from "../lib/grouping";
import type { ImportGroup } from "../lib/library";
import { groupWithOllama } from "../lib/ollama";
import { httpFetch } from "../lib/platform";
import type { SourceId } from "../lib/sources/types";
import { fold, previewOf, splitPrompts, titleOf } from "../lib/text";
import { INBOX, type Prompt } from "../lib/types";
import type { OllamaApi } from "../useOllama";
import type { SourcesApi } from "../useSources";
import { SourcesSettings } from "./SourcesSettings";
import { panelOf, Tabs } from "./Tabs";

interface Props {
  projects: string[];
  /** The library, for what the other tab says of each tool. */
  prompts: Prompt[];
  ollama: OllamaApi;
  sources: SourcesApi;
  onImport: (groups: ImportGroup[], markUsed: boolean) => Promise<number>;
  /** Open the review of an import from this tool, which takes the place of this window. */
  onImportFrom: (source: SourceId) => void;
  onClose: () => void;
}

/** Where the prompts come from. The title of the window goes before: "Import prompts", "From pasted text". */
type From = "paste" | "tools";

const TABS: [From, string][] = [
  ["paste", "From pasted text"],
  ["tools", "From other tools"],
];

interface Group {
  key: number;
  name: string;
  items: number[];
}

let nextKey = 1;
const withKeys = (groups: SuggestedGroup[]): Group[] => groups.map((g) => ({ key: nextKey++, name: g.name, items: g.items }));

/**
 * Onboarding and bulk import in two steps:
 * 1. paste text copied from an editor – it is split into prompts on blank lines;
 * 2. review the suggested projects: rename, move prompts, merge, then import.
 *
 * The first step has a second tab for the prompts typed in other AI tools: the "Sources" of Settings, which
 * have a review of their own.
 */
export function ImportDialog({ projects, prompts, ollama, sources, onImport, onImportFrom, onClose }: Props) {
  const [step, setStep] = useState<"paste" | "review">("paste");
  const [from, setFrom] = useState<From>("paste");
  const [text, setText] = useState("");
  const [blankLines, setBlankLines] = useState(2);
  const [groups, setGroups] = useState<Group[]>([]);
  const [markUsed, setMarkUsed] = useState(true);
  const [source, setSource] = useState("keywords");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problem, setProblem] = useState("");
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const paste = useRef<HTMLTextAreaElement>(null);

  const parts = useMemo(() => splitPrompts(text, blankLines), [text, blankLines]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      request.current?.abort();
    };
  }, [onClose]);

  // The text is where one types when the window opens and on the way back from the review, not at each change of tab.
  useEffect(() => {
    if (step === "paste") paste.current?.focus();
  }, [step]);

  const review = () => {
    setGroups(withKeys(suggestGroups(parts, { existingProjects: projects })));
    setSource("keywords");
    setProblem("");
    setStep("review");
  };

  const askOllama = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setProblem("");
    setProgress({ done: 0, total: parts.length });
    try {
      const suggested = await groupWithOllama(httpFetch, ollama.model, parts, {
        existingProjects: projects,
        think: ollama.thinking.group,
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      if (!controller.signal.aborted) {
        setGroups(withKeys(suggested));
        setSource(ollama.model);
      }
    } catch (e) {
      if (!controller.signal.aborted) setProblem(`Ollama could not group the prompts: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (request.current === controller) setProgress(null);
    }
  };

  const rename = (key: number, name: string) => setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, name } : g)));

  /** Move one prompt (or a whole group) into another group; "new" creates one. Empty groups disappear. */
  const moveItems = (items: number[], to: number | "new") =>
    setGroups((gs) => {
      const moving = new Set(items);
      let next = gs.map((g) => (g.key === to ? g : { ...g, items: g.items.filter((i) => !moving.has(i)) }));
      if (to === "new") {
        next = [...next, { key: nextKey++, name: "New project", items: [...items].sort((a, b) => a - b) }];
      } else {
        next = next.map((g) => (g.key === to ? { ...g, items: [...new Set([...g.items, ...items])].sort((a, b) => a - b) } : g));
      }
      return next.filter((g) => g.items.length > 0);
    });

  const projectCount = new Set(groups.map((g) => fold(g.name.trim() || INBOX))).size;

  const runImport = async () => {
    setImporting(true);
    const payload: ImportGroup[] = groups.map((g) => ({
      project: g.name.trim() || INBOX,
      items: g.items.map((i) => ({ body: parts[i], order: i })),
    }));
    await onImport(payload, markUsed);
    setImporting(false);
    onClose();
  };

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <header className={"dialog-head" + (step === "paste" ? " with-tabs" : "")}>
          <h2 id="import-title">{step === "paste" ? "Import prompts" : `Review ${parts.length} prompts`}</h2>
          <button className="btn quiet" onClick={onClose}>
            Close
          </button>
        </header>

        {step === "paste" ? (
          <>
            <Tabs name="import" tabs={TABS} tab={from} onTab={setFrom} labelledBy="import-title" />
            <div className="dialog-panel" {...panelOf("import", from)}>
              {from === "paste" ? (
                <>
                  <div className="dialog-body">
                    <p className="dialog-intro">
                      Paste what you have: a whole editor tab, or several one after the other. Each block of text
                      separated by blank lines becomes one prompt.
                    </p>
                    <textarea
                      ref={paste}
                      className="paste"
                      spellCheck={false}
                      placeholder="Paste your prompts here"
                      aria-label="Text to import"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                  </div>
                  <footer className="dialog-foot">
                    <label className="field">
                      <span className="field-label">A new prompt starts after</span>
                      <select value={blankLines} onChange={(e) => setBlankLines(Number(e.target.value))}>
                        <option value={1}>1 blank line</option>
                        <option value={2}>2 blank lines</option>
                        <option value={3}>3 blank lines</option>
                      </select>
                    </label>
                    <span className="spacer" />
                    <span className="count">{parts.length === 1 ? "1 prompt found" : `${parts.length} prompts found`}</span>
                    <button className="btn primary" disabled={parts.length === 0} onClick={review}>
                      Suggest projects
                    </button>
                  </footer>
                </>
              ) : (
                <div className="dialog-body sources">
                  <SourcesSettings sources={sources} projects={projects} prompts={prompts} onImportFrom={onImportFrom} />
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="review-bar">
              {progress ? (
                <>
                  <span>
                    Asking {ollama.model}: {progress.done} of {progress.total} prompts filed
                  </span>
                  <progress value={progress.done} max={progress.total} />
                  <button className="btn quiet" onClick={() => request.current?.abort()}>
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <span>
                    {source === "keywords"
                      ? "Grouped by shared keywords and web addresses."
                      : `Grouped by ${source}.`}{" "}
                    Rename a project, move a prompt with its menu or by dragging it, then import.
                  </span>
                  <span className="spacer" />
                  {source !== "keywords" && (
                    <button className="btn" onClick={review}>
                      Group by keywords
                    </button>
                  )}
                  {ollama.ready && (
                    <button className="btn" onClick={askOllama}>
                      Group with Ollama ({ollama.model})
                    </button>
                  )}
                </>
              )}
            </div>
            {problem && <p className="form-problem review-problem">{problem}</p>}

            <div className="dialog-body review">
              <datalist id="existing-projects">
                {projects.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              {groups.map((group) => (
                <section
                  key={group.key}
                  className={"group" + (dragOver === group.key ? " is-target" : "")}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(group.key);
                  }}
                  onDragLeave={() => setDragOver((k) => (k === group.key ? null : k))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(null);
                    const index = Number(e.dataTransfer.getData("text/plain"));
                    if (Number.isInteger(index)) moveItems([index], group.key);
                  }}
                >
                  <header className="group-head">
                    <input
                      className="group-name"
                      list="existing-projects"
                      aria-label="Project name"
                      value={group.name}
                      onChange={(e) => rename(group.key, e.target.value)}
                    />
                    <span className="count">
                      {group.items.length} {group.items.length === 1 ? "prompt" : "prompts"}
                    </span>
                    {groups.length > 1 && (
                      <select
                        className="mini"
                        aria-label={`Merge ${group.name} into another project`}
                        value=""
                        onChange={(e) => e.target.value && moveItems(group.items, Number(e.target.value))}
                      >
                        <option value="">Merge into…</option>
                        {groups
                          .filter((g) => g.key !== group.key)
                          .map((g) => (
                            <option key={g.key} value={g.key}>
                              {g.name || INBOX}
                            </option>
                          ))}
                      </select>
                    )}
                  </header>
                  <ul className="group-items">
                    {group.items.map((i) => (
                      <li
                        key={i}
                        className="group-item"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", String(i));
                          e.dataTransfer.effectAllowed = "move";
                        }}
                      >
                        <div className="group-item-text" title={parts[i]}>
                          <div className="row-title">{titleOf(parts[i])}</div>
                          <div className="row-preview one-line">{previewOf(parts[i], 140)}</div>
                        </div>
                        <select
                          className="mini"
                          aria-label={`Move “${titleOf(parts[i], 40)}” to another project`}
                          value={group.key}
                          onChange={(e) => moveItems([i], e.target.value === "new" ? "new" : Number(e.target.value))}
                        >
                          {groups.map((g) => (
                            <option key={g.key} value={g.key}>
                              {g.name || INBOX}
                            </option>
                          ))}
                          <option value="new">New project…</option>
                        </select>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <footer className="dialog-foot">
              <button className="btn" onClick={() => setStep("paste")}>
                Back
              </button>
              <label className="check">
                <input type="checkbox" checked={markUsed} onChange={(e) => setMarkUsed(e.target.checked)} />
                These are history: mark them as used
              </label>
              <span className="spacer" />
              <button className="btn primary" disabled={importing || !!progress} onClick={runImport}>
                Import {parts.length} {parts.length === 1 ? "prompt" : "prompts"} into {projectCount}{" "}
                {projectCount === 1 ? "project" : "projects"}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
