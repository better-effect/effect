import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { ResultEffect, StateError } from '@better-effect/zf-model';
import { sharedOf } from '@better-effect/zf-ports';
import type { Gathered } from './effect-gather.ts';
import type { EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';

export const FOLLOW_UPS_ASKED_FILE = 'follow-ups-asked.json';
const DECISION = 'kind:decision';

interface OpenIssue {
  readonly number: number;
  readonly title: string;
}

function isFollowUp(effect: ResultEffect | undefined, issue: number): boolean {
  return (
    effect?.kind === 'file-issue' && effect.parent === issue && !effect.labels.includes(DECISION)
  );
}

export function markedFollowUps(g: Pick<Gathered, 'markers'>): readonly number[] {
  const found = g.markers
    .filter((marker) => marker.key === 'verdict-approved')
    .flatMap((marker) =>
      [...marker.body.matchAll(/\[follow-up #(\d{1,7})\]/gu)].map((mark) => Number(mark[1])),
    );
  return [...new Set(found)];
}

function openOnes(d: EffectDeps, numbers: readonly number[]): Op<readonly OpenIssue[]> {
  return op('effect-open-follow-ups')(async (ctx) => {
    const open: OpenIssue[] = [];
    for (const number of numbers) {
      const read = await ctx.use(attempt(sharedOf(d.tracker).issue(number)));
      if (read.kind === 'ok' && read.value.state === 'open') {
        open.push({ number, title: read.value.title });
      }
    }
    return open;
  });
}

export function askText(open: readonly OpenIssue[]): string {
  const list = open.map((each) => `#${String(each.number)} "${each.title}"`).join(', ');
  return `an earlier review of this item filed a follow-up issue that is still open: ${list}. Name the finding that is new, or remove the effect. When the finding is new, name it in the body of the issue and send the effect again: the runner asks this once`;
}

export function followUpAsk(
  d: EffectDeps,
  i: EffectInput,
  pending: readonly (ResultEffect | undefined)[],
  g: Gathered,
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-follow-up-ask')(async (ctx) => {
    if (d.verdictForm !== true) return undefined;
    const index = pending.findIndex((effect) => isFollowUp(effect, i.order.issue.number));
    const numbers = markedFollowUps(g);
    if (index < 0 || numbers.length === 0) return undefined;
    if (await ctx.use(d.files.exists(i.run.runDir, FOLLOW_UPS_ASKED_FILE))) return undefined;
    const open = await ctx.use(openOnes(d, numbers));
    if (open.length === 0) return undefined;
    const text = `${JSON.stringify(open)}\n`;
    await ctx.use(d.files.write(i.run.runDir, FOLLOW_UPS_ASKED_FILE, text));
    return { kind: 'refused', index, why: askText(open) };
  });
}
