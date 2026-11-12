/** Which prompts of a source an import takes, where they go, and what it leaves out. */
import type { CapturedPrompt } from "../library";
import { cleanProjectName, fold } from "../text";
import { INBOX } from "../types";
import { folderName, isExcluded, projectFor, repositoryOf } from "./folders";
import { textKey } from "./lines";
import { noiseOf } from "./noise";
import type { SourceId, SourcePrompt } from "./types";

export interface FolderPlan {
  /** The working directory (for a worktree, its repository), or "" when the tool did not record one. */
  cwd: string;
  /** The project suggested for its prompts. */
  project: string;
  /** True when no project has that name yet. */
  isNew: boolean;
  /** True when the folder is one of the excluded folders. */
  excluded: boolean;
  /** Oldest first. */
  prompts: SourcePrompt[];
}

export interface LeftOut {
  /** Imported before, or deleted after an earlier import. */
  known: number;
  /** Slash commands and shell lines. */
  commands: number;
  /** Shorter than the minimum length. */
  short: number;
  /** Text the tool added by itself. */
  injected: number;
  /** The same text as a prompt of the library. */
  repeats: number;
  /** They look like they hold a key or a password. */
  secrets: SourcePrompt[];
}

export interface ImportPlan {
  /** The folder with the most prompts first; the prompts without a folder last. */
  folders: FolderPlan[];
  leftOut: LeftOut;
  /** The date of the newest prompt read, kept or not: the next automatic import starts after it. */
  newest: number;
}

export interface PlanContext {
  /** `sourceId`s already in the library, or deleted from it (see `knownSources`). */
  known: Set<string>;
  /** `textKey` of every prompt of the library. */
  texts: Set<string>;
  projects: string[];
  minLength: number;
  excluded: string[];
  /** The project chosen for each working directory so far. */
  folders: Record<string, string>;
}

/** Sort what a reader found into folders, each with the project its prompts would go to. Nothing is written. */
export function planImport(prompts: SourcePrompt[], context: PlanContext): ImportPlan {
  const leftOut: LeftOut = { known: 0, commands: 0, short: 0, injected: 0, repeats: 0, secrets: [] };
  const byFolder = new Map<string, SourcePrompt[]>();
  let newest = 0;
  for (const prompt of [...prompts].sort((a, b) => a.date - b.date)) {
    newest = Math.max(newest, prompt.date);
    if (context.known.has(prompt.sourceId)) {
      leftOut.known++;
      continue;
    }
    const noise = noiseOf(prompt.text, context.minLength);
    if (noise === "command") leftOut.commands++;
    else if (noise === "short") leftOut.short++;
    else if (noise === "injected") leftOut.injected++;
    else if (noise === "secret") leftOut.secrets.push(prompt);
    else if (context.texts.has(textKey(prompt.text))) leftOut.repeats++;
    else {
      const cwd = prompt.cwd ? repositoryOf(prompt.cwd) : "";
      byFolder.set(cwd, [...(byFolder.get(cwd) ?? []), prompt]);
    }
  }

  const exists = (name: string) => context.projects.some((project) => fold(project) === fold(name));
  const folders = [...byFolder].map(([cwd, list]): FolderPlan => {
    const project =
      cwd === "" ? INBOX : (projectFor(cwd, context.projects, context.folders) ?? (cleanProjectName(context.folders[cwd] ?? folderName(cwd)) || INBOX));
    return { cwd, project, isNew: !exists(project), excluded: cwd !== "" && isExcluded(cwd, context.excluded), prompts: list };
  });
  folders.sort((a, b) => Number(a.cwd === "") - Number(b.cwd === "") || b.prompts.length - a.prompts.length || a.cwd.localeCompare(b.cwd));
  return { folders, leftOut, newest };
}

/**
 * The prompts of the chosen folders, each for its project, oldest first.
 * A text sent several times is kept once, at the date it was first sent.
 */
export function chosenPrompts(source: SourceId, folders: Pick<FolderPlan, "project" | "prompts">[]): CapturedPrompt[] {
  const seen = new Set<string>();
  return folders
    .flatMap((folder) => folder.prompts.map((prompt) => ({ prompt, project: folder.project })))
    .sort((a, b) => a.prompt.date - b.prompt.date)
    .filter(({ prompt }) => {
      const key = textKey(prompt.text);
      return !seen.has(key) && !!seen.add(key);
    })
    .map(({ prompt, project }) => ({ project, body: prompt.text, created: new Date(prompt.date), source, sourceId: prompt.sourceId }));
}

/** What an import without a review takes: the folders not excluded, into their project when it exists, else the Inbox. */
export const automaticChoice = (plan: ImportPlan) =>
  plan.folders.filter((folder) => !folder.excluded).map((folder) => ({ ...folder, project: folder.isNew ? INBOX : folder.project }));
