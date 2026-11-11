import { useState, type FormEvent } from "react";
import { inTauri } from "../lib/platform";
import { INBOX, type Library, type View } from "../lib/types";
import type { OllamaApi } from "../useOllama";

interface Props {
  lib: Library;
  view: View;
  searching: boolean;
  onView: (view: View) => void;
  onAddProject: (name: string) => Promise<string>;
  /** True while the activity page is shown in place of the editor. */
  activity: boolean;
  onActivity: () => void;
  root: string;
  onChangeRoot: () => void;
  onImport: () => void;
  ollama: OllamaApi;
}

export function Sidebar(props: Props) {
  const { lib, view, searching, onView, onAddProject, root, onChangeRoot, onImport, ollama } = props;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");

  const waiting = (project?: string) =>
    lib.prompts.filter((p) => !p.usedAt && (project === undefined || p.project === project)).length;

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
        <div className="foot-row" title={root}>
          <span className="foot-label">Folder</span>
          <span className="foot-value path">{root.replace(/^\/(Users|home)\/[^/]+/, "~")}</span>
          {inTauri && (
            <button className="link" onClick={onChangeRoot}>
              Change
            </button>
          )}
        </div>
        <div className="foot-row">
          <span className="foot-label">Ollama</span>
          {ollama.models === null ? (
            <>
              <span className="foot-value">not running</span>
              <button className="link" onClick={() => void ollama.refresh(true)}>
                Retry
              </button>
            </>
          ) : ollama.models.length === 0 ? (
            <span className="foot-value">no model installed</span>
          ) : (
            <select
              className="foot-select"
              aria-label="Ollama model"
              value={ollama.model}
              onChange={(e) => ollama.setModel(e.target.value)}
            >
              {ollama.models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
        </div>
      </div>
    </nav>
  );
}
