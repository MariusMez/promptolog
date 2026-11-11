/**
 * Everything that depends on where the app runs.
 * In the Tauri app these call the native plugins; in a plain browser
 * (`npm run dev`) they fall back to web APIs and an in-memory demo library.
 */
import { isTauri } from "@tauri-apps/api/core";
import { Menu, Submenu } from "@tauri-apps/api/menu";
import { homeDir } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import { isRegistered, register, unregister } from "@tauri-apps/plugin-global-shortcut";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { SESSION_GAP_MINUTES } from "./activity";
import type { FsAdapter } from "./fs/types";
import { joinPath } from "./fs/types";
import { tauriFs } from "./fs/tauriFs";
import type { FetchLike } from "./ollama";

export const inTauri = isTauri();

/** Works from any application while Promptolog is running. Change it here if it clashes with another app. */
export const QUICK_CAPTURE_SHORTCUT = "Control+Alt+N";

const ROOT_KEY = "promptolog.root";
const MODEL_KEY = "promptolog.ollamaModel";
const SCRATCH_KEY = "promptolog.scratchpad";
const GAP_KEY = "promptolog.sessionGap";

const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the choice lasts for this session only */
  }
};
const recall = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

let demoFs: FsAdapter | null = null;
export async function getFs(): Promise<FsAdapter> {
  if (inTauri) return tauriFs;
  if (!demoFs) demoFs = await (await import("./fs/demo")).createDemoFs();
  return demoFs;
}

/** The folder that holds the library: the saved choice, or ~/Promptolog. */
export async function getRoot(): Promise<string> {
  if (!inTauri) return "/Promptolog";
  return recall(ROOT_KEY) ?? joinPath(await homeDir(), "Promptolog");
}
export const saveRoot = (path: string) => remember(ROOT_KEY, path);

export const getSavedModel = () => recall(MODEL_KEY);
export const saveModel = (model: string) => remember(MODEL_KEY, model);

/** How many minutes without a new prompt end a work session on the Activity page. */
export function getSessionGap(): number {
  const saved = Number(recall(GAP_KEY));
  return Number.isInteger(saved) && saved >= 1 ? saved : SESSION_GAP_MINUTES;
}
export const saveSessionGap = (minutes: number) => remember(GAP_KEY, String(minutes));

/** Text typed in the scratchpad and not saved yet: kept across restarts. */
export const getScratch = () => recall(SCRATCH_KEY) ?? "";
export const saveScratch = (text: string) => remember(SCRATCH_KEY, text);

export async function copyText(text: string): Promise<void> {
  if (inTauri) await writeText(text);
  else await navigator.clipboard.writeText(text);
}

/** Native folder picker. Returns null when cancelled (or in the browser preview). */
export async function chooseFolder(current: string): Promise<string | null> {
  if (!inTauri) return null;
  const picked = await open({ directory: true, multiple: false, defaultPath: current, title: "Choose the folder for your prompts" });
  return typeof picked === "string" ? picked : null;
}

/** Bring the window to the front (used by the quick-capture shortcut). */
export async function bringToFront(): Promise<void> {
  if (!inTauri) return;
  const win = getCurrentWindow();
  await win.unminimize();
  await win.show();
  await win.setFocus();
}

/** Register the global quick-capture shortcut. Returns a function that removes it. */
export async function onQuickCapture(handler: () => void): Promise<() => void> {
  if (!inTauri) return () => {};
  try {
    if (await isRegistered(QUICK_CAPTURE_SHORTCUT)) await unregister(QUICK_CAPTURE_SHORTCUT);
    await register(QUICK_CAPTURE_SHORTCUT, (event) => {
      if (event.state === "Pressed") handler();
    });
    return () => void unregister(QUICK_CAPTURE_SHORTCUT).catch(() => {});
  } catch (error) {
    console.warn(`Quick-capture shortcut ${QUICK_CAPTURE_SHORTCUT} is not available:`, error);
    return () => {};
  }
}

/** Run `handler` (e.g. save pending edits) before the window closes. */
export async function beforeWindowCloses(handler: () => Promise<void>): Promise<() => void> {
  if (!inTauri) return () => {};
  return getCurrentWindow().onCloseRequested(async () => {
    await handler().catch(() => {});
  });
}

/** HTTP for the local Ollama server: through Rust in the app (no CORS), plain fetch in the browser. */
export const httpFetch: FetchLike = (url, init) => (inTauri ? tauriFetch(url, init) : fetch(url, init));

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** "⌘" on macOS, "Ctrl" elsewhere – for shortcut hints. */
export const MOD = isMac ? "⌘" : "Ctrl+";

let settingsHandler: (() => void) | null = null;
let settingsItem: Promise<void> | null = null;

/** Put "Settings…" (⌘,) in the application menu, under "About", where every Mac application has it. */
async function addSettingsItem(): Promise<void> {
  const menu = await Menu.default();
  const [appMenu] = await menu.items(); // the first one is the menu named after the application
  if (!(appMenu instanceof Submenu)) return;
  // It starts with "About Promptolog" and a separator.
  await appMenu.insert(
    [{ id: "settings", text: "Settings…", accelerator: "CmdOrCtrl+,", action: () => settingsHandler?.() }, { item: "Separator" }],
    2,
  );
  await menu.setAsAppMenu();
}

/**
 * Run `handler` when "Settings…" is chosen in the application menu. Returns a function that stops it.
 * macOS only: elsewhere a menu would add a bar to the window, and the sidebar already has the entry.
 */
export function onSettingsMenu(handler: () => void): () => void {
  if (!inTauri || !isMac) return () => {};
  settingsHandler = handler;
  settingsItem ??= addSettingsItem().catch((error) => console.warn("No Settings item in the application menu:", error));
  return () => {
    if (settingsHandler === handler) settingsHandler = null;
  };
}
