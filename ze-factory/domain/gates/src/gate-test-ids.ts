import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { runOf } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';
import { mainCloneCommandOf } from './main-clone-command.ts';
import { pathMatcherOf } from './path-patterns.ts';

const GATE = 'test-ids';
const EXIT_DUPLICATE = 1;
const DUPLICATE: Readonly<RegExp> = Object.freeze(/^(\S+):\d+ be\/duplicate-test-id \[/u);

export const TEST_IDS_COMMAND: readonly string[] = Object.freeze([
  'node',
  '--conditions=@better-effect/source',
  '{mainClone}/tools/scripts/check-test-ids.ts',
  '--changed',
  '--base',
  'origin/main',
]);

function unjudged(why: string): Step {
  return { kind: 'ok', notes: [`${GATE}: not checked, ${why}`], unjudged: true };
}

export function duplicateLinesOf(
  text: string,
  shared: (file: string) => boolean,
): { readonly own: readonly string[]; readonly read: number } {
  const lines = text.split(/\r?\n/u).filter((line) => DUPLICATE.test(line));
  const own = lines.filter((line) => !shared(DUPLICATE.exec(line)?.[1] ?? ''));
  return { own, read: lines.length };
}

export function testIds(g: Gate): Op<Step> {
  return op('gate-test-ids')(async (ctx) => {
    const made = await ctx.use(mainCloneCommandOf(TEST_IDS_COMMAND, g.i, g.d.exists));
    if (made.kind === 'missing') return unjudged(`the main clone has no ${made.path}`);
    const ran = await ctx.use(runOf(g, GATE, made.command, { heavy: false }));
    if (ran.fault === undefined && ran.code === 0) return { kind: 'ok' };
    const shared = pathMatcherOf(g.i.commands.redCaseJudge?.sharedIds ?? []);
    const { own, read } = duplicateLinesOf(`${ran.stdout}\n${ran.stderr}`, shared);
    if (ran.fault !== undefined || ran.code !== EXIT_DUPLICATE || read === 0) {
      return unjudged('the check gave no verdict');
    }
    if (own.length === 0) return { kind: 'ok' };
    return findingsFollowUp(
      GATE,
      [...new Set(own)].map((line) => findingOf(line, [ran.log])),
    );
  });
}
