import type { JobPlugin } from '@better-effect/zf-job-contract';
import { SAMPLE_JOBS, kitBoard, seamRig } from '@better-effect/zf-jobs/testkit';
import type { BoardKit, JobNode, SeamOver, SeamRig } from '@better-effect/zf-jobs/testkit';
import type { IntakeLimits } from '@better-effect/zf-process-rules';
import { triageJob } from '../../src/index.ts';
import type { IntakePorts } from '../../src/job-intake.ts';

export const INTAKE_LIMITS: IntakeLimits = Object.freeze({ limit: 20, perPlanner: 2, perPass: 5 });

export const INTAKE_LIMITS_TEXT =
  '- `intake`: At most 20 pickable issues in plan. At least 2 for each active planner. The room of one pass is 5 new ones in one pass of the triage, or 2 for each active planner when that is more, and never more than the first limit leaves. A pass of the sweep takes at most 5.';

const JOBS: readonly JobPlugin[] = SAMPLE_JOBS.map((job) =>
  job.name === triageJob.name ? triageJob : job,
);

export function triageRig(node: JobNode, over: Omit<SeamOver, 'plugins'> = {}): SeamRig {
  return seamRig(node, { limitsText: INTAKE_LIMITS_TEXT, ...over, plugins: JOBS });
}

export function kitPorts(
  kit: BoardKit,
  limits: IntakeLimits | undefined = INTAKE_LIMITS,
): IntakePorts {
  return { board: kitBoard(kit), limits };
}
