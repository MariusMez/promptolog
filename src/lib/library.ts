/**
 * The prompt library on disk.
 *
 *   <root>/
 *     Inbox/                      prompts not filed yet
 *     <Project name>/             one folder per project
 *       2026-11-11 1524 first words of the prompt.txt
 *       _promptolog.json          created / used dates, the "imported" and "pinned" marks, the tags and the origin, keyed by file name
 *       _links.json               the projects of the AI tools whose prompts go here, by folder; only where there are some
 *     _tags.json                  the tags of the library: an id, a label and a colour each
 *     _trash/                     deleted prompts and projects, emptied folders of merged projects: kept until you empty it
 *
 * A prompt file contains the prompt text and nothing else.
 * Every function here is stateless: it takes the file-system adapter and the root path.
 */
import { joinPath, type FsAdapter } from "./fs/types";
import { parseTags, type Tag } from "./tags";
import { cleanProjectName, fold, isProvisionalName, slugOf, stamp, stampOf, uniqueName } from "./text";
import { INBOX, type Library, type Links, type Prompt } from "./types";

export const META_FILE = "_promptolog.json";
export const TRASH_DIR = "_trash";
/** In the root, next to the project folders: the scan only takes folders there. */
export const TAGS_FILE = "_tags.json";
/** In the folder of a project, so that it follows the project wherever its folder goes, under any name. */
export const LINKS_FILE = "_links.json";

const PROMPT_FILE = /\.(txt|md)$/i;
const isHidden = (name: string) => name.startsWith(".") || name.startsWith("_");

interface MetaEntry {
  created?: string;
  usedAt?: string | null;
  /** Present (true) only for prompts imported by pasting text: `created` is then the date of the import. */
  imported?: boolean;
  /** Present (true) only for a reusable prompt. */
  pinned?: boolean;
  /** The ids of the prompt's tags; absent when it has none. */
  tags?: string[];
  /** For a prompt typed in another tool: that tool, and what names the prompt in its history. */
  source?: string;
  sourceId?: string;
}
type MetaMap = Record<string, MetaEntry>;

interface Sidecar {
  prompts: MetaMap;
  /** `sourceId`s of prompts that were deleted from this folder: the next import must not bring them back. */
  skipped: string[];
}

/** What the sidecar keeps about a prompt. */
const entryOf = (prompt: Pick<Prompt, "created" | "usedAt" | "imported" | "pinned" | "tags" | "source" | "sourceId">): MetaEntry => ({
  created: prompt.created,
  usedAt: prompt.usedAt,
  ...(prompt.imported ? { imported: true } : {}),
  ...(prompt.pinned ? { pinned: true } : {}),
  ...(prompt.tags.length > 0 ? { tags: prompt.tags } : {}),
  ...(prompt.source ? { source: prompt.source } : {}),
  ...(prompt.sourceId ? { sourceId: prompt.sourceId } : {}),
});

/** File names are compared in NFC so that names survive sync tools that re-encode accents. */
const key = (fileName: string) => fileName.normalize("NFC");

let uidCounter = 0;
const nextUid = () => `p${++uidCounter}`;

export const byProject = (a: string, b: string) =>
  a === INBOX ? -1 : b === INBOX ? 1 : a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/* ---------- metadata sidecar ---------- */

async function readSidecar(fs: FsAdapter, dir: string): Promise<Sidecar> {
  try {
    const raw = JSON.parse(await fs.readTextFile(joinPath(dir, META_FILE)));
    const prompts: MetaMap = {};
    if (raw && typeof raw.prompts === "object" && raw.prompts) {
      for (const [name, entry] of Object.entries(raw.prompts)) {
        if (entry && typeof entry === "object") prompts[key(name)] = entry as MetaEntry;
      }
    }
    const skipped = raw && Array.isArray(raw.skipped) ? raw.skipped.filter((id: unknown) => typeof id === "string") : [];
    return { prompts, skipped };
  } catch {
    return { prompts: {}, skipped: [] }; // no sidecar yet, or unreadable: every prompt counts as "to use"
  }
}

async function writeSidecar(fs: FsAdapter, dir: string, sidecar: Sidecar): Promise<void> {
  const sorted: MetaMap = {};
  for (const name of Object.keys(sidecar.prompts).sort()) sorted[name] = sidecar.prompts[name];
  const skipped = [...new Set(sidecar.skipped)].sort();
  const content = { version: 1, prompts: sorted, ...(skipped.length > 0 ? { skipped } : {}) };
  await fs.writeTextFile(joinPath(dir, META_FILE), JSON.stringify(content, null, 2) + "\n");
}

/** The `sourceId`s a sidecar knows of: those of its prompts, and of the ones deleted from its folder. */
const sourceIdsOf = (sidecar: Sidecar) => [
  ...Object.values(sidecar.prompts).flatMap((entry) => (typeof entry.sourceId === "string" ? [entry.sourceId] : [])),
  ...sidecar.skipped,
];

/** Read-modify-write, one at a time per folder so two updates never overwrite each other. */
const metaQueues = new Map<string, Promise<unknown>>();
function updateMeta(fs: FsAdapter, dir: string, change: (meta: MetaMap, sidecar: Sidecar) => void): Promise<void> {
  const run = async () => {
    const sidecar = await readSidecar(fs, dir);
    change(sidecar.prompts, sidecar);
    await writeSidecar(fs, dir, sidecar);
  };
  const next = (metaQueues.get(dir) ?? Promise.resolve()).then(run, run);
  metaQueues.set(dir, next.catch(() => undefined));
  return next;
}

/* ---------- tags ---------- */

/** The tags of the library. None while the file is not there, or cannot be read. */
export async function readTags(fs: FsAdapter, root: string): Promise<Tag[]> {
  try {
    return parseTags(JSON.parse(await fs.readTextFile(joinPath(root, TAGS_FILE))));
  } catch {
    return [];
  }
}

export async function writeTags(fs: FsAdapter, root: string, tags: Tag[]): Promise<void> {
  await fs.mkdir(root);
  await fs.writeTextFile(joinPath(root, TAGS_FILE), JSON.stringify({ version: 1, tags }, null, 2) + "\n");
}

/** Give a prompt these tags, by their ids, in place of the ones it had. */
export async function setTags(fs: FsAdapter, root: string, prompt: Prompt, tags: string[]): Promise<Prompt> {
  const ids = [...new Set(tags)];
  await updateMeta(fs, joinPath(root, prompt.project), (meta) => {
    const { tags: _were, ...entry } = { ...entryOf(prompt), ...meta[key(prompt.fileName)] };
    meta[key(prompt.fileName)] = ids.length > 0 ? { ...entry, tags: ids } : entry;
  });
  return { ...prompt, tags: ids };
}

/**
 * Delete a tag: it leaves the tags of the library, then every prompt that had it.
 * Only the sidecars that name it are written again.
 */
export async function deleteTag(fs: FsAdapter, root: string, id: string): Promise<Tag[]> {
  const tags = (await readTags(fs, root)).filter((tag) => tag.id !== id);
  await writeTags(fs, root, tags);
  const has = (entry: MetaEntry) => Array.isArray(entry.tags) && entry.tags.includes(id);
  for (const project of await projectNames(fs, root)) {
    if (isHidden(project)) continue;
    const dir = joinPath(root, project);
    if (!Object.values((await readSidecar(fs, dir)).prompts).some(has)) continue;
    await updateMeta(fs, dir, (meta) => {
      for (const [name, entry] of Object.entries(meta)) {
        if (!has(entry)) continue;
        const { tags: were = [], ...rest } = entry;
        const left = were.filter((tag) => tag !== id);
        meta[name] = left.length > 0 ? { ...rest, tags: left } : rest;
      }
    });
  }
  return tags;
}

/* ---------- links to the projects of the AI tools ---------- */

/** The folders of the AI tools whose prompts go to the project in `dir`. */
async function linksIn(fs: FsAdapter, dir: string): Promise<string[]> {
  try {
    const { links } = JSON.parse(await fs.readTextFile(joinPath(dir, LINKS_FILE)));
    return Array.isArray(links) ? links.filter((link) => typeof link === "string" && link !== "") : [];
  } catch {
    return []; // most projects have no such file
  }
}

const writeLinks = (fs: FsAdapter, dir: string, links: string[]) =>
  fs.writeTextFile(joinPath(dir, LINKS_FILE), JSON.stringify({ version: 1, links: [...new Set(links)].sort() }, null, 2) + "\n");

/** Every link of the library. When a folder copied by hand makes two projects claim the same one, the Inbox gives way. */
export async function readLinks(fs: FsAdapter, root: string): Promise<Links> {
  const links: Links = {};
  const projects = (await projectNames(fs, root)).filter((name) => !isHidden(name)).sort(byProject);
  for (const project of [...projects.filter((name) => name !== INBOX), INBOX]) {
    for (const link of await linksIn(fs, joinPath(root, project))) links[link] ??= project;
  }
  return links;
}

/**
 * Say which project takes the prompts of these folders, instead of the one that did; null for none in particular.
 * A project that does not exist yet is created. Only the files that change are written.
 */
export async function linkFolders(fs: FsAdapter, root: string, changes: Record<string, string | null>): Promise<Links> {
  const projects = (await projectNames(fs, root)).filter((name) => !isHidden(name));
  const wanted = new Map<string, string | null>();
  for (const [link, name] of Object.entries(changes)) {
    if (name === null) {
      wanted.set(link, null);
      continue;
    }
    const clean = cleanProjectName(name) || INBOX;
    const project = projects.find((other) => fold(other) === fold(clean)) ?? clean;
    if (!projects.includes(project)) {
      await fs.mkdir(joinPath(root, project));
      projects.push(project);
    }
    wanted.set(link, project);
  }
  for (const project of projects) {
    const dir = joinPath(root, project);
    const were = await linksIn(fs, dir);
    const kept = were.filter((link) => !wanted.has(link) || wanted.get(link) === project);
    const added = [...wanted].filter(([link, to]) => to === project && !were.includes(link)).map(([link]) => link);
    if (added.length > 0 || kept.length < were.length) await writeLinks(fs, dir, [...kept, ...added]);
  }
  return readLinks(fs, root);
}

/* ---------- reading ---------- */

/** Run `task` over `items`, at most `limit` at a time (keeps open-file count low). */
async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Make sure the root folder and the Inbox exist. */
export async function ensureLibrary(fs: FsAdapter, root: string): Promise<void> {
  await fs.mkdir(joinPath(root, INBOX));
}

/**
 * Read every project folder and every prompt in it.
 * Pass the previous prompts to keep their `uid`s, so the open editor is not reset.
 */
export async function scanLibrary(fs: FsAdapter, root: string, previous: Prompt[] = []): Promise<Library> {
  await ensureLibrary(fs, root);
  const uids = new Map(previous.map((p) => [p.id, p.uid]));
  const [top, tags, links] = await Promise.all([fs.readDir(root), readTags(fs, root), readLinks(fs, root)]);
  const projects = top
    .filter((e) => e.isDirectory && !isHidden(e.name))
    .map((e) => e.name)
    .sort(byProject);

  const files: { project: string; dir: string; fileName: string; meta: MetaMap }[] = [];
  for (const project of projects) {
    const dir = joinPath(root, project);
    const [entries, { prompts: meta }] = await Promise.all([fs.readDir(dir), readSidecar(fs, dir)]);
    for (const e of entries) {
      if (e.isFile && !isHidden(e.name) && PROMPT_FILE.test(e.name)) {
        files.push({ project, dir, fileName: e.name, meta });
      }
    }
  }

  const read = await mapLimit(files, 12, async ({ project, dir, fileName, meta }): Promise<Prompt | null> => {
    try {
      const path = joinPath(dir, fileName);
      const [body, info] = await Promise.all([fs.readTextFile(path), fs.stat(path)]);
      const entry = meta[key(fileName)] ?? {};
      const mtime = info.mtime ?? Date.now();
      const id = `${project}/${fileName}`;
      return {
        uid: uids.get(id) ?? nextUid(),
        id,
        project,
        fileName,
        body: body.replace(/\r\n?/g, "\n"),
        // Without a sidecar entry, the time in the file name is a better witness than the file system:
        // a sync tool or a copy resets the file's own dates.
        created: entry.created ?? (stampOf(fileName) ?? new Date(info.birthtime ?? mtime)).toISOString(),
        imported: entry.imported === true,
        updated: new Date(mtime).toISOString(),
        usedAt: entry.usedAt ?? null,
        pinned: entry.pinned === true,
        tags: Array.isArray(entry.tags) ? entry.tags.filter((id): id is string => typeof id === "string") : [],
        ...(typeof entry.source === "string" ? { source: entry.source } : {}),
        ...(typeof entry.sourceId === "string" ? { sourceId: entry.sourceId } : {}),
      };
    } catch {
      return null; // unreadable (binary, wrong encoding, vanished during scan): leave it alone
    }
  });

  return { projects, prompts: read.filter((p): p is Prompt => p !== null), tags, links };
}

/* ---------- writing ---------- */

export interface NewPromptOptions {
  created?: Date;
  usedAt?: string | null;
  /** The text was written elsewhere, at a time nobody recorded (imports). */
  imported?: boolean;
  /** A reusable prompt from the start (a wording that an import found several times). */
  pinned?: boolean;
  /** The ids of the tags it starts with: those of the list it was written in. */
  tags?: string[];
  /** Name the file after its first line right away (imports). Otherwise it gets a timestamp name first. */
  named?: boolean;
}

export async function createPrompt(
  fs: FsAdapter,
  root: string,
  project: string,
  body = "",
  options: NewPromptOptions = {},
): Promise<Prompt> {
  const created = options.created ?? new Date();
  const usedAt = options.usedAt ?? null;
  const imported = options.imported ?? false;
  const dir = joinPath(root, project);
  await fs.mkdir(dir);
  const taken = (await fs.readDir(dir)).map((e) => e.name);
  const slug = options.named ? slugOf(body) : "";
  const fileName = uniqueName(`${stamp(created)}${slug ? " " + slug : ""}.txt`, taken);
  await fs.writeTextFile(joinPath(dir, fileName), body);
  const prompt: Prompt = {
    uid: nextUid(),
    id: `${project}/${fileName}`,
    project,
    fileName,
    body,
    created: created.toISOString(),
    imported,
    updated: created.toISOString(),
    usedAt,
    pinned: options.pinned ?? false,
    tags: [...new Set(options.tags ?? [])],
  };
  await updateMeta(fs, dir, (meta) => {
    meta[key(fileName)] = entryOf(prompt);
  });
  return prompt;
}

export async function savePrompt(fs: FsAdapter, root: string, prompt: Prompt, body: string): Promise<Prompt> {
  await fs.writeTextFile(joinPath(root, prompt.project, prompt.fileName), body);
  return { ...prompt, body, updated: new Date().toISOString() };
}

/**
 * Give a prompt its lasting file name, taken from its first line.
 * Done once, when you leave the prompt; later edits do not rename the file.
 */
export async function finalizeName(fs: FsAdapter, root: string, prompt: Prompt): Promise<Prompt> {
  if (!isProvisionalName(prompt.fileName)) return prompt;
  const slug = slugOf(prompt.body);
  if (!slug) return prompt;
  const dir = joinPath(root, prompt.project);
  const taken = (await fs.readDir(dir)).map((e) => e.name).filter((n) => n !== prompt.fileName);
  const fileName = uniqueName(`${prompt.fileName.slice(0, 15)} ${slug}.txt`, taken);
  await fs.rename(joinPath(dir, prompt.fileName), joinPath(dir, fileName));
  await updateMeta(fs, dir, (meta) => {
    const entry = meta[key(prompt.fileName)];
    delete meta[key(prompt.fileName)];
    meta[key(fileName)] = entry ?? entryOf(prompt);
  });
  return { ...prompt, fileName, id: `${prompt.project}/${fileName}` };
}

/** Remove a prompt that was opened and left empty. Returns true when it was removed. */
export async function discardIfEmpty(fs: FsAdapter, root: string, prompt: Prompt): Promise<boolean> {
  if (prompt.body.trim() !== "") return false;
  const dir = joinPath(root, prompt.project);
  await fs.remove(joinPath(dir, prompt.fileName));
  await updateMeta(fs, dir, (meta, sidecar) => {
    delete meta[key(prompt.fileName)];
    if (prompt.sourceId) sidecar.skipped.push(prompt.sourceId);
  });
  return true;
}

export async function setUsed(fs: FsAdapter, root: string, prompt: Prompt, usedAt: string | null): Promise<Prompt> {
  await updateMeta(fs, joinPath(root, prompt.project), (meta) => {
    meta[key(prompt.fileName)] = { ...entryOf(prompt), ...meta[key(prompt.fileName)], usedAt };
  });
  return { ...prompt, usedAt };
}

/** Make a prompt reusable, or an ordinary prompt again. Its used date is left as it is. */
export async function setPinned(fs: FsAdapter, root: string, prompt: Prompt, pinned: boolean): Promise<Prompt> {
  await updateMeta(fs, joinPath(root, prompt.project), (meta) => {
    const { pinned: _was, ...entry } = { ...entryOf(prompt), ...meta[key(prompt.fileName)] };
    meta[key(prompt.fileName)] = pinned ? { ...entry, pinned: true } : entry;
  });
  return { ...prompt, pinned };
}

export const movePrompt = async (fs: FsAdapter, root: string, prompt: Prompt, toProject: string): Promise<Prompt> =>
  (await movePrompts(fs, root, [prompt], toProject))[0];

/** Move prompts, from any projects, to one: the folder that takes them is listed once, and each sidecar written once. */
export async function movePrompts(fs: FsAdapter, root: string, prompts: Prompt[], toProject: string): Promise<Prompt[]> {
  if (prompts.every((prompt) => prompt.project === toProject)) return prompts;
  const to = joinPath(root, toProject);
  await fs.mkdir(to);
  const taken = (await fs.readDir(to)).map((e) => e.name);
  // As in `mergeProject`: the whole list is only gone through for a name that is taken.
  const folded = new Set(taken.map((name) => fold(key(name))));
  const moved = new Map<Prompt, Prompt>();
  try {
    for (const prompt of prompts) {
      if (prompt.project === toProject) continue;
      const fileName = folded.has(fold(key(prompt.fileName))) ? uniqueName(prompt.fileName, taken) : prompt.fileName;
      await fs.rename(joinPath(root, prompt.project, prompt.fileName), joinPath(to, fileName));
      taken.push(fileName);
      folded.add(fold(key(fileName)));
      moved.set(prompt, { ...prompt, project: toProject, fileName, id: `${toProject}/${fileName}` });
    }
  } finally {
    // Also when a file could not be moved: those that were keep their dates.
    for (const from of new Set([...moved.keys()].map((prompt) => prompt.project))) {
      await updateMeta(fs, joinPath(root, from), (meta) => {
        for (const prompt of moved.keys()) if (prompt.project === from) delete meta[key(prompt.fileName)];
      });
    }
    if (moved.size > 0) {
      await updateMeta(fs, to, (meta) => {
        for (const prompt of moved.values()) meta[key(prompt.fileName)] = entryOf(prompt);
      });
    }
  }
  return prompts.map((prompt) => moved.get(prompt) ?? prompt);
}

export interface TrashedPrompt {
  prompt: Prompt;
  /** Where the file went, relative to the root. */
  trashPath: string;
}

/**
 * Delete = move to `_trash/<project>/`. Nothing is erased by the app.
 * A prompt that came from another tool is remembered as skipped, so that the next import leaves it out.
 */
export async function trashPrompt(fs: FsAdapter, root: string, prompt: Prompt): Promise<TrashedPrompt> {
  const dir = joinPath(root, prompt.project);
  const trashDir = joinPath(root, TRASH_DIR, prompt.project);
  await fs.mkdir(trashDir);
  const fileName = uniqueName(
    prompt.fileName,
    (await fs.readDir(trashDir)).map((e) => e.name),
  );
  await fs.rename(joinPath(dir, prompt.fileName), joinPath(trashDir, fileName));
  await updateMeta(fs, dir, (meta, sidecar) => {
    delete meta[key(prompt.fileName)];
    if (prompt.sourceId) sidecar.skipped.push(prompt.sourceId);
  });
  return { prompt, trashPath: joinPath(TRASH_DIR, prompt.project, fileName) };
}

export async function restorePrompt(fs: FsAdapter, root: string, trashed: TrashedPrompt): Promise<Prompt> {
  const { prompt } = trashed;
  const dir = joinPath(root, prompt.project);
  await fs.mkdir(dir);
  const fileName = uniqueName(
    prompt.fileName,
    (await fs.readDir(dir)).map((e) => e.name),
  );
  await fs.rename(joinPath(root, trashed.trashPath), joinPath(dir, fileName));
  await updateMeta(fs, dir, (meta, sidecar) => {
    meta[key(fileName)] = entryOf(prompt);
    sidecar.skipped = sidecar.skipped.filter((id) => id !== prompt.sourceId);
  });
  return { ...prompt, fileName, id: `${prompt.project}/${fileName}` };
}

/* ---------- projects ---------- */

async function projectNames(fs: FsAdapter, root: string): Promise<string[]> {
  await ensureLibrary(fs, root);
  return (await fs.readDir(root)).filter((e) => e.isDirectory).map((e) => e.name);
}

export async function createProject(fs: FsAdapter, root: string, name: string): Promise<string> {
  const clean = cleanProjectName(name);
  if (!clean) throw new Error("Give the project a name.");
  const existing = (await projectNames(fs, root)).find((n) => fold(n) === fold(clean));
  if (existing) throw new Error(`A project named “${existing}” already exists.`);
  await fs.mkdir(joinPath(root, clean));
  return clean;
}

export async function renameProject(fs: FsAdapter, root: string, from: string, to: string): Promise<string> {
  const clean = cleanProjectName(to);
  if (!clean) throw new Error("Give the project a name.");
  if (from === INBOX) throw new Error("The Inbox cannot be renamed.");
  if (clean === from) return from;
  const clash = (await projectNames(fs, root)).find((n) => n !== from && fold(n) === fold(clean));
  if (clash) throw new Error(`A project named “${clash}” already exists.`);
  await fs.rename(joinPath(root, from), joinPath(root, clean));
  return clean;
}

export interface TrashedProject {
  /** The name the project had. */
  project: string;
  /** Where its folder went, relative to the root. */
  trashPath: string;
}

/**
 * Delete a project = move its folder to `_trash/`, with every file in it and its sidecar.
 * Nothing is erased, and moving the folder back brings the project back as it was.
 * What it held from other tools is remembered as skipped by the Inbox, the one folder that is always there.
 */
export async function trashProject(fs: FsAdapter, root: string, project: string): Promise<TrashedProject> {
  if (project === INBOX) throw new Error("The Inbox cannot be deleted.");
  const sourceIds = sourceIdsOf(await readSidecar(fs, joinPath(root, project)));
  const trashPath = await folderToTrash(fs, root, project);
  if (sourceIds.length > 0) {
    await updateMeta(fs, joinPath(root, INBOX), (_meta, sidecar) => {
      sidecar.skipped.push(...sourceIds);
    });
  }
  return { project, trashPath };
}

/** Move the folder of a project into `_trash/`. Returns where it went, relative to the root. */
async function folderToTrash(fs: FsAdapter, root: string, project: string): Promise<string> {
  const trash = joinPath(root, TRASH_DIR);
  await fs.mkdir(trash);
  // Prompts deleted one by one from this project already have a folder of its name there.
  const name = uniqueName(
    project,
    (await fs.readDir(trash)).map((e) => e.name),
    true,
  );
  await fs.rename(joinPath(root, project), joinPath(trash, name));
  return joinPath(TRASH_DIR, name);
}

/** Undo `trashProject`. Returns the project's name: a new one if another project took the old one meanwhile. */
export async function restoreProject(fs: FsAdapter, root: string, trashed: TrashedProject): Promise<string> {
  const name = uniqueName(trashed.project, await projectNames(fs, root), true);
  const taken = await readLinks(fs, root);
  await fs.rename(joinPath(root, trashed.trashPath), joinPath(root, name));
  // A folder of an AI tool given to another project meanwhile stays with it.
  const links = await linksIn(fs, joinPath(root, name));
  if (links.some((link) => link in taken)) await writeLinks(fs, joinPath(root, name), links.filter((link) => !(link in taken)));
  const back = new Set(sourceIdsOf(await readSidecar(fs, joinPath(root, name))));
  if (back.size > 0) {
    await updateMeta(fs, joinPath(root, INBOX), (_meta, sidecar) => {
      sidecar.skipped = sidecar.skipped.filter((id) => !back.has(id));
    });
  }
  return name;
}

/** A file or a folder that changed project: the name it had, and the one it has in the project that took it. */
export interface MovedFile {
  from: string;
  to: string;
}

export interface MergedProject {
  /** The name the project had. */
  project: string;
  /** The project that took what it held. */
  into: string;
  /** Where its emptied folder went, relative to the root. */
  trashPath: string;
  moved: MovedFile[];
}

/**
 * Merge a project into another: everything the scan can see in its folder moves to the folder of `into`,
 * the prompts with their dates and their origin, under another name when theirs is taken there.
 * What it remembered as deleted goes along, so that the next import still leaves it out, and so do its links:
 * what is typed later in the projects of the AI tools it stood for goes to `into`.
 * The emptied folder then goes to `_trash/` with its sidecar: `unmergeProject` starts from it.
 */
export async function mergeProject(fs: FsAdapter, root: string, project: string, into: string): Promise<MergedProject> {
  if (project === INBOX) throw new Error("The Inbox cannot be merged into a project.");
  if (project === into) throw new Error("A project cannot be merged into itself.");
  const from = joinPath(root, project);
  const to = joinPath(root, into);
  await fs.mkdir(to);
  const entries = (await fs.readDir(from)).filter((e) => !isHidden(e.name));
  const sidecar = await readSidecar(fs, from);
  const taken = (await fs.readDir(to)).map((e) => e.name);
  // Two projects seldom hold a file of the same name: only then is the whole list gone through for a free one.
  const folded = new Set(taken.map((name) => fold(key(name))));

  const moved: MovedFile[] = [];
  try {
    for (const entry of entries) {
      const name = folded.has(fold(key(entry.name))) ? uniqueName(entry.name, taken, entry.isDirectory) : entry.name;
      await fs.rename(joinPath(from, entry.name), joinPath(to, name));
      taken.push(name);
      folded.add(fold(key(name)));
      moved.push({ from: entry.name, to: name });
    }
  } finally {
    // Also when a file could not be moved: those that were keep their dates.
    if (moved.length > 0 || sidecar.skipped.length > 0) {
      await updateMeta(fs, to, (meta, target) => {
        for (const file of moved) {
          const entry = sidecar.prompts[key(file.from)];
          if (entry) meta[key(file.to)] = entry;
        }
        target.skipped.push(...sidecar.skipped);
      });
    }
  }
  const links = await linksIn(fs, from);
  if (links.length > 0) await writeLinks(fs, to, [...(await linksIn(fs, to)), ...links]);
  return { project, into, trashPath: await folderToTrash(fs, root, project), moved };
}

/**
 * Undo `mergeProject`: the folder comes back from `_trash/`, and what it held returns to it, with the state
 * it has now. A file renamed or deleted since the merge stays where it is.
 * Returns the project's name, a new one if another project took the old one meanwhile, and what went back.
 */
export async function unmergeProject(
  fs: FsAdapter,
  root: string,
  merged: MergedProject,
): Promise<{ project: string; moved: MovedFile[] }> {
  const project = uniqueName(merged.project, await projectNames(fs, root), true);
  await fs.rename(joinPath(root, merged.trashPath), joinPath(root, project));
  const from = joinPath(root, merged.into);
  const to = joinPath(root, project);
  const there = new Set((await fs.readDir(from)).map((e) => key(e.name)));

  const moved: MovedFile[] = [];
  const entries: MetaMap = {};
  try {
    for (const file of merged.moved) {
      if (!there.has(key(file.to))) continue;
      await fs.rename(joinPath(from, file.to), joinPath(to, file.from));
      moved.push(file);
    }
  } finally {
    if (moved.length > 0) {
      await updateMeta(fs, from, (meta) => {
        for (const file of moved) {
          if (meta[key(file.to)]) entries[key(file.from)] = meta[key(file.to)];
          delete meta[key(file.to)];
        }
      });
      await updateMeta(fs, to, (meta) => {
        Object.assign(meta, entries);
      });
    }
  }
  // Its links come back too, but for those given to a third project since.
  const links = await linksIn(fs, to);
  if (links.length > 0) {
    const held = await linksIn(fs, from);
    await writeLinks(fs, to, links.filter((link) => held.includes(link)));
    await writeLinks(fs, from, held.filter((link) => !links.includes(link)));
  }
  return { project, moved };
}

/* ---------- import ---------- */

export interface ImportGroup {
  project: string;
  /**
   * Prompt texts with their position in the original paste, so history keeps its order.
   * `pinned` is for a wording the import found several times and that is kept as a reusable prompt.
   */
  items: { body: string; order: number; pinned?: boolean }[];
}

/**
 * Create one prompt per pasted text, in the given projects.
 * The last prompt of the paste becomes the newest, as it was in the source.
 * Their dates are those of the import, so they are marked `imported` and stay out of the activity figures.
 * A reusable prompt is never marked as used: it is there to be copied again.
 */
export async function importPrompts(
  fs: FsAdapter,
  root: string,
  groups: ImportGroup[],
  options: { markUsed: boolean; now?: Date },
): Promise<Prompt[]> {
  const now = options.now ?? new Date();
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const base = now.getTime() - total * 1000;
  const created: Prompt[] = [];
  for (const group of groups) {
    const project = cleanProjectName(group.project) || INBOX;
    for (const item of group.items) {
      created.push(
        await createPrompt(fs, root, project, item.body, {
          created: new Date(base + item.order * 1000),
          usedAt: options.markUsed && !item.pinned ? now.toISOString() : null,
          imported: true,
          pinned: item.pinned,
          named: true,
        }),
      );
    }
  }
  return created;
}

/* ---------- prompts typed in other tools (see lib/sources) ---------- */

export interface CapturedPrompt {
  project: string;
  body: string;
  /** When it was typed in the tool it comes from. */
  created: Date;
  /** That tool, for example `claude-code`. */
  source: string;
  sourceId: string;
}

/**
 * Add prompts typed in another tool, many at a time: each folder is listed once and its sidecar written once.
 * They keep the date they were written, so the activity figures count them, and arrive as used:
 * they were sent the moment they were typed. `onProgress` is told how many files are written so far.
 */
export async function addCaptured(
  fs: FsAdapter,
  root: string,
  items: CapturedPrompt[],
  onProgress?: (done: number) => void,
): Promise<Prompt[]> {
  const existing = (await projectNames(fs, root)).filter((name) => !isHidden(name));
  const byFolder = new Map<string, CapturedPrompt[]>();
  for (const item of items) {
    const clean = cleanProjectName(item.project) || INBOX;
    // "facturo" goes to the folder "Facturo": on most disks they are the same folder anyway.
    const project = existing.find((name) => fold(name) === fold(clean)) ?? clean;
    if (!existing.includes(project)) existing.push(project);
    byFolder.set(project, [...(byFolder.get(project) ?? []), item]);
  }

  const added: Prompt[] = [];
  let done = 0;
  for (const [project, list] of byFolder) {
    const dir = joinPath(root, project);
    await fs.mkdir(dir);
    // Two names can only clash when they start with the same minute: each new one is compared with those alone.
    const sameMinute = new Map<string, string[]>();
    const namesAt = (minute: string) => {
      if (!sameMinute.has(minute)) sameMinute.set(minute, []);
      return sameMinute.get(minute)!;
    };
    for (const entry of await fs.readDir(dir)) namesAt(entry.name.slice(0, 15)).push(entry.name);

    const prompts = list.map((item): Prompt => {
      const minute = stamp(item.created);
      const slug = slugOf(item.body);
      const fileName = uniqueName(`${minute}${slug ? " " + slug : ""}.txt`, namesAt(minute));
      namesAt(minute).push(fileName);
      const at = item.created.toISOString();
      return {
        uid: nextUid(),
        id: `${project}/${fileName}`,
        project,
        fileName,
        body: item.body,
        created: at,
        imported: false,
        updated: at,
        usedAt: at,
        pinned: false,
        tags: [],
        source: item.source,
        sourceId: item.sourceId,
      };
    });
    await mapLimit(prompts, 12, async (prompt) => {
      await fs.writeTextFile(joinPath(dir, prompt.fileName), prompt.body);
      onProgress?.(++done);
    });
    await updateMeta(fs, dir, (meta) => {
      for (const prompt of prompts) meta[key(prompt.fileName)] = entryOf(prompt);
    });
    added.push(...prompts);
  }
  return added;
}

/** The `sourceId`s an import must leave out: those of the prompts already here, and of the ones deleted since. */
export async function knownSources(fs: FsAdapter, root: string): Promise<Set<string>> {
  const known = new Set<string>();
  for (const project of await projectNames(fs, root)) {
    if (isHidden(project)) continue;
    for (const id of sourceIdsOf(await readSidecar(fs, joinPath(root, project)))) known.add(id);
  }
  return known;
}
