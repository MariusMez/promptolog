/**
 * Gemini CLI keeps a folder `~/.gemini/tmp/<project>/` for each project it was started in. Its `logs.json`
 * lists what was typed at the prompt, before the tool does anything with it:
 *
 *   [ { "sessionId": "…", "messageId": 0, "timestamp": "2026-11-10T09:12:44.000Z", "type": "user", "message": "…" } ]
 *
 * `<project>` is a short name that Gemini CLI gives (since its version 0.29). `~/.gemini/projects.json` says
 * which folder each name stands for, { "projects": { "/Users/me/dev/app": "app" } }, and so does the file
 * `.project_root` in the folder itself. Before 0.29 `<project>` was a hash of the path: such a folder gives
 * its prompts without a working directory. When a later version copied it under a name, the prompts are in
 * both, and are read once, from the copy that knows its folder.
 * The session files next to it (`chats/`), which hold the answers and the tool calls, are not read.
 *
 * Written from the source of Gemini CLI 0.68, November 2026. Not tried on a machine that has Gemini CLI.
 */
import { joinPath, type FsAdapter } from "../fs/types";
import { isObject, there, tidy, WHOLE_FILE_LIMIT } from "./lines";
import { FormatError, type SourcePrompt, type SourceReader } from "./types";

const TMP = ".gemini/tmp";
const REGISTRY = ".gemini/projects.json";
const LOGS = "logs.json";
const PROJECT_ROOT = ".project_root";

export interface LogEntry {
  session: string;
  /** The rank of the prompt in its session. */
  number: number;
  text: string;
  date: number;
}

/** What a `logs.json` holds, or null when it is not a list. Entries that are not prompts are counted, not kept. */
export function parseLogs(content: string): { entries: LogEntry[]; unreadable: number } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return null;
  }
  if (!Array.isArray(raw)) return null;
  const entries: LogEntry[] = [];
  let unreadable = 0;
  for (const entry of raw) {
    const date = isObject(entry) && typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : NaN;
    if (!isObject(entry) || typeof entry.sessionId !== "string" || typeof entry.messageId !== "number" || typeof entry.message !== "string" || Number.isNaN(date)) {
      unreadable++;
    } else if (entry.type === "user") {
      entries.push({ session: entry.sessionId, number: entry.messageId, text: entry.message, date });
    }
  }
  return { entries, unreadable };
}

/** The folder each project name stands for, from `projects.json`. */
async function registry(fs: FsAdapter, home: string): Promise<Map<string, string>> {
  const folders = new Map<string, string>();
  try {
    const raw: unknown = JSON.parse(await fs.readTextFile(joinPath(home, REGISTRY)));
    const projects = isObject(raw) && isObject(raw.projects) ? raw.projects : {};
    for (const [path, name] of Object.entries(projects)) if (typeof name === "string") folders.set(name, path);
  } catch {
    /* no registry: the folders say it themselves, or not at all */
  }
  return folders;
}

export const geminiCli: SourceReader = {
  id: "gemini-cli",
  label: "Gemini CLI",
  reads: "~/.gemini/tmp/*/logs.json",

  found: (fs, home) => there(fs, joinPath(home, TMP)),

  async read(fs, home, options = {}) {
    const { since, modifiedSince } = options;
    const tmp = joinPath(home, TMP);
    const known = await registry(fs, home);
    const projects: { name: string; cwd?: string }[] = [];
    for (const entry of await fs.readDir(tmp)) {
      if (!entry.isDirectory) continue;
      let cwd = known.get(entry.name);
      // A folder named by a hash was never given a `.project_root`.
      if (cwd === undefined && !/^[0-9a-f]{64}$/.test(entry.name)) {
        cwd = (await fs.readTextFile(joinPath(tmp, entry.name, PROJECT_ROOT)).catch(() => "")).trim() || undefined;
      }
      projects.push({ name: entry.name, cwd });
    }
    // Those that know their folder first: a prompt that is also in an old copy keeps its working directory.
    projects.sort((a, b) => Number(b.cwd !== undefined) - Number(a.cwd !== undefined) || a.name.localeCompare(b.name));

    const prompts: SourcePrompt[] = [];
    const seen = new Set<string>();
    let understood = 0;
    let unreadable = 0;
    for (const project of projects) {
      const path = joinPath(tmp, project.name, LOGS);
      const info = await fs.stat(path).catch(() => null);
      if (!info) continue; // a project where nothing was typed
      if (modifiedSince !== undefined && info.mtime !== null && info.mtime <= modifiedSince) continue;
      const logs = info.size > WHOLE_FILE_LIMIT ? null : parseLogs(await fs.readTextFile(path));
      if (!logs) {
        unreadable++;
        continue;
      }
      understood += logs.entries.length;
      unreadable += logs.unreadable;
      for (const entry of logs.entries) {
        const text = tidy(entry.text);
        const sourceId = `gemini-cli:${entry.session.slice(0, 8)}:${entry.number}`;
        if (text === "" || seen.has(sourceId)) continue;
        seen.add(sourceId);
        if (since === undefined || entry.date > since) prompts.push({ text, date: entry.date, cwd: project.cwd, sourceId });
      }
    }
    if (understood === 0 && unreadable > 0) {
      throw new FormatError(`Nothing in ${geminiCli.reads} looks like what Gemini CLI wrote there until now (${unreadable} files or entries).`);
    }
    return { prompts, unreadable };
  },
};
