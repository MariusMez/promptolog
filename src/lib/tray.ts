/** What the menu of the menu bar icon lists: the prompts most likely to be copied next. */
import { titleOf } from "./text";
import type { Prompt } from "./types";

export const TRAY_REUSABLE = 5;
export const TRAY_TO_USE = 10;
export const TRAY_USED = 5;

export interface TrayPrompt {
  uid: string;
  title: string;
}

/**
 * The newest reusable prompts, the newest prompts still to use, and those used last.
 * A reusable prompt is listed as such whatever its used date. Empty prompts are left out.
 */
export function trayPrompts(prompts: Prompt[]): { reusable: TrayPrompt[]; toUse: TrayPrompt[]; used: TrayPrompt[] } {
  const filled = prompts.filter((p) => p.body.trim() !== "");
  const others = filled.filter((p) => !p.pinned);
  const entry = (p: Prompt): TrayPrompt => ({ uid: p.uid, title: titleOf(p.body, 70) });
  const newestFirst = (a: Prompt, b: Prompt) => b.created.localeCompare(a.created);
  return {
    reusable: filled
      .filter((p) => p.pinned)
      .sort(newestFirst)
      .slice(0, TRAY_REUSABLE)
      .map(entry),
    toUse: others
      .filter((p) => !p.usedAt)
      .sort(newestFirst)
      .slice(0, TRAY_TO_USE)
      .map(entry),
    used: others
      .filter((p) => p.usedAt)
      .sort((a, b) => (b.usedAt ?? "").localeCompare(a.usedAt ?? ""))
      .slice(0, TRAY_USED)
      .map(entry),
  };
}
