/**
 * Prompts typed in other AI tools, read from the files those tools keep on this machine.
 * Only what the user typed is kept: never an answer, never the output of a tool. Nothing is written there.
 *
 * These files are not documented contracts and can change with any release. Each reader says which
 * layout it was checked against, passes over what it does not understand, and throws `FormatError`
 * when it understands nothing at all, so that the app can say so while the other sources keep working.
 */
import type { FsAdapter } from "../fs/types";

export const SOURCE_IDS = ["claude-code", "claude-desktop", "codex", "gemini-cli"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export interface SourcePrompt {
  text: string;
  /** When it was typed, in milliseconds since epoch. */
  date: number;
  /** The folder the tool was working in, when the tool recorded it. */
  cwd?: string;
  /** Names the prompt in its source, the same at every reading: what lets a second import skip it. */
  sourceId: string;
}

export interface ReadOptions {
  /** Files that have not changed since this moment (milliseconds since epoch) are not read again. */
  modifiedSince?: number;
  /** Prompts typed at this moment or before are not wanted. */
  since?: number;
}

export interface ReadResult {
  prompts: SourcePrompt[];
  /** How many lines or files were not understood, and passed over. */
  unreadable: number;
  /** What the user should know about what was not read, in sentences: compressed files, for example. */
  notes?: string[];
}

export interface SourceReader {
  id: SourceId;
  /** The name of the tool, as the app shows it. */
  label: string;
  /** What is read, as Settings shows it. */
  reads: string;
  /** True when the tool has left a history on this machine. */
  found(fs: FsAdapter, home: string): Promise<boolean>;
  read(fs: FsAdapter, home: string, options?: ReadOptions): Promise<ReadResult>;
}

/** The files are there, and nothing in them looks like what the reader was written for. */
export class FormatError extends Error {}
