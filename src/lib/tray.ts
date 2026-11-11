/** What the menu of the menu bar icon lists: the prompts most likely to be copied next. */
import { titleOf } from "./text";
import type { Prompt } from "./types";

export const TRAY_TO_USE = 10;
export const TRAY_USED = 5;

export interface TrayPrompt {
  uid: string;
  title: string;
}

/** The newest prompts still to use, and those used last. Empty prompts are left out. */
export function trayPrompts(prompts: Prompt[]): { toUse: TrayPrompt[]; used: TrayPrompt[] } {
  const filled = prompts.filter((p) => p.body.trim() !== "");
  const entry = (p: Prompt): TrayPrompt => ({ uid: p.uid, title: titleOf(p.body, 70) });
  return {
    toUse: filled
      .filter((p) => !p.usedAt)
      .sort((a, b) => b.created.localeCompare(a.created))
      .slice(0, TRAY_TO_USE)
      .map(entry),
    used: filled
      .filter((p) => p.usedAt)
      .sort((a, b) => (b.usedAt ?? "").localeCompare(a.usedAt ?? ""))
      .slice(0, TRAY_USED)
      .map(entry),
  };
}
