import { describe, expect, it } from "vitest";
import { findPatterns } from "../src/lib/patterns";
import { RECURRING, SAMPLE } from "./fixtures";

/** The prompts of an import: the four subjects of the sample, then the wordings that come back, mixed. */
const PASTED = [...SAMPLE.map((s) => s.text), ...RECURRING.map((r) => r.text)];
const usesOf = (wording: string) => RECURRING.flatMap((r, i) => (r.wording === wording ? [SAMPLE.length + i] : []));

describe("findPatterns", () => {
  const found = findPatterns(PASTED);
  const textOf = (wording: string) => found.find((p) => p.items.join() === usesOf(wording).join())?.text;

  it("lists each wording that comes back once, with … where its prompts differ", () => {
    expect(textOf("issue")).toBe("Écris une issue GitHub pour cette demande, avec le contexte et les critères d'acceptation : …");
    expect(textOf("relecture")).toBe("Repasse sur la page … et corrige les fautes d'orthographe, sans toucher à la mise en page.");
    expect(textOf("traite")).toBe("Traite cette issue : …"); // a web address three times, a number once
    expect(textOf("test")).toBe("Ajoute un test unitaire dans … qui couvre … puis lance toute la suite."); // a file, then a subject
    expect(found).toHaveLength(7);
  });

  it("does the same in English", () => {
    expect(textOf("write")).toBe("Write an issue for this request, with acceptance criteria: …");
    expect(textOf("again")).toBe("Go over this page again and fix the typos: …");
  });

  it("gives a prompt written the same each time as it is, without …", () => {
    expect(textOf("relu")).toBe("Relis ton dernier message et vérifie que rien n'a été oublié.");
  });

  it("puts the wording found in the most prompts first, and each prompt in one pattern at most", () => {
    expect(found.map((p) => p.items.length)).toEqual([4, 4, 3, 3, 3, 3, 3]);
    const all = found.flatMap((p) => p.items);
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((i) => RECURRING[i - SAMPLE.length]?.wording)).toBe(true); // none of the sample, none of the prompts like no other
  });

  it("does not report prompts that are about the same subject, in different words", () => {
    expect(findPatterns(SAMPLE.map((s) => s.text))).toEqual([]); // "le total TTC" is in three of them
    expect(findPatterns(["Add a CSV export of the invoices.", "The invoice PDF needs the logo.", "Why is the invoice total wrong on the invoices page?"])).toEqual([]);
  });

  it("finds nothing in an import with no wording that comes back", () => {
    expect(findPatterns([])).toEqual([]);
    expect(findPatterns(["Un seul prompt, écrit une fois."])).toEqual([]);
    expect(findPatterns(RECURRING.filter((r) => r.wording === null).map((r) => r.text))).toEqual([]); // written twice: not enough
  });

  it("can be told how many times is several times", () => {
    const twice = RECURRING.filter((r) => r.wording === null).map((r) => r.text);
    expect(findPatterns(twice, { minSeen: 2 })).toEqual([
      { text: "Résume ce fil de discussion en cinq points, pour quelqu'un qui n'a pas suivi : …", items: [0, 1] },
    ]);
    expect(findPatterns(PASTED, { minSeen: 4 }).map((p) => p.items.length)).toEqual([4, 4]);
    // The two English wordings have nine words, and "Traite cette issue" three.
    expect(findPatterns(PASTED, { minWords: 10 }).map((p) => p.text.split(" ").slice(0, 2).join(" "))).toEqual(["Écris une", "Repasse sur", "Ajoute un", "Relis ton"]);
  });

  it("keeps what looked like it would change when it is the same in every prompt", () => {
    const same = ["tarifs", "contact", "mentions légales"].map((page) => `Compare la page ${page} avec https://vitrine.example/ancien et liste les écarts.`);
    expect(findPatterns(same)).toEqual([{ text: "Compare la page … avec https://vitrine.example/ancien et liste les écarts.", items: [0, 1, 2] }]);
  });

  it("puts … inside the quotes and the code marks of what changes", () => {
    const quoted = ["Bonjour", "Bienvenue chez nous", "Votre panier est vide"].map((text) => `Traduis "${text}" en anglais, sur le ton du site.`);
    expect(findPatterns(quoted)[0].text).toBe('Traduis "…" en anglais, sur le ton du site.');
    const code = ["scanLibrary", "movePrompt(fs, root)", "fold"].map((name) => `Explique ce que fait \`${name}\` et où elle est appelée.`);
    expect(findPatterns(code)[0].text).toBe("Explique ce que fait `…` et où elle est appelée.");
  });

  it("does not let one prompt in many that says more put … around the wording", () => {
    const uses = [12, 31, 7, 45, 9, 60].map((n) => `Traite cette issue : https://github.com/moi/facturo/issues/${n}`);
    expect(findPatterns([...uses, "ok, traite cette issue : https://github.com/moi/facturo/issues/3 et préviens-moi"])).toEqual([
      { text: "Traite cette issue : …", items: [0, 1, 2, 3, 4, 5, 6] },
    ]);
    // In three prompts, one is many.
    expect(findPatterns([uses[0], uses[1], "ok, traite cette issue : #3"])[0].text).toBe("… Traite cette issue : …");
  });

  it("wants a short wording to be nearly all of its prompts", () => {
    const subjects = ["le total TTC n'est pas recalculé", "la modale déborde sur un petit écran", "l'export CSV oublie la dernière ligne"];
    expect(findPatterns(subjects.map((subject) => `Corrige ce bug : ${subject}`))).toEqual([]);
    expect(findPatterns([12, 31, 7].map((n) => `Corrige ce bug : #${n}`))).toEqual([{ text: "Corrige ce bug : …", items: [0, 1, 2] }]);
  });

  it("keeps the lines of a wording that has several", () => {
    const uses = ["la page des tarifs", "le formulaire de contact", "l'export des factures"].map(
      (subject) => `Écris une issue pour cette demande :\n${subject}\n\nContraintes :\n- pas de nouvelle dépendance\n- les tests passent`,
    );
    expect(findPatterns(uses)[0].text).toBe("Écris une issue pour cette demande : …\n\nContraintes :\n- pas de nouvelle dépendance\n- les tests passent");
  });

  it("goes through a long import quickly", () => {
    const many = Array.from({ length: 40 }, () => PASTED).flat(); // 1,640 prompts
    const start = performance.now();
    expect(findPatterns(many).length).toBeGreaterThan(0);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
