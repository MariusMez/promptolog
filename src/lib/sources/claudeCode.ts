/**
 * Claude Code keeps what is typed at its prompt in `~/.claude/history.jsonl`, one line per entry:
 *
 *   { "display": "…", "pastedContents": { "1": { "id": 1, "type": "text", "content": "…" } },
 *     "timestamp": 1794476304573, "project": "/Users/me/dev/app", "sessionId": "…" }
 *
 * `display` holds `[Pasted text #1 +12 lines]` where text was pasted. The pasted text is in `pastedContents`:
 * as `content` when it is short, otherwise as `contentHash`, the name of a file in `~/.claude/paste-cache/`
 * that the tool removes after a while. `timestamp` is in milliseconds, `project` is the working directory.
 * Answers, tool output and sub-agent conversations are in other files, which are not read.
 *
 * Checked against Claude Code 2.1, November 2026.
 */
import { joinPath, type FsAdapter } from "../fs/types";
import { linesOf, parseLine, there, tidy, type Json } from "./lines";
import { FormatError, type SourcePrompt, type SourceReader } from "./types";

const HISTORY = ".claude/history.jsonl";
const PASTE_CACHE = ".claude/paste-cache";

/** `[Pasted text #1 +12 lines]`, `[Pasted text #2]`, `[...Truncated text #1 +40 lines...]`. */
const PASTED = /\[(?:Pasted text|\.\.\.Truncated text) #(\d+)[^\]\n]*\]/g;

export interface HistoryEntry {
  display: string;
  timestamp: number;
  project?: string;
  sessionId?: string;
  /** By number: the text that was pasted, or the name it has in the paste cache. */
  pasted: Map<string, { content?: string; hash?: string }>;
}

/** One line of the history, or null when it is not an entry this reader understands. */
export function parseHistoryLine(line: string): HistoryEntry | null {
  const raw = parseLine(line);
  if (!raw || typeof raw.display !== "string" || typeof raw.timestamp !== "number") return null;
  const pasted: HistoryEntry["pasted"] = new Map();
  for (const [number, paste] of Object.entries((raw.pastedContents ?? {}) as Json)) {
    const { content, contentHash } = (paste ?? {}) as Json;
    if (typeof content === "string") pasted.set(number, { content });
    else if (typeof contentHash === "string") pasted.set(number, { hash: contentHash });
  }
  return {
    display: raw.display,
    timestamp: raw.timestamp,
    project: typeof raw.project === "string" && raw.project !== "" ? raw.project : undefined,
    sessionId: typeof raw.sessionId === "string" ? raw.sessionId : undefined,
    pasted,
  };
}

/** The entry as it was sent: each mark put back as the text pasted there, when `textOf` still has it. */
export function fullText(entry: HistoryEntry, textOf: (hash: string) => string | undefined = () => undefined): string {
  return entry.display.replace(PASTED, (mark, number: string) => {
    const paste = entry.pasted.get(number);
    return paste?.content ?? (paste?.hash ? textOf(paste.hash) : undefined) ?? mark;
  });
}

export const sourceIdOf = (entry: HistoryEntry) => `claude-code:${(entry.sessionId ?? "").slice(0, 8)}:${entry.timestamp}`;

/** The pasted texts still in the cache that these entries refer to, by hash. */
async function cachedPastes(fs: FsAdapter, home: string, entries: HistoryEntry[]): Promise<Map<string, string>> {
  const wanted = new Set(entries.flatMap((entry) => [...entry.pasted.values()].flatMap((paste) => (paste.hash ? [paste.hash] : []))));
  const texts = new Map<string, string>();
  if (wanted.size === 0) return texts;
  const dir = joinPath(home, PASTE_CACHE);
  const files = await fs.readDir(dir).catch(() => []);
  for (const file of files) {
    const hash = file.name.replace(/\.txt$/, "");
    if (!file.isFile || !wanted.has(hash)) continue;
    const text = await fs.readTextFile(joinPath(dir, file.name)).catch(() => undefined);
    if (text !== undefined) texts.set(hash, text);
  }
  return texts;
}

export const claudeCode: SourceReader = {
  id: "claude-code",
  label: "Claude Code",
  reads: "~/.claude/history.jsonl",

  found: (fs, home) => there(fs, joinPath(home, HISTORY)),

  async read(fs, home, options = {}) {
    const path = joinPath(home, HISTORY);
    const info = await fs.stat(path);
    if (options.modifiedSince !== undefined && info.mtime !== null && info.mtime <= options.modifiedSince) {
      return { prompts: [], unreadable: 0 };
    }

    const entries: HistoryEntry[] = [];
    let understood = 0;
    let unreadable = 0;
    for await (const line of linesOf(fs, path, info.size)) {
      if (line.trim() === "") continue;
      const entry = parseHistoryLine(line);
      if (!entry) unreadable++;
      else if (++understood && (options.since === undefined || entry.timestamp > options.since)) entries.push(entry);
    }
    if (understood === 0 && unreadable > 0) {
      throw new FormatError(`None of the ${unreadable} lines of ${claudeCode.reads} looks like an entry of Claude Code's history.`);
    }

    const pastes = await cachedPastes(fs, home, entries);
    const prompts: SourcePrompt[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const text = tidy(fullText(entry, (hash) => pastes.get(hash)));
      const sourceId = sourceIdOf(entry);
      if (text === "" || seen.has(sourceId)) continue;
      seen.add(sourceId);
      prompts.push({ text, date: entry.timestamp, cwd: entry.project, sourceId });
    }
    return { prompts, unreadable };
  },
};
