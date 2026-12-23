import { useCallback, useEffect, useRef, useState } from "react";
import { getFs, getHome, getSources, saveSources } from "./lib/platform";
import { readerOf, SOURCES } from "./lib/sources";
import { adopted, isExcluded, projectNamed, toolFolders, type ToolFolder } from "./lib/sources/folders";
import { automaticChoice, chosenPrompts, planImport, type ImportPlan } from "./lib/sources/plan";
import type { SourcesSettings, SourceState } from "./lib/sources/settings";
import type { SourceId, SourcePrompt } from "./lib/sources/types";
import { cleanProjectName } from "./lib/text";
import { INBOX } from "./lib/types";
import type { LibraryApi } from "./useLibrary";

/** What the review of an import shows: where the prompts would go, and how the reading went. */
export interface Review extends ImportPlan {
  /** Lines or files of the source that were not understood. */
  unreadable: number;
  /** What the reader says about what it did not read. */
  notes: string[];
  /** When the source was read, in milliseconds since epoch. */
  readAt: number;
}

/** What the review decided for the prompts of one folder. */
export interface FolderChoice {
  cwd: string;
  project: string;
  included: boolean;
}

/**
 * The automatic import goes back this far before the newest prompt it has seen: a tool can write a prompt
 * to disk some time after another one that was typed later. What was already taken is known by its `sourceId`.
 */
const OVERLAP = 60 * 60_000;

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Prompts typed in other tools (see lib/sources): which tools are read, the import that is reviewed first,
 * and the one that follows without a review. The files of the tools are only read.
 */
export function useSources({ lib, importCaptured, link }: Pick<LibraryApi, "lib" | "importCaptured" | "link">) {
  const [settings, setSettings] = useState<SourcesSettings>(getSources);
  // The tools that left a history on this machine; null until looked for.
  const [found, setFound] = useState<SourceId[] | null>(null);
  const current = useRef(settings);
  const syncing = useRef(false);
  const addToLibrary = useRef(importCaptured);
  addToLibrary.current = importCaptured;

  /** Change the settings; `current` is updated at once so an import under way sees the latest value. */
  const change = useCallback((update: (settings: SourcesSettings) => SourcesSettings) => {
    current.current = update(current.current);
    setSettings(current.current);
    saveSources(current.current);
  }, []);

  const changeSource = useCallback(
    (id: SourceId, patch: Partial<SourceState>) =>
      change((s) => ({ ...s, sources: { ...s.sources, [id]: { ...s.sources[id], ...patch } } })),
    [change],
  );

  const detect = useCallback(async () => {
    const [fs, home] = await Promise.all([getFs(), getHome()]);
    const there: SourceId[] = [];
    for (const reader of SOURCES) if (await reader.found(fs, home).catch(() => false)) there.push(reader.id);
    setFound(there);
  }, []);

  useEffect(() => {
    void detect();
  }, [detect]);

  /** Read a source and sort what it holds into folders and projects. Nothing is written. */
  const review = useCallback(
    async (id: SourceId): Promise<Review> => {
      const readAt = Date.now();
      try {
        const [fs, home] = await Promise.all([getFs(), getHome()]);
        const { prompts, unreadable, notes = [] } = await readerOf(id).read(fs, home);
        let plan: ImportPlan | undefined;
        // Adds nothing: this is how to learn what the library holds while nothing else is changing it.
        await addToLibrary.current((holds) => {
          plan = planImport(prompts, { ...holds, minLength: current.current.minLength, excluded: current.current.excluded });
          return [];
        });
        if (!plan) throw new Error("The library could not be read.");
        return { ...plan, unreadable, notes, readAt };
      } catch (e) {
        changeSource(id, { last: { at: readAt, added: 0, secrets: 0, unreadable: 0, problem: describe(e) } });
        throw e;
      }
    },
    [changeSource],
  );

  /**
   * Import what the review chose, and remember the choices: each folder is linked to its project, and the
   * folders left out stay out of later imports. Resolves to the number of prompts added, or undefined on failure.
   */
  const confirm = useCallback(
    async (id: SourceId, reviewed: Review, choices: FolderChoice[], keepImporting: boolean, onProgress?: (done: number, total: number) => void) => {
      const chosen = new Map(choices.map((choice) => [choice.cwd, choice]));
      const picked = reviewed.folders.flatMap((folder) => {
        const choice = chosen.get(folder.cwd);
        return choice?.included ? [{ project: cleanProjectName(choice.project) || INBOX, prompts: folder.prompts }] : [];
      });
      const added = await addToLibrary.current(
        (holds) => chosenPrompts(id, picked).filter((item) => !holds.known.has(item.sourceId)),
        onProgress,
      );
      if (added === undefined) return undefined;
      await link(() =>
        Object.fromEntries(choices.filter((choice) => choice.included && choice.cwd !== "").map((choice) => [choice.cwd, cleanProjectName(choice.project) || INBOX])),
      );
      change((s) => {
        let excluded = s.excluded;
        for (const choice of choices) {
          if (choice.cwd === "") continue;
          if (choice.included) {
            excluded = excluded.filter((folder) => folder !== choice.cwd);
          } else if (!isExcluded(choice.cwd, excluded)) {
            excluded = [...excluded, choice.cwd];
          }
        }
        const state: SourceState = {
          ...s.sources[id],
          enabled: true,
          auto: keepImporting,
          since: Math.max(reviewed.newest, s.sources[id].since ?? 0),
          checkedAt: reviewed.readAt,
          last: { at: Date.now(), added, secrets: reviewed.leftOut.secrets.length, unreadable: reviewed.unreadable },
        };
        return { ...s, excluded, sources: { ...s.sources, [id]: state } };
      });
      return added;
    },
    [change, link],
  );

  /** The folders that prompts were typed in, for the tools that are turned on. A tool that cannot be read is passed over. */
  const survey = useCallback(async (): Promise<ToolFolder[]> => {
    const [fs, home] = await Promise.all([getFs(), getHome()]);
    const read: { source: SourceId; prompts: SourcePrompt[] }[] = [];
    for (const reader of SOURCES) {
      if (!current.current.sources[reader.id].enabled) continue;
      const result = await reader.read(fs, home).catch(() => null);
      if (result) read.push({ source: reader.id, prompts: result.prompts });
    }
    return toolFolders(read).filter((folder) => !isExcluded(folder.cwd, current.current.excluded));
  }, []);

  /**
   * To call before `projects` change name or are merged. A folder that no project was chosen for goes to the
   * project that has its name: it is linked to it now, or it would lose it with the name.
   */
  const keepFolders = useCallback(
    async (projects: string[]) => {
      const folders = await survey().catch(() => []);
      await link(({ links }) =>
        Object.fromEntries(
          folders.flatMap(({ cwd }) => {
            const project = cwd in links ? null : projectNamed(cwd, projects);
            return project ? [[cwd, project]] : [];
          }),
        ),
      );
    },
    [link, survey],
  );

  /**
   * The import without a review, for the sources that have it on: what was typed since the last import goes
   * to the project of its folder, or to the Inbox. A source that fails says so in Settings; the others go on.
   */
  const sync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      // The choices made with a version that kept them here, by the name of the project: the projects hold them now.
      const { folders: remembered } = current.current;
      if (Object.keys(remembered).length > 0 && (await link(({ projects, links }) => adopted(remembered, projects, links)))) {
        change((s) => ({ ...s, folders: {} }));
      }
      const [fs, home] = await Promise.all([getFs(), getHome()]);
      for (const reader of SOURCES) {
        const state = current.current.sources[reader.id];
        const since = state.since;
        if (!state.enabled || !state.auto || since === undefined) continue;
        const readAt = Date.now();
        try {
          const { prompts, unreadable } = await reader.read(fs, home, { since: since - OVERLAP, modifiedSince: state.checkedAt });
          let plan: ImportPlan | undefined;
          const added =
            prompts.length === 0
              ? 0
              : await addToLibrary.current((holds) => {
                  plan = planImport(prompts, { ...holds, minLength: current.current.minLength, excluded: current.current.excluded });
                  return chosenPrompts(reader.id, automaticChoice(plan));
                });
          if (added === undefined) continue; // the library said why in a toast; the next focus tries again
          const secrets = plan?.leftOut.secrets.filter((prompt) => prompt.date > since).length ?? 0;
          changeSource(reader.id, {
            checkedAt: readAt,
            since: Math.max(since, plan?.newest ?? 0),
            // Settings tells of the last import that brought something, not of each look that found nothing.
            ...(added > 0 || secrets > 0 || state.last?.problem ? { last: { at: readAt, added, secrets, unreadable } } : {}),
          });
        } catch (e) {
          changeSource(reader.id, { last: { at: readAt, added: 0, secrets: 0, unreadable: 0, problem: describe(e) } });
        }
      }
    } finally {
      syncing.current = false;
    }
  }, [change, changeSource, link]);

  return {
    settings,
    found,
    detect,
    review,
    confirm,
    sync,
    survey,
    keepFolders,
    /** The project of each folder, as the projects hold them. */
    links: lib.links,
    setLink: (cwd: string, project: string) => link(() => ({ [cwd]: project })),
    setEnabled: (id: SourceId, enabled: boolean) => changeSource(id, { enabled }),
    setAuto: (id: SourceId, auto: boolean) => changeSource(id, { auto }),
    setMinLength: (minLength: number) => change((s) => ({ ...s, minLength })),
    setExcluded: (excluded: string[]) => change((s) => ({ ...s, excluded })),
  };
}

export type SourcesApi = ReturnType<typeof useSources>;
