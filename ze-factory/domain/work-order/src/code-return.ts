import { sameSha } from '@better-effect/zf-model';
import {
  L,
  newestMarkerOf,
  tableOf,
  verdictFieldsOf,
  verdictStageOf,
} from '@better-effect/zf-process-rules';
import type { TransitionTable } from '@better-effect/zf-process-rules';
import type { NoModelRoute, RouteInput } from './route.ts';

export const CODE_RETURN_ROW = 'code-changes-swap-repair';
const STATE = 'code-review';
const TO = 'green';

export function codeReturnOf(
  input: Pick<RouteInput, 'snapshot' | 'markers'>,
  table: TransitionTable = tableOf(),
): NoModelRoute | undefined {
  const { snapshot, markers } = input;
  const newest = newestMarkerOf(markers, STATE);
  const head = snapshot.pull?.headSha;
  if (!table.rules.has(CODE_RETURN_ROW) || newest === undefined || head === undefined) {
    return undefined;
  }
  const verdict = verdictFieldsOf(newest);
  const stage = verdictStageOf(newest, markers.slice(0, markers.indexOf(newest)));
  if (verdict?.approved !== false || stage !== STATE || !sameSha(verdict.sha, head)) {
    return undefined;
  }
  const line = `${L.review.file}: the newest verdict asks for changes on the head ${head} (${newest.url})`;
  return {
    routeLine: line,
    step: L.review.file,
    summary: `no model turn: ${line}`,
    outcome: 'handed-off',
    releaseReason: 'handoff',
    effects: [{ kind: 'swap-state-label', from: STATE, to: TO, row: CODE_RETURN_ROW }],
  };
}
