import { useEffect, useRef, useState } from "react";
import { challengePrompt, improvePrompt, reviewPrompt, withQuestions, type Challenge } from "../lib/ollama";
import { httpFetch, MOD } from "../lib/platform";
import { sourceLabel } from "../lib/sources";
import type { Tag } from "../lib/tags";
import { dateTime, shortDate, titleOf } from "../lib/text";
import type { Prompt } from "../lib/types";
import type { OllamaApi } from "../useOllama";
import { tagColor } from "./bits";
import { TextEditor, type TextEditorHandle } from "./TextEditor";

interface Props {
  prompt: Prompt;
  projects: string[];
  /** The tags of the library: each one can be put on the prompt, or taken off. */
  tags: Tag[];
  onTag: (id: string, on: boolean) => void;
  /** Open Settings where the tags are made. */
  onManageTags: () => void;
  autoFocus: boolean;
  similar: Prompt[];
  ollama: OllamaApi;
  onEdit: (body: string) => void;
  onCopy: () => void;
  onMarkUsed: (used: boolean) => void;
  /** Make the prompt reusable, or an ordinary prompt again. */
  onPin: (pinned: boolean) => void;
  onMove: (project: string) => void;
  onDelete: () => void;
  onOpen: (uid: string) => void;
  onCopyText: (text: string) => void;
}

/** What Ollama is asked for: a rewrite of the prompt, the questions it leaves open, or what can be said against its idea. */
type Ask = "rewrite" | "questions" | "challenge";

/** What the panel says Ollama could not do, for each. */
const ASKED: Record<Ask, string> = { rewrite: "rewrite", questions: "review", challenge: "challenge" };

type Suggestion =
  | { state: "idle" }
  | { state: "working" }
  | { state: "ready"; text: string }
  | { state: "questions"; questions: string[] }
  | { state: "challenge"; challenge: Challenge }
  | { state: "failed"; ask: Ask; reason: string };

export function EditorPane(props: Props) {
  const { prompt, projects, tags, similar, ollama } = props;
  const [suggestion, setSuggestion] = useState<Suggestion>({ state: "idle" });
  const request = useRef<AbortController | null>(null);
  const editor = useRef<TextEditorHandle>(null);

  useEffect(() => () => request.current?.abort(), []);

  const askOllama = async (ask: Ask) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSuggestion({ state: "working" });
    try {
      let answer: Suggestion;
      if (ask === "questions") {
        answer = { state: "questions", questions: await reviewPrompt(httpFetch, ollama.model, prompt.body, { think: ollama.thinking.review, signal: controller.signal }) };
      } else if (ask === "challenge") {
        answer = { state: "challenge", challenge: await challengePrompt(httpFetch, ollama.model, prompt.body, { think: ollama.thinking.challenge, signal: controller.signal }) };
      } else {
        const text = await improvePrompt(httpFetch, ollama.model, prompt.body, { think: ollama.thinking.improve, signal: controller.signal });
        answer = text ? { state: "ready", text } : { state: "failed", ask, reason: "The model returned nothing." };
      }
      if (!controller.signal.aborted) setSuggestion(answer);
    } catch (e) {
      if (!controller.signal.aborted) setSuggestion({ state: "failed", ask, reason: e instanceof Error ? e.message : String(e) });
    }
  };

  const cancel = () => {
    request.current?.abort();
    setSuggestion({ state: "idle" });
  };

  /** Put an accepted suggestion in the prompt and give the keyboard back to the editor, where undo takes it out. */
  const accept = (body: string) => {
    props.onEdit(body);
    setSuggestion({ state: "idle" });
    editor.current?.focus();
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
          {prompt.imported
            ? `Imported ${shortDate(prompt.created)}`
            : prompt.source
              ? `Typed in ${sourceLabel(prompt.source)}, ${dateTime(prompt.created)}`
              : `Written ${dateTime(prompt.created)}`}
        </span>
        <span className="spacer" />
        {/* One group: when the pane is too narrow for one row, the buttons go to the next one together. */}
        <div className="editor-actions">
          <button className="btn quiet" onClick={props.onDelete}>
            Delete
          </button>
          <button
            className="btn switch"
            role="switch"
            aria-checked={prompt.pinned}
            onClick={() => props.onPin(!prompt.pinned)}
            title={
              prompt.pinned
                ? "Kept at the top of its project. Copying it does not mark it as used."
                : "For a prompt you copy again and again: it stays at the top of its project, and copying it does not mark it as used."
            }
          >
            Reusable
          </button>
          <button
            className="btn"
            aria-pressed={!!prompt.usedAt}
            disabled={prompt.pinned}
            title={prompt.pinned ? "A reusable prompt is not used up." : undefined}
            onClick={() => props.onMarkUsed(!prompt.usedAt)}
          >
            {prompt.usedAt ? `Used ${shortDate(prompt.usedAt)}` : "Mark as used"}
          </button>
          <button
            className="btn primary"
            disabled={empty}
            onClick={props.onCopy}
            title={`${prompt.usedAt || prompt.pinned ? "Copy" : "Copy and mark as used"} (${MOD}⇧C)`}
          >
            Copy
          </button>
        </div>
      </header>

      <div className="editor-tags" role="group" aria-label="Tags of this prompt">
        <span className="field-label">Tags</span>
        {tags.map((tag) => {
          const on = prompt.tags.includes(tag.id);
          return (
            <button
              key={tag.id}
              className="tag tag-toggle"
              style={tagColor(tag.color)}
              aria-pressed={on}
              title={on ? `Take “${tag.label}” off this prompt` : `Tag this prompt “${tag.label}”`}
              onClick={() => props.onTag(tag.id, !on)}
            >
              {tag.label}
            </button>
          );
        })}
        <button className="link" onClick={props.onManageTags} title="Make, rename and delete tags, in Settings">
          {tags.length > 0 ? "Manage…" : "Create tags…"}
        </button>
      </div>

      <div className="editor-body">
        <TextEditor key={prompt.uid} ref={editor} value={prompt.body} onChange={props.onEdit} autoFocus={props.autoFocus} />
      </div>

      {suggestion.state !== "idle" && (
        <aside className="suggestion" aria-label="Suggestion from Ollama" aria-live="polite">
          <div className="suggestion-head">
            <strong>
              {suggestion.state === "working"
                ? `Asking ${ollama.model}…`
                : suggestion.state === "ready"
                  ? `Rewrite suggested by ${ollama.model}`
                  : suggestion.state === "questions"
                    ? suggestion.questions.length > 0
                      ? `Questions from ${ollama.model}`
                      : "Nothing obvious is missing."
                    : suggestion.state === "challenge"
                      ? suggestion.challenge.premises.length > 0
                        ? `Challenge from ${ollama.model}`
                        : "Nothing here calls for a challenge."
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
                  onClick={() => accept(suggestion.text)}
                  title={`Replaces your text. ${MOD}Z brings it back.`}
                >
                  Replace my text
                </button>
              </>
            )}
            {suggestion.state === "questions" && suggestion.questions.length > 0 && (
              <button
                className="btn primary"
                onClick={() => accept(withQuestions(prompt.body, suggestion.questions))}
                title={`Adds these questions under your text, for you to answer. ${MOD}Z removes them.`}
              >
                Add to my prompt
              </button>
            )}
            {suggestion.state === "challenge" && suggestion.challenge.premises.length > 0 && (
              <button
                className="btn primary"
                onClick={() =>
                  accept(
                    withQuestions(
                      prompt.body,
                      suggestion.challenge.premises.map((p) => p.push),
                    ),
                  )
                }
                title={`Adds what is said against each premise under your text, for you to answer. ${MOD}Z removes it.`}
              >
                Add to my prompt
              </button>
            )}
            <button className="btn quiet" onClick={cancel}>
              {suggestion.state === "working" ? "Cancel" : "Dismiss"}
            </button>
          </div>
          {suggestion.state === "ready" && <pre className="suggestion-text">{suggestion.text}</pre>}
          {suggestion.state === "questions" && suggestion.questions.length > 0 && (
            <ul className="suggestion-questions">
              {suggestion.questions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          )}
          {suggestion.state === "challenge" && suggestion.challenge.premises.length > 0 && (
            <div className="suggestion-challenge">
              {suggestion.challenge.verdict && <p className="challenge-verdict">{suggestion.challenge.verdict}</p>}
              <ol>
                {suggestion.challenge.premises.map((p) => (
                  <li key={p.push}>
                    {p.premise && <span className="challenge-premise">{p.premise}</span>}
                    {p.push}
                  </li>
                ))}
              </ol>
              {suggestion.challenge.next && (
                <p>
                  <span className="field-label">Before you send it</span> {suggestion.challenge.next}
                </p>
              )}
            </div>
          )}
          {suggestion.state === "failed" && (
            <p className="suggestion-problem">
              Ollama could not {ASKED[suggestion.ask]} this prompt: {suggestion.reason}
            </p>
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
          <>
            <button
              className="link"
              disabled={empty || suggestion.state === "working"}
              onClick={() => void askOllama("questions")}
              title={`Ask ${ollama.model} what an AI would have to guess. Your text is not changed.`}
            >
              What is missing?
            </button>
            <button
              className="link"
              disabled={empty || suggestion.state === "working"}
              onClick={() => void askOllama("challenge")}
              title={`Ask ${ollama.model} to challenge the idea, not the wording: what it takes for granted, and what to do first. Your text is not changed.`}
            >
              Challenge this
            </button>
            <button className="link" disabled={empty || suggestion.state === "working"} onClick={() => void askOllama("rewrite")}>
              Improve with Ollama
            </button>
          </>
        )}
      </footer>
    </section>
  );
}
