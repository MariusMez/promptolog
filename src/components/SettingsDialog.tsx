import { useState } from "react";
import type { OllamaTask } from "../lib/ollama";
import { inTauri, type Theme } from "../lib/platform";
import type { SourceId } from "../lib/sources/types";
import type { Tag } from "../lib/tags";
import type { Prompt } from "../lib/types";
import type { OllamaApi } from "../useOllama";
import type { SourcesApi } from "../useSources";
import type { UpdatesApi } from "../useUpdates";
import { Modal } from "./Modal";
import { SourcesSettings } from "./SourcesSettings";
import { panelOf, Tabs } from "./Tabs";
import { TagsSettings } from "./TagsSettings";
import { UpdateSettings } from "./UpdateSettings";

/** A pause this long is a day or more: beyond it the setting means nothing. */
const LONGEST_GAP = 24 * 60;

export type SettingsTab = "general" | "tags" | "ollama" | "sources";

const TABS: [SettingsTab, string][] = [
  ["general", "General"],
  ["tags", "Tags"],
  ["ollama", "Ollama"],
  ["sources", "Sources"],
];

interface Props {
  /** The tab that is shown. It is state of the app, so that Settings opens again where it was left. */
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  root: string;
  onChangeRoot: () => void;
  /** Minutes without a new prompt that end a work session. */
  sessionGap: number;
  onSessionGap: (minutes: number) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  ollama: OllamaApi;
  sources: SourcesApi;
  updates: UpdatesApi;
  /** The library: Settings says how many prompts came from each tool or have each tag, and offers its projects for their folders. */
  projects: string[];
  prompts: Prompt[];
  tags: Tag[];
  /** Change the tags of the library, or delete one (see TagsSettings). */
  onChangeTags: (change: (tags: Tag[]) => Tag[]) => void;
  onRemoveTag: (id: string) => void;
  /** Open the review of an import from this tool. */
  onImportFrom: (source: SourceId) => void;
  onClose: () => void;
}

const THEMES: [Theme, string][] = [
  ["system", "Same as the system"],
  ["light", "Light"],
  ["dark", "Dark"],
  ["cyberpunk", "Cyberpunk"],
];

/** What the model can be allowed to think about first, under the names these actions have in the app. */
const THINKING_CHOICES: [OllamaTask, string][] = [
  ["review", "What is missing?"],
  ["challenge", "Challenge this"],
  ["improve", "Improve with Ollama"],
  ["group", "Group with Ollama, when importing"],
  ["tidy", "Tidy with Ollama, when importing"],
];

/** The settings of the app, in tabs. Each one applies and is saved as soon as it is changed. */
export function SettingsDialog({ tab, onTab, root, onChangeRoot, sessionGap, onSessionGap, theme, onTheme, ollama, sources, updates, projects, prompts, tags, onChangeTags, onRemoveTag, onImportFrom, onClose }: Props) {
  // What is typed in the field, which is not a usable number at every keystroke.
  const [gap, setGap] = useState(String(sessionGap));

  const typeGap = (text: string) => {
    setGap(text);
    const minutes = Number(text);
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= LONGEST_GAP) onSessionGap(minutes);
  };

  const hasModels = ollama.models !== null && ollama.models.length > 0;

  return (
    <Modal className="settings" labelledBy="settings-title" onClose={onClose}>
      <header className="settings-head">
        <h2 id="settings-title">Settings</h2>
        <button className="btn quiet" onClick={onClose}>
          Close
        </button>
      </header>

      <Tabs name="settings" tabs={TABS} tab={tab} onTab={onTab} labelledBy="settings-title" />

      {/* One panel for the four tabs, made anew for each: a tab opens at its top. */}
      <div key={tab} className="settings-panel" {...panelOf("settings", tab)}>
        {tab === "general" && (
          <>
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
                Each prompt is a text file in this folder, in one sub-folder per project. It must be inside your home
                folder.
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
              <h3 id="settings-theme">Appearance</h3>
              <div className="setting-row">
                <select aria-labelledby="settings-theme" value={theme} onChange={(e) => onTheme(e.target.value as Theme)}>
                  {THEMES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="setting-note">
                “Same as the system” follows the light or dark mode of this computer. Cyberpunk is a dark theme of its
                own: yellow on black, cut corners, and glitches, which stop when this computer is set to reduce motion.
              </p>
            </section>

            <UpdateSettings updates={updates} />
          </>
        )}

        {tab === "tags" && <TagsSettings tags={tags} prompts={prompts} onChange={onChangeTags} onRemove={onRemoveTag} />}

        {tab === "ollama" && (
          <>
            <section className="setting">
              <h3 id="settings-model">Model</h3>
              <div className="setting-row">
                {ollama.models === null ? (
                  <>
                    <span>Ollama is not running.</span>
                    <button className="btn" onClick={() => void ollama.refresh(true)}>
                      Look again
                    </button>
                  </>
                ) : ollama.models.length === 0 ? (
                  <span>Ollama is running, but no model is installed.</span>
                ) : (
                  <select aria-labelledby="settings-model" value={ollama.model} onChange={(e) => ollama.setModel(e.target.value)}>
                    {ollama.models.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                )}
              </div>
              <p className="setting-note">
                Optional. With an Ollama server running on this computer, a model can say what is missing from a prompt,
                challenge its idea, suggest a rewrite of it, group the prompts of an import, and tidy a wording that the import found in
                several of them. Nothing leaves the machine.
              </p>
            </section>

            {hasModels && (
              <section className="setting">
                <h3>Thinking</h3>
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
                  Thinking first can give a sharper answer, and takes several times longer. It changes nothing for a
                  model that does not think.
                </p>
              </section>
            )}
          </>
        )}

        {tab === "sources" && <SourcesSettings sources={sources} projects={projects} prompts={prompts} onImportFrom={onImportFrom} />}
      </div>
    </Modal>
  );
}
