/** One prompt = one plain text file inside a project folder. */
export interface Prompt {
  /** Stable for the session, survives renames and moves. Used as React key. */
  uid: string;
  /** `${project}/${fileName}` – the prompt's address on disk. */
  id: string;
  project: string;
  fileName: string;
  body: string;
  /** ISO date of the moment the prompt was first written (for an imported prompt, of the import). */
  created: string;
  /** True for a prompt brought in by the import: nobody knows when it was written. */
  imported: boolean;
  /** ISO date of the last save. */
  updated: string;
  /** Set when the prompt was copied (or marked) as used; null while it waits. */
  usedAt: string | null;
}

export interface Library {
  /** Folder names, Inbox first, then alphabetical. */
  projects: string[];
  prompts: Prompt[];
}

/** Folder that receives prompts not assigned to a project yet. */
export const INBOX = "Inbox";

/** Which prompts the list shows. */
export type View = { kind: "all" } | { kind: "project"; name: string };
