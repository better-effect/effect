import { oneLineOf } from '@better-effect/zf-job-contract';
import { checkStateOf } from '@better-effect/zf-model';
import type { PullCheck } from '@better-effect/zf-model';

export type EventCheck =
  | { readonly kind: 'ci-finished'; readonly pr: number }
  | {
      readonly kind: 'ci-job-passed';
      readonly pr: number;
      readonly head: string;
      readonly job: string;
    }
  | { readonly kind: 'main-holds'; readonly file: string; readonly line: string };

export type EventFacts =
  | { readonly kind: 'pull'; readonly headSha: string; readonly checks: readonly PullCheck[] }
  | { readonly kind: 'main'; readonly commit: string; readonly text: string | undefined };

export interface Happened {
  readonly said: string;
  readonly lines: readonly string[];
}

type Parsed = EventCheck | 'unclear' | undefined;

const PREFIX = 'Event-check:';
const FINISHED_TITLE: Readonly<RegExp> = Object.freeze(
  /^event: the workflow CI finishes on the current head of PR #([1-9]\d*)$/u,
);
const JOB_TITLE: Readonly<RegExp> = Object.freeze(
  /^event: the CI job (\S.*) passes on head ([0-9a-f]{7,40}) of PR #([1-9]\d*)$/u,
);
const FINISHED_LINE: Readonly<RegExp> = Object.freeze(/^Event-check: ci-finished pr=([1-9]\d*)$/u);
const JOB_LINE: Readonly<RegExp> = Object.freeze(
  /^Event-check: ci-job-passed pr=([1-9]\d*) head=([0-9a-f]{7,40}) job=(\S.*)$/u,
);
const MAIN_LINE: Readonly<RegExp> = Object.freeze(
  /^Event-check: main-holds file=(\S+) line=(\S.*)$/u,
);
const BAD_PATH: Readonly<RegExp> = Object.freeze(/^[-/]|\.\.|:/u);
const FENCE: Readonly<RegExp> = Object.freeze(/^ {0,3}(`{3,}|~{3,})/u);
const ENDS: readonly string[] = Object.freeze(['success', 'failure', 'timed_out']);
const CI = 'CI';
const SHORT = 9;
const TEXT_MAX = 200;

function titleCheckOf(title: string): EventCheck | undefined {
  const finished = FINISHED_TITLE.exec(title);
  if (finished !== null) return { kind: 'ci-finished', pr: Number(finished[1]) };
  const job = JOB_TITLE.exec(title);
  if (job === null) return undefined;
  const [, name = '', head = '', pr = ''] = job;
  return { kind: 'ci-job-passed', pr: Number(pr), head, job: name };
}

type Ends = (line: string) => boolean;

function hiddenFrom(line: string): Ends | undefined {
  const mark = FENCE.exec(line)?.[1];
  if (mark !== undefined) {
    return (next) => {
      const text = next.trim();
      return text.startsWith(mark) && text === mark.charAt(0).repeat(text.length);
    };
  }
  const opened = line.lastIndexOf('<!--');
  return opened === -1 || line.includes('-->', opened) ? undefined : (next) => next.includes('-->');
}

export function visibleLinesOf(body: string): readonly string[] {
  const found: string[] = [];
  let ends: Ends | undefined;
  for (const line of body.split('\n').map((raw) => raw.trimEnd())) {
    if (ends !== undefined) {
      if (ends(line)) ends = undefined;
      continue;
    }
    found.push(line);
    ends = hiddenFrom(line);
  }
  return found;
}

function mainCheckOf(line: string): Parsed {
  const found = MAIN_LINE.exec(line);
  if (found === null) return 'unclear';
  const [, file = '', text = ''] = found;
  return BAD_PATH.test(file) ? 'unclear' : { kind: 'main-holds', file, line: text.trim() };
}

function lineCheckOf(line: string): Parsed {
  const finished = FINISHED_LINE.exec(line);
  if (finished !== null) return { kind: 'ci-finished', pr: Number(finished[1]) };
  const job = JOB_LINE.exec(line);
  if (job === null) return mainCheckOf(line);
  const [, pr = '', head = '', name = ''] = job;
  return { kind: 'ci-job-passed', pr: Number(pr), head, job: name };
}

function sameCheck(a: EventCheck, b: EventCheck): boolean {
  const other = new Map(Object.entries(b));
  return Object.entries(a).every(([name, value]) => other.get(name) === value);
}

export function eventCheckOf(issue: {
  readonly title: string;
  readonly body: string;
}): EventCheck | 'none' | 'unclear' {
  const titled = titleCheckOf(issue.title);
  const lines = visibleLinesOf(issue.body).filter((line) => line.startsWith(PREFIX));
  if (lines.length === 0) return titled ?? 'none';
  const [first = ''] = lines;
  const named = lines.length === 1 ? lineCheckOf(first) : 'unclear';
  if (named === undefined || named === 'unclear') return 'unclear';
  return titled === undefined || sameCheck(titled, named) ? named : 'unclear';
}

type PullFacts = Extract<EventFacts, { kind: 'pull' }>;
type MainFacts = Extract<EventFacts, { kind: 'main' }>;

const quoted = (text: string): string => `\`${oneLineOf(text.replaceAll('`', "'"), TEXT_MAX)}\``;

function finishedOf(pr: number, { headSha, checks }: PullFacts): Happened | undefined {
  const own = checks.filter(({ name }) => name === CI);
  if (own.some((check) => checkStateOf(check) === 'pending')) return undefined;
  const ended = own.find(({ status }) => ENDS.includes(status.toLowerCase()));
  if (ended === undefined) return undefined;
  const result = ended.status.toLowerCase();
  return {
    said: `the workflow CI finished on head ${headSha.slice(0, SHORT)} of PR #${String(pr)} with \`${result}\`.`,
    lines: [`Head: ${headSha}`, `Check: ${ended.link}`],
  };
}

function passedOf(
  { pr, head, job }: Extract<EventCheck, { kind: 'ci-job-passed' }>,
  { headSha, checks }: PullFacts,
): Happened | undefined {
  if (!headSha.startsWith(head)) return undefined;
  const newest = checks
    .filter(({ name }) => name === job)
    .toSorted((a, b) => (b.runId ?? -1) - (a.runId ?? -1))[0];
  if (newest?.status.toLowerCase() !== 'success') return undefined;
  return {
    said: `the CI job ${quoted(job)} passed on head ${headSha.slice(0, SHORT)} of PR #${String(pr)}.`,
    lines: [`Head: ${headSha}`, `Check: ${newest.link}`],
  };
}

function heldOf(
  { file, line }: Extract<EventCheck, { kind: 'main-holds' }>,
  { commit, text }: MainFacts,
): Happened | undefined {
  const at = (text ?? '').split('\n').findIndex((each) => each.trim() === line);
  if (at === -1) return undefined;
  return {
    said: `${quoted(file)} on main holds the line ${quoted(line)}.`,
    lines: [`Commit: ${commit}`, `Line ${String(at + 1)} of ${quoted(file)}`],
  };
}

export function judgeEvent(check: EventCheck, facts: EventFacts): Happened | undefined {
  if (check.kind === 'main-holds') {
    return facts.kind === 'main' ? heldOf(check, facts) : undefined;
  }
  if (facts.kind !== 'pull') return undefined;
  return check.kind === 'ci-finished' ? finishedOf(check.pr, facts) : passedOf(check, facts);
}
