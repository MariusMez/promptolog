import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryFs } from "../src/lib/fs/memoryFs";
import {
  createProject,
  createPrompt,
  discardIfEmpty,
  finalizeName,
  importPrompts,
  META_FILE,
  movePrompt,
  renameProject,
  restoreProject,
  restorePrompt,
  savePrompt,
  scanLibrary,
  setUsed,
  trashProject,
  trashPrompt,
} from "../src/lib/library";
import { INBOX } from "../src/lib/types";

const ROOT = "/home/me/Promptolog";
const at = new Date(2026, 10, 11, 15, 24, 0);

describe("library on disk", () => {
  let fs: ReturnType<typeof createMemoryFs>;
  beforeEach(() => {
    fs = createMemoryFs();
  });

  const meta = async (project: string) => JSON.parse(await fs.readTextFile(`${ROOT}/${project}/${META_FILE}`)).prompts;

  it("creates the root and the Inbox on first scan", async () => {
    const lib = await scanLibrary(fs, ROOT);
    expect(lib).toEqual({ projects: [INBOX], prompts: [] });
    expect(await fs.exists(`${ROOT}/${INBOX}`)).toBe(true);
  });

  it("stores a prompt as a plain text file with nothing but the prompt", async () => {
    const p = await createPrompt(fs, ROOT, INBOX, "", { created: at });
    expect(p.fileName).toBe("2026-11-11 1524.txt");
    const saved = await savePrompt(fs, ROOT, p, "Ajoute un export CSV\naux factures");
    expect(await fs.readTextFile(`${ROOT}/${INBOX}/${p.fileName}`)).toBe("Ajoute un export CSV\naux factures");
    expect(saved.body).toBe("Ajoute un export CSV\naux factures");
  });

  it("names the file after the first line once, and keeps its dates", async () => {
    let p = await createPrompt(fs, ROOT, INBOX, "", { created: at });
    p = await savePrompt(fs, ROOT, p, "Ajoute un export CSV\naux factures");
    p = await setUsed(fs, ROOT, p, "2026-11-12T08:00:00.000Z");
    const named = await finalizeName(fs, ROOT, p);
    expect(named.fileName).toBe("2026-11-11 1524 ajoute un export csv.txt");
    expect(named.uid).toBe(p.uid);
    expect(await finalizeName(fs, ROOT, named)).toBe(named); // second call does nothing
    expect(await meta(INBOX)).toEqual({
      "2026-11-11 1524 ajoute un export csv.txt": { created: at.toISOString(), usedAt: "2026-11-12T08:00:00.000Z" },
    });
    const lib = await scanLibrary(fs, ROOT, [named]);
    expect(lib.prompts).toHaveLength(1);
    expect(lib.prompts[0]).toMatchObject({ uid: p.uid, id: named.id, created: at.toISOString(), usedAt: "2026-11-12T08:00:00.000Z" });
  });

  it("gives two prompts of the same minute different files", async () => {
    const a = await createPrompt(fs, ROOT, INBOX, "", { created: at });
    const b = await createPrompt(fs, ROOT, INBOX, "", { created: at });
    expect(b.fileName).toBe("2026-11-11 1524 (2).txt");
    expect(a.id).not.toBe(b.id);
  });

  it("drops a prompt left empty", async () => {
    const p = await createPrompt(fs, ROOT, INBOX, "", { created: at });
    expect(await discardIfEmpty(fs, ROOT, { ...p, body: "  \n" })).toBe(true);
    expect((await scanLibrary(fs, ROOT)).prompts).toEqual([]);
    expect(await meta(INBOX)).toEqual({});
    const kept = await createPrompt(fs, ROOT, INBOX, "texte", { created: at });
    expect(await discardIfEmpty(fs, ROOT, kept)).toBe(false);
  });

  it("shows plain files dropped into a folder, as prompts to use", async () => {
    await fs.mkdir(`${ROOT}/Site web`);
    await fs.writeTextFile(`${ROOT}/Site web/vieux prompt.txt`, "Refais la page d'accueil\r\navec un hero");
    await fs.writeTextFile(`${ROOT}/Site web/notes.md`, "# Idée");
    await fs.writeTextFile(`${ROOT}/Site web/image.png`, "binary");
    await fs.writeTextFile(`${ROOT}/Site web/.DS_Store`, "x");
    await fs.mkdir(`${ROOT}/.git`);
    await fs.mkdir(`${ROOT}/_trash/Site web`);
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.projects).toEqual([INBOX, "Site web"]);
    expect(lib.prompts.map((p) => p.fileName).sort()).toEqual(["notes.md", "vieux prompt.txt"]);
    const old = lib.prompts.find((p) => p.fileName === "vieux prompt.txt")!;
    expect(old.body).toBe("Refais la page d'accueil\navec un hero");
    expect(old.usedAt).toBeNull();
  });

  it("moves a prompt to another project with its state", async () => {
    await createProject(fs, ROOT, "Site web");
    let p = await createPrompt(fs, ROOT, INBOX, "Un prompt", { created: at, named: true });
    p = await setUsed(fs, ROOT, p, "2026-11-12T08:00:00.000Z");
    const moved = await movePrompt(fs, ROOT, p, "Site web");
    expect(moved.id).toBe("Site web/2026-11-11 1524 un prompt.txt");
    expect(await meta(INBOX)).toEqual({});
    expect(await meta("Site web")).toEqual({ [moved.fileName]: { created: at.toISOString(), usedAt: "2026-11-12T08:00:00.000Z" } });
    expect((await scanLibrary(fs, ROOT)).prompts.map((x) => x.id)).toEqual([moved.id]);
  });

  it("deletes to _trash and can undo", async () => {
    let p = await createPrompt(fs, ROOT, INBOX, "À garder", { created: at, named: true });
    p = await setUsed(fs, ROOT, p, "2026-11-12T08:00:00.000Z");
    const trashed = await trashPrompt(fs, ROOT, p);
    expect(trashed.trashPath).toBe(`_trash/${INBOX}/${p.fileName}`);
    expect((await scanLibrary(fs, ROOT)).prompts).toEqual([]);
    expect(await fs.readTextFile(`${ROOT}/${trashed.trashPath}`)).toBe("À garder");
    const restored = await restorePrompt(fs, ROOT, trashed);
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.prompts).toHaveLength(1);
    expect(lib.prompts[0]).toMatchObject({ id: restored.id, body: "À garder", usedAt: "2026-11-12T08:00:00.000Z" });
  });

  it("creates and renames projects, refusing duplicates and empty names", async () => {
    expect(await createProject(fs, ROOT, " Site: web ")).toBe("Site web");
    await expect(createProject(fs, ROOT, "site web")).rejects.toThrow(/already exists/);
    await expect(createProject(fs, ROOT, " / ")).rejects.toThrow(/name/);
    await createPrompt(fs, ROOT, "Site web", "Un prompt", { created: at, named: true });
    expect(await renameProject(fs, ROOT, "Site web", "Vitrine")).toBe("Vitrine");
    await expect(renameProject(fs, ROOT, INBOX, "Autre")).rejects.toThrow(/Inbox/);
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.projects).toEqual([INBOX, "Vitrine"]);
    expect(lib.prompts[0].project).toBe("Vitrine");
  });

  it("deletes a project by moving its folder to _trash, and can undo", async () => {
    let p = await createPrompt(fs, ROOT, "Site web", "Un prompt", { created: at, named: true });
    p = await setUsed(fs, ROOT, p, "2026-11-12T08:00:00.000Z");
    await expect(trashProject(fs, ROOT, INBOX)).rejects.toThrow(/Inbox/);

    const trashed = await trashProject(fs, ROOT, "Site web");
    expect(trashed).toEqual({ project: "Site web", trashPath: "_trash/Site web" });
    expect(await scanLibrary(fs, ROOT)).toEqual({ projects: [INBOX], prompts: [] });
    expect(await fs.readTextFile(`${ROOT}/_trash/Site web/${p.fileName}`)).toBe("Un prompt");

    expect(await restoreProject(fs, ROOT, trashed)).toBe("Site web");
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.projects).toEqual([INBOX, "Site web"]);
    expect(lib.prompts).toHaveLength(1);
    expect(lib.prompts[0]).toMatchObject({ id: p.id, body: "Un prompt", created: at.toISOString(), usedAt: p.usedAt });
  });

  it("keeps a deleted project apart from what _trash already holds, and from a project that took its name", async () => {
    const kept = await createPrompt(fs, ROOT, "Site web", "Un prompt", { created: at, named: true });
    const deleted = await createPrompt(fs, ROOT, "Site web", "Supprimé avant le projet", { created: at, named: true });
    await trashPrompt(fs, ROOT, deleted); // leaves _trash/Site web behind

    const trashed = await trashProject(fs, ROOT, "Site web");
    expect(trashed.trashPath).toBe("_trash/Site web (2)");
    expect((await fs.readDir(`${ROOT}/_trash/Site web`)).map((e) => e.name)).toEqual([deleted.fileName]);

    await createProject(fs, ROOT, "Site web");
    expect(await restoreProject(fs, ROOT, trashed)).toBe("Site web (2)");
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.projects).toEqual([INBOX, "Site web", "Site web (2)"]);
    expect(lib.prompts.map((x) => x.id)).toEqual([`Site web (2)/${kept.fileName}`]);
  });

  it("imports groups, newest last, marked as used when asked", async () => {
    const now = new Date(2026, 10, 11, 16, 0, 0);
    const created = await importPrompts(
      fs,
      ROOT,
      [
        { project: "Site web", items: [{ body: "Premier", order: 0 }, { body: "Troisième", order: 2 }] },
        { project: "", items: [{ body: "Deuxième", order: 1 }] },
      ],
      { markUsed: true, now },
    );
    expect(created.map((p) => p.project)).toEqual(["Site web", "Site web", INBOX]);
    const lib = await scanLibrary(fs, ROOT);
    const byDate = [...lib.prompts].sort((a, b) => a.created.localeCompare(b.created)).map((p) => p.body);
    expect(byDate).toEqual(["Premier", "Deuxième", "Troisième"]);
    expect(lib.prompts.every((p) => p.usedAt === now.toISOString())).toBe(true);
    expect(lib.prompts.find((p) => p.body === "Premier")!.fileName).toMatch(/^2026-11-11 \d{4} premier\.txt$/);
  });

  it("marks imported prompts, and keeps the mark when they are used, moved, deleted and restored", async () => {
    const [old] = await importPrompts(fs, ROOT, [{ project: "", items: [{ body: "Un vieux prompt", order: 0 }] }], { markUsed: false, now: at });
    const written = await createPrompt(fs, ROOT, INBOX, "Écrit ici", { created: at, named: true });
    expect([old.imported, written.imported]).toEqual([true, false]);
    let moved = await setUsed(fs, ROOT, old, "2026-11-12T08:00:00.000Z");
    moved = await movePrompt(fs, ROOT, moved, "Site web");
    moved = await restorePrompt(fs, ROOT, await trashPrompt(fs, ROOT, moved));
    expect(await meta("Site web")).toEqual({
      [moved.fileName]: { created: old.created, usedAt: "2026-11-12T08:00:00.000Z", imported: true },
    });
    expect(await meta(INBOX)).toEqual({ [written.fileName]: { created: at.toISOString(), usedAt: null } });
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.prompts.map((p) => [p.body, p.imported]).sort()).toEqual([
      ["Un vieux prompt", true],
      ["Écrit ici", false],
    ]);
  });

  it("reads the writing time from the file name when the sidecar has lost it", async () => {
    const copied = Date.UTC(2027, 0, 1); // what a copy or a sync tool leaves as the file's own date
    fs = createMemoryFs(() => copied);
    const p = await createPrompt(fs, ROOT, INBOX, "Un prompt", { created: at, named: true });
    await fs.remove(`${ROOT}/${INBOX}/${META_FILE}`);
    await fs.writeTextFile(`${ROOT}/${INBOX}/sans date.txt`, "Un autre");
    const created = Object.fromEntries((await scanLibrary(fs, ROOT)).prompts.map((x) => [x.fileName, x.created]));
    expect(created).toEqual({
      [p.fileName]: at.toISOString(),
      "sans date.txt": new Date(copied).toISOString(),
    });
  });
});
