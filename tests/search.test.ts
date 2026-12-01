import { describe, expect, it } from "vitest";
import { excerpt, findSimilar, highlight, searchPrompts } from "../src/lib/search";
import type { Tag } from "../src/lib/tags";
import type { Prompt } from "../src/lib/types";

let n = 0;
const prompt = (body: string, project = "Inbox", created = "2026-11-01T10:00:00.000Z", tags: string[] = []): Prompt => ({
  uid: `t${++n}`,
  id: `${project}/${n}.txt`,
  project,
  fileName: `${n}.txt`,
  body,
  created,
  imported: false,
  updated: created,
  usedAt: null,
  pinned: false,
  tags,
});

describe("search", () => {
  const a = prompt("Éclipse totale\nPrépare la liste du matériel", "Voyage", "2026-11-01T10:00:00.000Z");
  const b = prompt("Liste du matériel\npour observer une eclipse partielle", "Voyage", "2026-11-05T10:00:00.000Z");
  const c = prompt("Export CSV des factures", "Facturation", "2026-11-09T10:00:00.000Z");
  const all = [a, b, c];

  it("ignores accents and case, and needs every word", () => {
    expect(searchPrompts(all, "ECLIPSE")).toEqual([a, b]); // title match first
    expect(searchPrompts(all, "eclipse partielle")).toEqual([b]);
    expect(searchPrompts(all, "mater")).toEqual([b, a]); // partial word, title match first
    expect(searchPrompts(all, "eclipse factures")).toEqual([]);
    expect(searchPrompts(all, "   ")).toEqual([]);
  });

  it("matches the project name too", () => {
    expect(searchPrompts(all, "facturation")).toEqual([c]);
  });

  it("matches the labels of the tags too, as they are now", () => {
    const urgent: Tag = { id: "t1", label: "À relire", color: "red" };
    const idea: Tag = { id: "t2", label: "idée", color: "yellow" };
    const d = prompt("Corrige le total TTC", "Facturation", "2026-11-10T10:00:00.000Z", ["t1", "gone"]);
    const e = prompt("Une idée de tableau de bord", "Facturation", "2026-11-11T10:00:00.000Z", ["t2"]);
    const f = prompt("Relire le contrat", "Inbox", "2026-11-12T10:00:00.000Z");
    const tagged = [...all, d, e, f];
    expect(searchPrompts(tagged, "relire", [urgent, idea])).toEqual([f, d]); // the title first, then the tag
    expect(searchPrompts(tagged, "a relire total", [urgent, idea])).toEqual([d]); // words of the tag and of the text together
    expect(searchPrompts(tagged, "IDEE", [urgent, idea])).toEqual([e]);
    expect(searchPrompts(tagged, "relire")).toEqual([f]); // without the tags, the text only
    expect(searchPrompts(tagged, "gone", [urgent, idea])).toEqual([]); // an id is not a label
    // A tag that is renamed is found under its new label at once, the prompt being the same object.
    expect(searchPrompts(tagged, "urgent", [{ ...urgent, label: "Urgent" }, idea])).toEqual([d]);
    expect(searchPrompts(tagged, "relire", [{ ...urgent, label: "Urgent" }, idea])).toEqual([f]);
  });

  it("highlights matches in the original text", () => {
    expect(highlight("Éclipse totale", ["eclipse"])).toEqual([
      { text: "Éclipse", hit: true },
      { text: " totale", hit: false },
    ]);
    expect(highlight("rien", ["x"])).toEqual([{ text: "rien", hit: false }]);
  });

  it("excerpts around the first match", () => {
    const long = "début ".repeat(60) + "le mot rare est ici " + "fin ".repeat(60);
    const cut = excerpt(long, ["rare"]);
    expect(cut).toContain("rare");
    expect(cut.length).toBeLessThanOrEqual(182);
    expect(excerpt("court texte", ["texte"])).toBe("court texte");
  });
});

describe("findSimilar", () => {
  const first = prompt("Ajoute un export CSV des factures filtrées par client et par période avec le montant total");
  const rewrite = prompt("Il faudrait un export CSV des factures par client, filtré par période, avec le montant et le total TTC");
  const other = prompt("Écris un playbook Ansible pour les mises à jour de sécurité des serveurs Ubuntu");
  const short = prompt("export CSV factures");

  it("finds a prompt that says the same thing in other words", () => {
    expect(findSimilar(rewrite, [first, rewrite, other, short])).toEqual([first]);
  });

  it("stays quiet for unrelated or very short prompts", () => {
    expect(findSimilar(other, [first, rewrite, other, short])).toEqual([]);
    expect(findSimilar(short, [first, rewrite, other, short])).toEqual([]);
  });
});
