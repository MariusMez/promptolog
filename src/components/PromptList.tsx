import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { getScratch, MOD, saveScratch } from "../lib/platform";
import { excerpt } from "../lib/search";
import { previewOf, shortDate, titleOf } from "../lib/text";
import { INBOX, type Prompt, type View } from "../lib/types";
import { CopyIcon, Marked, StatusMark } from "./bits";

interface Props {
  view: View;
  prompts: Prompt[];
  /** Search words; empty when not searching. */
  terms: string[];
  query: string;
  onQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  selectedUid: string | null;
  onSelect: (uid: string, focusEditor?: boolean) => void;
  onCopy: (uid: string) => void;
  onNew: () => void;
  onRenameProject: (from: string, to: string) => Promise<void>;
  onDeleteProject: (name: string) => void;
  scratchRef: RefObject<HTMLTextAreaElement | null>;
  onCapture: (text: string) => Promise<boolean>;
}

/**
 * Always visible: write an idea down first, file it later.
 * Saving turns the note into a prompt in the Inbox; unsaved text is kept between sessions.
 */
function Scratchpad({ inputRef, onCapture }: { inputRef: RefObject<HTMLTextAreaElement | null>; onCapture: Props["onCapture"] }) {
  const [text, setText] = useState(getScratch);
  const empty = text.trim() === "";

  const update = (value: string) => {
    setText(value);
    saveScratch(value);
  };
  const save = async () => {
    if (empty) return;
    if (await onCapture(text.trim())) update("");
  };

  return (
    <div className="scratch">
      <label className="scratch-label" htmlFor="scratchpad">
        Scratchpad <span className="hint">{MOD}J</span>
      </label>
      <textarea
        id="scratchpad"
        ref={inputRef}
        spellCheck={false}
        placeholder="Write an idea down, file it later"
        value={text}
        onChange={(e) => update(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            e.currentTarget.blur();
          }
        }}
      />
      <div className="scratch-foot">
        <span>{MOD}↵ saves it to the Inbox</span>
        <button className="btn" disabled={empty} onClick={() => void save()}>
          Save to Inbox
        </button>
      </div>
    </div>
  );
}

export function PromptList(props: Props) {
  const { view, prompts, terms, query, onQuery, searchRef, selectedUid, onSelect, onCopy, onNew } = props;
  const searching = terms.length > 0;
  const listRef = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => setRenaming(false), [view]);

  const toUse = searching ? [] : prompts.filter((p) => !p.usedAt);
  const used = searching ? [] : prompts.filter((p) => p.usedAt);
  const ordered = searching ? prompts : [...toUse, ...used];

  const step = (from: string | null, by: number) => {
    const at = ordered.findIndex((p) => p.uid === from);
    const next = ordered[Math.max(0, Math.min(ordered.length - 1, at + by))];
    if (next) {
      onSelect(next.uid);
      listRef.current?.querySelector<HTMLElement>(`[data-uid="${next.uid}"]`)?.focus();
    }
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      onQuery("");
      e.currentTarget.blur();
    } else if (e.key === "ArrowDown" && ordered.length) {
      e.preventDefault();
      step(null, 1);
    } else if (e.key === "Enter" && ordered.length) {
      onSelect(ordered[0].uid, true);
    }
  };

  const onRowKey = (e: KeyboardEvent, uid: string) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      step(uid, e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      onSelect(uid, true);
    }
  };

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (view.kind !== "project") return;
    try {
      await props.onRenameProject(view.name, name);
      setRenaming(false);
      setProblem("");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  const row = (p: Prompt) => {
    const title = titleOf(p.body, 150);
    const rest = searching ? excerpt(p.body, terms) : previewOf(p.body);
    // A one-paragraph prompt has no "rest": let its title run on two lines instead.
    const preview = rest && !rest.startsWith(title.replace(/…$/, "").slice(0, 60)) ? rest : "";
    const showProject = searching || view.kind === "all";
    return (
      <div
        key={p.uid}
        role="option"
        tabIndex={0}
        aria-selected={p.uid === selectedUid}
        data-uid={p.uid}
        className={"row" + (p.usedAt ? " is-used" : "")}
        onClick={() => onSelect(p.uid)}
        onDoubleClick={() => onSelect(p.uid, true)}
        onKeyDown={(e) => onRowKey(e, p.uid)}
      >
        <StatusMark used={!!p.usedAt} />
        <div className="row-text">
          <div className={"row-title" + (preview ? "" : " two-lines")}>
            <Marked text={title} terms={terms} />
          </div>
          {preview && (
            <div className="row-preview">
              <Marked text={preview} terms={terms} />
            </div>
          )}
          <div className="row-meta">
            {showProject && <span className="row-project">{p.project}</span>}
            <span>{p.usedAt ? `Used ${shortDate(p.usedAt)}` : shortDate(p.created)}</span>
          </div>
        </div>
        <button
          className="row-copy"
          title={p.usedAt ? "Copy" : "Copy and mark as used"}
          aria-label={`Copy “${title}”`}
          onClick={(e) => {
            e.stopPropagation();
            onCopy(p.uid);
          }}
        >
          <CopyIcon />
        </button>
      </div>
    );
  };

  const heading = view.kind === "all" ? "All prompts" : view.name;
  // The Inbox is always there: it can be neither renamed nor deleted.
  const ownProject = !searching && view.kind === "project" && view.name !== INBOX ? view.name : null;

  return (
    <section className="list-pane" aria-label="Prompts">
      <div className="list-top">
        <input
          ref={searchRef}
          type="search"
          className="search"
          placeholder={`Search all prompts  ${MOD}K`}
          aria-label="Search all prompts"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={onSearchKey}
        />
        <button className="btn" onClick={onNew} title={`New prompt (${MOD}N)`}>
          New prompt
        </button>
      </div>

      <div className="list-head">
        {renaming ? (
          <form onSubmit={submitRename} className="rename">
            <input
              autoFocus
              value={name}
              aria-label="Project name"
              aria-invalid={problem ? true : undefined}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && (setRenaming(false), setProblem(""))}
            />
            <button className="link" type="submit">
              Rename
            </button>
            {problem && <p className="form-problem">{problem}</p>}
          </form>
        ) : (
          <>
            <h1>{searching ? `${prompts.length} found` : heading}</h1>
            {ownProject && (
              <>
                <button
                  className="link"
                  onClick={() => {
                    setName(ownProject);
                    setRenaming(true);
                  }}
                >
                  Rename
                </button>
                <button className="link" title="Delete this project" onClick={() => props.onDeleteProject(ownProject)}>
                  Delete
                </button>
              </>
            )}
          </>
        )}
      </div>

      <div className="rows" role="listbox" aria-label={heading} ref={listRef}>
        {searching ? (
          prompts.length ? (
            prompts.map(row)
          ) : (
            <p className="empty">No prompt contains “{query.trim()}”. Search looks in every project and ignores accents.</p>
          )
        ) : ordered.length === 0 ? (
          <p className="empty">
            Nothing here yet. Press {MOD}N and start typing: the first line becomes the title.
          </p>
        ) : (
          <>
            {toUse.length > 0 && <h2 className="rows-heading">To use ({toUse.length})</h2>}
            {toUse.map(row)}
            {used.length > 0 && <h2 className="rows-heading">Used ({used.length})</h2>}
            {used.map(row)}
          </>
        )}
      </div>

      <Scratchpad inputRef={props.scratchRef} onCapture={props.onCapture} />
    </section>
  );
}
