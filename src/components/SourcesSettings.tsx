import { useEffect, useId, useState } from "react";
import { dayKey } from "../lib/activity";
import { SOURCES } from "../lib/sources";
import { shortPath } from "../lib/sources/folders";
import { parseFolders } from "../lib/sources/settings";
import type { SourceId, SourceReader } from "../lib/sources/types";
import { dateTime } from "../lib/text";
import type { Prompt } from "../lib/types";
import type { SourcesApi } from "../useSources";

interface Props {
  sources: SourcesApi;
  projects: string[];
  prompts: Prompt[];
  onImportFrom: (source: SourceId) => void;
}

/** No reply is longer than this: beyond it the setting would leave real prompts out. */
const LONGEST_MINIMUM = 500;

const many = (count: number, one: string, more = one + "s") => `${count.toLocaleString()} ${count === 1 ? one : more}`;

/** The project of one folder. What is typed is kept when the field is left; an empty field forgets the folder. */
function FolderProject({ cwd, project, list, onChange }: { cwd: string; project: string; list: string; onChange: (project: string) => void }) {
  const [name, setName] = useState(project);
  useEffect(() => setName(project), [project]);
  return (
    <li className="source-map-row">
      <span className="path" title={cwd}>
        {shortPath(cwd)}
      </span>
      <input
        list={list}
        aria-label={`Project for ${shortPath(cwd)}`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => onChange(name)}
      />
    </li>
  );
}

/**
 * The AI tools found on this computer, whether their prompts are imported, and what the imports leave out.
 * Everything applies as soon as it is changed.
 *
 * It is the "Sources" tab of Settings and a tab of the import view, and Settings can be opened over that view:
 * what is typed in a field is its own until the field is left, and the field follows the setting when that
 * changes elsewhere.
 */
export function SourcesSettings({ sources, projects, prompts, onImportFrom }: Props) {
  const { settings, found } = sources;
  const [minLength, setMinLength] = useState(String(settings.minLength));
  const savedExcluded = settings.excluded.join("\n");
  const [excluded, setExcluded] = useState(savedExcluded);
  const projectList = useId();
  useEffect(() => setMinLength(String(settings.minLength)), [settings.minLength]);
  useEffect(() => setExcluded(savedExcluded), [savedExcluded]);

  const typeMinLength = (text: string) => {
    setMinLength(text);
    const length = Number(text);
    if (text.trim() !== "" && Number.isInteger(length) && length >= 0 && length <= LONGEST_MINIMUM) sources.setMinLength(length);
  };

  const today = dayKey(new Date());
  /** What Settings says about a source: what came from it, and how the last import went. */
  const report = (reader: SourceReader) => {
    const state = settings.sources[reader.id];
    if (state.since === undefined) return "Nothing imported yet. The first import shows what it found before adding anything.";
    const from = prompts.filter((p) => p.source === reader.id);
    const typedToday = from.filter((p) => dayKey(new Date(p.created)) === today).length;
    const parts = [`${many(typedToday, "prompt")} from ${reader.label} today, ${from.length.toLocaleString()} in all.`];
    const { last } = state;
    if (last && !last.problem) {
      parts.push(`Last import ${dateTime(new Date(last.at).toISOString())}: ${last.added.toLocaleString()} added.`);
      if (last.secrets > 0) {
        parts.push(`${many(last.secrets, "prompt")} left out: ${last.secrets === 1 ? "it looks like it holds" : "they look like they hold"} a key or a password.`);
      }
      if (last.unreadable > 0) parts.push(`${many(last.unreadable, "line or file", "lines or files")} could not be read.`);
    }
    return parts.join(" ");
  };

  const readers = SOURCES.filter((reader) => found?.includes(reader.id));
  const missing = SOURCES.filter((reader) => !found?.includes(reader.id)).map((reader) => reader.label);
  const anyOn = readers.some((reader) => settings.sources[reader.id].enabled);
  const mapped = Object.entries(settings.folders).sort(([a], [b]) => a.localeCompare(b));

  return (
    <>
      <section className="setting">
        <h3>AI tools</h3>
        <p className="setting-note">
          Promptolog can bring in the prompts you typed in other AI tools, from the history they keep on this computer.
          It only reads those files, and only keeps what you typed: no answer, no tool output. Nothing leaves this
          computer.
        </p>
        <p className="setting-note">
          Prompts typed in a terminal can hold passwords, keys or client data. Importing copies them into your prompts
          folder, which you may be syncing.
        </p>

        {found === null ? (
          <p className="setting-note">Looking for them…</p>
        ) : (
          readers.map((reader) => {
            const state = settings.sources[reader.id];
            return (
              <div key={reader.id} className="source">
                <label className="check">
                  <input type="checkbox" role="switch" checked={state.enabled} onChange={(e) => sources.setEnabled(reader.id, e.target.checked)} />
                  <strong>{reader.label}</strong>
                  <span className="path">{reader.reads}</span>
                </label>
                {state.enabled && (
                  <div className="source-more">
                    <div className="setting-row">
                      <button className="btn" onClick={() => onImportFrom(reader.id)}>
                        Import now…
                      </button>
                      <label className="check" title={state.since === undefined ? "After a first import, which you review" : undefined}>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={state.auto}
                          disabled={state.since === undefined}
                          onChange={(e) => sources.setAuto(reader.id, e.target.checked)}
                        />
                        Keep importing
                      </label>
                    </div>
                    <p className="setting-note">
                      {report(reader)}
                      {state.auto && " New prompts come in when this window gets the focus, without a review."}
                    </p>
                    {state.last?.problem && (
                      <p className="form-problem">
                        {reader.label} could not be read ({dateTime(new Date(state.last.at).toISOString())}): {state.last.problem}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        {found !== null && missing.length > 0 && (
          <p className="setting-note">
            {readers.length === 0 ? "None of these tools has left a history on this computer: " : "Not found on this computer: "}
            {missing.join(", ")}.
          </p>
        )}
      </section>

      {anyOn && (
        <section className="setting">
          <h3>Left out of the imports</h3>
          <label className="setting-row">
            What is shorter than
            <input
              type="number"
              min={0}
              max={LONGEST_MINIMUM}
              value={minLength}
              onChange={(e) => typeMinLength(e.target.value)}
              onBlur={() => setMinLength(String(settings.minLength))}
            />
            characters
          </label>
          <p className="setting-note">
            Replies such as "oui" or "continue" are not prompts to keep. Slash commands are always left out, and so is what
            looks like it holds a key or a password.
          </p>

          <label className="setting-stack">
            Folders never imported, one per line
            <textarea
              className="source-excluded"
              spellCheck={false}
              placeholder="/Users/me/clients"
              value={excluded}
              onChange={(e) => setExcluded(e.target.value)}
              onBlur={() => {
                const folders = parseFolders(excluded);
                sources.setExcluded(folders);
                setExcluded(folders.join("\n"));
              }}
            />
          </label>
          <p className="setting-note">What was typed in these folders, or in a folder inside them, stays out.</p>
        </section>
      )}

      {anyOn && mapped.length > 0 && (
        <details className="source-map">
          <summary>The project of each folder ({mapped.length})</summary>
          <datalist id={projectList}>
            {projects.map((project) => (
              <option key={project} value={project} />
            ))}
          </datalist>
          <ul>
            {mapped.map(([cwd, project]) => (
              <FolderProject key={cwd} cwd={cwd} project={project} list={projectList} onChange={(name) => sources.setFolder(cwd, name)} />
            ))}
          </ul>
          <p className="setting-note">
            New prompts from a folder go to its project. From a folder that has none, or whose project is gone, they go to
            the Inbox. Empty a field to forget the folder.
          </p>
        </details>
      )}
    </>
  );
}
