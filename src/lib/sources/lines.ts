/** Reading the tools' files: line by line, and never trusting what a line holds. */
import type { FsAdapter } from "../fs/types";

/** Up to this size a file is read in one go, which is much faster. Above it, one line at a time. */
export const WHOLE_FILE_LIMIT = 32 * 1024 * 1024;

/**
 * The lines of a text file, without ever holding more of a big file than one line:
 * session files of several hundred megabytes exist.
 */
export async function* linesOf(fs: FsAdapter, path: string, size?: number): AsyncGenerator<string> {
  if ((size ?? (await fs.stat(path)).size) > WHOLE_FILE_LIMIT) {
    yield* fs.readLines(path);
    return;
  }
  const text = await fs.readTextFile(path);
  for (let start = 0; start < text.length; ) {
    const end = text.indexOf("\n", start);
    yield text.slice(start, end === -1 ? text.length : end);
    start = end === -1 ? text.length : end + 1;
  }
}

export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** A line of a JSON Lines file as an object, or null when it is not one. */
export function parseLine(line: string): Json | null {
  try {
    const value: unknown = JSON.parse(line);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** `exists` that answers false where the app is not allowed to look, instead of failing. */
export const there = (fs: FsAdapter, path: string) => fs.exists(path).catch(() => false);

/** Two prompts with the same words are the same prompt, however their spaces and line ends differ. */
export const textKey = (text: string) => text.replace(/\s+/g, " ").trim();

/** A short fingerprint of a text (FNV-1a on 32 bits, in base 36): enough to tell the prompts of one session apart. */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** A prompt as it is kept: line ends of every kind as "\n", and no blank lines around it. */
export const tidy = (text: string) => text.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd();
