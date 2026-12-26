import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import { runnerFileOf } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

export const PLAN_REFRESH_FILE = 'plan-refresh.json';
const LINE_LIMIT = 600;

const CASES = Object.freeze(['no drift', 'mechanical drift', 'real drift', 'not checked'] as const);

export type RefreshCase = (typeof CASES)[number];

export interface RefreshRecord {
  readonly case: RefreshCase;
  readonly line: string;
  readonly to?: string;
  readonly report?: string;
}

export function refreshRecordOf(text: string | undefined): RefreshRecord | undefined {
  const parsed = text === undefined ? undefined : parseJson(text);
  if (parsed?.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { case: name, line, to, report } = parsed.value;
  const known = CASES.find((each) => each === name);
  if (known === undefined || !isString(line) || line.includes('\n')) return undefined;
  return {
    case: known,
    line: line.slice(0, LINE_LIMIT),
    ...(isString(to) ? { to } : {}),
    ...(isString(report) ? { report } : {}),
  };
}

export function planRefreshLines(
  d: Pick<FinishDeps, 'files'>,
  run: Pick<RunRecord, 'state' | 'runDir'>,
): Op<readonly string[], StateError> {
  return op<{ errors: StateError }>('plan-refresh-lines')(async (ctx) => {
    if (run.state !== 'plan-review') return [];
    const record = refreshRecordOf(await ctx.use(runnerFileOf(d, run.runDir, PLAN_REFRESH_FILE)));
    return record === undefined ? [] : [`plan base: ${record.case}: ${record.line}`];
  });
}
