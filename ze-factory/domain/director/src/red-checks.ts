import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { ResultEffect, StateError, WorkOrder } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import type { Prepared } from '@better-effect/zf-work-order';
import { runIDOfLink, sectionsOf } from './red-check-log.ts';
import type { CheckRow } from './red-check-log.ts';
import type { MainRed } from './red-check-main.ts';
import { redChecksBody, rerunBody, rerunPhrase } from './red-check-text.ts';
import type { RunLog } from './red-check-text.ts';

export const RED_CHECKS_STEP = 'return-a-pr-with-a-failed-check';
const UNREAD = 'request failed: ';
const RETURN_BODY = 'bodies/ci-red.md';
const RERUN_BODY = 'bodies/ci-rerun.md';

type Ordered = Extract<Prepared, { readonly kind: 'ordered' }>;
type Made = Extract<Prepared, { readonly kind: 'no-model' }>;

export interface RedChecksPorts {
  readonly files: Pick<RunFiles, 'readText' | 'writeText'>;
  readonly log: Log;
  readonly mainRed?: MainRed;
}

interface Read {
  readonly checks: readonly CheckRow[];
  readonly logs: readonly RunLog[];
  readonly changed: readonly string[];
  readonly reran: number | undefined;
}

function rowsIn(text: string | undefined, key: string): readonly unknown[] {
  const parsed = text === undefined ? undefined : parseJson(text);
  const root: unknown = parsed?.kind === 'ok' ? parsed.value : undefined;
  if (isArray(root)) return root;
  const rows = isRecord(root) ? root[key] : undefined;
  return isArray(rows) ? rows : [];
}

function failedRow(row: unknown, names: readonly string[]): readonly CheckRow[] {
  if (!isRecord(row)) return [];
  const { name, state, link } = row;
  return isString(name) && state === 'failure' && names.includes(name)
    ? [{ name, state, link: isString(link) ? link : '' }]
    : [];
}

function trustedBodies(text: string | undefined): readonly string[] {
  return rowsIn(text, 'comments').flatMap((row) =>
    isRecord(row) && row['trusted'] === true && isString(row['body']) ? [row['body']] : [],
  );
}

function runsOf(checks: readonly CheckRow[]): readonly number[] {
  return [...new Set(checks.flatMap((check) => runIDOfLink(check.link) ?? []))];
}

function readOf(files: RedChecksPorts['files'], order: WorkOrder): Op<Read, StateError> {
  return op<{ errors: StateError }>('red-checks-read')(async (ctx) => {
    const input = async (name: string): Promise<string | undefined> =>
      ctx.use(files.readText(`${order.runDir}/inputs/${name}`));
    const checks = rowsIn(await input('pr-checks.json'), 'checks').flatMap((row) =>
      failedRow(row, order.facts.failedChecks),
    );
    const bodies = trustedBodies(await input('issue-comments.json'));
    const runs = runsOf(checks);
    const logs: RunLog[] = [];
    for (const each of runs) {
      const text = await input(`failed-logs/${String(each)}.log`);
      const read = text !== undefined && !text.startsWith(UNREAD);
      logs.push({ run: each, sections: read ? sectionsOf(text) : undefined });
    }
    return {
      checks,
      logs,
      changed: ((await input('files-changed.txt')) ?? '').split('\n').filter((line) => line !== ''),
      reran: runs.find((each) => bodies.some((body) => body.startsWith(`${rerunPhrase(each)}:`))),
    };
  });
}

function outsideOnly(log: RunLog): boolean {
  const { sections } = log;
  return sections !== undefined && sections.length > 0 && sections.every((each) => each.outside);
}

function rerunOf(read: Read): number | undefined {
  const [only, ...others] = read.logs;
  if (read.reran !== undefined || only === undefined || others.length > 0) return undefined;
  const known = read.checks.every((check) => runIDOfLink(check.link) !== undefined);
  return known && outsideOnly(only) ? only.run : undefined;
}

function madeOf(
  ordered: Ordered,
  releaseReason: 'handoff' | 'waiting',
  why: string,
  effects: readonly ResultEffect[],
): Made {
  const routeLine = `${ordered.order.entry.line}: ${why}`;
  return {
    kind: 'no-model',
    result: {
      outcome: 'handed-off',
      releaseReason,
      effects,
      routeLine,
      step: ordered.step,
      summary: `no model turn: ${why}`,
    },
    stageSince: ordered.stageSince,
  };
}

const RETURN_EFFECTS: readonly ResultEffect[] = Object.freeze([
  Object.freeze({
    kind: 'comment',
    on: 'issue',
    marker: 'failed-check',
    bodyFile: RETURN_BODY,
  } as const),
  Object.freeze({
    kind: 'swap-state-label',
    from: 'code-review',
    to: 'green',
    row: 'code-failed-check',
  } as const),
]);

function decided(ports: RedChecksPorts, ordered: Ordered, read: Read): Op<Made, StateError> {
  return op<{ errors: StateError }>('red-checks-decided')(async (ctx) => {
    const { runDir, facts, pull } = ordered.order;
    const head = pull?.headSha ?? '';
    const again = rerunOf(read);
    if (again === undefined) {
      const names = read.checks.map((check) => check.name);
      const onMain = ports.mainRed === undefined ? [] : await ctx.use(ports.mainRed(names));
      if (onMain.length === names.length) {
        const why = `the same checks fail on main: ${names.join(', ')}`;
        return madeOf(ordered, 'waiting', why, []);
      }
      const body = redChecksBody({ ...read, head, rerun: read.reran });
      await ctx.use(ports.files.writeText(`${runDir}/${RETURN_BODY}`, body));
      return madeOf(ordered, 'handoff', 'the runner returned the red checks', RETURN_EFFECTS);
    }
    if (facts.runningChecks > 0) {
      return madeOf(ordered, 'waiting', 'a rerun waits for the checks that still run', []);
    }
    await ctx.use(ports.files.writeText(`${runDir}/${RERUN_BODY}`, rerunBody(again, head)));
    return madeOf(ordered, 'waiting', `the runner started run ${String(again)} again`, [
      { kind: 'rerun-failed-jobs', run: again },
      { kind: 'comment', on: 'issue', marker: 'none', bodyFile: RERUN_BODY },
    ]);
  });
}

export function withRedChecks(ports: RedChecksPorts, prepared: Prepared): Op<Prepared, StateError> {
  return op<{ errors: StateError }>('red-checks')(async (ctx): Promise<Prepared> => {
    if (prepared.kind !== 'ordered' || prepared.step !== RED_CHECKS_STEP) return prepared;
    const { order } = prepared;
    if (order.state !== 'code-review' || order.pull === null) return prepared;
    const read = await ctx.use(readOf(ports.files, order));
    if (read.checks.length === 0) return prepared;
    const made = await ctx.use(decided(ports, prepared, read));
    ports.log.event({
      runId: order.runId,
      event: 'red-checks-returned',
      detail: {
        issue: order.issue.number,
        checks: read.checks.map((check) => check.name),
        reason: made.result.releaseReason,
      },
    });
    return made;
  });
}
