import { useState, type FormEvent } from "react";
import { getUnfolded, MOD, saveUnfolded } from "../lib/platform";
import { tagCounts } from "../lib/tags";
import { INBOX, type Library, type View } from "../lib/types";
import { tagColor } from "./bits";

interface Props {
  lib: Library;
  view: View;
  searching: boolean;
  onView: (view: View) => void;
  onAddProject: (name: string) => Promise<string>;
  /** True while the activity page is shown in place of the editor. */
  activity: boolean;
  onActivity: () => void;
  onImport: () => void;
  onSettings: () => void;
  /** A newer version of the app that waits to be installed, and what opens it in Settings. */
  update: string | null;
  onUpdate: () => void;
}

/** What "All prompts" is called among the unfolded entries: no project can have an empty name. */
const ALL = "";

export function Sidebar(props: Props) {
  const { lib, view, searching, onView, onAddProject, onImport } = props;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  // The entries whose tags are listed under them, kept between sessions.
  const [unfolded, setUnfolded] = useState(getUnfolded);

  // Prompts waiting to be used: a reusable one is not, it is never used up.
  const waiting = (project?: string) =>
    lib.prompts.filter((p) => !p.usedAt && !p.pinned && (project === undefined || p.project === project)).length;

  // How many prompts have each tag, in the whole library and in each project. Most prompts have none.
  const tagged = lib.tags.length > 0 ? lib.prompts.filter((p) => p.tags.length > 0) : [];
  const tagsIn = (project?: string) => {
    const counts = tagCounts(project === undefined ? tagged : tagged.filter((p) => p.project === project));
    return lib.tags.flatMap((tag) => (counts.has(tag.id) ? [{ tag, count: counts.get(tag.id)! }] : []));
  };

  const fold = (entry: string, open: boolean) => {
    const next = open ? [...unfolded, entry] : unfolded.filter((other) => other !== entry);
    setUnfolded(next);
    saveUnfolded(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const created = await onAddProject(name);
      setAdding(false);
      setName("");
      setProblem("");
      onView({ kind: "project", name: created });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  const item = (label: string, target: View, count: number) => {
    const project = target.kind === "all" ? undefined : target.name;
    const here = !searching && (target.kind === "all" ? view.kind === "all" : view.kind === "project" && view.name === target.name);
    const entry = project ?? ALL;
    const tags = tagsIn(project);
    const open = tags.length > 0 && unfolded.includes(entry);
    return (
      <li key={target.kind === "all" ? "\u0000all" : target.name} className="nav-node">
        {tags.length > 0 && (
          <button
            className="nav-fold"
            aria-expanded={open}
            aria-label={`Tags of ${label}`}
            title={open ? "Hide the tags" : "List the prompts by tag"}
            onClick={() => fold(entry, !open)}
          >
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
              <path d="M3.5 1.5 7 5 3.5 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <button className="nav-item" aria-current={here && !view.tag ? "page" : undefined} onClick={() => onView(target)}>
          <span className="nav-label">{label}</span>
          {count > 0 && (
            <span className="nav-count" title={`${count} to use`}>
              {count}
            </span>
          )}
        </button>
        {open && (
          <ul className="nav-tags" aria-label={`Tags of ${label}`}>
            {tags.map(({ tag, count: withTag }) => (
              <li key={tag.id}>
                <button
                  className="nav-item nav-tag"
                  style={tagColor(tag.color)}
                  aria-current={here && view.tag === tag.id ? "page" : undefined}
                  title={`The prompts of ${project ?? "every project"} tagged “${tag.label}”`}
                  onClick={() => onView({ ...target, tag: tag.id })}
                >
                  <span className="nav-label">{tag.label}</span>
                  <span className="nav-count" title={`${withTag} ${withTag === 1 ? "prompt" : "prompts"}`}>
                    {withTag}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    // With a tag in use, every entry leaves room on its left for the arrow that unfolds the tags.
    <nav className={"sidebar" + (tagsIn().length > 0 ? " has-tags" : "")} aria-label="Projects">
      <div className="brand">Promptolog</div>
      <ul className="nav">
        {item("All prompts", { kind: "all" }, waiting())}
        {item(INBOX, { kind: "project", name: INBOX }, waiting(INBOX))}
      </ul>

      <h2 className="nav-heading">Projects</h2>
      <ul className="nav nav-projects">
        {lib.projects.filter((p) => p !== INBOX).map((p) => item(p, { kind: "project", name: p }, waiting(p)))}
      </ul>
      {adding ? (
        <form className="new-project" onSubmit={submit}>
          <input
            autoFocus
            value={name}
            placeholder="Project name"
            aria-label="Project name"
            aria-invalid={problem ? true : undefined}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setAdding(false), setProblem(""))}
            onBlur={() => name.trim() === "" && (setAdding(false), setProblem(""))}
          />
          {problem && <p className="form-problem">{problem}</p>}
        </form>
      ) : (
        <button className="nav-item quiet" onClick={() => setAdding(true)}>
          New project
        </button>
      )}

      <div className="sidebar-foot">
        <button className="nav-item quiet" aria-pressed={props.activity} onClick={props.onActivity}>
          Activity
        </button>
        <button className="nav-item quiet" onClick={onImport}>
          Import prompts
        </button>
        {props.update && (
          <button className="nav-item update-ready" title="See what changed and install it, in Settings" onClick={props.onUpdate}>
            Update to {props.update}
          </button>
        )}
        <button className="nav-item quiet" title={`Settings (${MOD},)`} onClick={props.onSettings}>
          Settings
        </button>
      </div>
    </nav>
  );
}
