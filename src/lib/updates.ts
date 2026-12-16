/**
 * What the app knows about its own updates. Nothing here reaches the network: `findUpdate` of
 * `platform.ts` asks the releases of GitHub, through the updater plugin of Tauri, and `useUpdates`
 * holds the state below.
 */

/** Where every version can be downloaded by hand, when the app cannot replace itself. */
export const RELEASES_URL = "https://github.com/MariusMez/promptolog/releases";

/** The app looks for a new version by itself once a day at most. */
export const CHECK_EVERY = 24 * 60 * 60 * 1000;

/** A version that can be installed, as the release announces it. */
interface Found {
  version: string;
  /** What changed, in plain text. Empty when the release does not say. */
  notes: string;
}

export type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  /** The version in use is the latest one. */
  | { status: "current" }
  | ({ status: "available" } & Found)
  /** `total` is null when the server does not give the size of the file. */
  | ({ status: "downloading"; received: number; total: number | null } & Found)
  | ({ status: "installing" } & Found)
  /** The check failed (`version` absent), or the installation of `version` did. */
  | { status: "failed"; reason: string; version?: string; notes?: string };

/** The version that waits to be installed, if there is one: found, being fetched, or failed on the way. */
export const pendingVersion = (state: UpdateState): string | null =>
  state.status === "available" || state.status === "downloading" || state.status === "installing" || state.status === "failed"
    ? (state.version ?? null)
    : null;

/** Whether the app may look for a new version by itself now: `last` is when it last did, in milliseconds. */
export const dueForCheck = (last: number | null, now: number): boolean =>
  last === null || !Number.isFinite(last) || now - last >= CHECK_EVERY || last > now;

/** How much of the file has arrived, from 0 to 100, or null when its size is not known. */
export function percentOf(received: number, total: number | null): number | null {
  if (!total || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((received / total) * 100)));
}

/**
 * The notes of a GitHub release as plain lines: its generated notes are Markdown, with who merged what
 * and links nobody can click in the app.
 */
export function plainNotes(body: string | undefined | null): string {
  const lines: string[] = [];
  let skipping = false;
  for (const raw of (body ?? "").replace(/\r/g, "").split("\n")) {
    const heading = /^#{1,6}\s+(.*)$/.exec(raw.trim());
    if (heading) {
      // Who contributed for the first time is not what changed.
      skipping = /new contributors/i.test(heading[1]);
      if (!skipping && !/^what'?s changed$/i.test(heading[1].trim())) lines.push("", heading[1].trim(), "");
      continue;
    }
    if (skipping || /^\*\*full changelog\*\*/i.test(raw.trim())) continue;
    lines.push(
      raw
        .replace(/\s+by @[\w-]+ in https?:\/\/\S+$/, "")
        .replace(/\[([^\]]+)\]\((?:https?:\/\/)[^)]+\)/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/^(\s*)\*\s+/, "$1- ")
        .trimEnd(),
    );
  }
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
