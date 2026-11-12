import { useState, type FormEvent } from "react";
import { MOD } from "../lib/platform";
import { INBOX, type Library, type View } from "../lib/types";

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
}

export function Sidebar(props: Props) {
  const { lib, view, searching, onView, onAddProject, onImport } = props;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");

  // Prompts waiting to be used: a reusable one is not, it is never used up.
  const waiting = (project?: string) =>
    lib.prompts.filter((p) => !p.usedAt && !p.pinned && (project === undefined || p.project === project)).length;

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
    const current =
      !searching && (target.kind === "all" ? view.kind === "all" : view.kind === "project" && view.name === target.name);
    return (
      <li key={target.kind === "all" ? "\u0000all" : target.name}>
        <button className="nav-item" aria-current={current ? "page" : undefined} onClick={() => onView(target)}>
          <span className="nav-label">{label}</span>
          {count > 0 && (
            <span className="nav-count" title={`${count} to use`}>
              {count}
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <nav className="sidebar" aria-label="Projects">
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
        <button className="nav-item quiet" title={`Settings (${MOD},)`} onClick={props.onSettings}>
          Settings
        </button>
      </div>
    </nav>
  );
}
