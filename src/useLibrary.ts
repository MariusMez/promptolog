import { useCallback, useEffect, useRef, useState } from "react";
import type { FsAdapter } from "./lib/fs/types";
import {
  addCaptured,
  byProject,
  createProject,
  createPrompt,
  deleteTag,
  discardIfEmpty,
  ensureLibrary,
  finalizeName,
  importPrompts,
  knownSources,
  linkFolders,
  mergeProject,
  movePrompt,
  movePrompts,
  readLinks,
  renameProject,
  restoreProject,
  restorePrompt,
  savePrompt,
  scanLibrary,
  setPinned,
  setTags,
  setUsed,
  trashProject,
  trashPrompt,
  unmergeProject,
  writeTags,
  type CapturedPrompt,
  type ImportGroup,
  type MergedProject,
} from "./lib/library";
import { copyText, getFs, getRoot, saveRoot } from "./lib/platform";
import { textKey } from "./lib/sources/lines";
import type { Tag } from "./lib/tags";
import { isProvisionalName } from "./lib/text";
import { INBOX, type Library, type Links, type Prompt } from "./lib/types";

export interface Toast {
  id: number;
  message: string;
  undo?: () => void;
}

/** What an import from another tool has to know about the library, to leave out what is already there. */
export interface LibraryHolds {
  /** `sourceId`s of the prompts here, and of those deleted since they were imported. */
  known: Set<string>;
  /** `textKey` of every prompt. */
  texts: Set<string>;
  projects: string[];
  links: Links;
}

const SAVE_DELAY = 500;
const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * `prompts`, with those of `from` whose file is in `moved` now in `to`, under the name `moved` gives them.
 * Names are compared in NFC: the disk may hand one back in another form than the one it was given.
 */
function rehomed(prompts: Prompt[], from: string, to: string, moved: [was: string, is: string][]): Prompt[] {
  const names = new Map(moved.map(([was, is]) => [was.normalize("NFC"), is]));
  return prompts.map((p) => {
    const fileName = p.project === from ? names.get(p.fileName.normalize("NFC")) : undefined;
    return fileName === undefined ? p : { ...p, project: to, fileName, id: `${to}/${fileName}` };
  });
}

/**
 * The library as React state, plus every action the UI can take on it.
 * Disk operations run one after the other (a queue), so a save can never
 * overtake a rename; edits are written half a second after you stop typing.
 */
export function useLibrary() {
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [root, setRoot] = useState("");
  const [lib, setLib] = useState<Library>({ projects: [], prompts: [], tags: [], links: {} });
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const fsRef = useRef<FsAdapter | null>(null);
  const rootRef = useRef("");
  const libRef = useRef(lib);
  const selectedRef = useRef<string | null>(null);
  const pending = useRef(new Map<string, string>());
  const saveTimer = useRef<number | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Change the library state; `libRef` is updated at once so queued work sees the latest value. */
  const commit = useCallback((change: (lib: Library) => Library) => {
    libRef.current = change(libRef.current);
    setLib(libRef.current);
  }, []);

  const find = (uid: string) => libRef.current.prompts.find((p) => p.uid === uid);
  const replace = (next: Prompt) =>
    commit((l) => ({ ...l, prompts: l.prompts.map((p) => (p.uid === next.uid ? next : p)) }));

  const notify = useCallback((message: string, undo?: () => void) => {
    setToast({ id: Date.now(), message, undo });
  }, []);

  /** Add work to the disk queue. Errors are shown, and do not block what comes next. */
  const enqueue = useCallback(
    <T,>(work: (fs: FsAdapter, root: string) => Promise<T>): Promise<T | undefined> => {
      const run = async () => {
        if (!fsRef.current) return undefined;
        try {
          return await work(fsRef.current, rootRef.current);
        } catch (e) {
          notify(`That did not work: ${describe(e)}`);
          return undefined;
        }
      };
      const next = queue.current.then(run, run);
      queue.current = next;
      return next;
    },
    [notify],
  );

  /** Write every edited prompt to disk now. */
  const flush = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    return enqueue(async (fs, root) => {
      const edits = [...pending.current];
      pending.current.clear();
      for (const [uid, body] of edits) {
        const prompt = find(uid);
        if (!prompt) continue;
        const saved = await savePrompt(fs, root, prompt, body);
        // Keep the newest text if the user typed again while the file was being written.
        const latest = find(uid);
        if (latest) replace({ ...latest, updated: saved.updated });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enqueue]);

  /** When you leave a prompt: drop it if empty, or name its file after its first line. */
  const settle = useCallback(
    (uid: string) => {
      void flush();
      void enqueue(async (fs, root) => {
        const prompt = find(uid);
        if (!prompt || selectedRef.current === uid) return;
        if (await discardIfEmpty(fs, root, prompt)) {
          commit((l) => ({ ...l, prompts: l.prompts.filter((p) => p.uid !== uid) }));
        } else if (isProvisionalName(prompt.fileName)) {
          replace(await finalizeName(fs, root, prompt));
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enqueue, flush, commit],
  );

  const select = useCallback(
    (uid: string | null, focusEditor = false) => {
      const previous = selectedRef.current;
      selectedRef.current = uid;
      setSelectedUid(uid);
      setFocusUid(focusEditor ? uid : null);
      if (previous && previous !== uid) settle(previous);
    },
    [settle],
  );

  /** Read the library from disk. `keepSelection` is used when re-reading after the window regains focus. */
  const load = useCallback(
    async (keepSelection: boolean) => {
      try {
        if (keepSelection) await flush();
        await enqueue(async (fs, root) => {
          let scanned = await scanLibrary(fs, root, libRef.current.prompts);
          // Tidy what an earlier session left behind: empty prompts go, unnamed files get their name.
          const tidied: Prompt[] = [];
          for (const prompt of scanned.prompts) {
            if (prompt.uid === selectedRef.current) tidied.push(prompt);
            else if (isProvisionalName(prompt.fileName) && (await discardIfEmpty(fs, root, prompt))) continue;
            else tidied.push(await finalizeName(fs, root, prompt));
          }
          scanned = { ...scanned, prompts: tidied };
          // Text typed while the scan was running wins over what was on disk.
          for (const [uid, body] of pending.current) {
            scanned.prompts = scanned.prompts.map((p) => (p.uid === uid ? { ...p, body } : p));
          }
          commit(() => scanned);
          if (selectedRef.current && !scanned.prompts.some((p) => p.uid === selectedRef.current)) {
            selectedRef.current = null;
            setSelectedUid(null);
          }
          setError(null);
          setPhase("ready");
        });
      } catch (e) {
        setError(describe(e));
        setPhase("error");
      }
    },
    [commit, enqueue, flush],
  );

  // enqueue() turns errors into a toast; for the first read we want the full-page message instead,
  // so check that the folder can be created and listed before loading.
  const firstLoad = useCallback(async () => {
    try {
      fsRef.current = await getFs();
      rootRef.current = await getRoot();
      setRoot(rootRef.current);
      await ensureLibrary(fsRef.current, rootRef.current);
      await fsRef.current.readDir(rootRef.current);
      await load(false);
    } catch (e) {
      setError(describe(e));
      setPhase("error");
    }
  }, [load]);

  useEffect(() => {
    void firstLoad();
  }, [firstLoad]);

  const edit = useCallback(
    (uid: string, body: string) => {
      const prompt = find(uid);
      if (!prompt || prompt.body === body) return;
      replace({ ...prompt, body });
      pending.current.set(uid, body);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void flush(), SAVE_DELAY);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flush],
  );

  /** Open a new, empty prompt in `project`. `tags` are those it starts with: the tag the list is kept to. */
  const create = useCallback(
    async (project: string, tags: string[] = []) => {
      const prompt = await enqueue((fs, root) => createPrompt(fs, root, project, "", { tags }));
      if (!prompt) return;
      commit((l) => ({
        ...l,
        projects: l.projects.includes(project) ? l.projects : [...l.projects, project].sort(byProject),
        prompts: [prompt, ...l.prompts],
      }));
      select(prompt.uid, true);
    },
    [commit, enqueue, select],
  );

  /** Save a scratchpad note as a prompt in the Inbox, without opening it. */
  const capture = useCallback(
    async (text: string) => {
      const prompt = await enqueue((fs, root) => createPrompt(fs, root, INBOX, text, { named: true }));
      if (!prompt) return false;
      commit((l) => ({ ...l, prompts: [prompt, ...l.prompts] }));
      notify("Saved to the Inbox.", () => {
        void enqueue(async (fs, root) => {
          const current = find(prompt.uid);
          if (!current) return;
          await trashPrompt(fs, root, current);
          commit((l) => ({ ...l, prompts: l.prompts.filter((p) => p.uid !== prompt.uid) }));
        });
      });
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commit, enqueue, notify],
  );

  const markUsed = useCallback(
    (uid: string, used: boolean) =>
      enqueue(async (fs, root) => {
        const prompt = find(uid);
        if (prompt) replace(await setUsed(fs, root, prompt, used ? new Date().toISOString() : null));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enqueue],
  );

  /** Make a prompt reusable, or an ordinary prompt again. */
  const pin = useCallback(
    (uid: string, pinned: boolean) =>
      enqueue(async (fs, root) => {
        const prompt = find(uid);
        if (prompt) replace(await setPinned(fs, root, prompt, pinned));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enqueue],
  );

  /** Put a tag on a prompt, or take it off. */
  const tag = useCallback(
    (uid: string, id: string, on: boolean) =>
      enqueue(async (fs, root) => {
        const prompt = find(uid);
        if (!prompt || prompt.tags.includes(id) === on) return;
        replace(await setTags(fs, root, prompt, on ? [...prompt.tags, id] : prompt.tags.filter((other) => other !== id)));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enqueue],
  );

  /**
   * Change the tags of the library: one more, another label, another colour. `change` is given the tags as
   * they are when its turn comes, and the form checks what it sends first: an error here is a toast.
   */
  const changeTags = useCallback(
    (change: (tags: Tag[]) => Tag[]) =>
      enqueue(async (fs, root) => {
        const tags = change(libRef.current.tags);
        await writeTags(fs, root, tags);
        commit((l) => ({ ...l, tags }));
      }),
    [commit, enqueue],
  );

  /** Delete a tag, and take it off every prompt that has it. */
  const removeTag = useCallback(
    (id: string) =>
      enqueue(async (fs, root) => {
        const tags = await deleteTag(fs, root, id);
        commit((l) => ({
          ...l,
          tags,
          prompts: l.prompts.map((p) => (p.tags.includes(id) ? { ...p, tags: p.tags.filter((other) => other !== id) } : p)),
        }));
      }),
    [commit, enqueue],
  );

  const copy = useCallback(
    async (uid: string) => {
      const prompt = find(uid);
      if (!prompt || prompt.body.trim() === "") return;
      try {
        await copyText(prompt.body);
      } catch (e) {
        notify(`Could not copy: ${describe(e)}`);
        return;
      }
      // A reusable prompt is copied again and again: it is never used up.
      if (prompt.usedAt || prompt.pinned) {
        notify("Copied.");
      } else {
        await markUsed(uid, true);
        notify("Copied. Marked as used.", () => void markUsed(uid, false));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markUsed, notify],
  );

  const move = useCallback(
    (uid: string, project: string) => {
      void flush();
      return enqueue(async (fs, root) => {
        const prompt = find(uid);
        if (prompt) replace(await movePrompt(fs, root, prompt, project));
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enqueue, flush],
  );

  const remove = useCallback(
    (uid: string) => {
      void flush();
      return enqueue(async (fs, root) => {
        const prompt = find(uid);
        if (!prompt) return;
        if (await discardIfEmpty(fs, root, prompt)) {
          commit((l) => ({ ...l, prompts: l.prompts.filter((p) => p.uid !== uid) }));
        } else {
          const trashed = await trashPrompt(fs, root, prompt);
          commit((l) => ({ ...l, prompts: l.prompts.filter((p) => p.uid !== uid) }));
          notify("Deleted.", () => {
            void enqueue(async (fs2, root2) => {
              const restored = await restorePrompt(fs2, root2, trashed);
              commit((l) => ({ ...l, prompts: [restored, ...l.prompts] }));
            });
          });
        }
        if (selectedRef.current === uid) {
          selectedRef.current = null;
          setSelectedUid(null);
        }
      });
    },
    [commit, enqueue, flush, notify],
  );

  /** Throws with a readable message when the name is empty or taken, so the form can show it. */
  const addProject = useCallback(async (name: string) => {
    if (!fsRef.current) throw new Error("The library is not loaded yet.");
    const created = await createProject(fsRef.current, rootRef.current, name);
    commit((l) => ({ ...l, projects: [...l.projects, created].sort(byProject) }));
    return created;
  }, [commit]);

  const renameProjectTo = useCallback(
    async (from: string, to: string) => {
      await flush();
      if (!fsRef.current) throw new Error("The library is not loaded yet.");
      await queue.current;
      const name = await renameProject(fsRef.current, rootRef.current, from, to);
      const links = await readLinks(fsRef.current, rootRef.current);
      commit((l) => ({
        ...l,
        links,
        projects: l.projects.map((p) => (p === from ? name : p)).sort(byProject),
        prompts: l.prompts.map((p) => (p.project === from ? { ...p, project: name, id: `${name}/${p.fileName}` } : p)),
      }));
      return name;
    },
    [commit, flush],
  );

  /** Move a project and its prompts to the trash folder; the toast offers to bring them back. */
  const removeProject = useCallback(
    (project: string) => {
      void flush();
      return enqueue(async (fs, root) => {
        const trashed = await trashProject(fs, root, project);
        const links = await readLinks(fs, root);
        const gone = libRef.current.prompts.filter((p) => p.project === project);
        commit((l) => ({
          ...l,
          links,
          projects: l.projects.filter((p) => p !== project),
          prompts: l.prompts.filter((p) => p.project !== project),
        }));
        if (gone.some((p) => p.uid === selectedRef.current)) {
          selectedRef.current = null;
          setSelectedUid(null);
        }
        notify(`Project “${project}” deleted.`, () => {
          void enqueue(async (fs2, root2) => {
            const name = await restoreProject(fs2, root2, trashed);
            const back = await readLinks(fs2, root2);
            commit((l) => ({
              ...l,
              links: back,
              projects: [...l.projects, name].sort(byProject),
              prompts: [...gone.map((p) => ({ ...p, project: name, id: `${name}/${p.fileName}` })), ...l.prompts],
            }));
          });
        });
      });
    },
    [commit, enqueue, flush, notify],
  );

  /** Merge `projects` into `into`: their prompts and links move there, and their emptied folders to the trash folder. */
  const mergeProjects = useCallback(
    (projects: string[], into: string) => {
      void flush();
      return enqueue(async (fs, root) => {
        const done: MergedProject[] = [];
        try {
          for (const project of projects) {
            const merged = await mergeProject(fs, root, project, into);
            done.push(merged);
            const links = await readLinks(fs, root);
            commit((l) => ({
              ...l,
              links,
              projects: [...new Set([...l.projects.filter((p) => p !== project), into])].sort(byProject),
              prompts: rehomed(l.prompts, project, into, merged.moved.map((file) => [file.from, file.to])),
            }));
          }
        } catch (e) {
          void load(true); // some files moved and others did not: the folders say which
          throw e;
        } finally {
          if (done.length > 0) {
            const what = done.length === 1 ? `“${done[0].project}”` : `${done.length} projects`;
            notify(`${what} merged into “${into}”.`, () => {
              void enqueue(async (fs2, root2) => {
                try {
                  for (const merged of [...done].reverse()) {
                    const back = await unmergeProject(fs2, root2, merged);
                    const links = await readLinks(fs2, root2);
                    commit((l) => ({
                      ...l,
                      links,
                      projects: [...new Set([...l.projects, back.project])].sort(byProject),
                      prompts: rehomed(l.prompts, into, back.project, back.moved.map((file) => [file.to, file.from])),
                    }));
                  }
                } catch (e) {
                  void load(true);
                  throw e;
                }
              });
            });
          }
        }
      });
    },
    [commit, enqueue, flush, load, notify],
  );

  /**
   * Say which project takes the prompts of folders of the AI tools. `choose` is told what the library holds when
   * its turn comes in the disk queue. Resolves to true, or to undefined when it failed (a toast says why).
   */
  const link = useCallback(
    (choose: (lib: Library) => Record<string, string | null>) =>
      enqueue(async (fs, root) => {
        const changes = choose(libRef.current);
        if (Object.keys(changes).length === 0) return true;
        const links = await linkFolders(fs, root, changes);
        // A project named in a link and that did not exist does now.
        commit((l) => ({ ...l, links, projects: [...new Set([...l.projects, ...Object.values(links)])].sort(byProject) }));
        return true;
      }),
    [commit, enqueue],
  );

  /** `link`, chosen for one project: the prompts `uids`, that wait in the Inbox, move there too. The toast offers to undo both. */
  const linkTo = useCallback(
    (project: string, changes: Record<string, string>, uids: string[]) => {
      void flush();
      const bring = async (from: string, to: string) => {
        const wanted = new Set(uids);
        await enqueue(async (fs, root) => {
          const moving = libRef.current.prompts.filter((p) => wanted.has(p.uid) && p.project === from);
          try {
            const moved = new Map((await movePrompts(fs, root, moving, to)).map((p) => [p.uid, p]));
            commit((l) => ({ ...l, prompts: l.prompts.map((p) => moved.get(p.uid) ?? p) }));
          } catch (e) {
            void load(true); // some files moved and others did not: the folders say which
            throw e;
          }
        });
      };
      const before = libRef.current.links;
      return link(() => changes).then(async (linked) => {
        if (!linked) return;
        const what = uids.length === 0 ? "" : ` ${uids.length.toLocaleString()} ${uids.length === 1 ? "prompt" : "prompts"} moved from the Inbox.`;
        notify(`AI projects of “${project}” saved.${what}`, () => {
          void link(() => Object.fromEntries(Object.keys(changes).map((cwd) => [cwd, before[cwd] ?? null])));
          void bring(project, INBOX);
        });
        await bring(INBOX, project);
      });
    },
    [commit, enqueue, flush, link, load, notify],
  );

  const importGroups = useCallback(
    async (groups: ImportGroup[], markAsUsed: boolean) => {
      const created = await enqueue((fs, root) => importPrompts(fs, root, groups, { markUsed: markAsUsed }));
      if (!created) return 0;
      commit((l) => ({
        ...l,
        projects: [...new Set([...l.projects, ...created.map((p) => p.project)])].sort(byProject),
        prompts: [...created, ...l.prompts],
      }));
      return created.length;
    },
    [commit, enqueue],
  );

  /**
   * Add prompts typed in another tool (see useSources). `choose` is told what the library already holds and
   * returns what to add; it runs in the disk queue, so that nothing changes between the two.
   * Resolves to the number of prompts added, or to undefined when it failed (a toast says why).
   */
  const importCaptured = useCallback(
    async (choose: (holds: LibraryHolds) => CapturedPrompt[], onProgress?: (done: number, total: number) => void) => {
      return enqueue(async (fs, root) => {
        const { projects, prompts, links } = libRef.current;
        const items = choose({ known: await knownSources(fs, root), texts: new Set(prompts.map((p) => textKey(p.body))), projects, links });
        if (items.length === 0) return 0;
        const added = await addCaptured(fs, root, items, (done) => onProgress?.(done, items.length));
        commit((l) => ({
          ...l,
          projects: [...new Set([...l.projects, ...added.map((p) => p.project)])].sort(byProject),
          prompts: [...added, ...l.prompts],
        }));
        return added.length;
      });
    },
    [commit, enqueue],
  );

  const changeRoot = useCallback(
    async (path: string) => {
      await flush();
      await queue.current;
      saveRoot(path);
      rootRef.current = path;
      setRoot(path);
      selectedRef.current = null;
      setSelectedUid(null);
      libRef.current = { projects: [], prompts: [], tags: [], links: {} };
      setPhase("loading");
      try {
        await ensureLibrary(fsRef.current!, path);
        await fsRef.current!.readDir(path);
        await load(false);
      } catch (e) {
        setError(describe(e));
        setPhase("error");
      }
    },
    [flush, load],
  );

  return {
    phase,
    error,
    root,
    lib,
    selectedUid,
    focusUid,
    toast,
    dismissToast: () => setToast(null),
    notify,
    select,
    edit,
    create,
    capture,
    copy,
    markUsed,
    pin,
    tag,
    changeTags,
    removeTag,
    move,
    remove,
    addProject,
    renameProject: renameProjectTo,
    removeProject,
    mergeProjects,
    link,
    linkTo,
    importGroups,
    importCaptured,
    changeRoot,
    flush,
    rescan: () => load(true),
  };
}

export type LibraryApi = ReturnType<typeof useLibrary>;
