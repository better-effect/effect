import { err, ok, settleSync } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { parseArgs } from 'node:util';
import {
  UsageError,
  DEFAULT_BASE_REF,
  isHarnessID,
  isJobName,
  WORK_STATE_NAMES,
} from '@better-effect/zf-model';
import type { Flags, HarnessID, WorkState } from '@better-effect/zf-model';
import { JOB_NAMES } from '@better-effect/zf-registry';
import { reportFlagsOf } from './report-flags.ts';

export const ISSUE_LIST: Readonly<RegExp> = Object.freeze(/^[1-9]\d*(,[1-9]\d*)*$/u);
export const POSITIVE: Readonly<RegExp> = Object.freeze(/^[1-9]\d*$/u);
export const NON_NEGATIVE: Readonly<RegExp> = Object.freeze(/^\d+$/u);
export const SPACE_PATTERN: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
export const REF_PATTERN: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/u);
export const EXCLUSIVE_MESSAGE =
  'choose one of --help, --stop, --status, --check-core, --report, --cleanup, --login, --dry-start';

type Parsed<A> = OpResult<A, UsageError>;

function usage(message: string): Parsed<never> {
  return err(new UsageError({ message }));
}

function issuesOf(name: string, text: string | undefined): Parsed<readonly number[] | undefined> {
  if (text === undefined) return ok(undefined);
  return ISSUE_LIST.test(text)
    ? ok(text.split(',').map(Number))
    : usage(`${name} needs issue numbers like 12,13`);
}

function countOf(
  name: string,
  text: string | undefined,
  pattern: Readonly<RegExp>,
  least: number,
): Parsed<number | undefined> {
  if (text === undefined) return ok(undefined);
  return pattern.test(text)
    ? ok(Number(text))
    : usage(`${name} needs a whole number of ${String(least)} or more`);
}

function statesOf(text: string | undefined): Parsed<readonly WorkState[] | undefined> {
  if (text === undefined) return ok(undefined);
  const named = text.split(',').map((word) => WORK_STATE_NAMES.find((state) => state === word));
  const states = named.filter((state): state is WorkState => state !== undefined);
  if (states.length !== named.length || new Set(states).size !== states.length) {
    return usage(`--states needs names from ${WORK_STATE_NAMES.join(', ')}, each once`);
  }
  return ok(states);
}

function jobsOf(text: string | undefined, restart: boolean): Parsed<Partial<Flags>> {
  if (text === undefined) return ok({ jobs: [] });
  const names = text.split(',');
  const unknownJobs = names.filter((name) => !JOB_NAMES.includes(name));
  if (
    new Set(names).size !== names.length ||
    !names.every(isJobName) ||
    (!restart && unknownJobs.length > 0)
  ) {
    return usage(`--jobs needs names from ${JOB_NAMES.join(', ')}, each once`);
  }
  return ok(
    unknownJobs.length === 0
      ? { jobs: names }
      : { jobs: names.filter((name) => JOB_NAMES.includes(name)), unknownJobs },
  );
}

function commandOf(text: string | undefined): Parsed<readonly string[] | undefined> {
  if (text === undefined) return ok(undefined);
  const words = text.trim().split(/\s+/u);
  return words.some((word) => word === '') ? usage('--hc needs a command') : ok(words);
}

function loginOf(text: string | undefined): Parsed<HarnessID | undefined> {
  if (text === undefined) return ok(undefined);
  return isHarnessID(text) ? ok(text) : usage('--login needs the name of a harness');
}

function placementOf(text: string | undefined): Parsed<string | undefined> {
  if (text === undefined) return ok(undefined);
  return SPACE_PATTERN.test(text) ? ok(text) : usage('--space needs the id of a space');
}

function refOf(text: string | undefined): Parsed<string> {
  if (text === undefined) return ok(DEFAULT_BASE_REF);
  return REF_PATTERN.test(text) ? ok(text) : usage('--base-ref needs a ref such as origin/main');
}

function stopOf(asked: boolean, positionals: readonly string[]): Parsed<Flags['stop']> {
  if (positionals.length === 0) return ok(asked ? 'drain' : undefined);
  const [word] = positionals;
  const known = word === 'now' || word === 'resume' ? word : undefined;
  if (asked && positionals.length === 1 && known !== undefined) return ok(known);
  return usage(`unexpected word: ${positionals.join(' ')}`);
}

type Raw = Readonly<Record<string, string | boolean | undefined>>;
type Field = (raw: Raw, words: readonly string[], restart: boolean) => Parsed<Partial<Flags>>;

function textOf(raw: Raw, key: string): string | undefined {
  const value = raw[key];
  return typeof value === 'string' ? value : undefined;
}

function embed<A>(parsed: Parsed<A>, make: (value: A) => Partial<Flags>): Parsed<Partial<Flags>> {
  return parsed.kind === 'ok' ? ok(make(parsed.value)) : parsed;
}

const FIELDS: readonly Field[] = Object.freeze([
  (raw, words) => embed(stopOf(raw['stop'] === true, words), (stop) => ({ stop })),
  (raw) => embed(issuesOf('--first', textOf(raw, 'first')), (list) => ({ first: list ?? [] })),
  (raw) => embed(issuesOf('--only', textOf(raw, 'only')), (only) => ({ only })),
  (raw) => embed(statesOf(textOf(raw, 'states')), (states) => ({ states })),
  (raw, _words, restart) => jobsOf(textOf(raw, 'jobs'), restart),
  (raw) => embed(commandOf(textOf(raw, 'hc')), (hostCommand) => ({ hostCommand })),
  (raw) => embed(placementOf(textOf(raw, 'space')), (placement) => ({ placement })),
  (raw) =>
    embed(refOf(textOf(raw, 'base-ref')), (baseRef) =>
      textOf(raw, 'base-ref') === undefined ? { baseRef } : { baseRef, pinnedBase: true },
    ),
  (raw) => embed(loginOf(textOf(raw, 'login')), (login) => (login === undefined ? {} : { login })),
  (raw) =>
    embed(
      reportFlagsOf({
        report: raw['report'] === true,
        json: raw['json'] === true,
        since: textOf(raw, 'since'),
        from: textOf(raw, 'from'),
        to: textOf(raw, 'to'),
        otlp: raw['otlp'] === true,
        otlpFile: textOf(raw, 'otlp-file'),
        otlpAll: raw['otlp-all'] === true,
      }),
      (part) => part,
    ),
  (raw) =>
    embed(countOf('--max-items', textOf(raw, 'max-items'), POSITIVE, 1), (maxItems) => ({
      maxItems,
    })),
  (raw) =>
    embed(
      countOf('--max-items-per-slot', textOf(raw, 'max-items-per-slot'), POSITIVE, 1),
      (maxItemsPerSlot) => ({ maxItemsPerSlot }),
    ),
  (raw) =>
    embed(countOf('--max-minutes', textOf(raw, 'max-minutes'), POSITIVE, 1), (maxMinutes) => ({
      maxMinutes,
    })),
  (raw) =>
    embed(countOf('--max-prs', textOf(raw, 'max-prs'), NON_NEGATIVE, 0), (maxPrs) => ({ maxPrs })),
]);

function baseOf(raw: Raw): Flags {
  return {
    help: raw['help'] === true,
    setup: raw['setup'] === true,
    dryRun: raw['dry-run'] === true,
    once: raw['once'] === true,
    anyReviewer: raw['any-reviewer'] === true,
    allowUnpriced: raw['allow-unpriced'] === true,
    status: raw['status'] === true,
    stop: undefined,
    ...(raw['dry-start'] === true ? { dryStart: true } : {}),
    ...(raw['otel'] === true ? { otel: true } : {}),
    checkCore: raw['check-core'] === true,
    report: raw['report'] === true,
    cleanup: raw['cleanup'] === true,
    apply: raw['apply'] === true,
    sinceHours: undefined,
    first: [],
    only: undefined,
    states: undefined,
    jobs: [],
    hostCommand: undefined,
    placement: undefined,
    baseRef: DEFAULT_BASE_REF,
    config: textOf(raw, 'config'),
    maxItems: undefined,
    maxItemsPerSlot: undefined,
    maxMinutes: undefined,
    maxPrs: undefined,
  };
}

function modesOf(flags: Flags): number {
  return [
    flags.help,
    flags.stop !== undefined,
    flags.status,
    flags.checkCore,
    flags.report,
    flags.cleanup,
    flags.login !== undefined,
    flags.dryStart === true,
  ].filter(Boolean).length;
}

export function isDirect(flags: Flags): boolean {
  return flags.dryRun || modesOf(flags) > 0;
}

function setRunFlag(flags: Flags): string | undefined {
  const flagged: readonly (readonly [string, boolean])[] = [
    ['--setup', flags.setup],
    ['--dry-run', flags.dryRun],
    ['--once', flags.once],
    ['--any-reviewer', flags.anyReviewer],
    ['--allow-unpriced', flags.allowUnpriced],
    ['--first', flags.first.length > 0],
    ['--only', flags.only !== undefined],
    ['--states', flags.states !== undefined],
    ['--jobs', flags.jobs.length > 0 || flags.unknownJobs !== undefined],
    ['--otel', flags.otel === true],
    ['--space', flags.placement !== undefined],
    ['--base-ref', flags.baseRef !== DEFAULT_BASE_REF],
    ['--max-items', flags.maxItems !== undefined],
    ['--max-items-per-slot', flags.maxItemsPerSlot !== undefined],
    ['--max-minutes', flags.maxMinutes !== undefined],
    ['--max-prs', flags.maxPrs !== undefined],
  ];
  return flagged.find(([, isSet]) => isSet)?.[0];
}

function modeRefusal(flags: Flags): string | undefined {
  const mode = [
    flags.stop !== undefined ? '--stop' : undefined,
    flags.status ? '--status' : undefined,
    flags.report ? '--report' : undefined,
    flags.cleanup ? '--cleanup' : undefined,
    flags.checkCore ? '--check-core' : undefined,
    flags.login === undefined ? undefined : '--login',
    flags.dryStart === true ? '--dry-start' : undefined,
  ].find((name) => name !== undefined);
  if (mode === undefined) return undefined;
  const run = setRunFlag(flags);
  return run === undefined ? undefined : `${mode} takes no run flag: ${run}`;
}

function firstRefusal(flags: Flags): string | undefined {
  const listed = flags.only;
  const outside = listed === undefined ? undefined : flags.first.find((n) => !listed.includes(n));
  return outside === undefined ? undefined : `--first ${String(outside)} is not in --only`;
}

export function parseFlags(
  args: readonly string[],
  options: { readonly restart?: boolean } = {},
): Parsed<Flags> {
  const parsed = settleSync(() =>
    parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        setup: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        'dry-start': { type: 'boolean' },
        once: { type: 'boolean' },
        'any-reviewer': { type: 'boolean' },
        'allow-unpriced': { type: 'boolean' },
        status: { type: 'boolean' },
        stop: { type: 'boolean' },
        'check-core': { type: 'boolean' },
        report: { type: 'boolean' },
        cleanup: { type: 'boolean' },
        apply: { type: 'boolean' },
        login: { type: 'string' },
        since: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        json: { type: 'boolean' },
        otlp: { type: 'boolean' },
        'otlp-file': { type: 'string' },
        'otlp-all': { type: 'boolean' },
        otel: { type: 'boolean' },
        first: { type: 'string' },
        only: { type: 'string' },
        states: { type: 'string' },
        jobs: { type: 'string' },
        hc: { type: 'string' },
        space: { type: 'string' },
        'base-ref': { type: 'string' },
        config: { type: 'string' },
        'max-items': { type: 'string' },
        'max-items-per-slot': { type: 'string' },
        'max-minutes': { type: 'string' },
        'max-prs': { type: 'string' },
      },
    }),
  );
  if (parsed.kind !== 'ok') return usage(errorMessage(parsed.defect));
  const { values, positionals } = parsed.value;
  const merged: Partial<Flags> = {};
  for (const field of FIELDS) {
    const part = field(values, positionals, options.restart === true);
    if (part.kind !== 'ok') return part;
    Object.assign(merged, part.value);
  }
  const flags: Flags = { ...baseOf(values), ...merged };
  if (modesOf(flags) > 1) return usage(EXCLUSIVE_MESSAGE);
  if (flags.apply && !flags.cleanup) return usage('--apply needs --cleanup');
  const refused = modeRefusal(flags) ?? firstRefusal(flags);
  return refused === undefined ? ok(flags) : usage(refused);
}
