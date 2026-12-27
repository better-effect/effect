import { markerKeyOfLine } from '@better-effect/zf-process-rules';
import type { ReactNode } from 'react';
import type { Moment, RecordItem } from '../model/history.ts';
import { Sequence } from './canvas.tsx';
import { address, dateText, eventCard, stageName } from './item-parts.tsx';
import { list } from './ui.tsx';

interface Stop {
  readonly index: number;
  readonly event: Moment;
}

interface PathNode {
  readonly title: string;
  readonly href: string;
  readonly subtitle: string;
  readonly tone: string;
}

const FILTERS: ReadonlyMap<string, string> = new Map([
  ['all', 'All'],
  ['work', 'Work & labels'],
  ['code', 'Commits & reviews'],
  ['discussion', 'Comments'],
]);

function recordsStep(event: Moment, lineBreak: string | RegExp): boolean {
  if (event.group === 'stage' || event.marker || event.action.startsWith('Review ·')) return true;
  const firstLine = event.note.split(lineBreak)[0] ?? '';
  return event.group === 'work' && markerKeyOfLine(firstLine) !== undefined;
}

function isStop(event: Moment): boolean {
  return (
    recordsStep(event, '\n') ||
    event.action.startsWith('Submitted ') ||
    event.action === 'Approved the work' ||
    event.action === 'Requested changes'
  );
}

function actionText(action: string): string {
  return action.replace(/^Added stage:(.+)$/u, (_, stage: string) => stageName(stage));
}

function stepText(stage: string, step: string): string {
  return `${stageName(stage)} · ${step.replaceAll('-', ' ')}`;
}

function stopText({ action, marker }: Moment): string {
  if (marker?.kind !== 'claim' || marker.step === undefined || marker.step === '')
    return actionText(action);
  return stepText(marker.stage, marker.step);
}

function nodeText(event: Moment): string {
  const { action, marker } = event;
  if (marker?.kind === 'claim') {
    const step = marker.step ?? '';
    return stepText(marker.stage, step === '' ? 'reserved' : step);
  }
  if (marker?.kind === 'released') return `Released · ${marker.reason}`;
  return recordsStep(event, /\r?\n/u) ? actionText(action) : '';
}

function stopLinks(id: number, stops: readonly Stop[], start: number): ReactNode {
  return list(
    stops.map(({ index, event }) => (
      <a
        href={address(id, { moment: String(index) })}
        aria-current={index === start ? 'step' : undefined}
      >
        <b>{stopText(event)}</b>
        <small>
          #{String(event.source)} · {dateText(event.at)}
        </small>
        <span>{event.actor}</span>
      </a>
    )),
  );
}

function filterLinks(id: number, filter: string, start: number): ReactNode {
  const moment: Readonly<Record<string, string>> = start === -1 ? {} : { moment: String(start) };
  return list(
    [...FILTERS].map(([key, title]) => (
      <a className={key === filter ? 'on' : ''} href={address(id, { ...moment, show: key })}>
        {title}
      </a>
    )),
  );
}

function eventCards(events: readonly Moment[]): ReactNode {
  if (events.length === 0) return <li>No matching events in this part of the journey.</li>;
  return list(events.toReversed().map(eventCard));
}

export function timeline(
  entry: RecordItem,
  events: readonly Moment[],
  params: URLSearchParams,
): ReactNode {
  const stops = events.flatMap((event, index) => (isStop(event) ? [{ index, event }] : []));
  const selected = Number(params.get('moment') ?? '-1');
  const start = stops.some((stop) => stop.index === selected) ? selected : -1;
  const end = stops.find((stop) => stop.index > start)?.index ?? events.length;
  const filter = params.get('show') ?? 'all';
  const slice = start === -1 ? events : events.slice(start, end);
  const shown = slice.filter((event) => filter === 'all' || event.group === filter);
  return (
    <div className="record-grid">
      <section>
        <div className="bar">
          <h3>Recorded path</h3>
          <a href={address(entry.number)}>Full history</a>
        </div>
        <p className="meta">Choose a point to see what happened until the next one.</p>
        <nav className="record-path" aria-label="Recorded milestones">
          {stopLinks(entry.number, stops, start)}
        </nav>
      </section>
      <section>
        <h3>
          {events[start]?.action ?? 'All activity'} · {String(shown.length)}
        </h3>
        <div className="choices">{filterLinks(entry.number, filter, start)}</div>
        <p className="meta">Newest first · Times in UTC</p>
        <ol className="record-events">{eventCards(shown)}</ol>
      </section>
    </div>
  );
}

function pathNodes(events: readonly Moment[], id: number, selected: number): readonly PathNode[] {
  return events.flatMap((event, index) => {
    const title = nodeText(event);
    if (title === '') return [];
    return [
      {
        title,
        href: address(id, { moment: String(index) }),
        subtitle: `${event.actor} · #${String(event.source)} · ${dateText(event.at)} UTC`,
        tone: selected === index ? 'now' : 'past',
      },
    ];
  });
}

function olderSteps(nodes: readonly PathNode[], id: number, expanded: boolean): ReactNode {
  if (nodes.length === 0) return '';
  return (
    <details data-lesson={`prior-${String(id)}`} open={expanded}>
      <summary>+ {String(nodes.length)} earlier steps</summary>
      <div className="trail">
        {list(
          nodes.map((node) => (
            <a href={node.href}>
              <b>{node.title}</b>
              <small>{node.subtitle}</small>
            </a>
          )),
        )}
      </div>
    </details>
  );
}

export function trail(
  events: readonly Moment[],
  id: number,
  where: string,
  selected: number,
  open: boolean,
): ReactNode {
  const nodes = pathNodes(events, id, selected);
  const chosen = events[selected];
  const expanded = selected >= 0 && selected < events.length - 4;
  return (
    <>
      <div className="bar">
        <h3>Actual path</h3>
        <a href={address(id)}>All activity ↓</a>
      </div>
      {olderSteps(nodes.slice(0, -4), id, expanded)}
      <Sequence
        items={[
          ...nodes.slice(-4),
          {
            title: `${open ? 'Now' : 'Final state'} · ${where}`,
            tone: open ? 'current' : 'past',
            shape: open ? 'stage' : 'terminal',
          },
        ]}
      />
      {chosen ? <ul className="record-events">{eventCard(chosen)}</ul> : ''}
    </>
  );
}
