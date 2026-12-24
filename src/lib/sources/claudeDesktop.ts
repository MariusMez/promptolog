/**
 * The desktop application of Claude runs Claude Code without its prompt: nothing of what is typed there is in
 * `~/.claude/history.jsonl` (see claudeCode.ts). It is only in the sessions, `~/.claude/projects/<folder>/<session id>.jsonl`,
 * one file each, next to those of the terminal, with everything in it: answers, tool calls and their output.
 *
 * Each line of a message says where it comes from, `"entrypoint": "claude-desktop"` or `"cli"`, the first one within
 * the first lines of the file: a session of the terminal is left at that. Two kinds of line are read in the others,
 * and the rest is not even parsed.
 *
 *   { "type": "user", "entrypoint": "claude-desktop", "uuid": "…", "timestamp": "…", "cwd": "/…",
 *     "origin": { "kind": "human" }, "message": { "role": "user", "content": "…" or [{ "type": "text", "text": "…" }] } }
 *   { "type": "attachment", "entrypoint": "claude-desktop", "uuid": "…", "timestamp": "…",
 *     "attachment": { "type": "queued_command", "commandMode": "prompt", "origin": …, "prompt": "…" } }
 *
 * The second is a message sent while Claude was at work. `origin` was not there before the autumn of 2026. These lines
 * also carry what nobody typed: results of tools (`toolUseResult`), text of the application (`isMeta`), the summary of
 * a long session (`isCompactSummary`), sub-agents (`isSidechain`), notices (another `origin`).
 *
 * In a project of the application, one Claude coordinates sessions, and hands them messages in wrappers of its own,
 * marked `textNotTyped`. What the user wrote is in there word for word, with an id and a date; the rest is by Claude.
 *
 *   <wake …><project …><message from="human" trust="principal" id="cmsg_…" sent-at="…">…</message></project></wake>
 *   <relay …><cited id="cmsg_…" author="user" at="…">…</cited><note>…</note></relay>
 *
 * The conversation of the project itself is not on this computer: a message that was handed to no session is not here.
 * Sub-agents have files of their own in a folder named like the session, which is not read.
 *
 * Cowork, in the same application, gives each session a home folder of its own, with the same files in it. On macOS:
 *
 *   ~/Library/Application Support/Claude/local-agent-mode-sessions/<account>/<organisation>/
 *     local_<id>.json                                  what the application knows of the session
 *     local_<id>/.claude/projects/<folder>/<id>.jsonl  the session
 *
 * Its lines have `"entrypoint": "local-agent"`, or none before the spring of 2026. Their `cwd` is a folder of the
 * virtual machine it runs in (`/sessions/…`): the one the user chose, that of the project for a session of a project
 * of Cowork, is the first of `userSelectedFolders` in `local_<id>.json`, and nothing else is taken from that file.
 * Files joined to a message are listed before it, in `<uploaded_files>`; a task that starts by itself is in `<scheduled-task>`.
 *
 * Checked against the sessions of Claude Code 2.1.121 to 2.1.355 and those of Cowork from January to October 2026,
 * in December 2026.
 */
import { joinPath, type FsAdapter } from "../fs/types";
import { isObject, linesOf, parseLine, there, tidy, type Json } from "./lines";
import { FormatError, type SourcePrompt, type SourceReader } from "./types";

const SESSIONS = ".claude/projects";
const DESKTOP = "claude-desktop";
const COWORK = "Library/Application Support/Claude/local-agent-mode-sessions";
/** What the lines of the application say they come from: its Code sessions, and Cowork. */
const OF_THE_APPLICATION: unknown[] = [DESKTOP, "local-agent"];

/** How many lines of a session are looked at to learn where it was started from: it is said within the first ten. */
const HEAD = 40;

export interface Typed {
  text: string;
  date: number;
  /** The id of the line, or that of the message in its project: the same message can be handed over twice. */
  id: string;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
const unescape = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(lt|gt|quot|apos|amp));/gi, (_, decimal, hexa, name) =>
    name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(decimal ? Number(decimal) : parseInt(hexa, 16)),
  );

/** The text without the indentation all its lines share: that of the wrapper. */
function dedent(text: string): string {
  const lines = text.replace(/^\s*\n/, "").trimEnd().split("\n");
  const indents = lines.filter((line) => line.trim() !== "").map((line) => /^ */.exec(line)![0].length);
  const shared = Math.min(...indents, 80);
  return lines.map((line) => line.slice(shared)).join("\n");
}

const attributesOf = (tag: string): Record<string, string> =>
  Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

/** What the user wrote in a project, out of the wrapper it was handed over in. */
function fromProject(wrapper: string): Typed[] {
  const typed: Typed[] = [];
  const add = (id: string | undefined, at: string | undefined, text: string) => {
    const date = Date.parse(at ?? "");
    if (id && !Number.isNaN(date)) typed.push({ id, date, text: unescape(text) });
  };
  if (wrapper.startsWith("<wake")) {
    for (const [, tag, text] of wrapper.matchAll(/<message\s([^>]*)>([\s\S]*?)<\/message>/g)) {
      const about = attributesOf(tag);
      // "principal" is the user of this computer; someone else can write in a shared project.
      if (about.from === "human" && about.trust === "principal") add(about.id, about["sent-at"], text);
    }
  } else if (wrapper.startsWith("<relay")) {
    // The note is by Claude, whatever it quotes.
    const cited = wrapper.replace(/<note>[\s\S]*$/, "");
    for (const [, tag, text] of cited.matchAll(/<cited\s([^>]*)>([\s\S]*?)<\/cited>/g)) {
      const about = attributesOf(tag);
      if (about.author === "user") add(about.id, about.at, dedent(text));
    }
  }
  return typed;
}

/** The text of a message, without its images and its files. Null when it is the result of a tool, or nothing known. */
function textOf(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content) || content.some((part) => isObject(part) && part.type === "tool_result")) return null;
  return content.flatMap((part) => (isObject(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("\n");
}

/** What the user typed in one line of a session, or null when it is not a line that can hold that. */
export function parseSessionLine(line: string): { at: number; typed: Typed[] } | null {
  // Most lines are answers and tool output, some of them huge: only those that can matter are parsed.
  if (!line.includes('"type":"user"') && !line.includes('"type":"queued_command"')) return null;
  if (line.includes('"toolUseResult":')) return null;
  const raw = parseLine(line);
  if (!raw || raw.isSidechain === true || (raw.entrypoint !== undefined && !OF_THE_APPLICATION.includes(raw.entrypoint))) return null;

  let said: Json;
  let content: unknown;
  if (raw.type === "user" && isObject(raw.message)) {
    said = raw;
    content = raw.message.content;
  } else if (raw.type === "attachment" && isObject(raw.attachment) && raw.attachment.type === "queued_command") {
    if (raw.attachment.commandMode !== "prompt") return null;
    said = raw.attachment;
    content = said.prompt;
  } else return null;

  const text = textOf(content);
  const at = typeof raw.timestamp === "string" ? Date.parse(raw.timestamp) : NaN;
  if (text === null || typeof raw.uuid !== "string" || Number.isNaN(at)) return null;
  if (said.textNotTyped === true) return { at, typed: fromProject(text.trimStart()) };

  const byHand =
    said.isMeta !== true &&
    said.isCompactSummary !== true &&
    (!isObject(said.origin) || said.origin.kind === "human") &&
    !text.startsWith("[Request interrupted by user") &&
    !text.startsWith("<scheduled-task");
  return { at, typed: byHand ? [{ text: text.replace(/^\s*<uploaded_files>[\s\S]*?<\/uploaded_files>/, ""), date: at, id: raw.uuid }] : [] };
}

/** Where a session was started from, and the folder it works in; `entrypoint` is absent when its first lines do not say. */
async function headOf(fs: FsAdapter, path: string): Promise<{ entrypoint?: string; cwd?: string; lines: number }> {
  let lines = 0;
  let cwd: string | undefined;
  for await (const line of fs.readLines(path)) {
    lines++;
    const raw = parseLine(line);
    if (typeof raw?.cwd === "string" && raw.cwd !== "") cwd ??= raw.cwd;
    if (typeof raw?.entrypoint === "string") return { entrypoint: raw.entrypoint, cwd, lines };
    if (lines >= HEAD) break;
  }
  return { cwd, lines };
}

/** The session files of a `.claude/projects`, folder by folder. */
async function sessionFiles(fs: FsAdapter, dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const folder of await fs.readDir(dir)) {
    if (!folder.isDirectory) continue;
    for (const entry of await fs.readDir(joinPath(dir, folder.name)).catch(() => [])) {
      if (entry.isFile && entry.name.endsWith(".jsonl")) files.push(joinPath(dir, folder.name, entry.name));
    }
  }
  return files.sort();
}

/** The session files of Cowork, each with the file that describes its session. */
async function coworkFiles(fs: FsAdapter, dir: string): Promise<{ path: string; about: string }[]> {
  const files: { path: string; about: string }[] = [];
  const inside = async (path: string) => (await fs.readDir(path).catch(() => [])).filter((entry) => entry.isDirectory);
  for (const account of await inside(dir)) {
    for (const organisation of await inside(joinPath(dir, account.name))) {
      const sessions = joinPath(dir, account.name, organisation.name);
      for (const { name } of await inside(sessions)) {
        if (!name.startsWith("local_")) continue;
        const paths = await sessionFiles(fs, joinPath(sessions, name, SESSIONS)).catch(() => []);
        files.push(...paths.map((path) => ({ path, about: joinPath(sessions, `${name}.json`) })));
      }
    }
  }
  return files;
}

/** The folder the user gave to a session of Cowork, if any. */
async function chosenFolder(fs: FsAdapter, about: string): Promise<string | undefined> {
  const folders = parseLine(await fs.readTextFile(about).catch(() => ""))?.userSelectedFolders;
  const first: unknown = Array.isArray(folders) ? folders[0] : undefined;
  return typeof first === "string" && first !== "" ? first : undefined;
}

export const claudeDesktop: SourceReader = {
  id: "claude-desktop",
  label: "Claude desktop",
  reads: `~/${SESSIONS} and the sessions of Cowork`,

  found: async (fs, home) => (await there(fs, joinPath(home, SESSIONS))) || there(fs, joinPath(home, COWORK)),

  async read(fs, home, options = {}) {
    const { since, modifiedSince } = options;
    const prompts: SourcePrompt[] = [];
    const seen = new Set<string>();
    let sessions = 0;
    let understood = 0;
    let unreadable = 0;
    let silent = 0;
    let projects = false;

    const code = joinPath(home, SESSIONS);
    const files: { path: string; about?: string }[] = [
      ...((await there(fs, code)) ? await sessionFiles(fs, code) : []).map((path) => ({ path })),
      ...(await coworkFiles(fs, joinPath(home, COWORK))),
    ];
    for (const { path, about } of files) {
      try {
        const info = await fs.stat(path);
        if (modifiedSince !== undefined && info.mtime !== null && info.mtime <= modifiedSince) continue;
        let cwd: string | undefined;
        if (about) cwd = await chosenFolder(fs, about);
        else {
          const head = await headOf(fs, path);
          // A session that has just started may not say yet: the next import will know.
          if (head.entrypoint === undefined && head.lines >= HEAD) silent++;
          if (head.entrypoint !== DESKTOP) continue;
          cwd = head.cwd;
        }
        sessions++;

        let known = false;
        for await (const line of linesOf(fs, path, info.size)) {
          const found = parseSessionLine(line);
          if (!found) continue;
          known = true;
          for (const { id, date, text: typed } of found.typed) {
            const text = tidy(typed);
            const sourceId = `claude-desktop:${id}`;
            projects ||= id.startsWith("cmsg_");
            // By the date it reached the session: a project can hand a message over days after it was sent.
            if (text === "" || seen.has(sourceId) || (since !== undefined && found.at <= since)) continue;
            seen.add(sourceId);
            prompts.push({ text, date, cwd, sourceId });
          }
        }
        if (known) understood++;
        else unreadable++;
      } catch {
        unreadable++;
      }
    }

    if ((sessions === 0 && silent > 0) || (understood === 0 && unreadable > 0)) {
      throw new FormatError(`Nothing in ${claudeDesktop.reads} looks like what the Claude application wrote there until now (${silent + unreadable} sessions).`);
    }
    const notes: string[] = [];
    if (modifiedSince === undefined && sessions === 0) notes.push("No session on this computer was started from the Claude application.");
    if (projects) {
      notes.push("Of the projects of the Claude application, only the messages handed to a session on this computer are here: the rest of their conversation is not kept on it.");
    }
    return { prompts, unreadable, notes };
  },
};
