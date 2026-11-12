import { useState } from "react";
import type { OllamaTask } from "../lib/ollama";
import { inTauri } from "../lib/platform";
import type { SourceId } from "../lib/sources/types";
import type { Prompt } from "../lib/types";
import type { OllamaApi } from "../useOllama";
import type { SourcesApi } from "../useSources";
import { Modal } from "./Modal";
import { SourcesSettings } from "./SourcesSettings";

/** A pause this long is a day or more: beyond it the setting means nothing. */
const LONGEST_GAP = 24 * 60;

interface Props {
  root: string;
  onChangeRoot: () => void;
  /** Minutes without a new prompt that end a work session. */
  sessionGap: number;
  onSessionGap: (minutes: number) => void;
  ollama: OllamaApi;
  sources: SourcesApi;
  /** The library: Settings says how many prompts came from each tool, and offers its projects for their folders. */
  projects: string[];
  prompts: Prompt[];
  /** Open the review of an import from this tool. */
  onImportFrom: (source: SourceId) => void;
  onClose: () => void;
}

/** What the model can be allowed to think about first, under the names these actions have in the app. */
const THINKING_CHOICES: [OllamaTask, string][] = [
  ["review", "What is missing?"],
  ["improve", "Improve with Ollama"],
  ["group", "Group with Ollama, when importing"],
];

/** The settings of the app. Each one applies and is saved as soon as it is changed. */
export function SettingsDialog({ root, onChangeRoot, sessionGap, onSessionGap, ollama, sources, projects, prompts, onImportFrom, onClose }: Props) {
  // What is typed in the field, which is not a usable number at every keystroke.
  const [gap, setGap] = useState(String(sessionGap));

  const typeGap = (text: string) => {
    setGap(text);
    const minutes = Number(text);
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= LONGEST_GAP) onSessionGap(minutes);
  };

  return (
    <Modal className="settings" labelledBy="settings-title" onClose={onClose}>
      <header className="settings-head">
        <h2 id="settings-title">Settings</h2>
        <button className="btn quiet" onClick={onClose}>
          Close
        </button>
      </header>

      <section className="setting">
        <h3>Prompts folder</h3>
        <div className="setting-row">
          <span className="setting-value path" title={root}>
            {root.replace(/^\/(Users|home)\/[^/]+/, "~")}
          </span>
          {inTauri && (
            <button className="btn" onClick={onChangeRoot}>
              Change…
            </button>
          )}
        </div>
        <p className="setting-note">
          Each prompt is a text file in this folder, in one sub-folder per project. It must be inside your home folder.
        </p>
      </section>

      <section className="setting">
        <h3>Work sessions</h3>
        <label className="setting-row">
          A session ends after
          <input
            type="number"
            min={1}
            max={LONGEST_GAP}
            value={gap}
            onChange={(e) => typeGap(e.target.value)}
            onBlur={() => setGap(String(sessionGap))}
          />
          minutes without a new prompt
        </label>
        <p className="setting-note">The Activity page groups your prompts into work sessions with this pause.</p>
      </section>

      <section className="setting">
        <h3>Ollama</h3>
        <div className="setting-row">
          {ollama.models === null ? (
            <>
              <span>Not running.</span>
              <button className="btn" onClick={() => void ollama.refresh(true)}>
                Look again
              </button>
            </>
          ) : ollama.models.length === 0 ? (
            <span>Running, but no model is installed.</span>
          ) : (
            <label className="setting-row">
              Model
              <select value={ollama.model} onChange={(e) => ollama.setModel(e.target.value)}>
                {ollama.models.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="setting-note">
          Optional. With an Ollama server running on this computer, a model can say what is missing from a prompt,
          suggest a rewrite of it, and group the prompts of an import. Nothing leaves the machine.
        </p>
        {ollama.models !== null && ollama.models.length > 0 && (
          <>
            <div className="setting-checks" role="group" aria-labelledby="settings-thinking">
              <span id="settings-thinking">Let the model think first for</span>
              {THINKING_CHOICES.map(([task, label]) => (
                <label key={task} className="check">
                  <input type="checkbox" checked={ollama.thinking[task]} onChange={(e) => ollama.setThinking(task, e.target.checked)} />
                  {label}
                </label>
              ))}
            </div>
            <p className="setting-note">
              Thinking first can give a sharper answer, and takes several times longer. It changes nothing for a model
              that does not think.
            </p>
          </>
        )}
      </section>

      <SourcesSettings sources={sources} projects={projects} prompts={prompts} onImportFrom={onImportFrom} />
    </Modal>
  );
}
