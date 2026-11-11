/**
 * The prompt library on disk.
 *
 *   <root>/
 *     Inbox/                      prompts not filed yet
 *     <Project name>/             one folder per project
 *       2026-11-11 1524 first words of the prompt.txt
 *       _promptolog.json          created / used dates and the "imported" mark, keyed by file name
 *     _trash/                     deleted prompts and projects, kept until you empty it
 *
 * A prompt file contains the prompt text and nothing else.
 * Every function here is stateless: it takes the file-system adapter and the root path.
 */
import { joinPath, type FsAdapter } from "./fs/types";
import { cleanProjectName, fold, isProvisionalName, slugOf, stamp, stampOf, uniqueName } from "./text";
import { INBOX, type Library, type Prompt } from "./types";

export const META_FILE = "_promptolog.json";
export const TRASH_DIR = "_trash";

const PROMPT_FILE = /\.(txt|md)$/i;
const isHidden = (name: string) => name.startsWith(".") || name.startsWith("_");

interface MetaEntry {
  created?: string;
  usedAt?: string | null;
  /** Present (true) only for imported prompts: `created` is then the date of the import. */
  imported?: boolean;
}
type MetaMap = Record<string, MetaEntry>;

/** What the sidecar keeps about a prompt. */
const entryOf = (prompt: Pick<Prompt, "created" | "usedAt" | "imported">): MetaEntry => ({
  created: prompt.created,
  usedAt: prompt.usedAt,
  ...(prompt.imported ? { imported: true } : {}),
});

/** File names are compared in NFC so that names survive sync tools that re-encode accents. */
const key = (fileName: string) => fileName.normalize("NFC");

let uidCounter = 0;
const nextUid = () => `p${++uidCounter}`;

export const byProject = (a: string, b: string) =>
  a === INBOX ? -1 : b === INBOX ? 1 : a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/* ---------- metadata sidecar ---------- */

async function readMeta(fs: FsAdapter, dir: string): Promise<MetaMap> {
  try {
    const raw = JSON.parse(await fs.readTextFile(joinPath(dir, META_FILE)));
    const out: MetaMap = {};
    if (raw && typeof raw.prompts === "object" && raw.prompts) {
      for (const [name, entry] of Object.entries(raw.prompts)) {
        if (entry && typeof entry === "object") out[key(name)] = entry as MetaEntry;
      }
    }
    return out;
  } catch {
    return {}; // no sidecar yet, or unreadable: every prompt counts as "to use"
  }
}

async function writeMeta(fs: FsAdapter, dir: string, meta: MetaMap): Promise<void> {
  const sorted: MetaMap = {};
  for (const name of Object.keys(meta).sort()) sorted[name] = meta[name];
  await fs.writeTextFile(joinPath(dir, META_FILE), JSON.stringify({ version: 1, prompts: sorted }, null, 2) + "\n");
}

/** Read-modify-write, one at a time per folder so two updates never overwrite each other. */
const metaQueues = new Map<string, Promise<unknown>>();
function updateMeta(fs: FsAdapter, dir: string, change: (meta: MetaMap) => void): Promise<void> {
  const run = async () => {
    const meta = await readMeta(fs, dir);
    change(meta);
    await writeMeta(fs, dir, meta);
  };
  const next = (metaQueues.get(dir) ?? Promise.resolve()).then(run, run);
  metaQueues.set(dir, next.catch(() => undefined));
  return next;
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
  const top = await fs.readDir(root);
  const projects = top
    .filter((e) => e.isDirectory && !isHidden(e.name))
    .map((e) => e.name)
    .sort(byProject);

  const files: { project: string; dir: string; fileName: string; meta: MetaMap }[] = [];
  for (const project of projects) {
    const dir = joinPath(root, project);
    const [entries, meta] = await Promise.all([fs.readDir(dir), readMeta(fs, dir)]);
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
      };
    } catch {
      return null; // unreadable (binary, wrong encoding, vanished during scan): leave it alone
    }
  });

  return { projects, prompts: read.filter((p): p is Prompt => p !== null) };
}

/* ---------- writing ---------- */

export interface NewPromptOptions {
  created?: Date;
  usedAt?: string | null;
  /** The text was written elsewhere, at a time nobody recorded (imports). */
  imported?: boolean;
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
  await updateMeta(fs, dir, (meta) => {
    delete meta[key(prompt.fileName)];
  });
  return true;
}

export async function setUsed(fs: FsAdapter, root: string, prompt: Prompt, usedAt: string | null): Promise<Prompt> {
  await updateMeta(fs, joinPath(root, prompt.project), (meta) => {
    meta[key(prompt.fileName)] = { ...entryOf(prompt), ...meta[key(prompt.fileName)], usedAt };
  });
  return { ...prompt, usedAt };
}

export async function movePrompt(fs: FsAdapter, root: string, prompt: Prompt, toProject: string): Promise<Prompt> {
  if (toProject === prompt.project) return prompt;
  const from = joinPath(root, prompt.project);
  const to = joinPath(root, toProject);
  await fs.mkdir(to);
  const fileName = uniqueName(
    prompt.fileName,
    (await fs.readDir(to)).map((e) => e.name),
  );
  await fs.rename(joinPath(from, prompt.fileName), joinPath(to, fileName));
  await updateMeta(fs, from, (meta) => {
    delete meta[key(prompt.fileName)];
  });
  await updateMeta(fs, to, (meta) => {
    meta[key(fileName)] = entryOf(prompt);
  });
  return { ...prompt, project: toProject, fileName, id: `${toProject}/${fileName}` };
}

export interface TrashedPrompt {
  prompt: Prompt;
  /** Where the file went, relative to the root. */
  trashPath: string;
}

/** Delete = move to `_trash/<project>/`. Nothing is erased by the app. */
export async function trashPrompt(fs: FsAdapter, root: string, prompt: Prompt): Promise<TrashedPrompt> {
  const dir = joinPath(root, prompt.project);
  const trashDir = joinPath(root, TRASH_DIR, prompt.project);
  await fs.mkdir(trashDir);
  const fileName = uniqueName(
    prompt.fileName,
    (await fs.readDir(trashDir)).map((e) => e.name),
  );
  await fs.rename(joinPath(dir, prompt.fileName), joinPath(trashDir, fileName));
  await updateMeta(fs, dir, (meta) => {
    delete meta[key(prompt.fileName)];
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
  await updateMeta(fs, dir, (meta) => {
    meta[key(fileName)] = entryOf(prompt);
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
 */
export async function trashProject(fs: FsAdapter, root: string, project: string): Promise<TrashedProject> {
  if (project === INBOX) throw new Error("The Inbox cannot be deleted.");
  const trash = joinPath(root, TRASH_DIR);
  await fs.mkdir(trash);
  // Prompts deleted one by one from this project already have a folder of its name there.
  const name = uniqueName(
    project,
    (await fs.readDir(trash)).map((e) => e.name),
    true,
  );
  await fs.rename(joinPath(root, project), joinPath(trash, name));
  return { project, trashPath: joinPath(TRASH_DIR, name) };
}

/** Undo `trashProject`. Returns the project's name: a new one if another project took the old one meanwhile. */
export async function restoreProject(fs: FsAdapter, root: string, trashed: TrashedProject): Promise<string> {
  const name = uniqueName(trashed.project, await projectNames(fs, root), true);
  await fs.rename(joinPath(root, trashed.trashPath), joinPath(root, name));
  return name;
}

/* ---------- import ---------- */

export interface ImportGroup {
  project: string;
  /** Prompt texts with their position in the original paste, so history keeps its order. */
  items: { body: string; order: number }[];
}

/**
 * Create one prompt per pasted text, in the given projects.
 * The last prompt of the paste becomes the newest, as it was in the source.
 * Their dates are those of the import, so they are marked `imported` and stay out of the activity figures.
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
          usedAt: options.markUsed ? now.toISOString() : null,
          imported: true,
          named: true,
        }),
      );
    }
  }
  return created;
}
