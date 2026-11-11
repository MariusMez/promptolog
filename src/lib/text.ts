/** Text helpers shared by the library, search and grouping code. */

/** Lower-case and strip accents, so "éclipse" and "Eclipse" compare equal. */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

/** The first non-empty line: this is what the app shows as the prompt's title. */
export function titleOf(body: string, max = 90): string {
  const line = body.split("\n").find((l) => l.trim() !== "");
  if (!line) return "Untitled";
  const title = line.trim().replace(/\s+/g, " ");
  return title.length > max ? title.slice(0, max - 1).trimEnd() + "…" : title;
}

/** What follows the first line, flattened to one line for the list. */
export function previewOf(body: string, max = 180): string {
  const lines = body.split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  if (first === -1) return "";
  const rest = lines
    .slice(first + 1)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return rest.length > max ? rest.slice(0, max - 1).trimEnd() + "…" : rest;
}

/** Words of a text, folded. Used by search and by similarity checks. */
export function words(text: string): string[] {
  return fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Split a pasted block into separate prompts.
 * `minBlankLines` = how many empty lines in a row mark the end of a prompt.
 */
export function splitPrompts(text: string, minBlankLines = 2): string[] {
  const n = Math.max(1, Math.floor(minBlankLines));
  const separator = new RegExp(`\\n(?:[ \\t]*\\n){${n},}`);
  return text
    .replace(/\r\n?/g, "\n")
    .split(separator)
    .map((part) => part.replace(/^\s*\n/, "").trimEnd())
    .filter((part) => part.trim() !== "");
}

const two = (n: number) => String(n).padStart(2, "0");

/** `2026-11-11 1524` – local time, sorts chronologically in Finder. */
export function stamp(date: Date): string {
  return (
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ` +
    `${two(date.getHours())}${two(date.getMinutes())}`
  );
}

/** Characters that are unsafe in file or folder names on macOS, Windows or Linux. */
const UNSAFE = /[\\/:*?"<>|\u0000-\u001f]/g;

/** A short, ASCII, file-system-safe version of the title, for file names. */
export function slugOf(body: string, max = 60): string {
  const title = titleOf(body, 400);
  if (title === "Untitled") return "";
  let slug = fold(title)
    .replace(UNSAFE, " ")
    .replace(/[^\x20-\x7e]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (slug.length > max) {
    slug = slug.slice(0, max);
    const cut = slug.lastIndexOf(" ");
    if (cut > max * 0.5) slug = slug.slice(0, cut);
  }
  return slug.replace(/[. ]+$/g, "");
}

/** A prompt file that only has its timestamp name, not yet named after its first line. */
export function isProvisionalName(fileName: string): boolean {
  return /^\d{4}-\d{2}-\d{2} \d{4}( \(\d+\))?\.txt$/.test(fileName);
}

/** Clean up a project name typed by the user so it can be a folder name. */
export function cleanProjectName(name: string): string {
  return name
    .normalize("NFC")
    .replace(UNSAFE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[._]+/, "")
    .replace(/[. ]+$/g, "")
    .slice(0, 80);
}

/** Return `name`, or `name (2)`, `name (3)`… – whichever is not in `taken`. */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((t) => fold(t.normalize("NFC"))));
  if (!used.has(fold(name))) return name;
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 2; ; i++) {
    const candidate = `${base} (${i})${ext}`;
    if (!used.has(fold(candidate))) return candidate;
  }
}

/** "Today 15:24", "Yesterday", "9 Nov", "9 Nov 2025". */
export function shortDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return `Today ${two(date.getHours())}:${two(date.getMinutes())}`;
  if (days === 1) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}
