import type { KeyboardEvent } from "react";

interface Props<T extends string> {
  /** Starts the ids: a tab is `<name>-tab-<its id>`, and the panel is `<name>-panel` (see `panelOf`). */
  name: string;
  /** The tabs in their order, each with its id and what it is called. */
  tabs: readonly (readonly [T, string])[];
  tab: T;
  onTab: (tab: T) => void;
  /** The id of the heading that says what the tabs are about. */
  labelledBy: string;
}

/** What the one panel filled by the `Tabs` of this name must carry, to be spread on it. */
export const panelOf = (name: string, tab: string) =>
  ({ id: `${name}-panel`, role: "tabpanel", "aria-labelledby": `${name}-tab-${tab}` }) as const;

/** A row of tabs over one panel. Only the tab shown takes the Tab key; the arrow keys go from one to the next. */
export function Tabs<T extends string>({ name, tabs, tab, onTab, labelledBy }: Props<T>) {
  // The focus follows the tab that is shown.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex(([id]) => id === tab);
    const to =
      e.key === "ArrowRight"
        ? (at + 1) % tabs.length
        : e.key === "ArrowLeft"
          ? (at + tabs.length - 1) % tabs.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? tabs.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab(tabs[to][0]);
    (e.currentTarget.children[to] as HTMLElement).focus();
  };

  return (
    <div className="tabs" role="tablist" aria-labelledby={labelledBy} onKeyDown={onKey}>
      {tabs.map(([id, label]) => (
        <button
          key={id}
          id={`${name}-tab-${id}`}
          className="tab"
          role="tab"
          aria-selected={id === tab}
          aria-controls={`${name}-panel`}
          tabIndex={id === tab ? 0 : -1}
          onClick={() => onTab(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
