import { settleSync } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import type { Command } from './model.ts';

export interface SessionChecksConfig {
  readonly enabled: boolean;
  readonly width: number;
  readonly command: Command;
}
export const DEFAULT_SESSION_CHECKS: SessionChecksConfig = Object.freeze({
  enabled: false,
  width: 2,
  command: Object.freeze([]),
});

export const SESSION_CHECK_TARGETS: readonly string[] = Object.freeze([
  'typecheck',
  'lint',
  'changed-lint',
]);
export const CHANGED_LINT_CHECK = 'changed-lint';
export const SESSION_CHECKS_MAX = 12;
export const SESSION_CHECK_REQUEST_BYTES = 1024;

const REQUEST_NAME: Readonly<RegExp> = Object.freeze(
  /^session-check-([1-9][0-9]?)\.request\.json$/u,
);
const PROJECT_NAME: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9._-]{0,99}$/u);
const REQUEST_KEYS: readonly string[] = Object.freeze(['target', 'project']);

export interface SessionCheckAsk {
  readonly target: string;
  readonly project?: string;
}
export type SessionCheckRead =
  | { readonly kind: 'ask'; readonly ask: SessionCheckAsk }
  | { readonly kind: 'refused'; readonly why: string };

export const SESSION_CHECK_VERDICTS = Object.freeze([
  'pass',
  'fail',
  'refused',
  'busy',
  'time-limit',
  'not-run',
] as const);
export type SessionCheckVerdict = (typeof SESSION_CHECK_VERDICTS)[number];
export interface SessionCheckResult {
  readonly check: number;
  readonly verdict: SessionCheckVerdict;
  readonly text: string;
  readonly log: string | null;
}

export interface SessionCheckFiles {
  readonly request: string;
  readonly result: string;
  readonly log: string;
}

export function sessionCheckFiles(check: number): SessionCheckFiles {
  const stem = `session-check-${String(check)}`;
  return { request: `${stem}.request.json`, result: `${stem}.result.json`, log: `${stem}.log` };
}

export function sessionCheckNumber(name: string): number | undefined {
  const found = REQUEST_NAME.exec(name)?.[1];
  return found === undefined ? undefined : Number(found);
}

function refused(why: string): SessionCheckRead {
  return { kind: 'refused', why };
}

function readFields(target: unknown, project: unknown): SessionCheckRead {
  if (!isString(target) || !SESSION_CHECK_TARGETS.includes(target)) {
    return refused(`the target is not one of ${SESSION_CHECK_TARGETS.join(', ')}`);
  }
  if (target === CHANGED_LINT_CHECK) {
    return project === undefined
      ? { kind: 'ask', ask: { target } }
      : refused(`${CHANGED_LINT_CHECK} takes no project`);
  }
  return isString(project) && PROJECT_NAME.test(project)
    ? { kind: 'ask', ask: { target, project } }
    : refused(`${target} needs one name of an Nx project, and no other word`);
}

export function sessionCheckOfWords(words: readonly string[]): SessionCheckRead {
  return words.length > REQUEST_KEYS.length
    ? refused('the session check takes a target and a project, and no other word')
    : readFields(words[0], words[1]);
}

export function sessionCheckOfText(text: string): SessionCheckRead {
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return refused('the request is no object');
  const fields = parsed.value;
  const extra = Object.keys(fields).filter((key) => !REQUEST_KEYS.includes(key));
  return extra.length > 0
    ? refused('the request has a field other than target and project')
    : readFields(fields['target'], fields['project']);
}

export function sessionCheckResultOf(text: string): SessionCheckResult | undefined {
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { check, verdict, text: said, log } = parsed.value;
  const known = SESSION_CHECK_VERDICTS.find((each) => each === verdict);
  if (typeof check !== 'number' || known === undefined || !isString(said)) return undefined;
  return { check, verdict: known, text: said, log: isString(log) ? log : null };
}
