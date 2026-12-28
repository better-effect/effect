import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { UsageError } from '@better-effect/zf-model';
import type { Flags } from '@better-effect/zf-model';

export type ReportFlags = Pick<
  Flags,
  'sinceHours' | 'fromAt' | 'toAt' | 'json' | 'otlp' | 'otlpFile' | 'otlpAll'
>;

export interface ReportWords {
  readonly report: boolean;
  readonly json: boolean;
  readonly since: string | undefined;
  readonly from: string | undefined;
  readonly to: string | undefined;
  readonly otlp: boolean;
  readonly otlpFile: string | undefined;
  readonly otlpAll: boolean;
}

type Parsed<A> = OpResult<A, UsageError>;

const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const MAX_SINCE_HOURS = HOURS_PER_DAY * 366;
const SPAN: Readonly<RegExp> = Object.freeze(/^([1-9]\d*)([mhd]?)$/u);
const ISO_TIME: Readonly<RegExp> = Object.freeze(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/u,
);

function usage(message: string): Parsed<never> {
  return err(new UsageError({ message }));
}

function hoursOf(count: number, unit: string): number {
  if (unit === 'm') return count / MINUTES_PER_HOUR;
  return unit === 'd' ? count * HOURS_PER_DAY : count;
}

function sinceOf(text: string | undefined): Parsed<number | undefined> {
  if (text === undefined) return ok(undefined);
  const found = SPAN.exec(text);
  if (found === null) {
    return usage('--since needs a whole number of 1 or more, in hours, or with m, h or d after it');
  }
  const hours = hoursOf(Number(found[1]), found[2] ?? '');
  return hours <= MAX_SINCE_HOURS
    ? ok(hours)
    : usage(
        `--since needs a whole number of hours from 1 to ${String(MAX_SINCE_HOURS)} (366 days)`,
      );
}

function timeOf(name: string, text: string | undefined): Parsed<number | undefined> {
  if (text === undefined) return ok(undefined);
  const time = ISO_TIME.test(text) ? Date.parse(text) : Number.NaN;
  return Number.isFinite(time)
    ? ok(time)
    : usage(`${name} needs a UTC time such as 2026-12-24T22:02:00Z`);
}

function firstWord(words: ReportWords): string | undefined {
  const { json, since, from, to, otlp, otlpFile, otlpAll } = words;
  const given: readonly (readonly [string, boolean])[] = [
    ['--since', since !== undefined],
    ['--from', from !== undefined],
    ['--to', to !== undefined],
    ['--json', json],
    ['--otlp', otlp],
    ['--otlp-file', otlpFile !== undefined],
    ['--otlp-all', otlpAll],
  ];
  return given.find(([, present]) => present)?.[0];
}

function spansMix({ json, otlp, otlpFile, otlpAll }: ReportWords): string | undefined {
  const none = !otlp && otlpFile === undefined;
  if (none) return otlpAll ? '--otlp-all needs --otlp or --otlp-file' : undefined;
  if (otlpFile?.trim() === '') return '--otlp-file needs the path of a new file';
  if (otlp && otlpFile !== undefined) return 'choose --otlp or --otlp-file';
  return json ? 'choose --json, or the spans with --otlp or --otlp-file' : undefined;
}

function misplaced(words: ReportWords): string | undefined {
  const { report, since, from, to } = words;
  if (!report) {
    const name = firstWord(words);
    return name === undefined ? undefined : `${name} needs --report`;
  }
  const window = from ?? to;
  if (since !== undefined && window !== undefined) return 'choose --since, or --from with --to';
  return to !== undefined && from === undefined ? '--to needs --from' : spansMix(words);
}

function windowOf(words: ReportWords): Parsed<Pick<ReportFlags, 'fromAt' | 'toAt'>> {
  const from = timeOf('--from', words.from);
  if (from.kind !== 'ok') return from;
  const to = timeOf('--to', words.to);
  if (to.kind !== 'ok') return to;
  if (from.value === undefined) return ok({});
  if (to.value === undefined) return ok({ fromAt: from.value });
  return to.value <= from.value
    ? usage('--to needs a time after --from')
    : ok({ fromAt: from.value, toAt: to.value });
}

export function reportFlagsOf(words: ReportWords): Parsed<ReportFlags> {
  const wrong = misplaced(words);
  if (wrong !== undefined) return usage(wrong);
  const since = sinceOf(words.since);
  if (since.kind !== 'ok') return since;
  const window = windowOf(words);
  if (window.kind !== 'ok') return window;
  return ok({
    sinceHours: since.value,
    ...window.value,
    ...(words.json ? { json: true } : {}),
    ...(words.otlp ? { otlp: true } : {}),
    ...(words.otlpAll ? { otlpAll: true } : {}),
    ...(words.otlpFile === undefined ? {} : { otlpFile: words.otlpFile }),
  });
}
