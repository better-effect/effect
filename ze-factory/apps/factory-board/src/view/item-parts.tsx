import type { ReactNode } from 'react';
import { BOARD_CONFIG } from '../config.ts';
import type { Moment, Related } from '../model/history.ts';
import { link, list } from './ui.tsx';

const STAGE_NAMES: ReadonlyMap<string, string> = new Map([
  ['plan', 'Planning'],
  ['plan-review', 'Plan review'],
  ['red', 'Writing tests'],
  ['red-review', 'Test review'],
  ['green', 'Implementation'],
  ['code-review', 'Code review'],
  ['merge', 'Merge'],
  ['decide', 'Choosing an option'],
  ['approval', 'Human approval'],
  ['no stage', 'No stage assigned'],
  ['conflicting stages', 'Conflicting stage labels'],
]);

export function stageName(stage: string): string {
  return STAGE_NAMES.get(stage) ?? stage;
}

export function address(id: number, fields: Readonly<Record<string, string>> = {}): string {
  return `?${new URLSearchParams(fields).toString()}#/journey/${String(id)}`;
}

export function relatedLink(related: Related): ReactNode {
  const title = `#${String(related.number)} · ${related.title}`;
  return related.url.startsWith(`https://github.com/${BOARD_CONFIG.repo}/`) ? (
    <a href={address(related.number)}>{title}</a>
  ) : (
    link(related.url, title)
  );
}

export function relatedList(title: string, items: readonly Related[]): ReactNode {
  if (items.length === 0) return '';
  return (
    <section className="relations">
      <h3>{title}</h3>
      {list(
        items.map((item) => (
          <div>
            <small>{item.state}</small> {relatedLink(item)}
          </div>
        )),
      )}
    </section>
  );
}

export function dateText(value: string): string {
  return value.replace('T', ' ').slice(0, 16);
}

export function eventCard(event: Moment): ReactNode {
  return (
    <li>
      <div>
        <b>{event.actor}</b> · {event.action}
      </div>
      <small>
        {dateText(event.at)} UTC · {link(event.url, `#${String(event.source)} ↗`)}
      </small>
      {event.note === '' ? '' : <p>{event.note}</p>}
    </li>
  );
}
