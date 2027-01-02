import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import { isoOf } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import type { LabelledIssue } from '@better-effect/zf-ports';
import { CAUSE_WINDOW_MS } from './cause-count.ts';
import type { SharedCause } from './cause-count.ts';
import type { NotedKey } from './failed-run.ts';

export const RIGHT = 'file-p0';
export const CAUSE_LABEL = 'priority:P0';
const TEST_LABEL = 'scope:test';
const LABELS: readonly string[] = Object.freeze([CAUSE_LABEL, 'scope:tools', TEST_LABEL]);
const TITLE_END = 'fails the merge queue';
const LINE = 'queue-cause:';
const RELATED_MAX = 5;

export type Filed =
  | { readonly kind: 'off' }
  | { readonly kind: 'filed' | 'said' | 'stands'; readonly number: number };

export type IssuePorts = Pick<JobPassPorts, 'tracker' | 'board' | 'clock' | 'setup'>;

type ByKey = (
  ports: IssuePorts,
  rows: readonly LabelledIssue[],
  keys: readonly NotedKey[],
) => Op<ReadonlyMap<string, number>, TrackerError>;

const isUrgent = ({ labels }: LabelledIssue): boolean => labels.includes(CAUSE_LABEL);
const isCause = (row: LabelledIssue): boolean => isUrgent(row) || row.title.endsWith(TITLE_END);

export function causeRows(ports: IssuePorts): Op<readonly LabelledIssue[], TrackerError> {
  return op<{ errors: TrackerError }>('main-care-causes')(async (ctx) => {
    const since = isoOf(ports.clock.now() - CAUSE_WINDOW_MS);
    const rows = new Map<number, LabelledIssue>();
    for (const label of [CAUSE_LABEL, TEST_LABEL]) {
      for (const row of await ctx.use(ports.tracker.issuesWithLabel(label, since))) {
        if (row.trusted && row.labels.includes(label)) rows.set(row.number, row);
      }
    }
    const byNumber = [...rows.values()].toSorted((a, b) => a.number - b.number);
    return [...byNumber.filter(isUrgent), ...byNumber.filter((row) => !isUrgent(row))];
  });
}

function termOf({ id, kind, task }: NotedKey): string | undefined {
  return id ?? (kind === 'gate' ? task : undefined);
}

function holdsWord(text: string, term: string | undefined): boolean {
  if (term === undefined) return false;
  const escaped = term.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, 'u').test(text);
}

const namesTerm = (title: string, key: NotedKey): boolean => holdsWord(title, termOf(key));

const lineOf = (key: NotedKey): string => `${LINE} \`${key.key}\``;

function holdsLine(text: string, key: NotedKey): boolean {
  const wanted = `${LINE} ${key.key}`;
  return text.split('\n').some((line) => line.replaceAll('`', '').trim() === wanted);
}

function namedIn(rows: readonly LabelledIssue[], key: NotedKey): LabelledIssue | undefined {
  return (
    rows.find((row) => isCause(row) && namesTerm(row.title, key)) ??
    rows.find((row) => holdsLine(row.body, key))
  );
}

function saidOn(
  ports: IssuePorts,
  number: number,
  keys: readonly NotedKey[],
): Op<readonly NotedKey[], TrackerError> {
  return op<{ errors: TrackerError }>('main-care-said')(async (ctx) => {
    if (keys.length === 0) return [];
    const bodies = (await ctx.use(ports.tracker.comments(number)))
      .filter(({ trusted, body }) => trusted && body.startsWith(LINE))
      .map(({ body }) => body);
    return keys.filter((key) => bodies.some((body) => holdsLine(body, key)));
  });
}

export const openIssueOf: ByKey = (ports, rows, keys) =>
  op<{ errors: TrackerError }>('main-care-open-issue')(async (ctx) => {
    const open = rows.filter((row) => row.open);
    const found = new Map<string, number>();
    for (const key of keys) {
      const row = namedIn(open, key);
      if (row !== undefined) found.set(key.key, row.number);
    }
    for (const row of open) {
      const left = keys.filter(({ key }) => !found.has(key));
      if (!isCause(row) && !left.some((key) => namesTerm(row.title, key))) continue;
      for (const { key } of await ctx.use(saidOn(ports, row.number, left))) {
        found.set(key, row.number);
      }
    }
    return new Map(open.flatMap((row) => [...found].filter(([, number]) => number === row.number)));
  });

export function mergedAtOf(ports: IssuePorts, issue: number): Op<number, TrackerError> {
  return op<{ errors: TrackerError }>('main-care-repair')(async (ctx) => {
    const ended = await ctx.use(ports.tracker.endedPullOf(`issue-${String(issue)}`));
    if (ended?.state !== 'merged' || ended.baseBranch !== 'main' || ended.crossRepository)
      return Number.POSITIVE_INFINITY;
    const merged = Date.parse(ended.mergedAt ?? '');
    return Number.isNaN(merged) ? Number.POSITIVE_INFINITY : merged;
  });
}

export const repairOf: ByKey = (ports, rows, keys) =>
  op<{ errors: TrackerError }>('main-care-repairs')(async (ctx) => {
    const repaired = new Map<string, number>();
    for (const row of rows.filter(({ open }) => !open)) {
      const named = keys.filter((key) => namedIn([row], key) !== undefined);
      const left = isCause(row) ? keys.filter((key) => !named.includes(key)) : [];
      const held = [...named, ...(await ctx.use(saidOn(ports, row.number, left)))];
      if (held.length === 0) continue;
      const at = await ctx.use(mergedAtOf(ports, row.number));
      for (const { key } of held) repaired.set(key, Math.max(at, repaired.get(key) ?? 0));
    }
    return repaired;
  });

function evidenceOf({ setup }: IssuePorts, cause: SharedCause): readonly string[] {
  const runs = cause.runs.map(
    (id) => `https://github.com/${setup.repository}/actions/runs/${String(id)}`,
  );
  const pulls = cause.pulls.map((pull) => `#${String(pull)}`);
  return [`Runs: ${runs.join(' ')}`, `Pull requests: ${pulls.join(' ')}`];
}

function criteriaOf({ main }: SharedCause): readonly string[] {
  const task = `\`${main.task}\``;
  return [
    '## Acceptance criteria',
    '',
    `1. **Given** a merge group with the repair, **when** ${task} runs, **then** it passes.`,
    `2. **Given** the repair, **when** ${task} runs, **then** the test stays on and still proves its property.`,
    '3. **Given** the repair is on `main`, **when** the pull requests above go into the queue again, **then** none of them fails on this cause.',
  ];
}

function relatedOf(ports: IssuePorts, key: NotedKey): Op<readonly number[], JobFault> {
  return op<{ errors: JobFault }>('main-care-related')(async (ctx) => {
    const { issues } = (await ctx.use(ports.board(ports.clock.now()))).board;
    const found = [
      ...issues.filter(({ title }) => namesTerm(title, key)),
      ...issues.filter(({ title, body }) => holdsWord(`${title}\n${body}`, key.spec)),
      ...issues.filter(({ body }) => holdsWord(body, key.id)),
    ];
    return [...new Set(found.map(({ number }) => number))].slice(0, RELATED_MAX);
  });
}

function loweredOf(
  ports: IssuePorts,
  related: readonly number[],
  key: NotedKey,
): Op<number | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('main-care-lowered')(async (ctx) => {
    for (const number of related) {
      if ((await ctx.use(saidOn(ports, number, [key]))).length > 0) return number;
    }
    return undefined;
  });
}

function newIssue(
  ports: IssuePorts,
  cause: SharedCause,
  related: readonly number[],
): Op<number, TrackerError> {
  return op<{ errors: TrackerError }>('main-care-file')(async (ctx) => {
    const { task, id } = cause.main;
    const others = related.map((number) => `#${String(number)}`).join(' ');
    const body = [
      `The merge queue failed for ${String(cause.pulls.length)} pull requests on one cause outside each of them.`,
      '',
      ...cause.keys.map(lineOf),
      '',
      ...evidenceOf(ports, cause),
      '',
      ...(others === '' ? [] : [`Related: ${others}`, '']),
      ...criteriaOf(cause),
    ].join('\n');
    const title = `fix(${task.split(':')[0] ?? task}): ${id ?? task} ${TITLE_END}`;
    const filed = await ctx.use(ports.tracker.fileIssue({ title, body, labels: LABELS }));
    return filed.number;
  });
}

function mainLineKey(
  { main }: SharedCause,
  own: readonly NotedKey[],
  row: LabelledIssue | undefined,
): NotedKey {
  const lines = row?.body.split('\n') ?? [];
  for (const line of lines) {
    const key = own.find((each) => holdsLine(line, each));
    if (key !== undefined) return key;
  }
  return own.includes(main) ? main : (own[0] ?? main);
}

export function fileCause(ports: IssuePorts, cause: SharedCause): Op<Filed, JobFault> {
  return op<{ errors: JobFault }>('main-care-cause')(async (ctx): Promise<Filed> => {
    if (!ports.setup.may(RIGHT)) return { kind: 'off' };
    const rows = await ctx.use(causeRows(ports));
    const open = await ctx.use(openIssueOf(ports, rows, cause.keys));
    const listed = cause.issue ?? [...open.values()][0];
    const related = listed === undefined ? await ctx.use(relatedOf(ports, cause.main)) : [];
    const known = listed ?? (await ctx.use(loweredOf(ports, related, cause.main)));
    const number = known ?? (await ctx.use(newIssue(ports, cause, related)));
    const own = cause.keys.filter(({ key }) => known === undefined || open.get(key) === number);
    const main = mainLineKey(
      cause,
      own,
      rows.find((row) => row.number === number),
    );
    const others = cause.keys.filter((key) => key !== main);
    const said = await ctx.use(
      sayOnce(ports, {
        item: number,
        firstLine: lineOf(main),
        lines: [
          ...others.map((key) => (own.includes(key) ? lineOf(key) : `Also failed: \`${key.key}\``)),
          '',
          ...evidenceOf(ports, cause),
        ],
      }),
    );
    return { kind: known === undefined ? 'filed' : said, number };
  });
}
