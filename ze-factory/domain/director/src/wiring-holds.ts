import { op } from '@better-effect/kernel';
import { attempt, withBudget } from '@better-effect/zf-model';
import { escalationText } from './hold-report.ts';
import { runProbe } from './hold-probes.ts';
import type { ProbePorts } from './hold-probes.ts';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';
import { startRefusalOf } from './wiring-gate-start.ts';
import { tuningOf } from './wiring-tuning.ts';

export function probePortsOf(c: WiringContext, now: number): ProbePorts {
  const state = c.cell.get();
  return {
    now,
    tracker: c.tracker,
    git: c.git,
    files: c.deps.files,
    startRefusal: startRefusalOf(c),
    mainClone: c.plan.mainClone,
    baseRef: c.plan.flags.baseRef,
    login: state.login,
    sweepIssue: state.sweepLog.issue,
    minFreeGb: c.plan.config.disk.minFreeGb,
  };
}

export function probeHoldOf(c: WiringContext): Steps['probeHold'] {
  return (input) => runProbe(input.record, probePortsOf(c, input.now));
}

export function postHoldEscalationOf(c: WiringContext): Steps['postHoldEscalation'] {
  return (input) =>
    op('wiring-hold-escalation')(async (ctx) => {
      const { issue } = c.cell.get().sweepLog;
      if (issue === 0) return false;
      const text = escalationText(input.record, input.now);
      const posted = await ctx.use(
        attempt(
          withBudget(() => c.tracker.postComment(issue, text), {
            budgets: c.knowledge.limits.retry,
            wait: tuningOf(c).waitOf,
          }),
        ),
      );
      return posted.kind !== 'failed';
    });
}
