const STATUS_LINE: Readonly<RegExp> = Object.freeze(/^HTTP\/[\d.]+ (\d{3})(?: .*)?$/u);
const HEADER_LINE: Readonly<RegExp> = Object.freeze(/^([A-Za-z0-9-]+):\s?(.*)$/u);
const ETAG_TEXT: Readonly<RegExp> = Object.freeze(/^(?:W\/)?"[^"\r\n]{1,200}"$/u);
const NEXT_LINK = 'rel="next"';
const RATE_HEADERS = Object.freeze({
  limit: 'x-ratelimit-limit',
  remaining: 'x-ratelimit-remaining',
  reset: 'x-ratelimit-reset',
  resource: 'x-ratelimit-resource',
});
const RETRY_AFTER = 'retry-after';

export interface GhHead {
  readonly status: number;
  readonly headers: ReadonlyMap<string, string>;
}

export interface GhAnswer {
  readonly heads: readonly GhHead[];
  readonly body: string;
}

export interface GhRate {
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: number;
  readonly resource: string | undefined;
}

export interface GhThrottle {
  readonly status: number;
  readonly retryAfterMs: number | undefined;
  readonly remaining: number | undefined;
  readonly resetAt: number | undefined;
}

interface HeadAt {
  readonly head: GhHead;
  readonly next: number;
}

function headAt(lines: readonly string[], start: number): HeadAt | undefined {
  const status = STATUS_LINE.exec((lines[start] ?? '').trimEnd())?.[1];
  if (status === undefined) return undefined;
  const headers = new Map<string, string>();
  let index = start + 1;
  for (; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trimEnd();
    if (line === '') return { head: { status: Number(status), headers }, next: index + 1 };
    const found = HEADER_LINE.exec(line);
    if (found === null) return undefined;
    headers.set((found[1] ?? '').toLowerCase(), found[2] ?? '');
  }
  return { head: { status: Number(status), headers }, next: index };
}

function hasNext(head: GhHead): boolean {
  return (head.headers.get('link') ?? '').includes(NEXT_LINK);
}

function nextStatus(lines: readonly string[], from: number): number {
  const found = lines.findIndex((line, index) => index >= from && STATUS_LINE.test(line.trimEnd()));
  return found === -1 ? lines.length : found;
}

export function answerOf(stdout: string, paged: boolean): GhAnswer | undefined {
  const lines = stdout.split('\n');
  const heads: GhHead[] = [];
  const body: string[] = [];
  let at = headAt(lines, 0);
  while (at !== undefined) {
    heads.push(at.head);
    const more = paged && hasNext(at.head);
    const end = more ? nextStatus(lines, at.next) : lines.length;
    body.push(...lines.slice(at.next, end));
    at = more ? headAt(lines, end) : undefined;
  }
  return heads.length === 0 ? undefined : { heads, body: body.join('\n') };
}

export function etagOf(head: GhHead): string | undefined {
  const found = head.headers.get('etag')?.trim();
  return found !== undefined && ETAG_TEXT.test(found) ? found : undefined;
}

function wholeOf(head: GhHead, name: string): number | undefined {
  const text = head.headers.get(name)?.trim() ?? '';
  const value = Number(text);
  return text !== '' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function rateOf(head: GhHead): GhRate | undefined {
  const limit = wholeOf(head, RATE_HEADERS.limit);
  const remaining = wholeOf(head, RATE_HEADERS.remaining);
  const reset = wholeOf(head, RATE_HEADERS.reset);
  if (limit === undefined || remaining === undefined || reset === undefined) return undefined;
  const resource = head.headers.get(RATE_HEADERS.resource)?.trim();
  return { limit, remaining, resetAt: reset * 1000, resource };
}

function retryAfterOf(head: GhHead): number | undefined {
  const seconds = wholeOf(head, RETRY_AFTER);
  return seconds === undefined || seconds === 0 ? undefined : seconds * 1000;
}

export function throttleOf(head: GhHead): GhThrottle {
  const reset = wholeOf(head, RATE_HEADERS.reset);
  return {
    status: head.status,
    retryAfterMs: retryAfterOf(head),
    remaining: wholeOf(head, RATE_HEADERS.remaining),
    resetAt: reset === undefined ? undefined : reset * 1000,
  };
}
