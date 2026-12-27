import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { causeOf, settleSync } from '@better-effect/core';
import { errorCode, outcomeMessage } from '@better-effect/kernel/guards';
import { workingDirectory } from '../airlocks/process.ts';
import { ExitCode } from '../exit-codes.ts';
import { entryPath } from '../process-info.ts';
import { allowListVerdict, parseAllowList, utcDate } from './expiring-allow-list.ts';
import type { AllowListEntry, AllowListVerdict } from './expiring-allow-list.ts';
import { readLockfileEffects } from './lockfile-reader.ts';
import { LOCKFILES } from './lockfile.ts';
import type { EffectChain } from './lockfile.ts';

export const DEFAULT_EFFECT_ALLOW_LIST_PATH = 'effect-allow-list.json';

export type ReadResult =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly code: string };

export interface EffectDenyInput {
  readonly cwd: string;
  readonly allowListPath: string | undefined;
  readonly today: string;
  readonly read: (path: string) => ReadResult;
}

export interface EffectDenyOutcome {
  readonly code: ExitCode;
  readonly lines: readonly string[];
}

type AllowList =
  | { readonly kind: 'entries'; readonly entries: readonly AllowListEntry[] }
  | { readonly kind: 'stop'; readonly outcome: EffectDenyOutcome };

interface Verdict {
  readonly line: string;
  readonly denied: boolean;
}

const PREFIX = 'effect-deny:';
const UNPROVEN = ', so it cannot prove the project is free of Effect packages';
const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;
const LAST_C1_CONTROL = 0x9f;
const LINE_SEPARATOR = 0x20_28;
const PARAGRAPH_SEPARATOR = 0x20_29;

function needsEscape(code: number): boolean {
  if (code < FIRST_PRINTABLE) return true;
  if (code >= DELETE && code <= LAST_C1_CONTROL) return true;
  return code === LINE_SEPARATOR || code === PARAGRAPH_SEPARATOR;
}

function visible(line: string): string {
  return Array.from(line, (character) => {
    const code = character.codePointAt(0) ?? 0;
    return needsEscape(code) ? `\\u${code.toString(16).padStart(4, '0')}` : character;
  }).join('');
}

const usage = (...problems: readonly string[]): EffectDenyOutcome => ({
  code: ExitCode.USAGE,
  lines: problems.map((problem) => `${PREFIX} ${problem}`),
});

const stop = (...problems: readonly string[]): AllowList => ({
  kind: 'stop',
  outcome: usage(...problems),
});

function readAllowList(input: EffectDenyInput): AllowList {
  const given = input.allowListPath ?? '';
  const named = given !== '';
  const listPath = named ? given : DEFAULT_EFFECT_ALLOW_LIST_PATH;
  const found = input.read(path.resolve(input.cwd, listPath));
  if (found.kind === 'unreadable') return stop(`cannot read allow-list ${listPath}: ${found.code}`);
  if (found.kind === 'missing') {
    if (!named) return { kind: 'entries', entries: [] };
    return stop(`allow-list ${listPath} (from EFFECT_ALLOW_LIST) does not exist`);
  }
  const parsed = parseAllowList(found.text, listPath);
  if (parsed.errors.length > 0) return stop(...parsed.errors);
  return { kind: 'entries', entries: parsed.entries };
}

function verdictLine(item: EffectChain, verdict: AllowListVerdict): Verdict {
  if (verdict.kind === 'not-listed') {
    return {
      line: `${PREFIX} ERROR ${item.chain} is an Effect package (ST-46, C-05). Remove the package that pulls it in, or add an entry with a reason and an expiry date to your allow-list.`,
      denied: true,
    };
  }
  const { name, until, reason } = verdict.entry;
  if (verdict.kind === 'warning') {
    return {
      line: `${PREFIX} WARNING ${item.chain} is allowed by the allow-list until ${until}: ${reason}`,
      denied: false,
    };
  }
  return {
    line: `${PREFIX} ERROR ${item.chain}: the allow-list entry for ${name} expired on ${until}. Remove the package, or set a new date and give a new reason.`,
    denied: true,
  };
}

function judge(
  lockfile: string,
  items: readonly EffectChain[],
  entries: readonly AllowListEntry[],
  today: string,
): EffectDenyOutcome {
  if (items.length === 0) {
    return { code: ExitCode.OK, lines: [`${PREFIX} no Effect package in ${lockfile}`] };
  }
  const verdicts = items.map((item) =>
    verdictLine(item, allowListVerdict(item.name, entries, today)),
  );
  return {
    code: verdicts.some((verdict) => verdict.denied) ? ExitCode.FINDINGS : ExitCode.OK,
    lines: verdicts.map((verdict) => verdict.line),
  };
}

function readLockfile(
  input: EffectDenyInput,
  entries: readonly AllowListEntry[],
): EffectDenyOutcome {
  for (const lockfile of LOCKFILES) {
    const found = input.read(path.resolve(input.cwd, lockfile));
    if (found.kind === 'missing') continue;
    if (found.kind === 'unreadable') {
      return usage(`cannot read lockfile ${lockfile}: ${found.code}${UNPROVEN}`);
    }
    const effects = readLockfileEffects(lockfile, found.text);
    if (effects.kind === 'invalid') {
      return usage(`cannot read lockfile ${lockfile}: ${effects.reason}${UNPROVEN}`);
    }
    return judge(lockfile, effects.items, entries, input.today);
  }
  return usage(`no lockfile in ${input.cwd} (looked for ${LOCKFILES.join(', ')})`);
}

const unreadableProperty = (field: keyof EffectDenyInput): EffectDenyOutcome =>
  usage(`input property "${field}" could not be read`);

function decide(input: EffectDenyInput): EffectDenyOutcome {
  const cwd = settleSync(() => input.cwd);
  if (cwd.kind !== 'ok') return unreadableProperty('cwd');
  const allowListPath = settleSync(() => input.allowListPath);
  if (allowListPath.kind !== 'ok') return unreadableProperty('allowListPath');
  const today = settleSync(() => input.today);
  if (today.kind !== 'ok') return unreadableProperty('today');
  const read = settleSync(() => input.read);
  if (read.kind !== 'ok') return unreadableProperty('read');
  const taken: EffectDenyInput = {
    cwd: cwd.value,
    allowListPath: allowListPath.value,
    today: today.value,
    read: read.value,
  };
  const list = readAllowList(taken);
  return list.kind === 'stop' ? list.outcome : readLockfile(taken, list.entries);
}

export function runEffectDeny(input: EffectDenyInput): EffectDenyOutcome {
  const outcome = decide(input);
  return { code: outcome.code, lines: outcome.lines.map(visible) };
}

function readFileResult(file: string): ReadResult {
  const read = settleSync(() => readFileSync(file, 'utf8'));
  if (read.kind === 'ok') return { kind: 'text', text: read.value };
  const code = errorCode(causeOf(read));
  if (code === 'ENOENT') return { kind: 'missing' };
  return { kind: 'unreadable', code: code ?? 'unknown error' };
}

function runHere(): EffectDenyOutcome {
  const cwd = workingDirectory();
  if (cwd.kind !== 'ok') {
    const problem = usage(`cannot read working directory: ${outcomeMessage(cwd)}`);
    return { code: problem.code, lines: problem.lines.map(visible) };
  }
  return runEffectDeny({
    cwd: cwd.value,
    allowListPath: process.env['EFFECT_ALLOW_LIST'],
    today: utcDate(new Date()),
    read: readFileResult,
  });
}

function isEntry(): boolean {
  const entry = entryPath();
  if (entry === import.meta.filename) return true;
  if (entry === undefined) return false;
  const real = settleSync(() => realpathSync(entry));
  return real.kind === 'ok' && real.value === import.meta.filename;
}

if (isEntry()) {
  const outcome = runHere();
  for (const line of outcome.lines) process.stdout.write(`${line}\n`);
  process.exitCode = outcome.code;
}
