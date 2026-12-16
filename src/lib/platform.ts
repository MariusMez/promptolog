/**
 * Everything that depends on where the app runs.
 * In the Tauri app these call the native plugins; in a plain browser
 * (`npm run dev`) they fall back to web APIs and an in-memory demo library.
 */
import { defaultWindowIcon, getVersion, setTheme as setAppTheme } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { Image } from "@tauri-apps/api/image";
import { Menu, Submenu } from "@tauri-apps/api/menu";
import { homeDir } from "@tauri-apps/api/path";
import { TrayIcon } from "@tauri-apps/api/tray";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import { isRegistered, register, unregister } from "@tauri-apps/plugin-global-shortcut";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { SESSION_GAP_MINUTES } from "./activity";
import type { FsAdapter } from "./fs/types";
import { joinPath } from "./fs/types";
import { tauriFs } from "./fs/tauriFs";
import { OLLAMA_TASKS, type FetchLike, type Thinking } from "./ollama";
import { parseSettings, type SourcesSettings } from "./sources/settings";

export const inTauri = isTauri();

/** Works from any application while Promptolog is running. Change it here if it clashes with another app. */
export const QUICK_CAPTURE_SHORTCUT = "Control+Alt+N";

const ROOT_KEY = "promptolog.root";
const MODEL_KEY = "promptolog.ollamaModel";
const SCRATCH_KEY = "promptolog.scratchpad";
const GAP_KEY = "promptolog.sessionGap";
const THINKING_KEY = "promptolog.ollamaThinking";
const SOURCES_KEY = "promptolog.sources";
const LIST_WIDTH_KEY = "promptolog.listWidth";
const THEME_KEY = "promptolog.theme";
const UNFOLDED_KEY = "promptolog.unfolded";
const AUTO_UPDATE_KEY = "promptolog.updates.auto";
const UPDATE_CHECK_KEY = "promptolog.updates.checkedAt";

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

/** The home folder, where the other AI tools keep their history (see lib/sources). */
export async function getHome(): Promise<string> {
  return inTauri ? homeDir() : (await import("./fs/demo")).DEMO_HOME;
}

/** Which tools prompts are imported from, and what the imports remember (see lib/sources/settings.ts). */
export const getSources = () => parseSettings(recall(SOURCES_KEY));
export const saveSources = (settings: SourcesSettings) => remember(SOURCES_KEY, JSON.stringify(settings));

export const getSavedModel = () => recall(MODEL_KEY);
export const saveModel = (model: string) => remember(MODEL_KEY, model);

/** What the Ollama model may think about before answering, saved as the names of those tasks. Nothing at first. */
export function getThinking(): Thinking {
  const saved = (recall(THINKING_KEY) ?? "").split(",");
  return Object.fromEntries(OLLAMA_TASKS.map((task) => [task, saved.includes(task)])) as Thinking;
}
export const saveThinking = (thinking: Thinking) => remember(THINKING_KEY, OLLAMA_TASKS.filter((task) => thinking[task]).join(","));

/** How many minutes without a new prompt end a work session on the Activity page. */
export function getSessionGap(): number {
  const saved = Number(recall(GAP_KEY));
  return Number.isInteger(saved) && saved >= 1 ? saved : SESSION_GAP_MINUTES;
}
export const saveSessionGap = (minutes: number) => remember(GAP_KEY, String(minutes));

/** Text typed in the scratchpad and not saved yet: kept across restarts. */
export const getScratch = () => recall(SCRATCH_KEY) ?? "";
export const saveScratch = (text: string) => remember(SCRATCH_KEY, text);

/** The width the separator gave to the list of prompts, in pixels; null while it was never moved. */
export function getListWidth(): number | null {
  const saved = Number(recall(LIST_WIDTH_KEY));
  return Number.isFinite(saved) && saved > 0 ? saved : null;
}
export const saveListWidth = (width: number) => remember(LIST_WIDTH_KEY, String(width));

/** The entries of the sidebar whose tags are listed under them: project names, and "" for "All prompts". */
export function getUnfolded(): string[] {
  try {
    const saved: unknown = JSON.parse(recall(UNFOLDED_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
}
export const saveUnfolded = (names: string[]) => remember(UNFOLDED_KEY, JSON.stringify(names));

/** The look of the app: light or dark as the system is, or always the same one. */
export type Theme = "system" | "light" | "dark" | "cyberpunk";

/** What the system draws is light or dark, and nothing else: which of the two goes with each theme, null for its own. */
const NATIVE_THEME: Record<Theme, "light" | "dark" | null> = { system: null, light: "light", dark: "dark", cyberpunk: "dark" };

export function getTheme(): Theme {
  const saved = recall(THEME_KEY);
  return Object.keys(NATIVE_THEME).find((theme): theme is Theme => theme === saved) ?? "system";
}
export const saveTheme = (theme: Theme) => remember(THEME_KEY, theme);

/**
 * Give the app this theme: `data-theme` on the root for the page (see the top of styles.css),
 * and the theme of the application for what the system draws: the title bar, the menus, the folder picker.
 * The page is changed at once; the system follows a moment later, and is not waited for.
 */
export function applyTheme(theme: Theme): void {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  if (!inTauri) return;
  void setAppTheme(NATIVE_THEME[theme]).catch((error) => console.warn("The title bar keeps the theme of the system:", error));
}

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
  if (!inTauri) {
    // In the browser preview the shortcut only works while the page has the focus.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.altKey && e.code === "KeyN")) return;
      e.preventDefault();
      handler();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }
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

/**
 * Closing the window only hides it: the app stays in the menu bar, whose icon opens the window again.
 * `beforeHiding` (saving pending edits) runs first. Without the icon the window closes, which quits the app.
 */
export async function hideWhenClosed(beforeHiding: () => Promise<void>): Promise<() => void> {
  if (!inTauri) return () => {};
  const win = getCurrentWindow();
  return win.onCloseRequested(async (event) => {
    await beforeHiding().catch(() => {});
    const icon = await TrayIcon.getById(TRAY_ID).catch(() => null);
    if (!icon) return; // nothing to come back from
    event.preventDefault();
    // A window that can be neither hidden nor closed would be a trap: close it if hiding fails.
    await win.hide().catch(() => win.destroy());
  });
}

/** HTTP for the local Ollama server: through Rust in the app (no CORS), plain fetch in the browser. */
export const httpFetch: FetchLike = (url, init) => (inTauri ? tauriFetch(url, init) : fetch(url, init));

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** "⌘" on macOS, "Ctrl" elsewhere – for shortcut hints. */
export const MOD = isMac ? "⌘" : "Ctrl+";

/** What the items this app adds to the application menu do. */
export interface AppMenuHandlers {
  onSettings: () => void;
  onCheckForUpdates: () => void;
}

let menuHandlers: AppMenuHandlers | null = null;
let menuItems: Promise<void> | null = null;

/**
 * Put "Check for Updates…" and "Settings…" (⌘,) in the application menu, under "About Promptolog", where
 * every Mac application has them. "About Promptolog" is in the default menu, and says the version.
 */
async function addMenuItems(): Promise<void> {
  const menu = await Menu.default();
  const [appMenu] = await menu.items(); // the first one is the menu named after the application
  if (!(appMenu instanceof Submenu)) return;
  // It starts with "About Promptolog" and a separator.
  await appMenu.insert({ id: "check-for-updates", text: "Check for Updates…", action: () => menuHandlers?.onCheckForUpdates() }, 1);
  await appMenu.insert(
    [{ id: "settings", text: "Settings…", accelerator: "CmdOrCtrl+,", action: () => menuHandlers?.onSettings() }, { item: "Separator" }],
    3,
  );
  await menu.setAsAppMenu();
}

/**
 * Run these handlers when "Settings…" or "Check for Updates…" is chosen in the application menu. Returns
 * a function that stops it. macOS only: elsewhere a menu would add a bar to the window, and Settings,
 * which the sidebar opens, has both.
 */
export function onAppMenu(handlers: AppMenuHandlers): () => void {
  if (!inTauri || !isMac) return () => {};
  menuHandlers = handlers;
  menuItems ??= addMenuItems().catch((error) => console.warn("No items of the app in the application menu:", error));
  return () => {
    if (menuHandlers === handlers) menuHandlers = null;
  };
}

/* ---------- version and updates ---------- */

/** The version of the app, as `tauri.conf.json` gives it. The browser preview has none. */
export const getAppVersion = async (): Promise<string | null> => (inTauri ? getVersion() : null);

/** Whether the app looks for a new version by itself, once a day. It does unless told not to. */
export const getAutoUpdate = () => recall(AUTO_UPDATE_KEY) !== "off";
export const saveAutoUpdate = (on: boolean) => remember(AUTO_UPDATE_KEY, on ? "on" : "off");

/** When the app last looked for a new version, in milliseconds, or null when it never did. */
export function getUpdateCheck(): number | null {
  const at = Number(recall(UPDATE_CHECK_KEY) ?? NaN);
  return Number.isFinite(at) ? at : null;
}
export const saveUpdateCheck = (at: number) => remember(UPDATE_CHECK_KEY, String(at));

/** A version newer than the one in use, which the app can fetch and put in its own place. */
export interface AvailableUpdate {
  version: string;
  /** The notes of the release, as it wrote them. */
  notes: string;
  /** Fetch the file. `onProgress` gets the bytes received so far, and the size of the file when the server gives it. */
  download: (onProgress: (received: number, total: number | null) => void) => Promise<void>;
  /** Replace the app with what was fetched. On Windows the app ends here, and the installer starts it again. */
  install: () => Promise<void>;
  /** Let go of it without installing it. */
  drop: () => void;
}

/** In the browser preview, `?update=1.2.3` in the address stands for a release: the file "arrives", and cannot be installed. */
function demoUpdate(): AvailableUpdate | null {
  const version = new URLSearchParams(location.search).get("update");
  if (!version) return null;
  return {
    version,
    notes: "## What's Changed\n* ✨ An invented change, to see this notice by @someone in https://example.com/pull/1\n* 🐛 And an invented fix",
    download: async (onProgress) => {
      const total = 4_000_000;
      for (let received = 0; received <= total; received += total / 20) {
        onProgress(received, total);
        await new Promise((done) => setTimeout(done, 120));
      }
    },
    install: async () => {
      throw new Error("The browser preview cannot be replaced.");
    },
    drop: () => {},
  };
}

/**
 * Ask the releases of the app on GitHub for a version newer than this one (the address and the key that
 * signs the files are in `tauri.conf.json`). Resolves to null when this one is the latest, and rejects
 * when the answer could not be had.
 */
export async function findUpdate(): Promise<AvailableUpdate | null> {
  if (!inTauri) return demoUpdate();
  const update = await check({ timeout: 20_000 });
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body ?? "",
    download: async (onProgress) => {
      let received = 0;
      let total: number | null = null;
      await update.download((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? null;
        else if (event.event === "Progress") received += event.data.chunkLength;
        onProgress(received, total);
      });
    },
    install: () => update.install(),
    drop: () => void update.close().catch(() => {}),
  };
}

/** Start the app again, as the version just installed. Save what is pending before calling this. */
export async function restartApp(): Promise<void> {
  if (inTauri) await relaunch();
}

/** Quit: the app ends when its window is destroyed (closing it only hides it). Save what is pending before calling this. */
export async function closeApp(): Promise<void> {
  if (inTauri) await getCurrentWindow().destroy();
}

/* ---------- menu bar icon (the system tray on Windows and Linux) ---------- */

/** A line of the menu under the icon. Without `action` it is a heading that cannot be chosen. */
export type TrayItem = { text: string; action?: () => void } | "separator";

const TRAY_ID = "promptolog";
let trayMenu: Menu | null = null;

/** The ">_" of the app icon, black on nothing: macOS colours such a "template" image to suit the menu bar. */
async function trayGlyph(): Promise<Image> {
  const size = 44; // 22 points on a Retina screen
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("No canvas to draw the icon on.");
  pen.lineWidth = 5;
  pen.lineCap = pen.lineJoin = "round";
  pen.beginPath();
  pen.moveTo(8, 11); // >
  pen.lineTo(20, 22);
  pen.lineTo(8, 33);
  pen.moveTo(24, 33); // _
  pen.lineTo(36, 33);
  pen.stroke();
  return Image.new(new Uint8Array(pen.getImageData(0, 0, size, size).data.buffer), size, size);
}

async function showTray(items: TrayItem[]): Promise<void> {
  const menu = await Menu.new({
    items: items.map((item) =>
      item === "separator"
        ? { item: "Separator" as const }
        : // "&" marks a keyboard mnemonic in a menu; doubled, it is shown as itself.
          { text: item.text.replace(/&/g, "&&"), enabled: !!item.action, action: item.action },
    ),
  });
  // Found again by its id after the page reloads, so that there is never a second icon.
  const tray = await TrayIcon.getById(TRAY_ID);
  if (tray) {
    await tray.setMenu(menu);
  } else {
    // The glyph suits the menu bar of macOS; elsewhere, and if it cannot be drawn, the icon of the app.
    const glyph = isMac ? await trayGlyph().catch(() => null) : null;
    await TrayIcon.new({
      id: TRAY_ID,
      icon: glyph ?? (await defaultWindowIcon()) ?? undefined,
      iconAsTemplate: glyph !== null,
      tooltip: "Promptolog",
      menu,
      showMenuOnLeftClick: true,
    });
  }
  await trayMenu?.close();
  trayMenu = menu;
}

let trayWanted: TrayItem[] | null = null;
let trayBusy = false;

/**
 * Show the icon with this menu, or give the icon already shown a new menu. Does nothing in the browser preview.
 * Calls made while one is being applied are not queued: only the last menu asked for is applied next.
 * No timer here: a browser slows the timers of a window in the background, and that is when the icon is used.
 */
export function setTray(items: TrayItem[]): void {
  if (!inTauri) return;
  trayWanted = items;
  if (trayBusy) return; // one at a time: two at once would both find no icon and create one each
  trayBusy = true;
  void (async () => {
    while (trayWanted) {
      const next = trayWanted;
      trayWanted = null;
      await showTray(next).catch((error) => console.warn("No menu bar icon:", error));
    }
    trayBusy = false;
  })();
}
