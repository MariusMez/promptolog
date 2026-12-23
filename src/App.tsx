import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Activity } from "./components/Activity";
import { CaptureDialog } from "./components/CaptureDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { EditorPane } from "./components/EditorPane";
import { ImportDialog } from "./components/ImportDialog";
import { clampListWidth, LIST_WIDTH } from "./components/ListResizer";
import { LinksDialog } from "./components/LinksDialog";
import { MergeDialog } from "./components/MergeDialog";
import { PromptList } from "./components/PromptList";
import { SettingsDialog, type SettingsTab } from "./components/SettingsDialog";
import { Sidebar } from "./components/Sidebar";
import { SourceImportDialog } from "./components/SourceImportDialog";
import {
  applyTheme,
  bringToFront,
  chooseFolder,
  closeApp,
  copyText,
  getListWidth,
  getScratch,
  getSessionGap,
  getTheme,
  hideWhenClosed,
  inTauri,
  MOD,
  onQuickCapture,
  onAppMenu,
  QUICK_CAPTURE_SHORTCUT,
  saveListWidth,
  saveScratch,
  saveSessionGap,
  saveTheme,
} from "./lib/platform";
import { pendingVersion } from "./lib/updates";
import { findSimilar, queryTerms, searchPrompts } from "./lib/search";
import { readerOf } from "./lib/sources";
import type { SourceId } from "./lib/sources/types";
import { INBOX, type Origin, type View } from "./lib/types";
import { useLibrary } from "./useLibrary";
import { useOllama } from "./useOllama";
import { useSources } from "./useSources";
import { useUpdates } from "./useUpdates";
import { useTray } from "./useTray";

export default function App() {
  const api = useLibrary();
  const ollama = useOllama();
  const sources = useSources(api);
  const updates = useUpdates(api.flush);
  const { lib } = api;
  const [view, setView] = useState<View>({ kind: "all" });
  // Which prompts the list keeps, by where they were typed: all of them, those written here, or those of one tool.
  const [origin, setOrigin] = useState<Origin>("all");
  const [query, setQuery] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  // The activity page takes the place of the editor while no prompt is open.
  const [activityOpen, setActivityOpen] = useState(false);
  // The project whose deletion waits for a yes.
  const [deleting, setDeleting] = useState<string | null>(null);
  // The project that others are being merged into.
  const [mergingInto, setMergingInto] = useState<string | null>(null);
  // The project whose AI projects are being chosen.
  const [linkingTo, setLinkingTo] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Kept while Settings is closed: it opens again on the tab it was left on.
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  // The quick-capture window: the scratchpad with room to write, for when you come from another application.
  const [captureOpen, setCaptureOpen] = useState(false);
  // The tool whose prompts are being reviewed before they are imported.
  const [importingFrom, setImportingFrom] = useState<SourceId | null>(null);
  const [sessionGap, setSessionGap] = useState(getSessionGap);
  // Light, dark or as the system is. It is applied before the app is drawn (main.tsx), and here when it is changed.
  const [theme, setTheme] = useState(getTheme);
  // The width of the list, as the separator between it and the editor left it.
  const [listWidth, setListWidth] = useState(() => clampListWidth(getListWidth() ?? LIST_WIDTH));
  // The scratchpad note, kept between sessions until it is saved as a prompt.
  const [scratch, setScratchText] = useState(getScratch);
  const searchRef = useRef<HTMLInputElement>(null);
  const scratchRef = useRef<HTMLTextAreaElement>(null);

  // A project can disappear (renamed or removed outside the app): fall back to everything. A tag can too
  // (deleted in Settings): fall back to the whole project. The same object as long as nothing of it changes.
  const currentView = useMemo<View>(() => {
    if (view.kind === "project" && !lib.projects.includes(view.name)) return { kind: "all" };
    if (view.tag && !lib.tags.some((tag) => tag.id === view.tag)) return view.kind === "all" ? { kind: "all" } : { kind: "project", name: view.name };
    return view;
  }, [view, lib.projects, lib.tags]);
  const viewTag = lib.tags.find((tag) => tag.id === currentView.tag);
  const terms = useMemo(() => queryTerms(query), [query]);
  const searching = terms.length > 0;
  // The tools some prompt came from, in a stable order; the choice of one that has none left falls back to everything.
  const originsKey = [...new Set(lib.prompts.flatMap((p) => (p.source ? [p.source] : [])))].sort().join("\n");
  const origins = useMemo(() => (originsKey ? originsKey.split("\n") : []), [originsKey]);
  const currentOrigin: Origin = origin === "all" || origin === "here" || origins.includes(origin) ? origin : "all";

  const visible = useMemo(() => {
    if (searching) return searchPrompts(lib.prompts, query, lib.tags);
    const inView = lib.prompts.filter(
      (p) =>
        (currentView.kind === "all" || p.project === currentView.name) &&
        (!currentView.tag || p.tags.includes(currentView.tag)) &&
        (currentOrigin === "all" || (currentOrigin === "here" ? !p.source : p.source === currentOrigin)),
    );
    return inView.sort((a, b) => b.created.localeCompare(a.created));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib.prompts, lib.tags, query, searching, currentOrigin, currentView]);

  const selected = lib.prompts.find((p) => p.uid === api.selectedUid) ?? null;
  // Whether prompts can come from AI tools: a tool is turned on, or was when projects were linked.
  const sourcesOn = Object.values(sources.settings.sources).some((state) => state.enabled) || Object.keys(lib.links).length > 0;
  const deletingCount = deleting ? lib.prompts.filter((p) => p.project === deleting).length : 0;
  useEffect(() => {
    if (api.selectedUid) setActivityOpen(false);
  }, [api.selectedUid]);
  const deferredPrompts = useDeferredValue(lib.prompts);
  const deferredSelected = useDeferredValue(selected);
  const similar = useMemo(
    () => (deferredSelected ? findSimilar(deferredSelected, deferredPrompts) : []),
    [deferredSelected, deferredPrompts],
  );

  const newPrompt = useCallback(
    (project?: string) => {
      setQuery("");
      // Written in a list kept to one tag, a prompt has that tag: it would not be in the list otherwise.
      void api.create(project ?? (currentView.kind === "project" ? currentView.name : INBOX), currentView.tag ? [currentView.tag] : []);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api.create, currentView],
  );

  const setScratch = (text: string) => {
    setScratchText(text);
    saveScratch(text);
  };
  const saveScratchNote = async () => {
    const text = scratch.trim();
    if (text === "" || !(await api.capture(text))) return false;
    setScratch("");
    return true;
  };

  // Keep the latest callbacks reachable from listeners that are registered once.
  const latest = useRef({ newPrompt, api, sources, updates });
  latest.current = { newPrompt, api, sources, updates };

  // One window at a time, and none over the "loading" and "cannot use this folder" pages.
  const openSettings = useCallback(() => {
    if (latest.current.api.phase !== "ready") return;
    setCaptureOpen(false);
    setImportingFrom(null);
    setMergingInto(null);
    setLinkingTo(null);
    setSettingsOpen(true);
  }, []);
  const openCapture = useCallback(() => {
    if (latest.current.api.phase !== "ready") return;
    setSettingsOpen(false);
    setImportingFrom(null);
    setMergingInto(null);
    setLinkingTo(null);
    setCaptureOpen(true);
  }, []);
  // The review of an import from a tool takes the place of the window it was asked from: Settings, or the import view.
  const reviewFrom = (source: SourceId) => {
    setSettingsOpen(false);
    setImportOpen(false);
    api.dismissToast();
    setImportingFrom(source);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "n" && !e.shiftKey) {
        e.preventDefault();
        latest.current.newPrompt();
      } else if ((key === "k" && !e.shiftKey) || (key === "f" && e.shiftKey)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (key === "j" && !e.shiftKey) {
        e.preventDefault();
        scratchRef.current?.focus();
      } else if (key === "c" && e.shiftKey) {
        e.preventDefault();
        const uid = latest.current.api.selectedUid;
        if (uid) void latest.current.api.copy(uid);
      } else if (key === "," && !e.shiftKey) {
        e.preventDefault();
        openSettings();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSettings]);

  /** Settings, on the tab that says the version and holds the updates. */
  const openUpdates = useCallback(() => {
    setSettingsTab("general");
    openSettings();
  }, [openSettings]);

  // "Settings…" and "Check for Updates…" in the application menu (macOS).
  useEffect(
    () =>
      onAppMenu({
        onSettings: openSettings,
        onCheckForUpdates: () => {
          openUpdates();
          void latest.current.updates.check();
        },
      }),
    [openSettings, openUpdates],
  );

  useTray(lib.prompts, api.phase === "ready", {
    onNewPrompt: () => void bringToFront().then(openCapture),
    onCopy: (uid) => void api.copy(uid),
    onOpen: () => void bringToFront(),
    onSettings: () => void bringToFront().then(openSettings),
    onQuit: () => void api.flush().then(closeApp),
  });

  // Quick capture from any application, and saving when the window is closed (it is only hidden).
  useEffect(() => {
    let stopped = false;
    const cleanups: (() => void)[] = [];
    const keep = (off: () => void) => (stopped ? off() : cleanups.push(off));
    void onQuickCapture(() => {
      void bringToFront().then(openCapture);
    }).then(keep);
    void hideWhenClosed(async () => {
      await latest.current.api.flush();
    }).then(keep);
    return () => {
      stopped = true;
      cleanups.forEach((off) => off());
    };
  }, [openCapture]);

  // Bring in what was typed in the other tools while the app was closed, for the sources that keep importing.
  useEffect(() => {
    if (api.phase === "ready") void latest.current.sources.sync();
  }, [api.phase]);

  // Files may have changed while the app was in the background (another editor, a sync tool),
  // and prompts may have been typed in the other tools.
  useEffect(() => {
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < 3000) return;
      last = Date.now();
      void latest.current.api.rescan().then(() => latest.current.sources.sync());
    };
    const onBlur = () => void latest.current.api.flush();
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const { toast, dismissToast } = api;
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(dismissToast, 6000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast?.id]);

  const pickFolder = async () => {
    const picked = await chooseFolder(api.root);
    if (picked) await api.changeRoot(picked);
  };

  if (api.phase === "loading") return <div className="fullpage">Reading your prompts…</div>;

  if (api.phase === "error") {
    return (
      <div className="fullpage">
        <h1>Promptolog cannot use this folder</h1>
        <p className="path">{api.root}</p>
        <p>{api.error}</p>
        <p>Choose a folder inside your home folder, for example one synced by iCloud Drive or a Git repository.</p>
        {inTauri && (
          <button className="btn primary" onClick={pickFolder}>
            Choose another folder
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="app">
      <Sidebar
        lib={lib}
        view={currentView}
        searching={searching}
        onView={(v) => {
          setQuery("");
          setView(v);
        }}
        onAddProject={api.addProject}
        activity={activityOpen && !selected}
        onActivity={() => {
          api.select(null);
          setActivityOpen(!activityOpen || !!selected);
        }}
        onImport={() => {
          dismissToast();
          setImportOpen(true);
        }}
        onSettings={openSettings}
        update={pendingVersion(updates.state)}
        onUpdate={openUpdates}
      />

      <PromptList
        view={currentView}
        prompts={visible}
        tags={lib.tags}
        onClearTag={() => setView(currentView.kind === "all" ? { kind: "all" } : { kind: "project", name: currentView.name })}
        terms={terms}
        query={query}
        onQuery={setQuery}
        origins={origins}
        origin={currentOrigin}
        onOrigin={setOrigin}
        searchRef={searchRef}
        selectedUid={api.selectedUid}
        onSelect={api.select}
        onCopy={(uid) => void api.copy(uid)}
        onNew={() => newPrompt()}
        onLinks={
          sourcesOn
            ? (name) => {
                dismissToast();
                setLinkingTo(name);
              }
            : undefined
        }
        links={lib.links}
        width={listWidth}
        onWidth={(width) => {
          setListWidth(width);
          saveListWidth(width);
        }}
        scratchRef={scratchRef}
        scratch={scratch}
        onScratch={setScratch}
        onSaveScratch={() => void saveScratchNote()}
        onRenameProject={async (from, to) => {
          await sources.keepFolders([from]);
          const name = await api.renameProject(from, to);
          setView({ kind: "project", name });
        }}
        onDeleteProject={(name) => {
          // An empty project needs no question: there is nothing in it, and the toast offers to undo.
          if (lib.prompts.some((p) => p.project === name)) setDeleting(name);
          else void api.removeProject(name);
        }}
        onMergeInto={
          lib.projects.some((p) => p !== INBOX && (currentView.kind !== "project" || p !== currentView.name))
            ? (name) => {
                dismissToast();
                setMergingInto(name);
              }
            : undefined
        }
      />

      <main className="main">
        {selected ? (
          <EditorPane
            key={selected.uid} // a suggestion from Ollama is about one prompt, and does not follow the selection to the next
            prompt={selected}
            projects={lib.projects}
            tags={lib.tags}
            onTag={(id, on) => void api.tag(selected.uid, id, on)}
            onManageTags={() => {
              setSettingsTab("tags");
              openSettings();
            }}
            autoFocus={api.focusUid === selected.uid}
            similar={similar}
            ollama={ollama}
            onEdit={(body) => api.edit(selected.uid, body)}
            onCopy={() => void api.copy(selected.uid)}
            onMarkUsed={(used) => void api.markUsed(selected.uid, used)}
            onPin={(pinned) => void api.pin(selected.uid, pinned)}
            onMove={(project) => void api.move(selected.uid, project)}
            onDelete={() => void api.remove(selected.uid)}
            onOpen={(uid) => api.select(uid)}
            onCopyText={(text) => void copyText(text).then(() => api.notify("Suggestion copied."))}
          />
        ) : activityOpen ? (
          <Activity
            prompts={lib.prompts}
            view={currentView}
            tag={viewTag}
            sessionGap={sessionGap}
            onOpen={(uid) => {
              setQuery("");
              api.select(uid);
            }}
          />
        ) : lib.prompts.length === 0 ? (
          <div className="welcome">
            <h1>Your prompts, in order</h1>
            <p>
              Write a prompt the way you would in a text editor: press {MOD}N and type. The first line becomes its title.
              Copy it when you need it, and it moves to your history.
            </p>
            <p>
              Each prompt is a plain text file in <span className="path">{api.root}</span>, one folder per project.
            </p>
            <div className="welcome-actions">
              <button className="btn primary" onClick={() => newPrompt()}>
                Write a prompt
              </button>
              <button className="btn" onClick={() => setImportOpen(true)}>
                Import the prompts you already have
              </button>
            </div>
          </div>
        ) : (
          <div className="welcome quiet">
            <p>
              Select a prompt, or press {MOD}N to write a new one.
              {inTauri && ` From any other application, ${QUICK_CAPTURE_SHORTCUT.replace(/\+/g, " + ")} opens a window to write one.`}
            </p>
          </div>
        )}
      </main>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              className="toast-undo"
              onClick={() => {
                toast.undo?.();
                dismissToast();
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting}”?`}
          confirmLabel="Delete project"
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null);
            void api.removeProject(deleting);
          }}
        >
          <p>
            {deletingCount === 1 ? "Its prompt is" : `Its ${deletingCount} prompts are`} removed from Promptolog with it.
          </p>
          <p>
            Nothing is erased: the project folder is moved to <span className="path">_trash</span> in your library
            folder, and moving it back restores the project.
          </p>
        </ConfirmDialog>
      )}

      {mergingInto && (
        <MergeDialog
          lib={lib}
          into={mergingInto}
          imports={sourcesOn}
          onMerge={async (projects) => {
            await sources.keepFolders(projects);
            await api.mergeProjects(projects, mergingInto);
          }}
          onClose={() => setMergingInto(null)}
        />
      )}

      {linkingTo && (
        <LinksDialog
          lib={lib}
          project={linkingTo}
          sources={sources}
          onSave={(changes, uids) => void api.linkTo(linkingTo, changes, uids)}
          onClose={() => setLinkingTo(null)}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          tab={settingsTab}
          onTab={setSettingsTab}
          root={api.root}
          onChangeRoot={pickFolder}
          sessionGap={sessionGap}
          onSessionGap={(minutes) => {
            setSessionGap(minutes);
            saveSessionGap(minutes);
          }}
          theme={theme}
          onTheme={(chosen) => {
            setTheme(chosen);
            saveTheme(chosen);
            applyTheme(chosen);
          }}
          ollama={ollama}
          sources={sources}
          updates={updates}
          projects={lib.projects}
          prompts={lib.prompts}
          tags={lib.tags}
          onChangeTags={(change) => void api.changeTags(change)}
          onRemoveTag={(id) => void api.removeTag(id)}
          onImportFrom={reviewFrom}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {importingFrom && (
        <SourceImportDialog
          reader={readerOf(importingFrom)}
          sources={sources}
          projects={lib.projects}
          onDone={(added) =>
            api.notify(
              added === 0
                ? `Nothing was added from ${readerOf(importingFrom).label}.`
                : `Imported ${added.toLocaleString()} ${added === 1 ? "prompt" : "prompts"} from ${readerOf(importingFrom).label}.`,
            )
          }
          onClose={() => setImportingFrom(null)}
        />
      )}

      {captureOpen && (
        <CaptureDialog text={scratch} onText={setScratch} onSave={saveScratchNote} onClose={() => setCaptureOpen(false)} />
      )}

      {importOpen && (
        <ImportDialog
          projects={lib.projects}
          prompts={lib.prompts}
          ollama={ollama}
          sources={sources}
          onImportFrom={reviewFrom}
          onClose={() => setImportOpen(false)}
          onImport={async (groups, markUsed) => {
            const count = await api.importGroups(groups, markUsed);
            if (count) api.notify(`Imported ${count} ${count === 1 ? "prompt" : "prompts"}.`);
            return count;
          }}
        />
      )}
    </div>
  );
}
