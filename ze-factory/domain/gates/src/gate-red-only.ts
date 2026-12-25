import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RED_FLAG_HINT } from './gate-affected.ts';
import { toolFault } from './gate-fault.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { changedSpecRuns, redProof, timedOf } from './gate-red-proof.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';

function passingSpecs(g: Gate): Op<Step> {
  return op('gate-red-only-pass')(async (ctx) => {
    const collected = await ctx.use(changedSpecRuns(g, 'red-proof'));
    if (collected.kind === 'step') return collected.step;
    if (collected.kind === 'no-spec' || collected.failures.length === 0) return { kind: 'ok' };
    const worker = collected.failures.find(([one]) => timedOf(one, 'red-proof') === 'worker');
    if (worker !== undefined) {
      return toolFault('red-proof', `the rstest worker of ${worker[1]} did not start`);
    }
    const failing = [...new Set(collected.failures.map(([, repoPath]) => repoPath))];
    const what = `The specs that the RED commits change fail: ${failing.join(', ')}. ${RED_FLAG_HINT}`;
    return findingsFollowUp('red-proof', [findingOf(what)]);
  });
}

export function redOnly(g: Gate): Op<Step> {
  return g.i.expectedRedFailures ? redProof(g, 'red-proof') : passingSpecs(g);
}
