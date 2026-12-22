import { notImplemented } from '@better-effect/kernel';
export { digits } from '../model/digits.ts';
const GITHUB_ORIGIN = 'https://github.com/';
const SECOND_MS = 1000;
const MINUTE_S = 60;
const HOUR_S = 3600;
const DAY_S = 86_400;
const CLOCK_START = 11;
const CLOCK_END = 19;
const MINUTE_END = 16;
const PAD = 2;
const UNKNOWN = 'unknown';

export function escapeHTML(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function anchor(url: string, html: string): string {
  const href = url.startsWith(GITHUB_ORIGIN) ? escapeHTML(url) : '#';
  return `<a href="${href}">${html}</a>`;
}

export function link(url: string, text: string): string {
  return anchor(url, escapeHTML(text));
}

function row(tag: string, cells: readonly string[]): string {
  return `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
}

export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const head = `<thead>${row('th', headers)}</thead>`;
  const body = `<tbody>${rows.map((cells) => row('td', cells)).join('')}</tbody>`;
  return `<div class="scroll"><table>${head}${body}</table></div>`;
}

function part(count: number, unit: string): string {
  return count > 0 ? ` ${String(count)} ${unit}` : '';
}

export function durationText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / SECOND_MS));
  const days = Math.floor(total / DAY_S);
  const hours = Math.floor((total % DAY_S) / HOUR_S);
  const minutes = Math.floor((total % HOUR_S) / MINUTE_S);
  if (days > 0) return `${String(days)} d${part(hours, 'h')}`;
  if (hours > 0) return `${String(hours)} h${part(minutes, 'min')}`;
  return minutes > 0 ? `${String(minutes)} min` : `${String(total)} s`;
}

function pad(count: number): string {
  return String(count).padStart(PAD, '0');
}

export function countdownText(untilMs: number, now: number): string {
  const seconds = Math.trunc((untilMs - now) / SECOND_MS);
  const left = Math.abs(seconds);
  const sign = seconds < 0 ? '-' : '';
  if (left >= DAY_S) return `${sign}${durationText(left * SECOND_MS)}`;
  const hours = Math.floor(left / HOUR_S);
  const minutes = Math.floor((left % HOUR_S) / MINUTE_S);
  const rest = pad(left % MINUTE_S);
  return hours > 0
    ? `${sign}${String(hours)}:${pad(minutes)}:${rest}`
    : `${sign}${String(minutes)}:${rest}`;
}

export function ageText(sinceMs: number, now: number): string {
  return durationText(now - sinceMs);
}

export function sinceAt(time: number, now: number): string {
  return Number.isFinite(time)
    ? `<span data-since="${String(time)}">${ageText(time, now)}</span>`
    : UNKNOWN;
}

export function untilAt(time: number, now: number): string {
  return Number.isFinite(time)
    ? `<span data-until="${String(time)}">${countdownText(time, now)}</span>`
    : UNKNOWN;
}

export function clip(text: string): string {
  return `<span class="clip" title="${escapeHTML(text)}">${escapeHTML(text)}</span>`;
}

function clock(at: string | number, end: number): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '-' : date.toISOString().slice(CLOCK_START, end);
}

export function hhmm(at: string | number): string {
  return clock(at, MINUTE_END);
}

export function hhmmss(at: string | number): string {
  return clock(at, CLOCK_END);
}

export const elementKey: (text: string) => string = notImplemented;
