/**
 * Codex keeps two things in `~/.codex`, which its terminal interface, its desktop application and its
 * IDE extension share.
 *
 * `history.jsonl`, written by the terminal interface only: one line per prompt typed there, `ts` in seconds.
 *
 *   { "session_id": "…", "ts": 1794213369, "text": "…" }
 *
 * `sessions/YYYY/MM/DD/rollout-<date>-<session id>.jsonl`: one file per session, with everything in it,
 * answers, tool calls and their output included. Three kinds of line are read; the others are not even parsed.
 *
 *   { "timestamp": "…", "type": "session_meta", "payload": { "id": "…", "cwd": "/…", "source": "cli", "thread_source": "user" } }
 *   { "timestamp": "…", "type": "event_msg", "payload": { "type": "user_message", "message": "…" } }
 *   { "timestamp": "…", "type": "event_msg", "payload": { "type": "item_completed",
 *       "item": { "type": "UserMessage", "content": [{ "type": "text", "text": "…" }] } } }
 *
 * `user_message` is how a prompt was recorded until 2026, `UserMessage` how it is now; a file can hold both.
 * The `response_item` lines of role "user" are left alone: they also carry what Codex adds by itself.
 * The session of a sub-agent (`source` is an object, or `thread_source` is not "user") is skipped whole.
 * Older sessions are compressed (`.jsonl.zst`) and not read. Those from before `session_meta` existed
 * (Codex 0.31, 2025) are not understood.
 *
 * Checked against the files of Codex 0.163 and the source of Codex 0.167, November 2026.
 */
import { joinPath, type FsAdapter } from "../fs/types";
import { fingerprint, isObject, linesOf, parseLine, textKey, there, tidy } from "./lines";
import { FormatError, type SourcePrompt, type SourceReader } from "./types";

const HISTORY = ".codex/history.jsonl";
const SESSIONS = ".codex/sessions";

/** The IDE extension sends the open files before what was typed, with this heading between the two. */
const REQUEST_MARK = "## My request for Codex:";

/**
 * How many days back the automatic import looks for sessions that have changed. A session taken up again
 * after longer than that is found by the import on demand, which looks at every session.
 */
const RECENT_DAYS = 14;

export interface HistoryEntry {
  session: string;
  text: string;
  date: number;
}

/** One line of `history.jsonl`, or null when it is not one. */
export function parseHistoryLine(line: string): HistoryEntry | null {
  const raw = parseLine(line);
  if (!raw || typeof raw.session_id !== "string" || typeof raw.ts !== "number" || typeof raw.text !== "string") return null;
  return { session: raw.session_id, text: raw.text, date: raw.ts * 1000 };
}

export type RolloutLine =
  | { kind: "session"; id?: string; cwd?: string; /** False for the session of a sub-agent. */ ofUser: boolean }
  | { kind: "prompt"; text: string; date: number };

/** What a line of a session file brings: the header of the session, a prompt that was typed, or nothing (null). */
export function parseRolloutLine(line: string): RolloutLine | null {
  // Most lines are answers and tool output, some of them huge: only those that can matter are parsed.
  if (!line.includes('"session_meta"') && !line.includes('"user_message"') && !line.includes('"UserMessage"')) return null;
  const raw = parseLine(line);
  const payload = raw && isObject(raw.payload) ? raw.payload : null;
  if (!raw || !payload) return null;

  if (raw.type === "session_meta") {
    return {
      kind: "session",
      id: typeof payload.id === "string" ? payload.id : undefined,
      cwd: typeof payload.cwd === "string" && payload.cwd !== "" ? payload.cwd : undefined,
      ofUser: !isObject(payload.source) && (payload.thread_source === undefined || payload.thread_source === "user"),
    };
  }

  if (raw.type !== "event_msg") return null;
  let text: string | undefined;
  if (payload.type === "user_message") {
    // For a few versions in 2025 this event also carried the instructions and the environment, marked by `kind`.
    if (typeof payload.message === "string" && (payload.kind === undefined || payload.kind === "plain")) text = payload.message;
  } else if (payload.type === "item_completed" && isObject(payload.item) && payload.item.type === "UserMessage") {
    const parts = Array.isArray(payload.item.content) ? payload.item.content : [];
    text = parts.map((part: unknown) => (isObject(part) && part.type === "text" && typeof part.text === "string" ? part.text : "")).join("");
  }
  const date = typeof raw.timestamp === "string" ? Date.parse(raw.timestamp) : NaN;
  if (text === undefined || Number.isNaN(date)) return null;
  const request = text.indexOf(REQUEST_MARK);
  return { kind: "prompt", text: request === -1 ? text : text.slice(request + REQUEST_MARK.length), date };
}

interface Session {
  id: string;
  cwd?: string;
  ofUser: boolean;
  prompts: { text: string; date: number }[];
}

/** The prompts typed in one session file, or null when the file does not start like a session. */
async function readSession(fs: FsAdapter, path: string, size: number): Promise<Session | null> {
  let session: Session | null = null;
  for await (const line of linesOf(fs, path, size)) {
    if (line.trim() === "") continue;
    const found = parseRolloutLine(line);
    if (!session) {
      if (found?.kind !== "session") return null;
      // The name of the file ends with the id of the session: `rollout-2026-11-09T09-34-40-<id>.jsonl`.
      const id = found.id ?? /([0-9a-f-]{36})\.jsonl$/.exec(path)?.[1] ?? path;
      session = { id, cwd: found.cwd, ofUser: found.ofUser, prompts: [] };
      if (!session.ofUser) return session; // nothing a person typed in there
    } else if (found?.kind === "prompt") {
      session.prompts.push(found);
    }
    // A later header is that of the session this one was forked from: the first one stands.
  }
  return session;
}

/** The session files under `dir`, by day folder. With `notBefore` (`YYYY-MM-DD`), only those of that day and after. */
async function sessionFiles(fs: FsAdapter, dir: string, notBefore = ""): Promise<{ files: string[]; compressed: number }> {
  const files: string[] = [];
  let compressed = 0;
  const folders = async (path: string, digits: number) =>
    (await fs.readDir(path).catch(() => []))
      .filter((entry) => entry.isDirectory && new RegExp(`^\\d{${digits}}$`).test(entry.name))
      .map((entry) => entry.name)
      .sort();
  for (const year of await folders(dir, 4)) {
    if (year < notBefore.slice(0, 4)) continue;
    for (const month of await folders(joinPath(dir, year), 2)) {
      if (`${year}-${month}` < notBefore.slice(0, 7)) continue;
      for (const day of await folders(joinPath(dir, year, month), 2)) {
        if (`${year}-${month}-${day}` < notBefore) continue;
        const folder = joinPath(dir, year, month, day);
        for (const entry of await fs.readDir(folder).catch(() => [])) {
          if (!entry.isFile) continue;
          if (entry.name.endsWith(".jsonl")) files.push(joinPath(folder, entry.name));
          else if (entry.name.endsWith(".jsonl.zst")) compressed++;
        }
      }
    }
  }
  return { files: files.sort(), compressed };
}

export const codex: SourceReader = {
  id: "codex",
  label: "Codex",
  reads: "~/.codex/sessions, ~/.codex/history.jsonl",

  found: async (fs, home) => (await there(fs, joinPath(home, SESSIONS))) || (await there(fs, joinPath(home, HISTORY))),

  async read(fs, home, options = {}) {
    const { since, modifiedSince } = options;
    const changed = (mtime: number | null) => modifiedSince === undefined || mtime === null || mtime > modifiedSince;
    const prompts: SourcePrompt[] = [];
    const notes: string[] = [];
    const seen = new Set<string>();
    let understood = 0;
    let unreadable = 0;

    /** A prompt is named by its session and its words: the two files do not date it to the same second. */
    const add = (session: string, typed: string, date: number, cwd?: string) => {
      const text = tidy(typed);
      const sourceId = `codex:${session.slice(0, 8)}:${fingerprint(textKey(text))}`;
      if (text === "" || seen.has(sourceId)) return;
      seen.add(sourceId);
      if (since === undefined || date > since) prompts.push({ text, date, cwd, sourceId });
    };

    // The session files first: they know the working directory, which the history does not.
    const folders = new Map<string, string | undefined>();
    const sessions = joinPath(home, SESSIONS);
    if (await there(fs, sessions)) {
      const notBefore = modifiedSince === undefined ? "" : new Date(modifiedSince - RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
      const { files, compressed } = await sessionFiles(fs, sessions, notBefore);
      for (const path of files) {
        const info = await fs.stat(path).catch(() => null);
        if (!info || !changed(info.mtime)) continue;
        const session = await readSession(fs, path, info.size).catch(() => null);
        if (!session) {
          unreadable++;
          continue;
        }
        understood++;
        if (!session.ofUser) continue;
        folders.set(session.id, session.cwd);
        for (const prompt of session.prompts) add(session.id, prompt.text, prompt.date, session.cwd);
      }
      if (compressed > 0) {
        notes.push(
          `${compressed.toLocaleString()} older ${compressed === 1 ? "session of Codex is" : "sessions of Codex are"} compressed (.zst) and ${compressed === 1 ? "was" : "were"} not read.`,
        );
      }
    }

    const history = joinPath(home, HISTORY);
    if (await there(fs, history)) {
      const info = await fs.stat(history);
      if (changed(info.mtime)) {
        for await (const line of linesOf(fs, history, info.size)) {
          if (line.trim() === "") continue;
          const entry = parseHistoryLine(line);
          if (!entry) unreadable++;
          else if (++understood) add(entry.session, entry.text, entry.date, folders.get(entry.session));
        }
      }
    }

    if (understood === 0 && unreadable > 0) {
      throw new FormatError(`Nothing in ${codex.reads} looks like what Codex wrote there until now (${unreadable} files or lines).`);
    }
    return { prompts, unreadable, notes };
  },
};
