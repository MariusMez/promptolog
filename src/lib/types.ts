/** One prompt = one plain text file inside a project folder. */
export interface Prompt {
  /** Stable for the session, survives renames and moves. Used as React key. */
  uid: string;
  /** `${project}/${fileName}` – the prompt's address on disk. */
  id: string;
  project: string;
  fileName: string;
  body: string;
  /** ISO date of the moment the prompt was first written (for a pasted import, of the import). */
  created: string;
  /** True for a prompt brought in by pasting text: nobody knows when it was written. */
  imported: boolean;
  /** ISO date of the last save. */
  updated: string;
  /** Set when the prompt was copied (or marked) as used; null while it waits. */
  usedAt: string | null;
  /** True for a reusable prompt: one that is copied again and again, and that copying does not mark as used. */
  pinned: boolean;
  /** The tool the prompt was typed in, for one brought in from there (see lib/sources); absent when written here. */
  source?: string;
  /** What names the prompt in that tool's history: a second import skips the ones already here. */
  sourceId?: string;
}

export interface Library {
  /** Folder names, Inbox first, then alphabetical. */
  projects: string[];
  prompts: Prompt[];
}

/** Folder that receives prompts not assigned to a project yet. */
export const INBOX = "Inbox";

/** The project an import files the reusable prompts it makes under: a wording found in several projects has no other. */
export const REUSABLE = "Reusable";

/** Which prompts the list shows. */
export type View = { kind: "all" } | { kind: "project"; name: string };

/** Which prompts the list keeps, by where they were typed: everywhere, in Promptolog, or in one tool (its `source`). */
export type Origin = "all" | "here" | (string & {});
