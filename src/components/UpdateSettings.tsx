import { percentOf, plainNotes, RELEASES_URL } from "../lib/updates";
import type { UpdatesApi } from "../useUpdates";

/** The version of the app and its updates, in Settings: what "About Promptolog" says, and what "Check for Updates…" does. */
export function UpdateSettings({ updates }: { updates: UpdatesApi }) {
  const { state, version } = updates;
  const working = state.status === "checking" || state.status === "downloading" || state.status === "installing";
  // The version that can be installed: found, or failed on its way in.
  const next = state.status !== "idle" && state.status !== "checking" && state.status !== "current" ? state.version : undefined;
  const notes = "notes" in state ? plainNotes(state.notes) : "";
  const percent = state.status === "downloading" ? percentOf(state.received, state.total) : null;

  return (
    <section className="setting">
      <h3>Version</h3>
      <div className="setting-row">
        <span className="setting-value" aria-live="polite">
          {version ? `Promptolog ${version}` : "Promptolog, in the browser preview"}
          {state.status === "checking" && " – looking for a new version…"}
          {state.status === "current" && " – this is the latest version."}
          {state.status === "available" && ` – version ${state.version} is available.`}
          {state.status === "downloading" && ` – fetching version ${state.version}${percent === null ? "…" : `, ${percent}%`}`}
          {state.status === "installing" && ` – installing version ${state.version}…`}
        </span>
        {next && (
          <button className="btn primary" disabled={working} onClick={() => void updates.install()} title="Your prompts are saved first.">
            {state.status === "failed" ? "Try again" : "Install and restart"}
          </button>
        )}
        <button className="btn" disabled={working} onClick={() => void updates.check()}>
          Check for updates
        </button>
      </div>
      {state.status === "downloading" && <progress className="update-progress" max={100} value={percent ?? undefined} aria-label="Fetching the new version" />}
      {state.status === "failed" && (
        <p className="form-problem update-problem">
          {next ? `Version ${next} could not be installed` : "Could not look for a new version"}: {state.reason}
          {next && (
            <>
              {" "}
              It can be downloaded from <span className="update-link">{RELEASES_URL}</span>
            </>
          )}
        </p>
      )}
      {next && notes && <pre className="update-notes">{notes}</pre>}
      <label className="check">
        <input type="checkbox" checked={updates.auto} onChange={(e) => updates.setAuto(e.target.checked)} />
        Look for a new version once a day
      </label>
      <p className="setting-note">
        Looking for a new version asks github.com for the latest release of Promptolog, and sends nothing about you or
        your prompts. Nothing is installed until you ask. If the app cannot replace itself, as can happen when it was
        installed from a .deb or .rpm package, it says where to download the new version.
      </p>
    </section>
  );
}
