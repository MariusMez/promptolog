import { useEffect, useState, type FormEvent } from "react";
import { nextColor, TAG_COLORS, tagCounts, withColor, withLabel, withTag, type Tag, type TagColor } from "../lib/tags";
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

/** One tag: its colour, which applies at once, and its label, which applies when the field is left. */
function TagRow({ tag, tags, count, onChange, onRemove }: { tag: Tag; tags: Tag[]; count: number; onChange: Props["onChange"]; onRemove: Props["onRemove"] }) {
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
    <li className="tag-row">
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

/** The "Tags" tab of Settings: the tags of the library, to make, rename, colour and delete. */
export function TagsSettings({ tags, prompts, onChange, onRemove }: Props) {
  const [label, setLabel] = useState("");
  // The colour of the next tag: one that few tags have, until another is chosen.
  const [chosen, setChosen] = useState<TagColor | null>(null);
  const [problem, setProblem] = useState("");
  const color = chosen ?? nextColor(tags);
  const counts = tagCounts(prompts);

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
        <ul className="tag-rows" aria-labelledby="settings-tags">
          {tags.map((tag) => (
            <TagRow key={tag.id} tag={tag} tags={tags} count={counts.get(tag.id) ?? 0} onChange={onChange} onRemove={onRemove} />
          ))}
        </ul>
      )}
      <form className="tag-row tag-new" onSubmit={add}>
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
        to list those prompts only. Deleting a tag takes it off its prompts, and deletes none of them.
      </p>
    </section>
  );
}
