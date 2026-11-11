import { describe, expect, it } from "vitest";
import { cleanProjectName, fold, isProvisionalName, previewOf, slugOf, splitPrompts, stamp, titleOf, uniqueName } from "../src/lib/text";

describe("text helpers", () => {
  it("folds case and accents", () => {
    expect(fold("Éclipse TOTALE à Noël")).toBe("eclipse totale a noel");
  });

  it("takes the first non-empty line as title", () => {
    expect(titleOf("\n\n  Ajouter un export CSV  \nsuite")).toBe("Ajouter un export CSV");
    expect(titleOf("   \n")).toBe("Untitled");
    expect(titleOf("x".repeat(200)).length).toBe(90);
  });

  it("previews what follows the title", () => {
    expect(previewOf("Titre\n\nligne 2\nligne 3")).toBe("ligne 2 ligne 3");
    expect(previewOf("Titre seul")).toBe("");
  });

  it("splits a pasted tab on two or more blank lines by default", () => {
    const pasted = "Premier prompt\nsuite du premier\n\nencore le premier\n\n\n\nDeuxième prompt\r\n\r\n\r\nTroisième";
    expect(splitPrompts(pasted)).toEqual([
      "Premier prompt\nsuite du premier\n\nencore le premier",
      "Deuxième prompt",
      "Troisième",
    ]);
    expect(splitPrompts(pasted, 1)).toHaveLength(4);
    expect(splitPrompts("  \n\n \n")).toEqual([]);
  });

  it("builds safe ASCII file names", () => {
    expect(stamp(new Date(2026, 10, 11, 15, 4))).toBe("2026-11-11 1504");
    expect(slugOf("Lors de la création: l'interface d'un <nouveau> dossier ?")).toBe(
      "lors de la creation l'interface d'un nouveau dossier",
    );
    expect(slugOf("a/b\\c")).toBe("a b c");
    expect(slugOf("  \n ")).toBe("");
    expect(slugOf("mot ".repeat(40)).length).toBeLessThanOrEqual(60);
    expect(slugOf("Fin avec points...")).toBe("fin avec points");
  });

  it("recognises timestamp-only names", () => {
    expect(isProvisionalName("2026-11-11 1524.txt")).toBe(true);
    expect(isProvisionalName("2026-11-11 1524 (2).txt")).toBe(true);
    expect(isProvisionalName("2026-11-11 1524 export csv.txt")).toBe(false);
    expect(isProvisionalName("notes.txt")).toBe(false);
  });

  it("cleans project names", () => {
    expect(cleanProjectName("  Mon / projet: v2.  ")).toBe("Mon projet v2");
    expect(cleanProjectName("._hidden")).toBe("hidden");
    expect(cleanProjectName(" / ")).toBe("");
  });

  it("finds a free name", () => {
    expect(uniqueName("a.txt", ["b.txt"])).toBe("a.txt");
    expect(uniqueName("a.txt", ["A.txt", "a (2).txt"])).toBe("a (3).txt");
    expect(uniqueName("Projet", ["projet"])).toBe("Projet (2)");
  });
});
