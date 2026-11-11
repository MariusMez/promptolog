import { useEffect, useRef, useState } from "react";
import { improvePrompt } from "../lib/ollama";
import { httpFetch, MOD } from "../lib/platform";
import { dateTime, shortDate, titleOf } from "../lib/text";
import type { Prompt } from "../lib/types";
import type { OllamaApi } from "../useOllama";
import { TextEditor } from "./TextEditor";

interface Props {
  prompt: Prompt;
  projects: string[];
  autoFocus: boolean;
  similar: Prompt[];
  ollama: OllamaApi;
  onEdit: (body: string) => void;
  onCopy: () => void;
  onMarkUsed: (used: boolean) => void;
  onMove: (project: string) => void;
  onDelete: () => void;
  onOpen: (uid: string) => void;
  onCopyText: (text: string) => void;
}

type Suggestion =
  | { state: "idle" }
  | { state: "working" }
  | { state: "ready"; text: string }
  | { state: "failed"; reason: string };

export function EditorPane(props: Props) {
  const { prompt, projects, similar, ollama } = props;
  const [suggestion, setSuggestion] = useState<Suggestion>({ state: "idle" });
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  const improve = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSuggestion({ state: "working" });
    try {
      const text = await improvePrompt(httpFetch, ollama.model, prompt.body, controller.signal);
      if (!controller.signal.aborted) setSuggestion(text ? { state: "ready", text } : { state: "failed", reason: "The model returned nothing." });
    } catch (e) {
      if (!controller.signal.aborted) setSuggestion({ state: "failed", reason: e instanceof Error ? e.message : String(e) });
    }
  };

  const cancel = () => {
    request.current?.abort();
    setSuggestion({ state: "idle" });
  };

  const empty = prompt.body.trim() === "";
  const wordCount = empty ? 0 : prompt.body.trim().split(/\s+/).length;

  return (
    <section className="editor-pane" aria-label="Prompt">
      <header className="editor-head">
        <label className="field">
          <span className="field-label">Project</span>
          <select value={prompt.project} onChange={(e) => props.onMove(e.target.value)}>
            {projects.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <span className="editor-date" title={new Date(prompt.created).toLocaleString()}>
          {prompt.imported ? `Imported ${shortDate(prompt.created)}` : `Written ${dateTime(prompt.created)}`}
        </span>
        <span className="spacer" />
        <button className="btn quiet" onClick={props.onDelete}>
          Delete
        </button>
        <button className="btn" aria-pressed={!!prompt.usedAt} onClick={() => props.onMarkUsed(!prompt.usedAt)}>
          {prompt.usedAt ? `Used ${shortDate(prompt.usedAt)}` : "Mark as used"}
        </button>
        <button
          className="btn primary"
          disabled={empty}
          onClick={props.onCopy}
          title={`${prompt.usedAt ? "Copy" : "Copy and mark as used"} (${MOD}⇧C)`}
        >
          Copy
        </button>
      </header>

      <div className="editor-body">
        <TextEditor key={prompt.uid} value={prompt.body} onChange={props.onEdit} autoFocus={props.autoFocus} />
      </div>

      {suggestion.state !== "idle" && (
        <aside className="suggestion" aria-label="Suggested rewrite" aria-live="polite">
          <div className="suggestion-head">
            <strong>
              {suggestion.state === "working"
                ? `Asking ${ollama.model}…`
                : suggestion.state === "ready"
                  ? `Rewrite suggested by ${ollama.model}`
                  : "No suggestion"}
            </strong>
            <span className="spacer" />
            {suggestion.state === "ready" && (
              <>
                <button className="btn" onClick={() => props.onCopyText(suggestion.text)}>
                  Copy suggestion
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    props.onEdit(suggestion.text);
                    setSuggestion({ state: "idle" });
                  }}
                  title={`Replaces your text. ${MOD}Z brings it back.`}
                >
                  Replace my text
                </button>
              </>
            )}
            <button className="btn quiet" onClick={cancel}>
              {suggestion.state === "working" ? "Cancel" : "Dismiss"}
            </button>
          </div>
          {suggestion.state === "ready" && <pre className="suggestion-text">{suggestion.text}</pre>}
          {suggestion.state === "failed" && (
            <p className="suggestion-problem">Ollama could not rewrite this prompt: {suggestion.reason}</p>
          )}
        </aside>
      )}

      <footer className="editor-foot">
        <span>
          {wordCount} {wordCount === 1 ? "word" : "words"}, {prompt.body.length} characters
        </span>
        {similar.length > 0 && (
          <span className="similar">
            Looks like one you already wrote:
            {similar.map((s) => (
              <button key={s.uid} className="link" onClick={() => props.onOpen(s.uid)} title={`In ${s.project}`}>
                {titleOf(s.body, 48)}
              </button>
            ))}
          </span>
        )}
        <span className="spacer" />
        {ollama.ready && (
          <button className="link" disabled={empty || suggestion.state === "working"} onClick={improve}>
            Improve with Ollama
          </button>
        )}
      </footer>
    </section>
  );
}
