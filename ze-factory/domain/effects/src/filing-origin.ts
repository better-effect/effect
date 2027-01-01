import type { Op } from '@better-effect/kernel';
import { op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import type { ItemSnapshot, WorkState } from '@better-effect/zf-model';
import type { Finding } from '@better-effect/zf-process-rules';
import { EVENT_LABEL, findingsOf } from '@better-effect/zf-process-rules';
import { labelsOfNewIssue } from './effect-event.ts';
import type { EffectOf } from './effect-types.ts';

export function findingId(body: string, issue: number): string | undefined {
  const id = /^Finding: (#\d+\/F[1-9]\d*)[ \t]*(?:\r?\n|$)/u.exec(body)?.[1];
  return id?.startsWith(`#${String(issue)}/F`) === true ? id : undefined;
}

function origin(body: string): string | undefined {
  return /^Origin: (plan-review|red-review|code-review)[ \t]*$/u.exec(
    body.split(/\r?\n/u, 2)[1] ?? '',
  )?.[1];
}

export function findingProblem(
  body: string,
  snapshot: ItemSnapshot,
  state: WorkState,
  agent: string,
): string | undefined {
  if (!body.startsWith('Finding:')) return undefined;
  const id = findingId(body, snapshot.issue.number);
  const record = findingsOf(snapshot).records.find((row) => row.id === id);
  if (!record || record.stage !== origin(body))
    return 'Use the finding ID and discovery stage from the trusted source verdict';
  return proposalProblem(record, state, agent);
}

function proposalProblem(record: Finding, state: WorkState, agent: string): string | undefined {
  const last = record.events.at(-1);
  const proposal = last?.line ?? '';
  if (
    record.severity === 'critical' ||
    record.events.some((event) => event.line.startsWith(`VERIFY ${record.id} linked |`))
  )
    return 'Keep critical or already linked work on the source';
  if (
    !state.endsWith('-review') ||
    last?.actor === agent ||
    !proposal.startsWith(`PROPOSE ${record.id} independent |`)
  )
    return 'A separate reviewer must confirm the author proposal for independent work';
  return undefined;
}

function originatingStage(state: WorkState, body: string, issue: number): string {
  const stage = origin(body);
  if (stage !== undefined && findingId(body, issue) !== undefined) return stage;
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
): number | 'ambiguous' | undefined {
  const id = findingId(body, issue);
  if (id === undefined) return undefined;
  const matches = created.filter(
    (row) => row.number !== issue && findingId(row.body, issue) === id,
  );
  return matches.length > 1 ? 'ambiguous' : matches[0]?.number;
}

export function reconcileError(message: string): TrackerError {
  return new TrackerError({
    class: 'invalid-transition',
    message,
    status: undefined,
    write: false,
  });
}

export function checkOtherClaims(
  tracker: IssueTrackerPort,
  body: string,
  issue: number,
): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('existing-finding')(async (ctx) => {
    const id = findingId(body, issue);
    if (id === undefined) return;
    const query = `"Finding: ${id}" in:body`;
    const refs = [
      ...(await ctx.use(tracker.search(`${query} is:open`))),
      ...(await ctx.use(tracker.search(`${query} is:closed`))),
    ];
    const targets: number[] = [];
    for (const ref of refs) {
      if (ref.number === issue) continue;
      const target = await ctx.use(tracker.issue(ref.number));
      if (findingId(target.body, issue) === id) targets.push(target.number);
    }
    if (targets.length > 0)
      return ctx.fail(
        reconcileError(
          `Reconcile ${id} with #${targets.join(', #')} and restore source links before filing`,
        ),
      );
  });
}
