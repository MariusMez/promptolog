/** From the folder a tool was working in to a project of the library. */
import { fold } from "../text";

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

/**
 * The existing project that the prompts typed in `cwd` belong to, or null when nothing says so.
 * In order: the project chosen for this folder before, the project named like the folder,
 * then the one chosen for the closest folder above it (a sub-folder of a repository already filed).
 */
export function projectFor(cwd: string, projects: string[], remembered: Record<string, string>): string | null {
  const existing = (name: string | undefined) => (name ? (projects.find((p) => nameKey(p) === nameKey(name)) ?? null) : null);
  const folder = repositoryOf(cwd);
  const own = existing(remembered[cleanPath(cwd)]) ?? existing(remembered[folder]) ?? existing(folderName(cwd));
  if (own) return own;
  const above = Object.keys(remembered)
    .filter((known) => isWithin(folder, known))
    .sort((a, b) => b.length - a.length);
  for (const known of above) {
    const project = existing(remembered[known]);
    if (project) return project;
  }
  return null;
}

/**
 * The choices of `remembered` once the `merged` projects have gone into `into`: a folder whose prompts went
 * to one of them goes to `into`. `projects` is the list from before the merge: a choice names its project
 * as loosely as `projectFor` reads it.
 */
export function refiled(remembered: Record<string, string>, projects: string[], merged: string[], into: string): Record<string, string> {
  const gone = new Set(merged);
  const filedIn = (name: string) => projects.find((project) => nameKey(project) === nameKey(name));
  return Object.fromEntries(Object.entries(remembered).map(([cwd, name]) => [cwd, gone.has(filedIn(name) ?? "") ? into : name]));
}

/** A path as the app shows it, with "~" for the home folder. */
export const shortPath = (path: string) => path.replace(/^(\/(Users|home)\/[^/]+|[A-Za-z]:[\\/]Users[\\/][^\\/]+)/, "~");
