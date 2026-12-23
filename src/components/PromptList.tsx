import { Fragment, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { MOD } from "../lib/platform";
import { excerpt } from "../lib/search";
import { sourceLabel } from "../lib/sources";
import { folderName } from "../lib/sources/folders";
import { tagsOf, type Tag } from "../lib/tags";
import { previewOf, shortDate, titleOf } from "../lib/text";
import { INBOX, type Links, type Origin, type Prompt, type View } from "../lib/types";
import { CopyIcon, Marked, statusOf, StatusMark, tagColor, TagChip } from "./bits";
import { ListResizer } from "./ListResizer";

interface Props {
  view: View;
  prompts: Prompt[];
  /** The tags of the library: a row shows those of its prompt. */
  tags: Tag[];
  /** Back to every prompt of the view, when the list is kept to one tag. */
  onClearTag: () => void;
  /** Search words; empty when not searching. */
  terms: string[];
  query: string;
  onQuery: (query: string) => void;
  /** The tools some prompt of the library was typed in; empty when everything was written here. */
  origins: string[];
  /** Which of them the list keeps. */
  origin: Origin;
  onOrigin: (origin: Origin) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  selectedUid: string | null;
  onSelect: (uid: string, focusEditor?: boolean) => void;
  onCopy: (uid: string) => void;
  onNew: () => void;
  onRenameProject: (from: string, to: string) => Promise<void>;
  onDeleteProject: (name: string) => void;
  /** Opens the choice of the projects to merge into this one; absent when there is none to merge. */
  onMergeInto?: (name: string) => void;
  /** Opens the choice of the projects of the AI tools that go to this one; absent while no tool is turned on. */
  onLinks?: (name: string) => void;
  links: Links;
  /** How wide the list is, in pixels, and what the separator on its right edge calls when it has changed it. */
  width: number;
  onWidth: (width: number) => void;
  scratchRef: RefObject<HTMLTextAreaElement | null>;
  /** The scratchpad note, kept by the app because the quick-capture window shows it too. */
  scratch: string;
  onScratch: (text: string) => void;
  onSaveScratch: () => void;
}

/**
 * Always visible: write an idea down first, file it later.
 * Saving turns the note into a prompt in the Inbox; unsaved text is kept between sessions.
 */
function Scratchpad({ inputRef, text, onText, onSave }: { inputRef: RefObject<HTMLTextAreaElement | null>; text: string; onText: (text: string) => void; onSave: () => void }) {
  const empty = text.trim() === "";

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
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            onSave();
          } else if (e.key === "Escape") {
            e.currentTarget.blur();
          }
        }}
      />
      <div className="scratch-foot">
        <span>{MOD}↵ saves it to the Inbox</span>
        <button className="btn" disabled={empty} onClick={onSave}>
          Save to Inbox
        </button>
      </div>
    </div>
  );
}

/** How many rows the list shows at first, and adds each time more are asked for: a history can hold thousands. */
const PAGE = 200;

export function PromptList(props: Props) {
  const { view, prompts, tags, terms, query, onQuery, origins, origin, searchRef, selectedUid, onSelect, onCopy, onNew } = props;
  const searching = terms.length > 0;
  const listRef = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [shown, setShown] = useState(PAGE);

  useEffect(() => setRenaming(false), [view]);
  // Another list starts from its top.
  useEffect(() => setShown(PAGE), [view.kind === "project" ? view.name : null, view.tag, origin, query]);

  // Out of a search, the list has up to three parts: what is copied again and again, what waits, and the history.
  const sections: [heading: string, prompts: Prompt[]][] = searching
    ? []
    : [
        ["Reusable", prompts.filter((p) => statusOf(p) === "reusable")],
        ["To use", prompts.filter((p) => statusOf(p) === "to-use")],
        ["Used", prompts.filter((p) => statusOf(p) === "used")],
      ];
  const ordered = (searching ? prompts : sections.flatMap(([, part]) => part)).slice(0, shown);
  const hidden = prompts.length - ordered.length;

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
    const status = statusOf(p);
    const own = tagsOf(p, tags);
    return (
      <div
        key={p.uid}
        role="option"
        tabIndex={0}
        aria-selected={p.uid === selectedUid}
        data-uid={p.uid}
        className={"row" + (status === "used" ? " is-used" : "")}
        onClick={() => onSelect(p.uid)}
        onDoubleClick={() => onSelect(p.uid, true)}
        onKeyDown={(e) => onRowKey(e, p.uid)}
      >
        <StatusMark status={status} />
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
            <span>{status === "used" && p.usedAt ? `Used ${shortDate(p.usedAt)}` : shortDate(p.created)}</span>
            {p.source && <span>{sourceLabel(p.source)}</span>}
            {own.map((tag) => (
              <TagChip key={tag.id} tag={tag} terms={terms} />
            ))}
          </div>
        </div>
        <button
          className="row-copy"
          title={status === "to-use" ? "Copy and mark as used" : "Copy"}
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
  // The tag the list is kept to, out of a search: a search looks everywhere.
  const tag = searching ? undefined : tags.find((t) => t.id === view.tag);
  // The Inbox is always there: it can be neither renamed nor deleted. Other projects can be merged into it.
  // Under a tag the list is a part of the project: what is done to the whole project is not offered there.
  const project = !searching && !tag && view.kind === "project" ? view.name : null;
  const ownProject = project !== INBOX ? project : null;
  const { onMergeInto, onLinks } = props;
  const linked = Object.keys(props.links).filter((cwd) => props.links[cwd] === ownProject);

  return (
    <section className="list-pane" aria-label="Prompts" style={{ "--list-width": `${props.width}px` } as CSSProperties}>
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
            {tag && (
              <button
                className="tag tag-filter"
                style={tagColor(tag.color)}
                title={`Only the prompts tagged “${tag.label}” are listed. Click to list them all.`}
                aria-label={`Tagged “${tag.label}”: list every prompt of ${heading}`}
                onClick={props.onClearTag}
              >
                {tag.label}
                <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
                  <path d="M2 2l6 6M8 2 2 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            )}
            {ownProject && (
              <button
                className="link"
                onClick={() => {
                  setName(ownProject);
                  setRenaming(true);
                }}
              >
                Rename
              </button>
            )}
            {project && onMergeInto && (
              <button className="link" title="Bring the prompts of other projects into this one" onClick={() => onMergeInto(project)}>
                Merge…
              </button>
            )}
            {ownProject && (
              <button className="link" title="Delete this project" onClick={() => props.onDeleteProject(ownProject)}>
                Delete
              </button>
            )}
            {origins.length > 0 && !searching && (
              <select
                className="mini origin"
                aria-label="Which prompts to list, by where they were typed"
                value={origin}
                onChange={(e) => props.onOrigin(e.target.value)}
              >
                <option value="all">Typed anywhere</option>
                <option value="here">Written here</option>
                {origins.map((source) => (
                  <option key={source} value={source}>
                    {sourceLabel(source)}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
      </div>
      {ownProject && onLinks && !renaming && (
        <button
          className="list-links"
          title={["Choose the projects of your AI tools whose prompts go here", ...linked].join("\n")}
          onClick={() => onLinks(ownProject)}
        >
          {linked.length > 0 ? `AI projects: ${linked.map(folderName).join(", ")}` : "AI projects…"}
        </button>
      )}

      <div className="rows" role="listbox" aria-label={heading} ref={listRef}>
        {searching ? (
          prompts.length ? (
            ordered.map(row)
          ) : (
            <p className="empty">No prompt contains “{query.trim()}”. Search looks in every project, in the tags too, and ignores accents.</p>
          )
        ) : ordered.length === 0 ? (
          <p className="empty">
            {origin === "all"
              ? tag
                ? `No prompt here is tagged “${tag.label}”. Press ${MOD}N to write one, or open a prompt and choose the tag above its text.`
                : `Nothing here yet. Press ${MOD}N and start typing: the first line becomes the title.`
              : origin === "here"
                ? "Nothing here was written in Promptolog."
                : `Nothing here was typed in ${sourceLabel(origin)}.`}
          </p>
        ) : (
          sections.map(([heading, part], i) => {
            // A part has its heading once one of its rows is shown: the rows come a page at a time.
            const before = sections.slice(0, i).reduce((count, [, earlier]) => count + earlier.length, 0);
            const rows = ordered.slice(before, before + part.length);
            return (
              rows.length > 0 && (
                <Fragment key={heading}>
                  <h2 className="rows-heading">
                    {heading} ({part.length.toLocaleString()})
                  </h2>
                  {rows.map(row)}
                </Fragment>
              )
            );
          })
        )}
        {hidden > 0 && (
          <button className="rows-more" onClick={() => setShown(shown + PAGE)}>
            Show {Math.min(PAGE, hidden).toLocaleString()} more of the {hidden.toLocaleString()} below
          </button>
        )}
      </div>

      <Scratchpad inputRef={props.scratchRef} text={props.scratch} onText={props.onScratch} onSave={props.onSaveScratch} />
      <ListResizer width={props.width} onResize={props.onWidth} />
    </section>
  );
}
