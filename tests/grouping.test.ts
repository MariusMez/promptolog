import { describe, expect, it } from "vitest";
import { suggestGroups } from "../src/lib/grouping";
import { keywordsOf, sitesOf } from "../src/lib/keywords";
import { INBOX } from "../src/lib/types";
import { SAMPLE } from "./fixtures";

describe("keywords", () => {
  it("keeps topic words, drops filler, numbers and URLs", () => {
    const terms = keywordsOf("J'aimerais ajouter 3 exports CSV des Factures, voir https://x.example/a").map((k) => k.term);
    expect(terms).toEqual(["export", "CSV".toLowerCase(), "facture"]);
  });

  it("reads sites and repositories out of URLs", () => {
    expect(sitesOf("voir https://app.facturo.example/invoices/1 et https://www.google.com/search?q=x")).toEqual([
      { key: "app.facturo.example", label: "facturo" },
    ]);
    expect(sitesOf("https://github.com/me/promptolog/issues/19 http://localhost:8000/x http://10.0.0.4/")).toEqual([
      { key: "github.com/me/promptolog", label: "promptolog" },
    ]);
  });
});

describe("suggestGroups", () => {
  const groups = suggestGroups(SAMPLE.map((s) => s.text));

  it("puts every prompt in exactly one group", () => {
    const all = groups.flatMap((g) => g.items).sort((a, b) => a - b);
    expect(all).toEqual(SAMPLE.map((_, i) => i));
  });

  it("separates the four subjects of the sample", () => {
    const report = groups.map((g) => `${g.name}: ${g.items.map((i) => SAMPLE[i].topic).join(",")}`);
    // Each real group holds a single subject…
    for (const g of groups.filter((g) => g.name !== INBOX)) {
      expect(new Set(g.items.map((i) => SAMPLE[i].topic)).size, report.join(" | ")).toBe(1);
    }
    // …and most prompts were placed.
    const placed = groups.filter((g) => g.name !== INBOX).reduce((n, g) => n + g.items.length, 0);
    expect(placed, report.join(" | ")).toBeGreaterThanOrEqual(12);
    expect(groups.filter((g) => g.name !== INBOX).length, report.join(" | ")).toBeLessThanOrEqual(5);
  });

  it("names a group after the site its prompts point to", () => {
    expect(groups.map((g) => g.name)).toContain("Facturo");
  });

  it("names the other groups after the word their prompts share", () => {
    expect(groups.map((g) => g.name)).toEqual(["Facturo", "Serveurs", "Recettes", "Article photographie"]);
  });

  it("reuses the name of an existing project, whatever its case or plural", () => {
    const again = suggestGroups(SAMPLE.map((s) => s.text), { existingProjects: ["facturo", "Serveur"] });
    expect(again.map((g) => g.name)).toEqual(["facturo", "Serveur", "Recettes", "Article photographie"]);
  });

  it("handles empty and tiny inputs", () => {
    expect(suggestGroups([])).toEqual([]);
    expect(suggestGroups(["un seul prompt"])).toEqual([{ name: INBOX, items: [0] }]);
  });
});
