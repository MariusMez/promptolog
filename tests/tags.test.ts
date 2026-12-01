import { describe, expect, it } from "vitest";
import { cleanTagLabel, nextColor, parseTags, tagCounts, tagsOf, withColor, withLabel, withTag, withTagAt, type Tag } from "../src/lib/tags";

const BUG: Tag = { id: "tbug", label: "bug", color: "red" };
const IDEA: Tag = { id: "tidee", label: "Idée", color: "yellow" };

/** A stand-in for Math.random that gives these values in turn. */
const dice = (...values: number[]) => () => values.shift() ?? 0.999;

describe("tags", () => {
  it("adds a tag with a label on one line, and an id no other tag has", () => {
    const tags = withTag([BUG], "  à   relire\n", "blue", dice(0.5));
    expect(tags).toEqual([BUG, { id: "ti00000", label: "à relire", color: "blue" }]);
    // The same draw again: the id is taken, another one is drawn.
    const more = withTag(tags, "doc", "green", dice(0.5, 0.25));
    expect(more[2]).toEqual({ id: "t900000", label: "doc", color: "green" });
    expect(cleanTagLabel("x".repeat(60))).toHaveLength(40);
  });

  it("refuses an empty label, and the label of another tag whatever its case and accents", () => {
    expect(() => withTag([BUG], "   ", "red")).toThrow("Give the tag a name.");
    expect(() => withTag([BUG, IDEA], "IDEE", "red")).toThrow("A tag named “Idée” already exists.");
    expect(() => withLabel([BUG, IDEA], "tbug", "idée")).toThrow("A tag named “Idée” already exists.");
    expect(() => withLabel([BUG, IDEA], "tbug", "")).toThrow("Give the tag a name.");
  });

  it("renames and recolours a tag without changing its id, so that no prompt has to change", () => {
    expect(withLabel([BUG, IDEA], "tbug", "Bug ")).toEqual([{ ...BUG, label: "Bug" }, IDEA]); // its own label, in another case
    expect(withColor([BUG, IDEA], "tidee", "pink")).toEqual([BUG, { ...IDEA, color: "pink" }]);
  });

  it("moves a tag to another place among the others, and no further than the ends", () => {
    const DOC: Tag = { id: "tdoc", label: "doc", color: "blue" };
    const tags = [BUG, IDEA, DOC];
    expect(withTagAt(tags, "tdoc", 0)).toEqual([DOC, BUG, IDEA]);
    expect(withTagAt(tags, "tbug", 1)).toEqual([IDEA, BUG, DOC]);
    expect(withTagAt(tags, "tbug", 2)).toEqual([IDEA, DOC, BUG]);
    expect(withTagAt(tags, "tbug", 9)).toEqual([IDEA, DOC, BUG]);
    expect(withTagAt(tags, "tidee", -1)).toEqual([IDEA, BUG, DOC]);
    expect(withTagAt(tags, "tidee", 1)).toEqual(tags); // where it is
    expect(withTagAt(tags, "gone", 0)).toBe(tags);
    // The order is the one the tags of a prompt are given in.
    expect(tagsOf({ tags: ["tbug", "tdoc"] }, withTagAt(tags, "tdoc", 0))).toEqual([DOC, BUG]);
  });

  it("offers for a new tag the first colour that the fewest tags have", () => {
    expect(nextColor([])).toBe("red");
    expect(nextColor([BUG, IDEA])).toBe("orange");
    expect(nextColor([BUG, { ...IDEA, color: "orange" }])).toBe("yellow");
  });

  it("reads the tags of a file, leaving out what is not a tag", () => {
    expect(parseTags(null)).toEqual([]);
    expect(parseTags({ tags: "bug" })).toEqual([]);
    expect(
      parseTags({
        version: 1,
        tags: [BUG, null, { id: "tbug", label: "the same id again", color: "blue" }, { id: "t1", label: "  " }, { label: "no id" }, { id: "t2", label: "later", color: "magenta" }],
      }),
    ).toEqual([BUG, { id: "t2", label: "later", color: "gray" }]);
  });

  it("gives the tags of a prompt in the order of the library, without the ids that name no tag", () => {
    expect(tagsOf({ tags: ["tidee", "gone", "tbug"] }, [BUG, IDEA])).toEqual([BUG, IDEA]);
    expect(tagsOf({ tags: [] }, [BUG, IDEA])).toEqual([]);
  });

  it("counts the prompts that have each tag", () => {
    const counts = tagCounts([{ tags: ["tbug", "tidee"] }, { tags: ["tbug"] }, { tags: [] }]);
    expect([...counts]).toEqual([["tbug", 2], ["tidee", 1]]);
  });
});
