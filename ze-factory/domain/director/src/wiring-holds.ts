import { runProbe } from './hold-probes.ts';
import type { ProbePorts } from './hold-probes.ts';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';
import { startRefusalOf } from './wiring-gate-start.ts';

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
