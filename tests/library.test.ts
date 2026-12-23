import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryFs } from "../src/lib/fs/memoryFs";
import {
  addCaptured,
  createProject,
  createPrompt,
  deleteTag,
  discardIfEmpty,
  finalizeName,
  importPrompts,
  knownSources,
  linkFolders,
  LINKS_FILE,
  mergeProject,
  META_FILE,
  movePrompt,
  movePrompts,
  readLinks,
  readTags,
  renameProject,
  restoreProject,
  restorePrompt,
  savePrompt,
  scanLibrary,
  setPinned,
  setTags,
  setUsed,
  TAGS_FILE,
  trashProject,
  trashPrompt,
  unmergeProject,
  writeTags,
} from "../src/lib/library";
import type { Tag } from "../src/lib/tags";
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
    expect(lib).toEqual({ projects: [INBOX], prompts: [], tags: [], links: {} });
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
    expect(await scanLibrary(fs, ROOT)).toEqual({ projects: [INBOX], prompts: [], tags: [], links: {} });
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

  it("merges a project into another with what its prompts keep, and can undo", async () => {
    const kept = await createPrompt(fs, ROOT, "Facturo", "Un prompt", { created: at, named: true });
    let same = await createPrompt(fs, ROOT, "Facturo app", "Un prompt", { created: at, named: true }); // the file name of `kept`
    same = await setUsed(fs, ROOT, same, "2026-11-12T08:00:00.000Z");
    const pasted = await createPrompt(fs, ROOT, "Facturo app", "Un autre", { created: at, imported: true, named: true });
    await fs.writeTextFile(`${ROOT}/Facturo app/notes.pdf`, "%PDF"); // not a prompt: it follows them all the same
    await expect(mergeProject(fs, ROOT, INBOX, "Facturo")).rejects.toThrow(/Inbox/);
    await expect(mergeProject(fs, ROOT, "Facturo", "Facturo")).rejects.toThrow(/itself/);

    const merged = await mergeProject(fs, ROOT, "Facturo app", "Facturo");
    const renamed = "2026-11-11 1524 un prompt (2).txt";
    expect(merged).toEqual({
      project: "Facturo app",
      into: "Facturo",
      trashPath: "_trash/Facturo app",
      moved: [
        { from: same.fileName, to: renamed },
        { from: pasted.fileName, to: pasted.fileName },
        { from: "notes.pdf", to: "notes.pdf" },
      ],
    });
    let lib = await scanLibrary(fs, ROOT);
    expect(lib.projects).toEqual([INBOX, "Facturo"]);
    expect(Object.fromEntries(lib.prompts.map((p) => [p.id, [p.body, p.created, p.usedAt, p.imported]]))).toEqual({
      [kept.id]: ["Un prompt", at.toISOString(), null, false],
      [`Facturo/${renamed}`]: ["Un prompt", at.toISOString(), "2026-11-12T08:00:00.000Z", false],
      [`Facturo/${pasted.fileName}`]: ["Un autre", at.toISOString(), null, true],
    });
    expect(await fs.readTextFile(`${ROOT}/Facturo/notes.pdf`)).toBe("%PDF");
    expect((await fs.readDir(`${ROOT}/_trash/Facturo app`)).map((e) => e.name)).toEqual([META_FILE]);

    // Used after the merge: it is still used once the projects are apart again.
    await setUsed(fs, ROOT, lib.prompts.find((p) => p.fileName === pasted.fileName)!, "2026-11-13T09:00:00.000Z");
    expect(await unmergeProject(fs, ROOT, merged)).toEqual({ project: "Facturo app", moved: merged.moved });
    lib = await scanLibrary(fs, ROOT);
    expect(lib.projects).toEqual([INBOX, "Facturo", "Facturo app"]);
    expect(Object.fromEntries(lib.prompts.map((p) => [p.id, [p.created, p.usedAt, p.imported]]))).toEqual({
      [kept.id]: [at.toISOString(), null, false],
      [same.id]: [at.toISOString(), "2026-11-12T08:00:00.000Z", false],
      [pasted.id]: [at.toISOString(), "2026-11-13T09:00:00.000Z", true],
    });
    expect(await meta("Facturo")).toEqual({ [kept.fileName]: { created: at.toISOString(), usedAt: null } });
    expect(await fs.exists(`${ROOT}/Facturo app/notes.pdf`)).toBe(true);
    expect(await fs.exists(`${ROOT}/_trash/Facturo app`)).toBe(false);
  });

  it("takes merged projects apart without what was deleted since, under another name when theirs is taken", async () => {
    const a = await createPrompt(fs, ROOT, "Facturo app", "Un prompt", { created: at, named: true });
    const b = await createPrompt(fs, ROOT, "Facturo app", "Supprimé après la fusion", { created: at, named: true });
    await createProject(fs, ROOT, "Vide");
    const empty = await mergeProject(fs, ROOT, "Vide", "Facturo");
    expect(empty.moved).toEqual([]);
    expect(await fs.exists(`${ROOT}/Facturo/${META_FILE}`)).toBe(false); // nothing came: nothing to write down

    const merged = await mergeProject(fs, ROOT, "Facturo app", "Facturo");
    const lib = await scanLibrary(fs, ROOT);
    await trashPrompt(fs, ROOT, lib.prompts.find((p) => p.fileName === b.fileName)!);
    await createProject(fs, ROOT, "Facturo app");

    expect(await unmergeProject(fs, ROOT, merged)).toEqual({ project: "Facturo app (2)", moved: [{ from: a.fileName, to: a.fileName }] });
    const after = await scanLibrary(fs, ROOT);
    expect(after.projects).toEqual([INBOX, "Facturo", "Facturo app", "Facturo app (2)"]);
    expect(after.prompts.map((p) => p.id)).toEqual([`Facturo app (2)/${a.fileName}`]);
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

  it("keeps a prompt reusable through the first-line rename, a restart, a move, and a delete followed by its undo", async () => {
    let p = await createPrompt(fs, ROOT, INBOX, "", { created: at });
    p = await savePrompt(fs, ROOT, p, "Écris une issue pour cette demande");
    p = await setPinned(fs, ROOT, p, true);
    expect(p.pinned).toBe(true);
    expect(await meta(INBOX)).toEqual({ [p.fileName]: { created: at.toISOString(), usedAt: null, pinned: true } });

    p = await finalizeName(fs, ROOT, p);
    expect(p.fileName).toBe("2026-11-11 1524 ecris une issue pour cette demande.txt");
    expect((await scanLibrary(fs, ROOT)).prompts[0]).toMatchObject({ id: p.id, pinned: true, usedAt: null }); // a restart

    p = await movePrompt(fs, ROOT, p, "Site web");
    p = await restorePrompt(fs, ROOT, await trashPrompt(fs, ROOT, p));
    expect(await meta(INBOX)).toEqual({});
    expect(await meta("Site web")).toEqual({ [p.fileName]: { created: at.toISOString(), usedAt: null, pinned: true } });
    expect((await scanLibrary(fs, ROOT)).prompts.map((x) => [x.id, x.pinned])).toEqual([[p.id, true]]);
  });

  it("makes a reusable prompt an ordinary one again, with the used date it had", async () => {
    let p = await createPrompt(fs, ROOT, INBOX, "Repasse sur cette page", { created: at, named: true });
    const other = await createPrompt(fs, ROOT, INBOX, "Un autre prompt", { created: at, named: true });
    p = await setUsed(fs, ROOT, p, "2026-11-12T08:00:00.000Z");
    p = await setPinned(fs, ROOT, p, true);
    expect((await meta(INBOX))[p.fileName]).toEqual({ created: at.toISOString(), usedAt: "2026-11-12T08:00:00.000Z", pinned: true });

    // The entry on disk is what counts: a prompt object from before it was pinned does not undo it.
    await setUsed(fs, ROOT, { ...p, pinned: false }, "2026-11-13T09:00:00.000Z");
    expect((await meta(INBOX))[p.fileName]).toEqual({ created: at.toISOString(), usedAt: "2026-11-13T09:00:00.000Z", pinned: true });

    p = await setPinned(fs, ROOT, p, false);
    expect(p.pinned).toBe(false);
    expect(await meta(INBOX)).toEqual({
      [p.fileName]: { created: at.toISOString(), usedAt: "2026-11-13T09:00:00.000Z" }, // no `pinned: false` left behind
      [other.fileName]: { created: at.toISOString(), usedAt: null },
    });
    expect((await scanLibrary(fs, ROOT)).prompts.map((x) => x.pinned)).toEqual([false, false]);
  });

  it("keeps reusable prompts reusable when their project is merged into another, and when it is taken apart again", async () => {
    const pinned = await setPinned(fs, ROOT, await createPrompt(fs, ROOT, "Facturo app", "Écris une issue", { created: at, named: true }), true);
    await createPrompt(fs, ROOT, "Facturo", "Un prompt", { created: at, named: true });
    const merged = await mergeProject(fs, ROOT, "Facturo app", "Facturo");
    expect((await meta("Facturo"))[pinned.fileName]).toEqual({ created: at.toISOString(), usedAt: null, pinned: true });
    await unmergeProject(fs, ROOT, merged);
    expect((await scanLibrary(fs, ROOT)).prompts.find((p) => p.project === "Facturo app")).toMatchObject({ id: pinned.id, pinned: true });
  });

  const BUG: Tag = { id: "tbug", label: "bug", color: "red" };
  const IDEA: Tag = { id: "tidee", label: "idée", color: "yellow" };

  it("keeps the tags of the library in one file of the root, which is no project", async () => {
    expect(await readTags(fs, ROOT)).toEqual([]); // no file yet
    await writeTags(fs, ROOT, [BUG, IDEA]);
    expect(JSON.parse(await fs.readTextFile(`${ROOT}/${TAGS_FILE}`))).toEqual({ version: 1, tags: [BUG, IDEA] });
    expect(await scanLibrary(fs, ROOT)).toEqual({ projects: [INBOX], prompts: [], tags: [BUG, IDEA], links: {} });
    await fs.writeTextFile(`${ROOT}/${TAGS_FILE}`, "not json");
    expect((await scanLibrary(fs, ROOT)).tags).toEqual([]);
  });

  it("keeps the tags of a prompt through the first-line rename, a restart, a move, and a delete followed by its undo", async () => {
    let p = await createPrompt(fs, ROOT, INBOX, "", { created: at });
    p = await savePrompt(fs, ROOT, p, "Le total TTC n'est pas recalculé");
    p = await setTags(fs, ROOT, p, ["tbug", "tidee", "tbug"]);
    expect(p.tags).toEqual(["tbug", "tidee"]);
    expect(await meta(INBOX)).toEqual({ [p.fileName]: { created: at.toISOString(), usedAt: null, tags: ["tbug", "tidee"] } });
    expect(await fs.readTextFile(`${ROOT}/${INBOX}/${p.fileName}`)).toBe("Le total TTC n'est pas recalculé"); // the file holds the prompt only

    p = await finalizeName(fs, ROOT, p);
    expect((await scanLibrary(fs, ROOT)).prompts[0]).toMatchObject({ id: p.id, tags: ["tbug", "tidee"] }); // a restart
    p = await setUsed(fs, ROOT, p, "2026-11-12T08:00:00.000Z");
    p = await setPinned(fs, ROOT, p, true);
    p = await movePrompt(fs, ROOT, p, "Site web");
    p = await restorePrompt(fs, ROOT, await trashPrompt(fs, ROOT, p));
    expect(await meta("Site web")).toEqual({
      [p.fileName]: { created: at.toISOString(), usedAt: "2026-11-12T08:00:00.000Z", pinned: true, tags: ["tbug", "tidee"] },
    });
    expect((await scanLibrary(fs, ROOT)).prompts.map((x) => [x.id, x.tags])).toEqual([[p.id, ["tbug", "tidee"]]]);
  });

  it("takes the last tag off a prompt without leaving an empty list behind", async () => {
    let p = await createPrompt(fs, ROOT, INBOX, "Une idée", { created: at, named: true, tags: ["tidee"] });
    expect((await meta(INBOX))[p.fileName]).toEqual({ created: at.toISOString(), usedAt: null, tags: ["tidee"] });
    p = await setTags(fs, ROOT, p, []);
    expect(p.tags).toEqual([]);
    expect((await meta(INBOX))[p.fileName]).toEqual({ created: at.toISOString(), usedAt: null });
    expect((await scanLibrary(fs, ROOT)).prompts[0].tags).toEqual([]);
  });

  it("keeps the tags of the prompts of a project merged into another, and taken apart again", async () => {
    const tagged = await createPrompt(fs, ROOT, "Facturo app", "Corrige le total", { created: at, named: true, tags: ["tbug"] });
    const merged = await mergeProject(fs, ROOT, "Facturo app", "Facturo");
    expect((await meta("Facturo"))[tagged.fileName]).toEqual({ created: at.toISOString(), usedAt: null, tags: ["tbug"] });
    await unmergeProject(fs, ROOT, merged);
    expect((await scanLibrary(fs, ROOT)).prompts.find((p) => p.project === "Facturo app")).toMatchObject({ id: tagged.id, tags: ["tbug"] });
  });

  it("deletes a tag: it leaves the library and the prompts that had it, and no other sidecar is written", async () => {
    await writeTags(fs, ROOT, [BUG, IDEA]);
    const both = await createPrompt(fs, ROOT, "Facturo", "Corrige le total", { created: at, named: true, tags: ["tbug", "tidee"] });
    const one = await createPrompt(fs, ROOT, "Facturo", "Le PDF est vide", { created: new Date(at.getTime() + 60_000), named: true, tags: ["tbug"] });
    const other = await createPrompt(fs, ROOT, "Serveurs", "Un tableau de bord", { created: at, named: true, tags: ["tidee"] });
    const untouched = await fs.readTextFile(`${ROOT}/Serveurs/${META_FILE}`);
    await fs.writeTextFile(`${ROOT}/Serveurs/${META_FILE}`, untouched + "\n"); // would be written again without it

    expect(await deleteTag(fs, ROOT, "tbug")).toEqual([IDEA]);
    expect(await readTags(fs, ROOT)).toEqual([IDEA]);
    expect(await meta("Facturo")).toEqual({
      [both.fileName]: { created: at.toISOString(), usedAt: null, tags: ["tidee"] },
      [one.fileName]: { created: one.created, usedAt: null },
    });
    expect(await fs.readTextFile(`${ROOT}/Serveurs/${META_FILE}`)).toBe(untouched + "\n");
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.prompts.map((p) => [p.id, p.tags]).sort()).toEqual([[both.id, ["tidee"]], [one.id, []], [other.id, ["tidee"]]].sort());
    expect(lib.prompts).toHaveLength(3); // no prompt goes with its tag
  });

  it("imports a wording kept as a reusable prompt: marked as such, and never as used", async () => {
    const now = new Date(2026, 10, 11, 16, 0, 0);
    const created = await importPrompts(
      fs,
      ROOT,
      [
        { project: "Site web", items: [{ body: "Repasse sur la page d'accueil", order: 0 }] },
        { project: "Reusable", items: [{ body: "Repasse sur la page …", order: 1, pinned: true }] },
      ],
      { markUsed: true, now },
    );
    expect(created.map((p) => [p.project, p.pinned, p.usedAt, p.imported])).toEqual([
      ["Site web", false, now.toISOString(), true],
      ["Reusable", true, null, true],
    ]);
    expect(await meta("Reusable")).toEqual({ [created[1].fileName]: { created: created[1].created, usedAt: null, imported: true, pinned: true } });
    expect(await fs.readTextFile(`${ROOT}/Reusable/${created[1].fileName}`)).toBe("Repasse sur la page …"); // the text, nothing else
    const lib = await scanLibrary(fs, ROOT);
    expect(lib.prompts.map((p) => [p.project, p.pinned]).sort()).toEqual([
      ["Reusable", true],
      ["Site web", false],
    ]);
  });

  describe("prompts typed in another tool", () => {
    const typed = (minute: number, body: string, project = "Facturo") => ({
      project,
      body,
      created: new Date(2026, 10, 9, 14, minute, 20),
      source: "claude-code",
      sourceId: `claude-code:aaaaaaaa:${minute}`,
    });
    const sidecar = async (project: string) => JSON.parse(await fs.readTextFile(`${ROOT}/${project}/${META_FILE}`));

    it("arrive as used, at the date they were typed, with where they come from", async () => {
      const added = await addCaptured(fs, ROOT, [typed(5, "Ajoute un export CSV\naux factures"), typed(7, "Corrige le calcul de la TVA", "")]);
      expect(added.map((p) => p.id)).toEqual(["Facturo/2026-11-09 1405 ajoute un export csv.txt", `${INBOX}/2026-11-09 1407 corrige le calcul de la tva.txt`]);
      const at = new Date(2026, 10, 9, 14, 5, 20).toISOString();
      expect(await meta("Facturo")).toEqual({
        "2026-11-09 1405 ajoute un export csv.txt": { created: at, usedAt: at, source: "claude-code", sourceId: "claude-code:aaaaaaaa:5" },
      });
      const lib = await scanLibrary(fs, ROOT);
      expect(lib.projects).toEqual([INBOX, "Facturo"]);
      expect(lib.prompts.find((p) => p.project === "Facturo")).toMatchObject({
        body: "Ajoute un export CSV\naux factures",
        created: at,
        usedAt: at,
        imported: false, // its date is known: the activity figures count it
        source: "claude-code",
        sourceId: "claude-code:aaaaaaaa:5",
      });
      expect(await knownSources(fs, ROOT)).toEqual(new Set(["claude-code:aaaaaaaa:5", "claude-code:aaaaaaaa:7"]));
    });

    it("go to the folder a project already has, and never take the name of another file", async () => {
      await createProject(fs, ROOT, "Facturo");
      await createPrompt(fs, ROOT, "Facturo", "Même titre", { created: new Date(2026, 10, 9, 14, 5), named: true });
      const calls: number[] = [];
      const added = await addCaptured(fs, ROOT, [typed(5, "Même titre", "facturo"), typed(5, "Même titre", "FACTURO"), typed(6, "Même titre", "facturo")], (done) => calls.push(done));
      expect(added.map((p) => p.id)).toEqual([
        "Facturo/2026-11-09 1405 meme titre (2).txt",
        "Facturo/2026-11-09 1405 meme titre (3).txt",
        "Facturo/2026-11-09 1406 meme titre.txt",
      ]);
      expect(calls).toEqual([1, 2, 3]);
      expect((await scanLibrary(fs, ROOT)).projects).toEqual([INBOX, "Facturo"]);
    });

    it("keep where they come from when moved, and do not come back once deleted", async () => {
      const [prompt] = await addCaptured(fs, ROOT, [typed(5, "Un prompt tapé ailleurs")]);
      const moved = await movePrompt(fs, ROOT, prompt, "Serveurs");
      expect((await meta("Serveurs"))[moved.fileName]).toMatchObject({ source: "claude-code", sourceId: prompt.sourceId });

      const trashed = await trashPrompt(fs, ROOT, moved);
      expect((await scanLibrary(fs, ROOT)).prompts).toEqual([]);
      expect(await sidecar("Serveurs")).toEqual({ version: 1, prompts: {}, skipped: [prompt.sourceId] });
      expect(await knownSources(fs, ROOT)).toEqual(new Set([prompt.sourceId])); // the next import leaves it out

      const restored = await restorePrompt(fs, ROOT, trashed);
      expect(await sidecar("Serveurs")).toEqual({ version: 1, prompts: { [restored.fileName]: expect.objectContaining({ sourceId: prompt.sourceId }) } });

      // Emptied and left: gone from the disk, and still not to be imported again.
      expect(await discardIfEmpty(fs, ROOT, { ...restored, body: "" })).toBe(true);
      expect(await knownSources(fs, ROOT)).toEqual(new Set([prompt.sourceId]));
    });

    it("do not come back when their whole project is deleted, and are prompts again when it is restored", async () => {
      const [kept, deleted] = await addCaptured(fs, ROOT, [typed(5, "Un prompt"), typed(6, "Un autre, supprimé avant le projet")]);
      await trashPrompt(fs, ROOT, deleted);
      const trashed = await trashProject(fs, ROOT, "Facturo");
      const ids = new Set([kept.sourceId, deleted.sourceId]);
      expect(await knownSources(fs, ROOT)).toEqual(ids);
      expect((await sidecar(INBOX)).skipped).toEqual([...ids].sort());

      await restoreProject(fs, ROOT, trashed);
      expect((await sidecar(INBOX)).skipped).toBeUndefined();
      expect(await knownSources(fs, ROOT)).toEqual(ids);
      expect((await scanLibrary(fs, ROOT)).prompts.map((p) => p.sourceId)).toEqual([kept.sourceId]);
    });

    it("stay out of the next import when their project is merged into another, the deleted ones too", async () => {
      const [kept, deleted] = await addCaptured(fs, ROOT, [typed(5, "Un prompt", "facturo-app"), typed(6, "Un autre, supprimé avant la fusion", "facturo-app")]);
      await trashPrompt(fs, ROOT, deleted); // leaves _trash/facturo-app behind
      const merged = await mergeProject(fs, ROOT, "facturo-app", "Facturo");
      expect(merged.trashPath).toBe("_trash/facturo-app (2)");
      expect(await sidecar("Facturo")).toEqual({
        version: 1,
        prompts: { [kept.fileName]: expect.objectContaining({ source: "claude-code", sourceId: kept.sourceId }) },
        skipped: [deleted.sourceId],
      });
      expect(await knownSources(fs, ROOT)).toEqual(new Set([kept.sourceId, deleted.sourceId]));
      expect((await scanLibrary(fs, ROOT)).prompts.map((p) => [p.project, p.sourceId])).toEqual([["Facturo", kept.sourceId]]);
    });
  });

  it("moves many prompts at once with their state, under another name when theirs is taken", async () => {
    const there = await createPrompt(fs, ROOT, "Facturo", "Un prompt", { created: at, named: true });
    const same = await setUsed(fs, ROOT, await createPrompt(fs, ROOT, INBOX, "Un prompt", { created: at, named: true }), at.toISOString());
    const other = await createPrompt(fs, ROOT, "Serveurs", "Un autre", { created: at, named: true, tags: ["tbug"] });
    const moved = await movePrompts(fs, ROOT, [same, there, other], "Facturo");
    expect(moved.map((p) => [p.uid, p.id])).toEqual([
      [same.uid, "Facturo/2026-11-11 1524 un prompt (2).txt"],
      [there.uid, there.id],
      [other.uid, `Facturo/${other.fileName}`],
    ]);
    expect(await meta(INBOX)).toEqual({});
    expect(await meta("Serveurs")).toEqual({});
    const lib = await scanLibrary(fs, ROOT, moved);
    expect(lib.prompts.map((p) => [p.uid, p.project, p.usedAt, p.tags]).sort()).toEqual(
      [[same.uid, "Facturo", at.toISOString(), []], [there.uid, "Facturo", null, []], [other.uid, "Facturo", null, ["tbug"]]].sort(),
    );
  });

  describe("links to the projects of the AI tools", () => {
    const API = "/Users/me/dev/recettes-api";
    const FRONT = "/Users/me/dev/front";
    beforeEach(async () => {
      await createProject(fs, ROOT, "Recettes");
      await createProject(fs, ROOT, "Serveurs");
      await linkFolders(fs, ROOT, { [API]: "Recettes", [FRONT]: "recettes" }); // several for one project, whatever the case
    });

    it("are in the folder of the project, which stays free of anything else", async () => {
      expect(await readLinks(fs, ROOT)).toEqual({ [API]: "Recettes", [FRONT]: "Recettes" });
      expect(JSON.parse(await fs.readTextFile(`${ROOT}/Recettes/${LINKS_FILE}`))).toEqual({ version: 1, links: [FRONT, API] });
      expect(await fs.exists(`${ROOT}/Serveurs/${LINKS_FILE}`)).toBe(false);
      expect(await scanLibrary(fs, ROOT)).toMatchObject({ projects: [INBOX, "Recettes", "Serveurs"], prompts: [], links: { [API]: "Recettes", [FRONT]: "Recettes" } });
    });

    it("follow the project when it is renamed, in the app or by hand", async () => {
      await renameProject(fs, ROOT, "Recettes", "Cuisine");
      expect(await readLinks(fs, ROOT)).toEqual({ [API]: "Cuisine", [FRONT]: "Cuisine" });
      await fs.rename(`${ROOT}/Cuisine`, `${ROOT}/Un tout autre nom`);
      expect((await scanLibrary(fs, ROOT)).links).toEqual({ [API]: "Un tout autre nom", [FRONT]: "Un tout autre nom" });
    });

    it("go to one project at a time, to the Inbox, to a new project, or to none", async () => {
      expect(await linkFolders(fs, ROOT, { [API]: "Serveurs" })).toEqual({ [API]: "Serveurs", [FRONT]: "Recettes" });
      expect(await linkFolders(fs, ROOT, { [API]: INBOX, [FRONT]: "Nouveau" })).toEqual({ [API]: INBOX, [FRONT]: "Nouveau" });
      expect((await scanLibrary(fs, ROOT)).projects).toEqual([INBOX, "Nouveau", "Recettes", "Serveurs"]);
      expect(await linkFolders(fs, ROOT, { [API]: null, [FRONT]: null })).toEqual({});
    });

    it("go with a merged project, and come back with it but for one given away since", async () => {
      await linkFolders(fs, ROOT, { "/Users/me/dev/infra": "Serveurs" });
      const merged = await mergeProject(fs, ROOT, "Recettes", "Serveurs");
      expect(await readLinks(fs, ROOT)).toEqual({ [API]: "Serveurs", [FRONT]: "Serveurs", "/Users/me/dev/infra": "Serveurs" });
      await linkFolders(fs, ROOT, { [FRONT]: INBOX });
      await unmergeProject(fs, ROOT, merged);
      expect(await readLinks(fs, ROOT)).toEqual({ [API]: "Recettes", [FRONT]: INBOX, "/Users/me/dev/infra": "Serveurs" });
    });

    it("leave with a deleted project, and come back with it but for one given away since", async () => {
      const trashed = await trashProject(fs, ROOT, "Recettes");
      expect(await readLinks(fs, ROOT)).toEqual({});
      await linkFolders(fs, ROOT, { [FRONT]: "Serveurs" });
      await restoreProject(fs, ROOT, trashed);
      expect(await readLinks(fs, ROOT)).toEqual({ [API]: "Recettes", [FRONT]: "Serveurs" });
    });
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
