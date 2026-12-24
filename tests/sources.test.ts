import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryFs } from "../src/lib/fs/memoryFs";
import { claudeCode, fullText, parseHistoryLine } from "../src/lib/sources/claudeCode";
import { claudeDesktop, parseSessionLine } from "../src/lib/sources/claudeDesktop";
import { codex, parseRolloutLine } from "../src/lib/sources/codex";
import { geminiCli, parseLogs } from "../src/lib/sources/geminiCli";
import { adopted, folderName, isExcluded, projectFor, projectNamed, repositoryOf, shortPath, toolFolders } from "../src/lib/sources/folders";
import { linesOf, textKey, WHOLE_FILE_LIMIT } from "../src/lib/sources/lines";
import { looksSecret, noiseOf, typedLength, withoutSecrets } from "../src/lib/sources/noise";
import { automaticChoice, chosenPrompts, planImport, type PlanContext } from "../src/lib/sources/plan";
import { DEFAULT_MIN_LENGTH, parseFolders, parseSettings } from "../src/lib/sources/settings";
import { FormatError, type SourcePrompt } from "../src/lib/sources/types";
import { INBOX } from "../src/lib/types";

const HOME = "/Users/me";
const fixture = (name: string) => readFileSync(new URL(`./source-files/${name}`, import.meta.url), "utf8");

describe("reading a file of another tool", () => {
  it("gives the same lines at once and one by one, whatever ends the file", async () => {
    const fs = createMemoryFs();
    const read = async (content: string, size?: number) => {
      await fs.writeTextFile("/f.jsonl", content);
      const lines: string[] = [];
      for await (const line of linesOf(fs, "/f.jsonl", size)) lines.push(line);
      return lines;
    };
    for (const content of ["un\ndeux\n", "un\ndeux", "un\n\ndeux\n"]) {
      const whole = await read(content);
      expect(whole).toEqual(content.replace(/\n$/, "").split("\n"));
      expect(await read(content, WHOLE_FILE_LIMIT + 1)).toEqual(whole); // as for a file too big to hold
    }
    expect(await read("")).toEqual([]);
  });
});

describe("Claude Code history", () => {
  let fs: ReturnType<typeof createMemoryFs>;
  beforeEach(async () => {
    fs = createMemoryFs();
    await fs.mkdir(`${HOME}/.claude/paste-cache`);
    await fs.writeTextFile(`${HOME}/.claude/history.jsonl`, fixture("claude-history.jsonl"));
    await fs.writeTextFile(`${HOME}/.claude/paste-cache/1a2b3c4d5e6f7a8b.txt`, "Erreur 502 sur la préproduction\ndepuis ce matin\n");
  });

  it("is found only where the history file is", async () => {
    expect(await claudeCode.found(fs, HOME)).toBe(true);
    expect(await claudeCode.found(fs, "/Users/someone-else")).toBe(false);
  });

  it("reads what was typed, with its date, its folder and a stable id", async () => {
    const { prompts, unreadable } = await claudeCode.read(fs, HOME);
    expect(unreadable).toBe(2); // the line cut short, and the one of another kind
    expect(prompts.map((p) => p.text)).toEqual([
      "/model",
      "Ajoute la numérotation automatique des avoirs, à la suite de celle des factures.",
      "Le total d'un avoir doit être négatif dans l'export :\nAV-0012;-120,00\nAV-0013;-48,50",
      "Erreur 502 sur la préproduction\ndepuis ce matin\n puis [Pasted text #2 +40 lines]",
      "oui",
      "[Image #1] Refais cet écran avec les mêmes couleurs.",
    ]);
    expect(prompts[1]).toEqual({
      text: "Ajoute la numérotation automatique des avoirs, à la suite de celle des factures.",
      date: 1794268802000,
      cwd: "/Users/me/dev/facturo",
      sourceId: "claude-code:aaaaaaaa:1794268802000",
    });
    expect(prompts[4].sourceId).toBe("claude-code::1794268805000"); // an entry from before sessions were recorded
    expect((await claudeCode.read(fs, HOME)).prompts.map((p) => p.sourceId)).toEqual(prompts.map((p) => p.sourceId));
  });

  it("puts pasted text back where its mark is, and keeps the mark when the text is gone", () => {
    const entry = parseHistoryLine(fixture("claude-history.jsonl").split("\n")[3])!;
    expect(fullText(entry)).toBe("[Pasted text #1 +3 lines] puis [Pasted text #2 +40 lines]");
    expect(fullText(entry, (hash) => (hash === "ffffffffffffffff" ? "B" : undefined))).toBe("[Pasted text #1 +3 lines] puis B");
    expect(parseHistoryLine('{"display": 12, "timestamp": 1}')).toBeNull();
    expect(parseHistoryLine("[1, 2]")).toBeNull();
  });

  it("only gives what was typed after a moment, and reads nothing when the file has not changed", async () => {
    const after = await claudeCode.read(fs, HOME, { since: 1794268804000 });
    expect(after.prompts.map((p) => p.date)).toEqual([1794268805000, 1794268806000]);
    const unchanged = await claudeCode.read(fs, HOME, { modifiedSince: Date.now() + 1000 });
    expect(unchanged).toEqual({ prompts: [], unreadable: 0 });
  });

  it("says so when nothing in the file is an entry it knows", async () => {
    await fs.writeTextFile(`${HOME}/.claude/history.jsonl`, '{"prompt": "un autre format", "at": "2027-01-01"}\npas du JSON\n');
    await expect(claudeCode.read(fs, HOME)).rejects.toThrow(FormatError);
    await fs.writeTextFile(`${HOME}/.claude/history.jsonl`, "");
    expect(await claudeCode.read(fs, HOME)).toEqual({ prompts: [], unreadable: 0 }); // empty is not broken
  });
});

describe("sessions of the Claude application", () => {
  const DIR = `${HOME}/.claude/projects/-Users-me-dev-facturo`;
  const ALL = [
    ["2026-12-01T09:00:00.100Z", "Ajoute les avoirs à l'export comptable."],
    ["2026-12-01T09:01:00.000Z", "Le total de cette capture est faux : corrige l'arrondi."],
    ["2026-12-01T09:06:00.000Z", "Pense aussi aux avoirs partiels, avec leur propre ligne."],
    ["2026-11-29T08:00:00.000Z", "L'export doit garder les montants < 0 & la TVA.\nSans les arrondir."],
    ["2026-12-01T09:39:00.000Z", "Documente l'export dans le README :\n  - les colonnes\n  - les avoirs"],
  ];
  const shown = (prompts: SourcePrompt[]) => prompts.map((p) => [new Date(p.date).toISOString(), p.text]);
  let clock: number;
  let fs: ReturnType<typeof createMemoryFs>;
  beforeEach(async () => {
    clock = 1000;
    fs = createMemoryFs(() => clock);
    await fs.mkdir(`${DIR}/0482aaaa/subagents`);
    await fs.writeTextFile(`${DIR}/0482aaaa.jsonl`, fixture("claude-desktop-session.jsonl"));
    await fs.writeTextFile(`${DIR}/0999bbbb.jsonl`, fixture("claude-terminal-session.jsonl"));
    await fs.writeTextFile(`${DIR}/0482aaaa/subagents/agent-1.jsonl`, fixture("claude-desktop-session.jsonl"));
  });

  it("reads what was typed there and in its projects, and nothing that Claude, a tool or someone else wrote", async () => {
    const { prompts, unreadable, notes } = await claudeDesktop.read(fs, HOME);
    expect(shown(prompts)).toEqual(ALL);
    expect(new Set(prompts.map((p) => p.cwd))).toEqual(new Set(["/Users/me/dev/facturo"]));
    expect(prompts.map((p) => p.sourceId).slice(2, 4)).toEqual(["claude-desktop:00000000-0000-4000-8000-000000000009", "claude-desktop:cmsg_01"]);
    expect(unreadable).toBe(0); // a line cut short is passed over
    expect(notes).toEqual([expect.stringMatching(/only the messages handed to a session/)]);
  });

  it("leaves the sessions of the terminal at their first lines", async () => {
    const whole: string[] = [];
    const watched = { ...fs, readTextFile: (path: string) => (whole.push(path), fs.readTextFile(path)) };
    await claudeDesktop.read({ ...watched, readLines: fs.readLines }, HOME);
    expect(whole).toEqual([`${DIR}/0482aaaa.jsonl`]);
    await fs.remove(`${DIR}/0482aaaa.jsonl`);
    expect(await claudeDesktop.read(fs, HOME)).toEqual({ prompts: [], unreadable: 0, notes: ["No session on this computer was started from the Claude application."] });
  });

  it("goes by when a message of a project was handed over, not by when it was sent", async () => {
    const since = Date.parse("2026-12-01T09:20:00Z");
    const { prompts } = await claudeDesktop.read(fs, HOME, { since, modifiedSince: 500 });
    expect(shown(prompts)).toEqual(ALL.slice(3)); // the first of them was sent two days before
    expect((await claudeDesktop.read(fs, HOME, { since, modifiedSince: 1000 })).prompts).toEqual([]);
  });

  it("says so when no session tells where it was started from, but not for one that has just started", async () => {
    await fs.remove(`${DIR}/0482aaaa.jsonl`);
    await fs.remove(`${DIR}/0999bbbb.jsonl`);
    await fs.writeTextFile(`${DIR}/new.jsonl`, '{"type":"mode"}\n');
    expect((await claudeDesktop.read(fs, HOME)).prompts).toEqual([]);
    await fs.writeTextFile(`${DIR}/other.jsonl`, '{"type":"user","from":"desktop"}\n'.repeat(60));
    await expect(claudeDesktop.read(fs, HOME)).rejects.toThrow(FormatError);
  });

  describe("in Cowork", () => {
    const COWORK = `${HOME}/Library/Application Support/Claude/local-agent-mode-sessions`;
    const SESSION = `${COWORK}/account/organisation/local_1`;
    const TYPED = [
      ["2026-04-15T08:00:00.000Z", "Trie les photos de ce dossier par espèce d'oiseau."],
      ["2026-04-15T08:05:00.000Z", "Ajoute les noms latins de cette liste."],
    ];
    beforeEach(async () => {
      await fs.mkdir(`${SESSION}/.claude/projects/-sessions-curie/s1/subagents`);
      await fs.writeTextFile(`${SESSION}.json`, JSON.stringify({ sessionId: "local_1", cwd: "/sessions/brave-quiet-curie", userSelectedFolders: ["/Users/me/Photos/Oiseaux", "/Users/me/Notes"] }));
      await fs.writeTextFile(`${SESSION}/.claude/projects/-sessions-curie/s1.jsonl`, fixture("cowork-session.jsonl"));
      await fs.writeTextFile(`${SESSION}/.claude/projects/-sessions-curie/s1/subagents/agent-1.jsonl`, fixture("cowork-session.jsonl"));
      await fs.writeTextFile(`${SESSION}/audit.jsonl`, fixture("cowork-session.jsonl"));
      await fs.mkdir(`${COWORK}/skills-plugin/a/b`);
    });

    it("reads what was typed, in the folder the user chose, next to the Code sessions", async () => {
      const { prompts, unreadable } = await claudeDesktop.read(fs, HOME);
      expect(shown(prompts)).toEqual([...ALL, ...TYPED]);
      expect(prompts.slice(ALL.length).map((p) => p.cwd)).toEqual(["/Users/me/Photos/Oiseaux", "/Users/me/Photos/Oiseaux"]);
      expect(unreadable).toBe(0);
    });

    it("gives no folder, never that of the virtual machine, when none was chosen or nothing says which", async () => {
      for (const about of ['{"userSelectedFolders":[]}', "{", null]) {
        if (about === null) await fs.remove(`${SESSION}.json`);
        else await fs.writeTextFile(`${SESSION}.json`, about);
        const { prompts } = await claudeDesktop.read(fs, HOME);
        expect(prompts.slice(ALL.length).map((p) => p.cwd)).toEqual([undefined, undefined]);
      }
    });

    it("is enough by itself, and leaves the sessions that have not changed", async () => {
      const alone = createMemoryFs(() => clock);
      expect(await claudeDesktop.found(alone, HOME)).toBe(false);
      await alone.mkdir(`${SESSION}/.claude/projects/-sessions-curie`);
      await alone.writeTextFile(`${SESSION}/.claude/projects/-sessions-curie/s1.jsonl`, fixture("cowork-session.jsonl"));
      expect(await claudeDesktop.found(alone, HOME)).toBe(true);
      expect(await claudeDesktop.read(alone, HOME)).toMatchObject({ prompts: [{}, {}], unreadable: 0, notes: [] });
      expect((await claudeDesktop.read(alone, HOME, { modifiedSince: 1000 })).prompts).toEqual([]);
    });
  });

  it("understands one line of a session at a time", () => {
    const line = (more: object) => JSON.stringify({ type: "user", uuid: "u1", timestamp: "2026-12-01T09:00:00Z", message: { role: "user", content: "Un prompt" }, ...more });
    expect(parseSessionLine(line({}))).toEqual({ at: Date.parse("2026-12-01T09:00:00Z"), typed: [{ id: "u1", date: Date.parse("2026-12-01T09:00:00Z"), text: "Un prompt" }] });
    expect(parseSessionLine(line({ entrypoint: "cli" }))).toBeNull(); // continued in the terminal
    expect(parseSessionLine(line({ timestamp: "hier" }))).toBeNull();
    expect(parseSessionLine(line({ textNotTyped: true }))?.typed).toEqual([]); // not typed, and in no wrapper known
    expect(parseSessionLine(line({ message: { role: "user", content: 'Que veut dire "toolUseResult": ici ?' } }))?.typed).toHaveLength(1);
  });
});

describe("what an import leaves out", () => {
  it("tells commands, replies and injected text from prompts", () => {
    expect(noiseOf("/model", 20)).toBe("command");
    expect(noiseOf("/effort max", 20)).toBe("command");
    expect(noiseOf("/code-review:start regarde le dernier commit en détail", 20)).toBe("command");
    expect(noiseOf("!git status --short", 20)).toBe("command");
    expect(noiseOf("/Users/me/Desktop/capture.png explique cette erreur", 20)).toBeNull();
    expect(noiseOf("oui", 20)).toBe("short");
    expect(noiseOf("merge la PR", 20)).toBe("short");
    expect(noiseOf("merge la PR", 5)).toBeNull();
    expect(noiseOf("<environment_context>\n  <cwd>/Users/me/dev</cwd>\n</environment_context>", 20)).toBe("injected");
    expect(noiseOf("<system-reminder>Rappel ajouté par l'outil</system-reminder>", 20)).toBe("injected");
    expect(noiseOf("<external_codex_apps_open_page>https://app.facturo.example</external_codex_apps_open_page>", 20)).toBe("injected");
    expect(noiseOf("<external> est une balise que j'ai écrite moi-même dans ce prompt", 20)).toBeNull();
    expect(noiseOf("<div> ne se ferme pas dans le gabarit de la page d'accueil", 20)).toBeNull();
    expect(noiseOf("Corrige le calcul de la TVA et ajoute un test.", 20)).toBeNull();
  });

  it("does not count the mark of a paste that is gone as words", () => {
    expect(typedLength("[Pasted text #1 +183 lines]")).toBe(0);
    expect(typedLength("[Image #2]  corrige ça ")).toBe(10);
    expect(noiseOf("[Pasted text #1 +183 lines] [Image #1]", 20)).toBe("short");
  });

  it("spots what looks like a key or a password, in French and in English", () => {
    const secrets = [
      "Voici la clé : sk_V9_abc_0123456789abcdefghijklmnop",
      "On m'a donné le mot de passe de la sauvegarde : tournesol42+",
      "Utilise la clé sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWx pour l'appel",
      "export GITHUB_TOKEN=ghp_0123456789abcdefghijABCDEFGHIJ012345",
      "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk",
      "curl -H 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345' https://api.example",
      "La base est sur postgres://facturo:s3cretPass@db.example:5432/facturo",
      "mot de passe : Tr0ub4dor&3xyz",
      "password=hunter2hunter2",
      "AKIAIOSFODNN7EXAMPLE est la clé d'accès",
    ];
    for (const text of secrets) expect(looksSecret(text), text).toBe(true);
    const plain = [
      "Corrige la page du mot de passe oublié : https://app.facturo.example/reset2",
      "Renomme la colonne sk_client_id_de_facturation dans la base",
      "Ajoute un champ mot de passe au formulaire, avec une confirmation.",
      "The token: string field should be optional in the type.",
      "Vérifie le fichier sk-learn.md et le dossier https://example.com/a:b",
      "Le serveur écoute sur http://localhost:8080/@admin",
    ];
    for (const text of plain) expect(looksSecret(text), text).toBe(false);
    expect(noiseOf(secrets[0], 20)).toBe("secret");
    expect(withoutSecrets("Avec le jeton token=gh8dK2mPq7Lx9Zw4 puis relance")).toBe("Avec le jeton ••• puis relance");
  });
});

describe("from a folder to a project", () => {
  const projects = [INBOX, "Facturo", "Forge fleet patching", "Serveurs"];

  it("takes a worktree for its repository", () => {
    expect(repositoryOf("/Users/me/dev/facturo/.claude/worktrees/ecran")).toBe("/Users/me/dev/facturo");
    expect(repositoryOf("/Users/me/dev/facturo/.worktrees/fix/src/")).toBe("/Users/me/dev/facturo");
    expect(repositoryOf("/Users/me/dev/facturo/")).toBe("/Users/me/dev/facturo");
    expect(folderName("/Users/me/dev/facturo/.claude/worktrees/ecran")).toBe("facturo");
    expect(folderName("C:\\Users\\me\\dev\\Serveurs")).toBe("Serveurs");
    expect(shortPath("/Users/me/dev/facturo")).toBe("~/dev/facturo");
  });

  it("finds the project named like the folder, whatever the case, the accents and the dashes", () => {
    expect(projectFor("/Users/me/dev/facturo", projects, {})).toBe("Facturo");
    expect(projectFor("/Users/me/dev/forge-fleet_patching", projects, {})).toBe("Forge fleet patching");
    expect(projectFor("/Users/me/dev/sérveurs", projects, {})).toBe("Serveurs");
    expect(projectFor("/Users/me/dev/blog", projects, {})).toBeNull();
  });

  it("prefers what was chosen for the folder, then for the closest folder above it", () => {
    const remembered = { "/Users/me/dev/api": "Facturo", "/Users/me/dev/api/infra": "Serveurs", "/Users/me/dev/old": "Projet supprimé" };
    expect(projectFor("/Users/me/dev/api", projects, remembered)).toBe("Facturo");
    expect(projectFor("/Users/me/dev/api/front/src", projects, remembered)).toBe("Facturo");
    expect(projectFor("/Users/me/dev/api/infra/ansible", projects, remembered)).toBe("Serveurs");
    expect(projectFor("/Users/me/dev/api/.claude/worktrees/x", projects, remembered)).toBe("Facturo");
    expect(projectFor("/Users/me/dev/apiary", projects, remembered)).toBeNull(); // not inside /dev/api
    expect(projectFor("/Users/me/dev/old", projects, remembered)).toBeNull(); // its project is gone
  });

  it("follows the link of a folder whatever the project is called, and to the letter when two names are alike", () => {
    const links = { "/Users/me/dev/api": "Cuisine", "/Users/me/dev/facturo": INBOX, "/Users/me/dev/front": "site-photo" };
    const named = [INBOX, "Facturo", "Cuisine", "Site photo", "site-photo"];
    expect(projectFor("/Users/me/dev/api", named, links)).toBe("Cuisine");
    expect(projectFor("/Users/me/dev/facturo", named, links)).toBe(INBOX); // kept out of the project that has its name
    expect(projectFor("/Users/me/dev/front", named, links)).toBe("site-photo");
    expect(projectNamed("/Users/me/dev/facturo/.claude/worktrees/fix", named)).toBe("Facturo");
  });

  it("takes up the choices of an earlier version whose project is still there", () => {
    const remembered = { "/Users/me/dev/api": "facturo", "/Users/me/dev/fleet": "Forge-Fleet_patching", "/Users/me/dev/infra": "Serveurs", "/Users/me/dev/old": "Projet renommé" };
    expect(adopted(remembered, projects, { "/Users/me/dev/infra": "Facturo" })).toEqual({ "/Users/me/dev/api": "Facturo", "/Users/me/dev/fleet": "Forge fleet patching" });
  });

  it("lists the folders the tools were used in, the last one first", () => {
    const typed = (cwd: string | undefined, date: number): SourcePrompt => ({ text: "…", date, cwd, sourceId: `t:${date}` });
    expect(
      toolFolders([
        { source: "claude-code", prompts: [typed("/dev/api", 1), typed("/dev/infra", 5), typed("/dev/api/.claude/worktrees/fix", 3), typed(undefined, 9)] },
        { source: "codex", prompts: [typed("/dev/api/", 7)] },
      ]),
    ).toEqual([
      { cwd: "/dev/api", sources: ["claude-code", "codex"], last: 7, sourceIds: ["t:1", "t:3", "t:7"] },
      { cwd: "/dev/infra", sources: ["claude-code"], last: 5, sourceIds: ["t:5"] },
    ]);
  });

  it("excludes a folder and what is inside it", () => {
    const excluded = ["/Users/me/clients"];
    expect(isExcluded("/Users/me/clients", excluded)).toBe(true);
    expect(isExcluded("/Users/me/clients/notaire/actes", excluded)).toBe(true);
    expect(isExcluded("/Users/me/clients-perso", excluded)).toBe(false);
    expect(isExcluded("/Users/me/dev", [""])).toBe(false);
  });
});

describe("planning an import", () => {
  /** A prompt typed so many minutes after the start of the day. */
  const typed = (minute: number, text: string, cwd?: string): SourcePrompt => {
    const date = 1794268800000 + minute * 60_000;
    return { text, date, cwd, sourceId: `claude-code:test:${date}` };
  };
  const context = (more: Partial<PlanContext> = {}): PlanContext => ({
    known: new Set(),
    texts: new Set(),
    projects: [INBOX, "Facturo"],
    minLength: DEFAULT_MIN_LENGTH,
    excluded: [],
    links: {},
    ...more,
  });

  const blog = typed(1, "Propose un plan d'article sur la photographie de paysage.", "/Users/me/dev/blog-photo");
  const client = typed(3, "Résume les obligations de conservation des actes numérisés.", "/Users/me/clients/notaire");
  const facture = typed(5, "Ajoute un export CSV des factures filtrées par client.", "/Users/me/dev/facturo");
  const lost = typed(6, "Un prompt dont l'outil n'a pas gardé le dossier de travail.");
  const worktree = typed(7, "Écris les tests de la relance des factures en retard.", "/Users/me/dev/facturo/.claude/worktrees/relances");
  // In the order a reader could give them: not sorted.
  const all = [worktree, blog, typed(2, "/clear", "/Users/me/dev/facturo"), client, typed(4, "continue", "/Users/me/dev/facturo"), lost, facture];

  it("sorts the prompts into folders, each with its project, and counts what it leaves out", () => {
    const secret = typed(8, "Déploie avec la clé sk-abcdefghijklmnopqrstuvwx sur la préproduction", "/Users/me/dev/facturo");
    const plan = planImport([...all, secret], context({ excluded: ["/Users/me/clients"] }));
    expect(plan.folders.map((f) => [f.cwd, f.project, f.isNew, f.excluded, f.prompts.map((p) => p.text.slice(0, 12))])).toEqual([
      ["/Users/me/dev/facturo", "Facturo", false, false, ["Ajoute un ex", "Écris les te"]],
      ["/Users/me/clients/notaire", "notaire", true, true, ["Résume les o"]],
      ["/Users/me/dev/blog-photo", "blog-photo", true, false, ["Propose un p"]],
      ["", INBOX, false, false, ["Un prompt do"]],
    ]);
    expect(plan.leftOut).toEqual({ known: 0, commands: 1, short: 1, injected: 0, repeats: 0, secrets: [secret] });
    expect(plan.newest).toBe(secret.date);
  });

  it("leaves out what is already there, by id or word for word", () => {
    const plan = planImport(all, context({ known: new Set([facture.sourceId]), texts: new Set([textKey("Propose un plan  d'article sur la\nphotographie de paysage. ")]) }));
    expect(plan.leftOut).toMatchObject({ known: 1, repeats: 1 });
    expect(plan.folders.flatMap((f) => f.prompts).sort((a, b) => a.date - b.date)).toEqual([client, lost, worktree]);
  });

  it("sends every folder linked to a project there, whatever they are called", () => {
    const plan = planImport([blog, facture], context({ projects: [INBOX, "Site"], links: { [blog.cwd!]: "Site", [facture.cwd!]: "Site" } }));
    expect(plan.folders.map((f) => [f.project, f.isNew])).toEqual([["Site", false], ["Site", false]]);
    expect(automaticChoice(plan).map((f) => f.project)).toEqual(["Site", "Site"]);
  });

  it("keeps a text sent several times once, at its first date, and files each prompt where it was chosen", () => {
    const again = typed(9, "Ajoute un export CSV des factures  filtrées par client.\n", "/Users/me/dev/blog-photo");
    const plan = planImport([...all, again], context());
    const items = chosenPrompts("claude-code", plan.folders);
    expect(items.map((i) => [i.project, i.body.slice(0, 12)])).toEqual([
      ["blog-photo", "Propose un p"],
      ["notaire", "Résume les o"],
      ["Facturo", "Ajoute un ex"],
      [INBOX, "Un prompt do"],
      ["Facturo", "Écris les te"],
    ]);
    expect(items[2]).toEqual({ project: "Facturo", body: facture.text, created: new Date(facture.date), source: "claude-code", sourceId: facture.sourceId });
  });

  it("without a review, takes the folders not excluded, and sends those without a project to the Inbox", () => {
    const plan = planImport(all, context({ excluded: ["/Users/me/clients/notaire"] }));
    const items = chosenPrompts("claude-code", automaticChoice(plan));
    expect(items.map((i) => [i.project, i.body.slice(0, 12)])).toEqual([
      [INBOX, "Propose un p"],
      ["Facturo", "Ajoute un ex"],
      [INBOX, "Un prompt do"],
      ["Facturo", "Écris les te"],
    ]);
  });
});

describe("settings of the sources", () => {
  it("start with everything off", () => {
    for (const saved of [null, "", "pas du JSON", "[]", '{"sources": 3}']) {
      const settings = parseSettings(saved);
      expect(settings.sources["claude-code"]).toEqual({ enabled: false, auto: false, since: undefined, checkedAt: undefined, last: undefined });
      expect(settings).toMatchObject({ minLength: DEFAULT_MIN_LENGTH, excluded: [], folders: {} });
    }
  });

  it("come back as they were saved", () => {
    const saved = parseSettings(null);
    saved.sources.codex = { enabled: true, auto: true, since: 1794268800000, checkedAt: 1794268900000, last: { at: 1794268900000, added: 3, secrets: 1, unreadable: 0, problem: undefined } };
    saved.minLength = 12;
    saved.excluded = ["/Users/me/clients"];
    saved.folders = { "/Users/me/dev/facturo": "Facturo" };
    expect(parseSettings(JSON.stringify(saved))).toEqual(saved);
  });

  it("never keep importing from a source whose first import was not reviewed", () => {
    const settings = parseSettings('{"sources": {"claude-code": {"enabled": true, "auto": true}}, "minLength": -4}');
    expect(settings.sources["claude-code"]).toMatchObject({ enabled: true, auto: false });
    expect(settings.minLength).toBe(DEFAULT_MIN_LENGTH);
  });

  it("read a list of folders typed one per line", () => {
    expect(parseFolders(" /Users/me/clients/ \n\n/Users/me/perso\n/Users/me/clients\n")).toEqual(["/Users/me/clients", "/Users/me/perso"]);
  });
});

describe("Codex sessions and history", () => {
  const SESSION = "0a1b2c3d-4a2c-7c11-9d3e-00000000000";
  let fs: ReturnType<typeof createMemoryFs>;
  beforeEach(async () => {
    fs = createMemoryFs();
    await fs.mkdir(`${HOME}/.codex/sessions/2026/11/09`);
    await fs.mkdir(`${HOME}/.codex/sessions/2026/03/02`);
    await fs.writeTextFile(`${HOME}/.codex/sessions/2026/11/09/rollout-2026-11-09T09-34-40-${SESSION}1.jsonl`, fixture("codex-rollout.jsonl"));
    await fs.writeTextFile(`${HOME}/.codex/sessions/2026/11/09/rollout-2026-11-09T10-00-00-${SESSION}3.jsonl`, fixture("codex-rollout-subagent.jsonl"));
    await fs.writeTextFile(`${HOME}/.codex/sessions/2026/03/02/rollout-2026-03-02T15-00-00-${SESSION}2.jsonl`, fixture("codex-rollout-2026-03.jsonl"));
  });

  it("reads the prompts typed in each session, and nothing that Codex or a sub-agent wrote", async () => {
    const { prompts, unreadable } = await codex.read(fs, HOME);
    expect(unreadable).toBe(0); // a line cut short inside a file is passed over like any line that is not a prompt
    expect(prompts.map((p) => [p.cwd, p.text])).toEqual([
      ["/Users/me/dev/facturo", "Le total TTC n'est pas recalculé quand je change le taux de TVA d'une ligne."],
      ["/Users/me/dev/facturo", "Ajoute un test qui couvre le changement de taux."],
      ["/Users/me/dev/serveurs", "Écris un playbook Ansible pour les mises à jour de sécurité des serveurs Ubuntu."],
      ["/Users/me/dev/serveurs", "Ajoute une vérification de l'espace disque avant les mises à jour."],
    ]);
    expect(prompts[2].date).toBe(Date.parse("2026-11-09T08:36:10.200Z"));
    expect(prompts[2].sourceId).toMatch(/^codex:0a1b2c3d:[0-9a-z]+$/);
    expect(new Set(prompts.map((p) => p.sourceId)).size).toBe(4);
  });

  it("adds what only the history of the terminal interface still has, without taking a prompt twice", async () => {
    await fs.writeTextFile(`${HOME}/.codex/history.jsonl`, fixture("codex-history.jsonl"));
    await fs.writeTextFile(`${HOME}/.codex/sessions/2026/03/02/rollout-2026-01-01T10-00-00-0199aaaa-0000-7000-8000-000000000009.jsonl.zst`, "(compressed)");
    const sessionsOnly = (await codex.read(createFsWithout(fs, `${HOME}/.codex/history.jsonl`), HOME)).prompts;
    const { prompts, unreadable, notes } = await codex.read(fs, HOME);
    expect(unreadable).toBe(2);
    expect(notes).toEqual(["1 older session of Codex is compressed (.zst) and was not read."]);
    const added = prompts.filter((p) => !sessionsOnly.some((s) => s.sourceId === p.sourceId));
    expect(added.map((p) => [p.cwd, p.text, p.date])).toEqual([
      ["/Users/me/dev/facturo", "!git status", 1772460400000],
      [undefined, "Génère la configuration Nginx du nouveau serveur, avec la redirection HTTPS.", 1767258000000],
    ]);
    expect(prompts).toHaveLength(6);
  });

  it("understands one line of a session file at a time", () => {
    expect(parseRolloutLine('{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"x"}]}}')).toBeNull();
    expect(parseRolloutLine('{"timestamp":"2026-03-02T14:00:01.000Z","type":"event_msg","payload":{"type":"user_message","message":"x","kind":"user_instructions"}}')).toBeNull();
    expect(parseRolloutLine('{"timestamp":"pas une date","type":"event_msg","payload":{"type":"user_message","message":"x"}}')).toBeNull();
    expect(parseRolloutLine('{"type":"session_meta","payload":{"id":"s","cwd":"/d","source":"exec"}}')).toEqual({ kind: "session", id: "s", cwd: "/d", ofUser: true });
    expect(parseRolloutLine('{"type":"session_meta","payload":{"id":"s","source":"cli","thread_source":"guardian_review"}}')).toMatchObject({ ofUser: false });
  });

  it("looks only at what changed, in the sessions of the last days, when told since when", async () => {
    const now = Date.parse("2026-11-09T12:00:00Z");
    fs = createMemoryFs(() => now);
    await fs.mkdir(`${HOME}/.codex/sessions/2026/11/09`);
    await fs.mkdir(`${HOME}/.codex/sessions/2026/03/02`);
    await fs.writeTextFile(`${HOME}/.codex/sessions/2026/11/09/rollout-2026-11-09T09-34-40-${SESSION}1.jsonl`, fixture("codex-rollout.jsonl"));
    await fs.writeTextFile(`${HOME}/.codex/sessions/2026/03/02/rollout-2026-03-02T15-00-00-${SESSION}2.jsonl`, fixture("codex-rollout-2026-03.jsonl"));
    const since = Date.parse("2026-11-09T08:37:00Z");
    const recent = await codex.read(fs, HOME, { since, modifiedSince: now - 60_000 });
    expect(recent.prompts.map((p) => p.text)).toEqual(["Ajoute une vérification de l'espace disque avant les mises à jour."]);
    expect((await codex.read(fs, HOME, { since, modifiedSince: now })).prompts).toEqual([]);
  });

  it("never holds a session file of hundreds of megabytes whole", async () => {
    const isBig = (path: string) => path.endsWith(`${SESSION}1.jsonl`);
    let oneByOne = 0;
    const big: typeof fs = {
      ...fs,
      stat: async (path) => ({ ...(await fs.stat(path)), ...(isBig(path) ? { size: 500 * 1024 * 1024 } : {}) }),
      readTextFile: async (path) => {
        if (isBig(path)) throw new Error("read whole");
        return fs.readTextFile(path);
      },
      async *readLines(path) {
        for await (const line of fs.readLines(path)) {
          oneByOne++;
          yield line;
        }
      },
    };
    const { prompts, unreadable } = await codex.read(big, HOME);
    expect(unreadable).toBe(0);
    expect(prompts).toHaveLength(4);
    expect(oneByOne).toBe(fixture("codex-rollout.jsonl").trimEnd().split("\n").length);

    // The session of a sub-agent is left after its first line, however long it is.
    oneByOne = 0;
    const subagent: typeof fs = { ...big, stat: async (path) => ({ ...(await fs.stat(path)), size: 500 * 1024 * 1024 }), readTextFile: big.readTextFile };
    await fs.remove(`${HOME}/.codex/sessions/2026/03`);
    await fs.remove(`${HOME}/.codex/sessions/2026/11/09/rollout-2026-11-09T09-34-40-${SESSION}1.jsonl`);
    expect((await codex.read(subagent, HOME)).prompts).toEqual([]);
    expect(oneByOne).toBe(1);
  });

  it("says so when no file starts like a session", async () => {
    const other = createMemoryFs();
    await other.mkdir(`${HOME}/.codex/sessions/2027/01/01`);
    await other.writeTextFile(`${HOME}/.codex/sessions/2027/01/01/rollout-2027-01-01T10-00-00-x.jsonl`, '{"kind":"header","version":9}\n{"kind":"turn"}\n');
    await expect(codex.read(other, HOME)).rejects.toThrow(FormatError);
    expect(await codex.found(other, HOME)).toBe(true);
    expect(await codex.found(createMemoryFs(), HOME)).toBe(false);
  });
});

describe("Gemini CLI logs", () => {
  let fs: ReturnType<typeof createMemoryFs>;
  beforeEach(async () => {
    fs = createMemoryFs();
    await fs.mkdir(`${HOME}/.gemini/tmp/recettes/chats`);
    await fs.writeTextFile(`${HOME}/.gemini/tmp/recettes/logs.json`, fixture("gemini-logs.json"));
    await fs.writeTextFile(`${HOME}/.gemini/tmp/recettes/chats/session-2026-11-10T09-12-5f0e9a2c.jsonl`, '{"sessionId":"5f0e9a2c"}\n');
    await fs.writeTextFile(`${HOME}/.gemini/projects.json`, JSON.stringify({ projects: { "/Users/me/dev/recettes": "recettes" } }));
  });

  it("reads what was typed in each project, with the folder the project stands for", async () => {
    const { prompts, unreadable } = await geminiCli.read(fs, HOME);
    expect(unreadable).toBe(1); // the entry whose number is not one
    expect(prompts).toEqual([
      { text: "/help", date: Date.parse("2026-11-10T09:12:44.000Z"), cwd: "/Users/me/dev/recettes", sourceId: "gemini-cli:5f0e9a2c:0" },
      {
        text: "Ajoute une recherche de recettes par ingrédients disponibles, avec un filtre végétarien.",
        date: Date.parse("2026-11-10T09:13:02.000Z"),
        cwd: "/Users/me/dev/recettes",
        sourceId: "gemini-cli:5f0e9a2c:1",
      },
      {
        text: "@src/ecran.tsx l'écran d'accueil doit proposer les recettes de saison.",
        date: Date.parse("2026-11-10T09:20:10.000Z"),
        cwd: "/Users/me/dev/recettes",
        sourceId: "gemini-cli:5f0e9a2c:2",
      },
    ]);
  });

  it("asks the folder itself when the registry does not know it, and reads a copied project once", async () => {
    const hash = "a".repeat(64);
    await fs.remove(`${HOME}/.gemini/projects.json`);
    await fs.writeTextFile(`${HOME}/.gemini/tmp/recettes/.project_root`, "/Users/me/dev/recettes\n");
    // What a version before 0.29 left, and a later one copied under the name "recettes".
    await fs.mkdir(`${HOME}/.gemini/tmp/${hash}`);
    await fs.writeTextFile(`${HOME}/.gemini/tmp/${hash}/logs.json`, fixture("gemini-logs.json"));
    await fs.mkdir(`${HOME}/.gemini/tmp/vide`); // a project where nothing was typed
    const { prompts } = await geminiCli.read(fs, HOME);
    expect(prompts.map((p) => p.cwd)).toEqual(["/Users/me/dev/recettes", "/Users/me/dev/recettes", "/Users/me/dev/recettes"]);
  });

  it("gives what was typed after a moment, and says so when no log is a list of entries", async () => {
    const after = await geminiCli.read(fs, HOME, { since: Date.parse("2026-11-10T09:15:00.000Z") });
    expect(after.prompts.map((p) => p.sourceId)).toEqual(["gemini-cli:5f0e9a2c:2"]);
    expect((await geminiCli.read(fs, HOME, { modifiedSince: Date.now() + 1000 })).prompts).toEqual([]);
    expect(parseLogs("{}")).toBeNull();
    expect(parseLogs("[]")).toEqual({ entries: [], unreadable: 0 });
    await fs.writeTextFile(`${HOME}/.gemini/tmp/recettes/logs.json`, '{"version": 2, "entries": []}');
    await expect(geminiCli.read(fs, HOME)).rejects.toThrow(FormatError);
  });
});

/** The same files, as if `missing` was not there. */
function createFsWithout(fs: ReturnType<typeof createMemoryFs>, missing: string): ReturnType<typeof createMemoryFs> {
  return { ...fs, exists: async (path) => path !== missing && fs.exists(path) };
}
