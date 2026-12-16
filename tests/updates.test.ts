import { describe, expect, it } from "vitest";
import { CHECK_EVERY, dueForCheck, pendingVersion, percentOf, plainNotes } from "../src/lib/updates";

describe("updates", () => {
  it("looks for a new version once a day at most", () => {
    const now = Date.UTC(2026, 11, 16, 12);
    expect(dueForCheck(null, now)).toBe(true);
    expect(dueForCheck(now - CHECK_EVERY, now)).toBe(true);
    expect(dueForCheck(now - CHECK_EVERY + 1, now)).toBe(false);
    expect(dueForCheck(now, now)).toBe(false);
    // A clock set back, or a value that is not a date, must not stop the checks for good.
    expect(dueForCheck(now + 5 * CHECK_EVERY, now)).toBe(true);
    expect(dueForCheck(Number.NaN, now)).toBe(true);
  });

  it("says how much of the file has arrived, when its size is known", () => {
    expect(percentOf(0, 2000)).toBe(0);
    expect(percentOf(500, 2000)).toBe(25);
    expect(percentOf(2000, 2000)).toBe(100);
    expect(percentOf(2600, 2000)).toBe(100);
    expect(percentOf(500, null)).toBeNull();
    expect(percentOf(500, 0)).toBeNull();
  });

  it("names the version that waits to be installed", () => {
    expect(pendingVersion({ status: "idle" })).toBeNull();
    expect(pendingVersion({ status: "current" })).toBeNull();
    expect(pendingVersion({ status: "available", version: "0.3.0", notes: "" })).toBe("0.3.0");
    expect(pendingVersion({ status: "downloading", version: "0.3.0", notes: "", received: 1, total: null })).toBe("0.3.0");
    expect(pendingVersion({ status: "failed", reason: "offline" })).toBeNull(); // the check failed: nothing is known
    expect(pendingVersion({ status: "failed", reason: "no room", version: "0.3.0" })).toBe("0.3.0");
  });

  it("turns the generated notes of a GitHub release into plain lines", () => {
    const body = [
      "## What's Changed",
      "* ✨ Challenge the idea behind a prompt, with Ollama by @MariusMez in https://github.com/MariusMez/promptolog/pull/13",
      "* 🐛 Keep **the footer** in one piece ([#14](https://github.com/MariusMez/promptolog/pull/14))",
      "",
      "## New Contributors",
      "* @someone made their first contribution in https://github.com/MariusMez/promptolog/pull/14",
      "",
      "**Full Changelog**: https://github.com/MariusMez/promptolog/compare/v0.1.0...v0.2.0",
    ].join("\r\n");
    expect(plainNotes(body)).toBe("- ✨ Challenge the idea behind a prompt, with Ollama\n- 🐛 Keep the footer in one piece (#14)");
  });

  it("keeps the headings of notes written by hand, and has nothing to say of an empty release", () => {
    expect(plainNotes("### Added\n\n- Updates\n\n\n\n### Fixed\n- A typo")).toBe("Added\n\n- Updates\n\nFixed\n\n- A typo");
    expect(plainNotes("")).toBe("");
    expect(plainNotes(undefined)).toBe("");
  });
});
