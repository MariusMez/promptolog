import type { Tag } from "./tags";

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
  /** The ids of its tags (see lib/tags.ts); empty for most prompts. One that names no tag of the library is not shown. */
  tags: string[];
  /** The tool the prompt was typed in, for one brought in from there (see lib/sources); absent when written here. */
  source?: string;
  /** What names the prompt in that tool's history: a second import skips the ones already here. */
  sourceId?: string;
}

export interface Library {
  /** Folder names, Inbox first, then alphabetical. */
  projects: string[];
  prompts: Prompt[];
  /** The tags a prompt of any project can have, in the order Settings gives them: they are listed in it everywhere. */
  tags: Tag[];
  links: Links;
}

/**
 * The project that takes the prompts of each project of the AI tools, keyed by what names it there: its folder.
 * Several can go to the same one, whatever they are called. The name of a project here is a label, and no more.
 */
export type Links = Record<string, string>;

/** Folder that receives prompts not assigned to a project yet. */
export const INBOX = "Inbox";

/** The project an import files the reusable prompts it makes under: a wording found in several projects has no other. */
export const REUSABLE = "Reusable";

/** Which prompts the list shows: all of them or those of one project, and with `tag`, those that have this tag (its id). */
export type View = { kind: "all"; tag?: string } | { kind: "project"; name: string; tag?: string };

/** Which prompts the list keeps, by where they were typed: everywhere, in Promptolog, or in one tool (its `source`). */
export type Origin = "all" | "here" | (string & {});
