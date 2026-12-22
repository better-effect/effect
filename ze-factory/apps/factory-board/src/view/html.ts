import { countdownText, durationText } from '../model/texts.ts';

export { countdownText, digits, dayTime, durationText, hhmm, hhmmss } from '../model/texts.ts';

const GITHUB_ORIGIN = 'https://github.com/';
const UNKNOWN = 'unknown';

export function escapeHTML(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function anchor(url: string, html: string, id?: string): string {
  const href = url.startsWith(GITHUB_ORIGIN) ? escapeHTML(url) : '#';
  const named = id === undefined ? '' : `id="${escapeHTML(id)}" `;
  return `<a ${named}href="${href}">${html}</a>`;
}

export function link(url: string, text: string, id?: string): string {
  return anchor(url, escapeHTML(text), id);
}

function row(tag: string, cells: readonly string[], attributes?: string): string {
  return `<tr${attributes ?? ''}>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
}

export function bodyRow(cells: readonly string[], attributes?: string): string {
  return row('td', cells, attributes);
}

export function tableOf(headers: readonly string[], body: string): string {
  const head = `<thead>${row('th', headers)}</thead>`;
  return `<div class="scroll"><table>${head}<tbody>${body}</tbody></table></div>`;
}

export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  return tableOf(headers, rows.map((cells) => bodyRow(cells)).join(''));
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

export function elementKey(text: string): string {
  return text.replaceAll(/[^A-Za-z0-9_-]/gu, '_');
}

export function uniqueKey(text: string): string {
  return text.replaceAll(
    /[^A-Za-z0-9-]/gu,
    (char) => `_${(char.codePointAt(0) ?? 0).toString(16)}_`,
  );
}
