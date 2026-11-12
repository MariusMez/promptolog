import { useEffect, useMemo, useRef } from "react";
import { setTray, type TrayItem } from "./lib/platform";
import { trayPrompts } from "./lib/tray";
import type { Prompt } from "./lib/types";

interface Actions {
  onNewPrompt: () => void;
  onCopy: (uid: string) => void;
  onOpen: () => void;
  onSettings: () => void;
  onQuit: () => void;
}

/**
 * The menu bar icon: its menu copies a recent prompt, or starts a new one, from any application.
 * The menu is rebuilt when the prompts it lists change.
 */
export function useTray(prompts: Prompt[], ready: boolean, actions: Actions) {
  const latest = useRef(actions);
  latest.current = actions;

  const listed = useMemo(() => trayPrompts(prompts), [prompts]);
  // `prompts` changes at every keystroke; what the menu lists changes far less often.
  const signature = JSON.stringify(listed);

  useEffect(() => {
    if (!ready) return;
    const copy = (uid: string) => () => latest.current.onCopy(uid);
    const items: TrayItem[] = [{ text: "New prompt…", action: () => latest.current.onNewPrompt() }, "separator"];
    if (listed.reusable.length > 0) {
      items.push({ text: "Copy a reusable prompt" }, ...listed.reusable.map((p) => ({ text: p.title, action: copy(p.uid) })), "separator");
    }
    if (listed.toUse.length > 0) {
      items.push({ text: "Copy a prompt to use" }, ...listed.toUse.map((p) => ({ text: p.title, action: copy(p.uid) })), "separator");
    }
    if (listed.used.length > 0) {
      items.push({ text: "Copy one used recently" }, ...listed.used.map((p) => ({ text: p.title, action: copy(p.uid) })), "separator");
    }
    items.push(
      { text: "Open Promptolog", action: () => latest.current.onOpen() },
      { text: "Settings…", action: () => latest.current.onSettings() },
      "separator",
      { text: "Quit Promptolog", action: () => latest.current.onQuit() },
    );
    setTray(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signature]);
}
