import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

function moduleBody(): string {
  return String.raw`export const TRANSIENT_STATUSES = [408, 429, 500, 502, 503, 504] as const;

export class HTTPUnavailable extends NamedError('HTTPUnavailable')<{
  readonly status: number;
  readonly retryAfter?: number;
}> {
  readonly transient = true;
}

export class HTTPStatus extends NamedError('HTTPStatus')<{ readonly status: number }> {
  readonly transient = false;
}

export class HTTPNoResponse extends NamedError('HTTPNoResponse')<{ readonly cause: unknown }> {
  readonly transient = true;
}

export type HTTPFailure = HTTPUnavailable | HTTPStatus | HTTPNoResponse;

export interface HTTPDeps {
  readonly fetch: typeof fetch;
}

interface CalendarTime {
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const MONTHS: readonly string[] = Object.freeze(
  'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '),
);

const HTTP_DATE_FORMS: readonly RegExp[] = Object.freeze([
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (?<day>\d{2}) (?<month>[A-Z][a-z]{2}) (?<year>\d{4}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) GMT$/,
  /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (?<day>\d{2})-(?<month>[A-Z][a-z]{2})-(?<year>\d{2}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) GMT$/,
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?<month>[A-Z][a-z]{2}) (?<day>[ \d]\d) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) (?<year>\d{4})$/,
]);

function dayOf(at: CalendarTime, year: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, at.month, at.day);
  return date;
}

function epochOf(at: CalendarTime, year: number): number {
  return dayOf(at, year).setUTCHours(at.hour, at.minute, at.second);
}

function isOnCalendar(at: CalendarTime, year: number): boolean {
  const date = dayOf(at, year);
  const dayExists = date.getUTCMonth() === at.month && date.getUTCDate() === at.day;
  return dayExists && at.hour < 24 && at.minute < 60 && at.second <= 60;
}

function fullYear(at: CalendarTime, shortYear: number, now: number): number {
  const latest = new Date(now);
  latest.setUTCFullYear(latest.getUTCFullYear() + 50);
  const year = Math.floor(latest.getUTCFullYear() / 100) * 100 + shortYear;
  return epochOf(at, year) > latest.getTime() ? year - 100 : year;
}

function dateOf(header: string, now: number): number | undefined {
  const parts = HTTP_DATE_FORMS.map((form) => form.exec(header)?.groups).find(Boolean);
  if (parts === undefined) return undefined;
  const at: CalendarTime = {
    month: MONTHS.indexOf(parts['month'] ?? ''),
    day: Number(parts['day']),
    hour: Number(parts['hour']),
    minute: Number(parts['minute']),
    second: Number(parts['second']),
  };
  const digits = parts['year'] ?? '';
  const year = digits.length === 2 ? fullYear(at, Number(digits), now) : Number(digits);
  return isOnCalendar(at, year) ? epochOf(at, year) : undefined;
}

function retryAfterOf(header: string | null, now: number): number | undefined {
  if (header === null) return undefined;
  if (/^\d+$/.test(header)) {
    const wait = Number(header) * 1000;
    return Number.isFinite(wait) ? wait : undefined;
  }
  const date = dateOf(header, now);
  return date === undefined ? undefined : Math.max(0, date - now);
}

function statusFailure(response: Response, now: number): HTTPUnavailable | HTTPStatus {
  const { status } = response;
  if (!TRANSIENT_STATUSES.some((listed) => listed === status)) return new HTTPStatus({ status });
  const retryAfter = retryAfterOf(response.headers.get('retry-after'), now);
  return new HTTPUnavailable(retryAfter === undefined ? { status } : { status, retryAfter });
}

function isStatusFailure(thrown: unknown): thrown is HTTPUnavailable | HTTPStatus {
  if (!(thrown instanceof Error)) return false;
  return thrown.name === 'HTTPUnavailable' || thrown.name === 'HTTPStatus';
}

const http = airlock<HTTPFailure>({
  classify: (thrown) => (isStatusFailure(thrown) ? thrown : new HTTPNoResponse({ cause: thrown })),
  retryOnError: false,
});

export function send(
  input: string | URL | Request,
  init?: Omit<RequestInit, 'signal'>,
): Op<Response, HTTPFailure, HTTPDeps> {
  return op<{ errors: HTTPFailure; deps: HTTPDeps }>('http.send')(async ({ deps, use, now }) => {
    return await use(
      http(async (signal) => {
        const request = input instanceof Request && init?.body == null ? input.clone() : input;
        const response = await deps.fetch(request, { ...init, signal });
        if (response.ok) return response;
        const failure = statusFailure(response, now());
        response.body?.cancel().catch(() => undefined);
        throw failure;
      }),
    );
  });
}
`;
}

export const httpTemplate: Template = Object.freeze<Template>({
  path: 'airlocks/http.ts',
  text: ({ importStyle }) =>
    [
      ...importLines(importStyle, [
        { from: 'core', values: ['NamedError', 'airlock', 'op'], types: ['Op'] },
      ]),
      '',
      moduleBody(),
    ].join('\n'),
});
