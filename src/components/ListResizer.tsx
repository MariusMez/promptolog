import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

/** The width of the list of prompts, in pixels: the one it starts with, and how far the separator goes. */
export const LIST_WIDTH = 340;
export const LIST_MIN = 280; // also in styles.css, where the window sets a second limit: the editor keeps room to write
export const LIST_MAX = 900;

/** What an arrow key adds or takes away. */
const STEP = 16;

/**
 * On a window wider than `WIDE`, the default one, the list takes `SHARE` of what is added: the width that is
 * kept is the one it has at `WIDE`. Both are also in styles.css, which is where the list is given its width.
 */
const WIDE = 1280;
const SHARE = 1 / 3;

/** What the window adds, in pixels, to the width that is kept. */
const grown = () => Math.max(0, (window.innerWidth - WIDE) * SHARE);

export const clampListWidth = (width: number) => Math.round(Math.min(LIST_MAX, Math.max(LIST_MIN, width)));

interface Props {
  width: number;
  /** Called with the new width once the separator is let go, not while it moves. */
  onResize: (width: number) => void;
}

/**
 * The separator on the right edge of the list: drag it, or use the arrow keys, to give the list more or less room.
 * A double click brings the usual width back. It goes inside the element it resizes, which reads `--list-width`.
 */
export function ListResizer({ width, onResize }: Props) {
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; width: number } | null>(null);

  const pane = (separator: HTMLElement) => separator.parentElement!;
  /**
   * The width to keep for the one the list has on screen: without what a wide window adds to it.
   * The window may also have held the list under the width asked for.
   */
  const shown = (separator: HTMLElement) => pane(separator).getBoundingClientRect().width - grown();
  // While the separator is dragged the width goes straight to the style: the app is not rendered at each move.
  const show = (separator: HTMLElement, to: number) => pane(separator).style.setProperty("--list-width", `${to}px`);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // or the drag selects the text of the editor
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, width: shown(e.currentTarget) };
    setDragging(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current) show(e.currentTarget, clampListWidth(start.current.width + e.clientX - start.current.x));
  };

  /** The pointer was released, or taken away: keep the width the list ended with. */
  const onLostPointerCapture = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    const ended = clampListWidth(shown(e.currentTarget));
    show(e.currentTarget, ended);
    onResize(ended);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    onResize(clampListWidth(shown(e.currentTarget) + (e.key === "ArrowRight" ? STEP : -STEP)));
  };

  return (
    <div
      className={"list-resizer" + (dragging ? " is-dragging" : "")}
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the list of prompts"
      aria-valuenow={width}
      aria-valuemin={LIST_MIN}
      aria-valuemax={LIST_MAX}
      tabIndex={0}
      title="Drag to resize the list. Double-click for its usual width."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onLostPointerCapture}
      onDoubleClick={() => onResize(LIST_WIDTH)}
      onKeyDown={onKeyDown}
    />
  );
}
