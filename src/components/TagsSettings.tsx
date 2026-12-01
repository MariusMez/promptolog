import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import { nextColor, TAG_COLORS, tagCounts, withColor, withLabel, withTag, withTagAt, type Tag, type TagColor } from "../lib/tags";
import type { Prompt } from "../lib/types";
import { tagColor } from "./bits";

interface Props {
  tags: Tag[];
  /** The library: each tag says how many prompts have it. */
  prompts: Prompt[];
  /** Change the tags: `change` is given the tags as they are and returns them as they must be. */
  onChange: (change: (tags: Tag[]) => Tag[]) => void;
  /** Delete a tag, and take it off the prompts that have it. */
  onRemove: (id: string) => void;
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));
const named = (color: TagColor) => color[0].toUpperCase() + color.slice(1);

/** The colours a tag can have, one of them chosen. `name` is what makes them one group of radio buttons. */
function Swatches({ name, label, color, onColor }: { name: string; label: string; color: TagColor; onColor: (color: TagColor) => void }) {
  return (
    <span className="swatches" role="radiogroup" aria-label={label}>
      {TAG_COLORS.map((choice) => (
        <input
          key={choice}
          type="radio"
          className="swatch"
          name={name}
          style={tagColor(choice)}
          aria-label={named(choice)}
          title={named(choice)}
          checked={choice === color}
          onChange={() => onColor(choice)}
        />
      ))}
    </span>
  );
}

/** What the handle of a row needs, to move its tag among the others. */
interface Grip {
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
  onLostPointerCapture: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
}

interface RowProps {
  tag: Tag;
  tags: Tag[];
  count: number;
  /** Absent when there is no other tag to move it among. */
  grip?: Grip;
  /** How the row looks while a tag is dragged: it is the one, or the one the tag would land before or after. */
  mark: "" | " is-dragging" | " drop-before" | " drop-after";
  onChange: Props["onChange"];
  onRemove: Props["onRemove"];
}

/** One tag: its colour, which applies at once, and its label, which applies when the field is left. */
function TagRow({ tag, tags, count, grip, mark, onChange, onRemove }: RowProps) {
  const [label, setLabel] = useState(tag.label);
  const [problem, setProblem] = useState("");
  // A tag that prompts have is not deleted at the first click.
  const [asking, setAsking] = useState(false);

  // The label follows the tag when it changes elsewhere: the folder was read again.
  useEffect(() => setLabel(tag.label), [tag.label]);

  const rename = () => {
    if (label.trim() === "") {
      // An emptied field is not a wish to delete: "Delete" is next to it.
      setLabel(tag.label);
      setProblem("");
      return;
    }
    try {
      const next = withLabel(tags, tag.id, label).find((other) => other.id === tag.id)!.label;
      setProblem("");
      setLabel(next);
      if (next !== tag.label) onChange((now) => withLabel(now, tag.id, next));
    } catch (e) {
      setProblem(describe(e));
    }
  };

  return (
    <li className={"tag-row" + mark}>
      {grip && (
        <button
          type="button"
          className="tag-grip"
          aria-label={`Move the tag “${tag.label}”, ${tags.indexOf(tag) + 1} of ${tags.length}: drag it, or use the up and down arrow keys`}
          title="Drag to move this tag among the others, or use ↑ and ↓"
          {...grip}
        >
          <svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true" fill="currentColor">
            <circle cx="2" cy="2.5" r="1.2" />
            <circle cx="6" cy="2.5" r="1.2" />
            <circle cx="2" cy="7" r="1.2" />
            <circle cx="6" cy="7" r="1.2" />
            <circle cx="2" cy="11.5" r="1.2" />
            <circle cx="6" cy="11.5" r="1.2" />
          </svg>
        </button>
      )}
      <Swatches name={`tag-color-${tag.id}`} label={`Colour of “${tag.label}”`} color={tag.color} onColor={(color) => onChange((now) => withColor(now, tag.id, color))} />
      <input
        className="tag-label"
        value={label}
        aria-label="Tag name"
        aria-invalid={problem ? true : undefined}
        onChange={(e) => setLabel(e.target.value)}
        onBlur={rename}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          else if (e.key === "Escape" && label !== tag.label) {
            e.stopPropagation(); // the first Escape gives the name back, the next one closes Settings
            e.preventDefault();
            setLabel(tag.label);
            setProblem("");
          }
        }}
      />
      {asking ? (
        <>
          <span className="tag-count">
            Take it off {count.toLocaleString()} {count === 1 ? "prompt" : "prompts"}?
          </span>
          <button className="btn danger" onClick={() => onRemove(tag.id)}>
            Delete
          </button>
          <button className="btn" autoFocus onClick={() => setAsking(false)}>
            Keep
          </button>
        </>
      ) : (
        <>
          <span className="tag-count">{count === 0 ? "No prompt" : `${count.toLocaleString()} ${count === 1 ? "prompt" : "prompts"}`}</span>
          <button className="btn quiet" aria-label={`Delete the tag “${tag.label}”`} onClick={() => (count > 0 ? setAsking(true) : onRemove(tag.id))}>
            Delete
          </button>
        </>
      )}
      {problem && <p className="form-problem">{problem}</p>}
    </li>
  );
}

/** The "Tags" tab of Settings: the tags of the library, to make, rename, colour, put in order and delete. */
export function TagsSettings({ tags, prompts, onChange, onRemove }: Props) {
  const [label, setLabel] = useState("");
  // The colour of the next tag: one that few tags have, until another is chosen.
  const [chosen, setChosen] = useState<TagColor | null>(null);
  const [problem, setProblem] = useState("");
  const color = chosen ?? nextColor(tags);
  const counts = tagCounts(prompts);

  // A tag is moved by the handle of its row. While it is dragged the rows stay where they are, and a line shows
  // the gap it would go to: `gap` counts the rows above that line. The tags are written when it is let go.
  const rows = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; gap: number } | null>(null);
  const dragged = useRef(drag); // what the handlers read: a move and a release can come before the next render
  // The tag whose handle takes the focus back once the rows are in their new order: its row may be made anew.
  const refocus = useRef<string | null>(null);
  const sortable = tags.length > 1;

  useEffect(() => {
    const at = tags.findIndex((tag) => tag.id === refocus.current);
    refocus.current = null;
    if (at !== -1) rows.current?.children[at]?.querySelector<HTMLElement>(".tag-grip")?.focus();
  }, [tags]);

  const dragTo = (next: { id: string; gap: number } | null) => {
    dragged.current = next;
    setDrag(next);
  };

  const gripOf = (tag: Tag, index: number): Grip => ({
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); // or the drag selects the text of the rows
      e.currentTarget.setPointerCapture(e.pointerId);
      dragTo({ id: tag.id, gap: index });
    },
    onPointerMove: (e) => {
      if (!dragged.current || !rows.current) return;
      // The gap the pointer is nearest to: under the rows whose middle is above it.
      const gap = [...rows.current.children].filter((row) => {
        const box = row.getBoundingClientRect();
        return box.top + box.height / 2 < e.clientY;
      }).length;
      if (gap !== dragged.current.gap) dragTo({ id: tag.id, gap });
    },
    onLostPointerCapture: () => {
      const ended = dragged.current;
      if (!ended) return;
      dragTo(null);
      // Without the tag itself, the gaps under it are one row higher.
      const to = ended.gap > index ? ended.gap - 1 : ended.gap;
      if (to !== index) onChange((now) => withTagAt(now, tag.id, to));
    },
    onKeyDown: (e) => {
      const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : -1;
      if (to < 0 || to >= tags.length) return;
      e.preventDefault();
      refocus.current = tag.id;
      onChange((now) => withTagAt(now, tag.id, to));
    },
  });

  /** While a tag is dragged: its own row, and the row next to the gap it would go to, unless it would not move. */
  const markOf = (index: number): RowProps["mark"] => {
    if (!drag) return "";
    const from = tags.findIndex((tag) => tag.id === drag.id);
    if (index === from) return " is-dragging";
    if (drag.gap === from || drag.gap === from + 1) return "";
    return drag.gap === index ? " drop-before" : drag.gap === tags.length && index === tags.length - 1 ? " drop-after" : "";
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    try {
      withTag(tags, label, color); // says what is wrong with the name, here and not in a toast
      onChange((now) => withTag(now, label, color));
      setLabel("");
      setChosen(null);
      setProblem("");
    } catch (e) {
      setProblem(describe(e));
    }
  };

  return (
    <section className="setting">
      <h3 id="settings-tags">Tags</h3>
      {tags.length > 0 && (
        <ul className={"tag-rows" + (drag ? " is-sorting" : "")} aria-labelledby="settings-tags" ref={rows}>
          {tags.map((tag, index) => (
            <TagRow
              key={tag.id}
              tag={tag}
              tags={tags}
              count={counts.get(tag.id) ?? 0}
              grip={sortable ? gripOf(tag, index) : undefined}
              mark={markOf(index)}
              onChange={onChange}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
      <form className="tag-row tag-new" onSubmit={add}>
        {/* Its colours under those of the rows, which start after their handle. */}
        {sortable && <span className="tag-grip-space" />}
        <Swatches name="tag-color-new" label="Colour of the new tag" color={color} onColor={setChosen} />
        <input
          className="tag-label"
          value={label}
          placeholder="New tag"
          aria-label="Name of the new tag"
          aria-invalid={problem ? true : undefined}
          onChange={(e) => {
            setLabel(e.target.value);
            setProblem("");
          }}
        />
        <button className="btn" type="submit" disabled={label.trim() === ""}>
          Add tag
        </button>
        {problem && <p className="form-problem">{problem}</p>}
      </form>
      <p className="setting-note">
        A tag is a name and a colour, for the prompts of any project: “bug”, “idea”, “doc”. Put tags on a prompt with
        the row above its text. In the sidebar, the arrow before a project lists the tags of its prompts: choose one
        to list those prompts only. The tags are shown everywhere in the order they have here: drag a tag by the
        dots before it to move it. Deleting a tag takes it off its prompts, and deletes none of them.
      </p>
    </section>
  );
}
