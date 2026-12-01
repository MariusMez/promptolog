import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  axisTicks,
  calendarWeeks,
  countByDay,
  countByHour,
  countByWeekday,
  dayKey,
  heatLevel,
  sessionsOf,
  spanLabel,
  writtenPrompts,
  type Session,
} from "../lib/activity";
import type { Tag } from "../lib/tags";
import { clock, titleOf } from "../lib/text";
import type { Prompt, View } from "../lib/types";
import { TagChip } from "./bits";

interface Props {
  prompts: Prompt[];
  /** The activity shown is that of the prompts the list shows: everything, or one project. */
  view: View;
  /** The tag of the view, when the list is kept to one: the page covers the prompts that have it. */
  tag?: Tag;
  /** Minutes without a new prompt that end a work session (a setting). */
  sessionGap: number;
  onOpen: (uid: string) => void;
}

/** Width of a calendar column and of the weekday labels on its left, in pixels (see `.heat` in styles.css). */
const CELL = 15;
const HEAT_LABELS = 34;
const SESSIONS_SHOWN = 15;

const plural = (n: number, noun: string) => `${n} ${n === 1 ? noun : noun + "s"}`;
const started = (prompt: Prompt) => new Date(prompt.created);

/** "Tue 10 Nov", with the year when it is not this one. */
const dayName = (date: Date) =>
  date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });

/** Short weekday names, Monday first (1 January 2024 was a Monday). */
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: "short" }));

/** What the pointer or the keyboard focus is on: the value leads, the label says what it measures. */
interface Tip {
  value: string;
  label: string;
  x: number;
  y: number;
}
type ShowTip = (target: Element | null, value?: string, label?: string) => void;

/** Columns of one colour for a single series: the title names it, the axis and the tooltips give the values. */
function Bars(props: { title: string; counts: number[]; axis: (i: number) => string; name: (i: number) => string; onTip: ShowTip }) {
  const { counts, name, onTip } = props;
  const ticks = axisTicks(Math.max(...counts));
  const top = ticks[ticks.length - 1];
  return (
    <figure className="chart">
      <figcaption>{props.title}</figcaption>
      <div className="bars">
        <div aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} className="gridline" style={{ bottom: `${(tick / top) * 100}%` }}>
              <span>{tick}</span>
            </span>
          ))}
        </div>
        <ul className="bars-plot">
          {counts.map((n, i) => (
            <li
              key={i}
              className="bar-slot"
              aria-label={`${name(i)}: ${plural(n, "prompt")}`}
              onPointerEnter={(e) => onTip(e.currentTarget.firstElementChild, plural(n, "prompt"), name(i))}
              onPointerLeave={() => onTip(null)}
            >
              <span className="bar" style={{ height: `${(n / top) * 100}%`, minHeight: n ? 2 : 0 }} />
            </li>
          ))}
        </ul>
      </div>
      <div className="bars-axis" aria-hidden="true">
        {counts.map((_, i) => (
          <span key={i}>{props.axis(i)}</span>
        ))}
      </div>
    </figure>
  );
}

function SessionRow({ session, showProjects, onOpen }: { session: Session; showProjects: boolean; onOpen: Props["onOpen"] }) {
  const { prompts } = session;
  const link = (prompt: Prompt) => (
    <button className="link" onClick={() => onOpen(prompt.uid)}>
      {titleOf(prompt.body, 110)}
    </button>
  );
  if (prompts.length === 1) {
    return (
      <li className="session">
        <span className="session-time">{clock(new Date(session.start))}</span>
        {link(prompts[0])}
        {showProjects && <span className="session-projects">{prompts[0].project}</span>}
      </li>
    );
  }
  const projects = [...new Set(prompts.map((p) => p.project))];
  return (
    <li>
      <details>
        <summary className="session">
          <span className="session-time">
            {clock(new Date(session.start))} – {clock(new Date(session.end))}
          </span>
          <span>
            <strong>{plural(prompts.length, "prompt")}</strong> in {spanLabel(session.start, session.end)}
          </span>
          {showProjects && <span className="session-projects">{projects.join(", ")}</span>}
        </summary>
        <ul>
          {prompts.map((prompt) => (
            <li key={prompt.uid} className="session">
              <span className="session-time">{clock(started(prompt))}</span>
              {link(prompt)}
              {showProjects && projects.length > 1 && <span className="session-projects">{prompt.project}</span>}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/**
 * When the prompts were written: a calendar of the last weeks, the hours and weekdays
 * they were started on, and the work sessions they form. Imported prompts are not counted.
 */
export function Activity({ prompts, view, tag, sessionGap, onOpen }: Props) {
  const scope = view.kind === "all" ? null : view.name;
  const root = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const [shown, setShown] = useState(SESSIONS_SHOWN);
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    if (!root.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setDay(null);
    setShown(SESSIONS_SHOWN);
  }, [scope, tag?.id]);

  const stats = useMemo(() => {
    const scoped = prompts.filter((p) => (scope === null || p.project === scope) && (!tag || p.tags.includes(tag.id)));
    const written = writtenPrompts(scoped);
    const sessions = sessionsOf(written, sessionGap);
    return {
      written,
      sessions,
      imported: scoped.filter((p) => p.imported).length,
      perDay: countByDay(written),
      hours: countByHour(written),
      weekdays: countByWeekday(written),
      longest: sessions.reduce<Session | null>((best, s) => (best && best.end - best.start >= s.end - s.start ? best : s), null),
    };
  }, [prompts, scope, tag?.id, sessionGap]);
  const { written, sessions, perDay, longest } = stats;

  const showTip: ShowTip = (target, value = "", label = "") => {
    if (!target) return setTip(null);
    const box = target.getBoundingClientRect();
    // Kept inside the window: the tooltip is centred on the mark and about 180px wide at most.
    setTip({ value, label, x: Math.min(window.innerWidth - 96, Math.max(96, box.left + box.width / 2)), y: box.top });
  };

  const now = new Date();
  const today = dayKey(now);
  const weeks = calendarWeeks(perDay, width ? Math.max(8, Math.min(53, Math.floor((width - HEAT_LABELS) / CELL))) : 26, now);
  const busiest = Math.max(0, ...weeks.flat().map((d) => d.count));
  const weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
  const lastSevenDays = written.filter((p) => started(p).getTime() >= weekAgo).length;

  /** Arrow keys walk the calendar: up and down by a day, left and right by a week. */
  const onHeatKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = ({ ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 } as Record<string, number>)[e.key];
    if (!move) return;
    const cells = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-day]")];
    const next = cells[cells.indexOf(document.activeElement as HTMLElement) + move];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  // Newest first, under the day they started on.
  const listed = (day ? sessions.filter((s) => s.prompts.some((p) => dayKey(started(p)) === day)) : sessions.slice(-shown)).reverse();
  const days: { key: string; date: Date; sessions: Session[] }[] = [];
  for (const session of listed) {
    const date = new Date(session.start);
    if (days[days.length - 1]?.key !== dayKey(date)) days.push({ key: dayKey(date), date, sessions: [] });
    days[days.length - 1].sessions.push(session);
  }

  return (
    <section className="activity" aria-label="Activity" ref={root} onScroll={() => setTip(null)}>
      <header className="activity-head">
        <h1>Activity</h1>
        <span>{scope ?? "All prompts"}</span>
        {tag && <TagChip tag={tag} />}
      </header>

      {written.length === 0 ? (
        <p className="activity-empty">
          {stats.imported > 0
            ? `The ${plural(stats.imported, "prompt")} here ${stats.imported === 1 ? "was" : "were"} imported, so nobody knows when ${stats.imported === 1 ? "it was" : "they were"} written. `
            : "Nothing was written here yet. "}
          Each prompt keeps the moment it was first written, and this page fills in as you write.
        </p>
      ) : (
        <>
          <dl className="tiles">
            <div className="tile">
              <dt>Prompts written</dt>
              <dd>{written.length}</dd>
              <dd className="tile-note">{lastSevenDays} in the last 7 days</dd>
            </div>
            <div className="tile">
              <dt>Active days</dt>
              <dd>{perDay.size}</dd>
              <dd className="tile-note">since {dayName(started(written[0]))}</dd>
            </div>
            <div className="tile">
              <dt>Work sessions</dt>
              <dd>{sessions.length}</dd>
              <dd className="tile-note">{(written.length / sessions.length).toFixed(1)} prompts each on average</dd>
            </div>
            <div className="tile">
              <dt>Longest session</dt>
              <dd>{(longest && spanLabel(longest.start, longest.end)) || "–"}</dd>
              {longest && longest.end > longest.start && (
                <dd className="tile-note">
                  {dayName(new Date(longest.start))}, {plural(longest.prompts.length, "prompt")}
                </dd>
              )}
            </div>
          </dl>

          <figure className="chart">
            <figcaption>
              Prompts written per day, last {weeks.length} weeks
              <span className="heat-legend" aria-hidden="true">
                Less
                {[0, 1, 2, 3, 4].map((level) => (
                  <i key={level} className="heat-cell" data-level={level} />
                ))}
                More
              </span>
            </figcaption>
            <div
              className="heat"
              role="group"
              aria-label="Prompts written per day. Arrow keys move between days, Enter shows the sessions of a day."
              onKeyDown={onHeatKey}
            >
              {weeks.map((week, w) => {
                const month = week[0].date.getMonth();
                // Name a month above its first full column, unless the next name would run into it.
                const named = w === 0 ? weeks[Math.min(2, weeks.length - 1)][0].date.getMonth() === month : weeks[w - 1][0].date.getMonth() !== month;
                return (
                  named && (
                    <span key={`m${w}`} className="heat-month" style={{ gridColumn: w + 2 }} aria-hidden="true">
                      {week[0].date.toLocaleDateString(undefined, { month: "short" })}
                    </span>
                  )
                );
              })}
              {[0, 2, 4].map((d) => (
                <span key={`d${d}`} className="heat-weekday" style={{ gridRow: d + 2 }} aria-hidden="true">
                  {WEEKDAYS[d]}
                </span>
              ))}
              {weeks.map((week, w) =>
                week.map((cell, d) => {
                  const value = plural(cell.count, "prompt");
                  return (
                    <button
                      key={cell.key}
                      className="heat-cell"
                      data-day={cell.key}
                      data-level={heatLevel(cell.count, busiest)}
                      style={{ gridColumn: w + 2, gridRow: d + 2 }}
                      tabIndex={cell.key === (day ?? today) ? 0 : -1}
                      aria-pressed={cell.key === day}
                      aria-label={`${dayName(cell.date)}: ${value}`}
                      onClick={() => setDay(cell.key === day ? null : cell.key)}
                      onPointerEnter={(e) => showTip(e.currentTarget, value, dayName(cell.date))}
                      onPointerLeave={() => showTip(null)}
                      onFocus={(e) => showTip(e.currentTarget, value, dayName(cell.date))}
                      onBlur={() => showTip(null)}
                    />
                  );
                }),
              )}
            </div>
          </figure>

          <div className="chart-pair">
            <Bars
              title="By hour of the day"
              counts={stats.hours}
              axis={(hour) => (hour % 6 === 0 ? String(hour).padStart(2, "0") : "")}
              name={(hour) => `${String(hour).padStart(2, "0")}:00 – ${String(hour).padStart(2, "0")}:59`}
              onTip={showTip}
            />
            <Bars title="By day of the week" counts={stats.weekdays} axis={(d) => WEEKDAYS[d]} name={(d) => WEEKDAYS[d]} onTip={showTip} />
          </div>

          <section className="sessions" aria-label="Work sessions">
            <header className="sessions-head">
              <h2>{day ? `Work sessions of ${dayName(new Date(`${day}T12:00`))}` : "Work sessions"}</h2>
              {day && (
                <button className="link" onClick={() => setDay(null)}>
                  Show every day
                </button>
              )}
            </header>
            <p className="chart-note">
              A session is a run of prompts started less than {sessionGap} minutes apart, measured from its first prompt to
              its last.
            </p>
            {days.length === 0 && <p className="chart-note">No prompt was written that day.</p>}
            {days.map((group) => (
              <div key={group.key}>
                {!day && <h3>{dayName(group.date)}</h3>}
                <ul>
                  {group.sessions.map((session) => (
                    <SessionRow key={session.prompts[0].uid} session={session} showProjects={scope === null} onOpen={onOpen} />
                  ))}
                </ul>
              </div>
            ))}
            {!day && sessions.length > shown && (
              <button className="link" onClick={() => setShown(shown + 4 * SESSIONS_SHOWN)}>
                Show older sessions
              </button>
            )}
          </section>

          {stats.imported > 0 && (
            <p className="chart-note">
              {plural(stats.imported, "imported prompt")} {stats.imported === 1 ? "is" : "are"} not counted: the date kept for{" "}
              {stats.imported === 1 ? "it" : "them"} is the day of the import.
            </p>
          )}
        </>
      )}

      {tip && (
        <div className="chart-tip" role="presentation" style={{ left: tip.x, top: tip.y }}>
          <strong>{tip.value}</strong>
          {tip.label}
        </div>
      )}
    </section>
  );
}
