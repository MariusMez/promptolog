import { describe, expect, it } from "vitest";
import { TRAY_REUSABLE, TRAY_TO_USE, trayPrompts } from "../src/lib/tray";
import type { Prompt } from "../src/lib/types";

let n = 0;
const prompt = (body: string, created: string, usedAt: string | null = null, pinned = false): Prompt => ({
  uid: `p${++n}`,
  id: `Inbox/${n}.txt`,
  project: "Inbox",
  fileName: `${n}.txt`,
  body,
  created,
  imported: false,
  updated: created,
  usedAt,
  pinned,
  tags: [],
});

describe("menu bar icon", () => {
  it("lists the newest prompts to use, then those used last", () => {
    const { toUse, used } = trayPrompts([
      prompt("Ancien à utiliser", "2026-11-01T10:00:00.000Z"),
      prompt("Utilisé hier\nsuite", "2026-11-02T10:00:00.000Z", "2026-11-10T09:00:00.000Z"),
      prompt("Récent à utiliser", "2026-11-11T10:00:00.000Z"),
      prompt("Utilisé ce matin", "2026-10-01T10:00:00.000Z", "2026-11-11T08:00:00.000Z"),
      prompt("   \n", "2026-11-11T11:00:00.000Z"),
    ]);
    expect(toUse.map((p) => p.title)).toEqual(["Récent à utiliser", "Ancien à utiliser"]);
    expect(used.map((p) => p.title)).toEqual(["Utilisé ce matin", "Utilisé hier"]);
  });

  it("lists the reusable prompts apart, whatever their used date, newest first", () => {
    const { reusable, toUse, used } = trayPrompts([
      prompt("À utiliser", "2026-11-01T10:00:00.000Z"),
      prompt("Écris une issue pour cette demande", "2026-11-02T10:00:00.000Z", null, true),
      prompt("Utilisé hier", "2026-11-03T10:00:00.000Z", "2026-11-10T09:00:00.000Z"),
      prompt("Repasse sur cette page", "2026-11-04T10:00:00.000Z", "2026-11-11T09:00:00.000Z", true), // used before it was made reusable
      prompt("  ", "2026-11-05T10:00:00.000Z", null, true),
    ]);
    expect(reusable.map((p) => p.title)).toEqual(["Repasse sur cette page", "Écris une issue pour cette demande"]);
    expect(toUse.map((p) => p.title)).toEqual(["À utiliser"]);
    expect(used.map((p) => p.title)).toEqual(["Utilisé hier"]);
  });

  it("keeps the menu short", () => {
    const many = Array.from({ length: 30 }, (_, i) => prompt(`Prompt ${i}`, `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00.000Z`));
    const { toUse } = trayPrompts(many);
    expect(toUse).toHaveLength(TRAY_TO_USE);
    expect(toUse[0].title).toBe("Prompt 29");
    expect(trayPrompts(many.map((p) => ({ ...p, pinned: true }))).reusable).toHaveLength(TRAY_REUSABLE);
  });
});
