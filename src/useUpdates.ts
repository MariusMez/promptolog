import { useCallback, useEffect, useRef, useState } from "react";
import {
  findUpdate,
  getAppVersion,
  getAutoUpdate,
  getUpdateCheck,
  restartApp,
  saveAutoUpdate,
  saveUpdateCheck,
  type AvailableUpdate,
} from "./lib/platform";
import { dueForCheck, type UpdateState } from "./lib/updates";

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** How long after the start the app first looks for a new version: the library is read first. */
const FIRST_CHECK_AFTER = 5000;

/**
 * The version of the app, and its updates: looking for one, by hand or once a day, then fetching and
 * installing it when the user asks. `beforeRestart` saves what is pending: the app ends when it is replaced.
 */
export function useUpdates(beforeRestart: () => Promise<unknown>) {
  const [version, setVersion] = useState<string | null>(null);
  const [state, setState] = useState<UpdateState>({ status: "idle" });
  const [auto, setAutoState] = useState(getAutoUpdate);
  /** The update that was found, kept for its installation. */
  const found = useRef<AvailableUpdate | null>(null);
  /** A check or an installation is under way: a second one would only get in its way. */
  const busy = useRef(false);
  const saving = useRef(beforeRestart);
  saving.current = beforeRestart;

  useEffect(() => {
    void getAppVersion().then(setVersion, () => setVersion(null));
  }, []);

  /**
   * Look for a new version. Asked by hand, a failure is shown; by itself, the app keeps what it showed
   * and tries again the next day: being offline is not news.
   */
  const check = useCallback(async (byHand: boolean) => {
    if (busy.current) return;
    busy.current = true;
    if (byHand) setState({ status: "checking" });
    try {
      const update = await findUpdate();
      saveUpdateCheck(Date.now());
      found.current?.drop();
      found.current = update;
      // By itself, the app only speaks up when there is something to install.
      if (update) setState({ status: "available", version: update.version, notes: update.notes });
      else if (byHand) setState({ status: "current" });
    } catch (error) {
      if (byHand) setState({ status: "failed", reason: reasonOf(error) });
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!auto) return;
    const whenDue = () => {
      if (dueForCheck(getUpdateCheck(), Date.now())) void check(false);
    };
    const timer = window.setTimeout(whenDue, FIRST_CHECK_AFTER);
    // The app stays open for days in the menu bar: coming back to its window is the next occasion.
    window.addEventListener("focus", whenDue);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", whenDue);
    };
  }, [auto, check]);

  /** Fetch the version that was found, put it in the place of this one and start the app again. */
  const install = useCallback(async () => {
    const update = found.current;
    if (!update || busy.current) return;
    busy.current = true;
    const { version, notes } = update;
    try {
      setState({ status: "downloading", version, notes, received: 0, total: null });
      await update.download((received, total) => setState({ status: "downloading", version, notes, received, total }));
      setState({ status: "installing", version, notes });
      await saving.current();
      await update.install();
      await restartApp();
    } catch (error) {
      // The update is kept: the button tries again.
      setState({ status: "failed", reason: reasonOf(error), version, notes });
    } finally {
      busy.current = false;
    }
  }, []);

  const setAuto = (on: boolean) => {
    setAutoState(on);
    saveAutoUpdate(on);
  };

  return { version, state, auto, setAuto, check: () => check(true), install };
}

export type UpdatesApi = ReturnType<typeof useUpdates>;
