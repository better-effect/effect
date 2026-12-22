import { notImplemented } from '@better-effect/kernel';
import { BOARD_CONFIG } from '../config.ts';
import type { RunnerCard, SlotRow } from '../model/types.ts';
import { anchor, clip, escapeHTML, hhmm, link, sinceAt, table, untilAt } from './html.ts';

const NONE = '-';
const SLOT_HEADERS = Object.freeze([
  'slot',
  'harness',
  'model',
  'status',
  'item',
  'stage',
  'step',
  'head',
  'lease left',
  'run time',
]);

export const cardKey: (card: RunnerCard) => string = notImplemented;

export function issueURL(issue: number): string {
  return `https://github.com/${BOARD_CONFIG.repo}/issues/${String(issue)}`;
}

export function issueLink(issue: number): string {
  return link(issueURL(issue), `#${String(issue)}`);
}

export function statusBadge(status: string): string {
  const name = escapeHTML(status.toLowerCase().replaceAll(' ', '-'));
  return `<span class="status ${name}">${escapeHTML(status)}</span>`;
}

export function sinceSpan(iso: string, now: number): string {
  return sinceAt(Date.parse(iso), now);
}

export function untilSpan(iso: string, now: number): string {
  return untilAt(Date.parse(iso), now);
}

export function text(value: string | undefined): string {
  return value === undefined ? NONE : escapeHTML(value);
}

function itemHTML(row: SlotRow): string {
  const { issue, title, outcome, note } = row;
  if (row.status === 'JOB' && note !== undefined) {
    return note === 'no live job' ? escapeHTML(note) : `job ${escapeHTML(note)}`;
  }
  if (issue === undefined) return text(note);
  if (outcome !== undefined) {
    const at = row.lastAt === undefined ? '' : ` ${hhmm(row.lastAt)}`;
    return `last ${issueLink(issue)} ${escapeHTML(outcome)}${at}`;
  }
  const named = title === undefined ? issueLink(issue) : `${issueLink(issue)} ${clip(title)}`;
  return note === undefined ? named : `${named} · ${escapeHTML(note)}`;
}

function runTimeHTML(row: SlotRow, now: number): string {
  if (row.runStartedAt === undefined) return NONE;
  const span = sinceAt(row.runStartedAt, now);
  return row.markerURL === undefined ? span : anchor(row.markerURL, span);
}

function slotCells(row: SlotRow, now: number): readonly string[] {
  return [
    escapeHTML(row.slot),
    escapeHTML(row.harness),
    escapeHTML(row.model),
    statusBadge(row.status),
    itemHTML(row),
    text(row.stage),
    text(row.step),
    text(row.head),
    row.leaseUntil === undefined ? NONE : untilSpan(row.leaseUntil, now),
    runTimeHTML(row, now),
  ];
}

function metaLines(card: RunnerCard, now: number): readonly string[] {
  const { startedAt, startID, prefix, lastSign, stop } = card;
  const lines: string[] = [];
  if (startedAt !== undefined) {
    lines.push(
      `since ${sinceSpan(startedAt, now)} · prefix ${text(prefix)} · start ${text(startID)}`,
    );
  }
  if (lastSign !== undefined) {
    lines.push(`crashed or lost: last sign ${sinceSpan(lastSign, now)} ago`);
  }
  if (stop !== undefined) {
    const { reason, at, runs, outcomes } = stop;
    lines.push(
      `stopped at ${hhmm(at)}: reason ${escapeHTML(reason)}, runs ${String(runs)}, outcomes ${escapeHTML(outcomes)}`,
    );
  }
  if (card.status === 'NO START LINE') lines.push('old worker id');
  return lines;
}

function cardHTML(card: RunnerCard, now: number): string {
  const machine = card.machine === undefined ? 'machine unknown' : escapeHTML(card.machine);
  const title = `<h3>${escapeHTML(card.login)} / ${machine} ${statusBadge(card.status)}</h3>`;
  const meta = metaLines(card, now)
    .map((line) => `<p class="meta">${line}</p>`)
    .join('');
  const slots = table(
    SLOT_HEADERS,
    card.rows.map((row) => slotCells(row, now)),
  );
  return `<section class="card">${title}${meta}${slots}</section>`;
}

export function renderRunners(runners: readonly RunnerCard[], now: number): string {
  return `<h2>RUNNERS</h2>${runners.map((card) => cardHTML(card, now)).join('')}`;
}
