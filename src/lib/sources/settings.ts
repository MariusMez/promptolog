/** What the user chose for the sources, and what the app remembers from one import to the next. */
import { cleanPath } from "./folders";
import { isObject } from "./lines";
import { SOURCE_IDS, type SourceId } from "./types";

/** Prompts shorter than this are replies ("oui", "continue", "merge la PR"), not prompts to keep. */
export const DEFAULT_MIN_LENGTH = 20;

/** How an import ended, for Settings to tell. */
export interface ImportReport {
  /** When, in milliseconds since epoch. */
  at: number;
  added: number;
  /** Prompts left out because they look like they hold a key or a password. */
  secrets: number;
  /** Lines or files of the source that were not understood. */
  unreadable: number;
  /** Why the source could not be read at all. */
  problem?: string;
}

export interface SourceState {
  /** Whether the app reads this tool's history at all. Off until the user turns it on. */
  enabled: boolean;
  /** Keep importing what is typed there, without a review. */
  auto: boolean;
  /**
   * The date of the newest prompt the last import saw. Absent until a first import, which is always reviewed;
   * the automatic import only takes what was typed after it.
   */
  since?: number;
  /** When the files were last read: the automatic import skips those that have not changed since. */
  checkedAt?: number;
  last?: ImportReport;
}

export interface SourcesSettings {
  sources: Record<SourceId, SourceState>;
  /** Shorter prompts are left out. */
  minLength: number;
  /** Folders whose prompts are never imported, sub-folders included. */
  excluded: string[];
  /**
   * The project chosen for each working directory, by its name, as versions up to 0.2 kept it. The projects hold
   * it themselves now (`Library.links`): `useSources` hands these over to them, and leaves this empty.
   */
  folders: Record<string, string>;
}

const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

/** The saved settings, whatever state they are in: anything missing or odd takes its default. */
export function parseSettings(saved: string | null): SourcesSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(saved ?? "");
  } catch {
    raw = null;
  }
  const all = isObject(raw) ? raw : {};
  const states = isObject(all.sources) ? all.sources : {};
  const sources = {} as Record<SourceId, SourceState>;
  for (const id of SOURCE_IDS) {
    const state = isObject(states[id]) ? states[id] : {};
    const last = isObject(state.last) ? state.last : null;
    const since = number(state.since);
    sources[id] = {
      enabled: state.enabled === true,
      // Never automatic before a first, reviewed, import.
      auto: state.auto === true && since !== undefined,
      since,
      checkedAt: number(state.checkedAt),
      last: last
        ? {
            at: number(last.at) ?? 0,
            added: number(last.added) ?? 0,
            secrets: number(last.secrets) ?? 0,
            unreadable: number(last.unreadable) ?? 0,
            problem: typeof last.problem === "string" ? last.problem : undefined,
          }
        : undefined,
    };
  }
  const minLength = number(all.minLength);
  const folders: Record<string, string> = {};
  for (const [folder, project] of Object.entries(isObject(all.folders) ? all.folders : {})) {
    if (typeof project === "string" && project.trim() !== "") folders[cleanPath(folder)] = project;
  }
  return {
    sources,
    minLength: minLength !== undefined && Number.isInteger(minLength) && minLength >= 0 ? minLength : DEFAULT_MIN_LENGTH,
    excluded: parseFolders(Array.isArray(all.excluded) ? all.excluded.filter((path) => typeof path === "string").join("\n") : ""),
    folders,
  };
}

/** A list of folders typed one per line. */
export const parseFolders = (text: string) => [...new Set(text.split("\n").map(cleanPath).filter((path) => path !== ""))];
