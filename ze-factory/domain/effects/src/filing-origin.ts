import type { WorkState } from '@better-effect/zf-model';
import { EVENT_LABEL } from '@better-effect/zf-process-rules';
import { labelsOfNewIssue } from './effect-event.ts';
import type { EffectOf } from './effect-types.ts';

export function findingId(body: string, issue: number): string | undefined {
  const matches = [...body.matchAll(/^Finding: (#\d+\/F[1-9]\d*)[ \t]*$/gmu)];
  const id = matches[0]?.[1];
  return matches.length === 1 &&
    matches[0]?.index === 0 &&
    id?.startsWith(`#${String(issue)}/F`) === true
    ? id
    : undefined;
}

function originatingStage(state: WorkState, body: string, issue: number): string {
  if (findingId(body, issue) !== undefined) {
    const origins = [...body.matchAll(/^Origin: (plan-review|red-review|code-review)[ \t]*$/gmu)];
    const stage = origins[0]?.[1];
    if (origins.length === 1 && origins[0]?.index === body.indexOf('\n') + 1 && stage !== undefined)
      return stage;
  }
  return state === 'merge' || state === 'decide' ? 'audit' : state;
}

export function filingLabels(
  effect: EffectOf<'file-issue'>,
  state: WorkState,
  body: string,
  issue: number,
): readonly string[] {
  const labels = labelsOfNewIssue(effect);
  if (labels.includes(EVENT_LABEL) || labels.includes('kind:decision')) return labels;
  return [...labels, `from:${originatingStage(state, body, issue)}`];
}

export function recoveredFinding(
  body: string,
  issue: number,
  created: readonly { readonly body: string; readonly number: number }[],
): number | undefined {
  const id = findingId(body, issue);
  if (id === undefined) return undefined;
  const matches = created.filter(
    (row) => row.number !== issue && findingId(row.body, issue) === id,
  );
  return matches.length === 1 ? matches[0]?.number : undefined;
}
