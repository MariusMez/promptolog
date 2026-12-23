/** From the folder a tool was working in to a project of the library. */
import { fold } from "../text";
import type { Links } from "../types";
import type { SourceId, SourcePrompt } from "./types";

/** A path with "/" between its parts and none at its end, so that two spellings of a folder compare equal. */
export const cleanPath = (path: string) => path.trim().replace(/\\/g, "/").replace(/\/+$/, "");

/** True when `path` is `folder` or lies inside it. */
export function isWithin(path: string, folder: string): boolean {
  const inner = cleanPath(path);
  const outer = cleanPath(folder);
  return outer !== "" && (inner === outer || inner.startsWith(outer + "/"));
}

export const isExcluded = (cwd: string, excluded: string[]) => excluded.some((folder) => isWithin(cwd, folder));

/**
 * The folder of the repository a working directory belongs to. A worktree counts as the repository
 * it was taken from: `app/.claude/worktrees/fix-login` (Claude Code) and `app/.worktrees/fix-login` are `app`.
 */
export function repositoryOf(cwd: string): string {
  const path = cleanPath(cwd);
  const worktree = /^(.+?)\/(?:\.claude\/worktrees|\.worktrees)\/[^/]+/.exec(path);
  return worktree ? worktree[1] : path;
}

/** The name a folder gives to a project: the last part of its path. */
export const folderName = (cwd: string) => repositoryOf(cwd).split("/").pop() ?? "";

/** "Forge-Fleet_patching" and "forge fleet patching" name the same project. */
const nameKey = (name: string) => fold(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The project called `name`: to the letter, or else but for the case, the accents and the dashes. */
const called = (name: string | undefined, projects: string[]) =>
  name ? (projects.find((p) => p === name) ?? projects.find((p) => nameKey(p) === nameKey(name)) ?? null) : null;

/** The project named like the folder `cwd`: a first guess, for a folder that no project was chosen for. */
export const projectNamed = (cwd: string, projects: string[]) => called(folderName(cwd), projects);

/**
 * The existing project that the prompts typed in `cwd` belong to, or null when nothing says so.
 * In order: the project linked to this folder, the project named like the folder, then the one linked
 * to the closest folder above it (a sub-folder of a repository already filed).
 */
export function projectFor(cwd: string, projects: string[], links: Links): string | null {
  const folder = repositoryOf(cwd);
  const own = called(links[cleanPath(cwd)], projects) ?? called(links[folder], projects) ?? projectNamed(cwd, projects);
  if (own) return own;
  const above = Object.keys(links)
    .filter((known) => isWithin(folder, known))
    .sort((a, b) => b.length - a.length);
  for (const known of above) {
    const project = called(links[known], projects);
    if (project) return project;
  }
  return null;
}

/**
 * The links to make of the choices that the settings held before the projects had links (up to 0.2), by the
 * name of the project: those whose project is still there, for the folders that have no link yet.
 */
export const adopted = (remembered: Record<string, string>, projects: string[], links: Links): Links =>
  Object.fromEntries(
    Object.entries(remembered).flatMap(([cwd, name]) => {
      const project = cwd in links ? null : called(name, projects);
      return project ? [[cwd, project]] : [];
    }),
  );

/** A project of the AI tools: a folder they were used in. */
export interface ToolFolder {
  cwd: string;
  /** The tools used there. */
  sources: SourceId[];
  /** When something was last typed there, in milliseconds since epoch. */
  last: number;
  /** What names, in those tools, each prompt typed there. */
  sourceIds: string[];
}

/** The folders that prompts were typed in, whatever the tool, the one used last first. */
export function toolFolders(read: { source: SourceId; prompts: SourcePrompt[] }[]): ToolFolder[] {
  const folders = new Map<string, ToolFolder>();
  for (const { source, prompts } of read) {
    for (const prompt of prompts) {
      if (!prompt.cwd) continue;
      const cwd = repositoryOf(prompt.cwd);
      const folder = folders.get(cwd) ?? { cwd, sources: [], last: 0, sourceIds: [] };
      if (!folder.sources.includes(source)) folder.sources.push(source);
      folder.last = Math.max(folder.last, prompt.date);
      folder.sourceIds.push(prompt.sourceId);
      folders.set(cwd, folder);
    }
  }
  return [...folders.values()].sort((a, b) => b.last - a.last);
}

/** A path as the app shows it, with "~" for the home folder. */
export const shortPath = (path: string) => path.replace(/^(\/(Users|home)\/[^/]+|[A-Za-z]:[\\/]Users[\\/][^\\/]+)/, "~");
