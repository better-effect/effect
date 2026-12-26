import type { JobsPlan, LeftOutJob } from '@better-effect/zf-director';
import { offeredModel } from '@better-effect/zf-eligibility';
import { JOB_NAMES } from '@better-effect/zf-model';
import type { Answer, JobLine, JobName } from '@better-effect/zf-model';
import type { UsableHarness } from './checks.ts';

export const JOB_KEY_OFF = 'the config key jobs.fromAnswer is off and --jobs does not name it';
export const JOB_NOT_OFFERED = 'its harness or model is not offered now';

export interface JobsToStart {
  readonly flagged: readonly JobName[];
  readonly fromAnswer: boolean;
  readonly answer: Pick<Answer, 'jobs'>;
  readonly usable: readonly UsableHarness[];
  readonly leftOut: readonly string[];
}

interface Kept {
  readonly job: JobName;
  readonly vendor: string | undefined;
}

function vendorIn(usable: readonly UsableHarness[], line: JobLine): string | undefined {
  const found = usable.find((item) => item.harness.id === line.harness);
  return found === undefined ? undefined : offeredModel(found.offer, line.model)?.vendor;
}

function clashOf(kept: readonly Kept[], flagged: readonly JobName[]): LeftOutJob | undefined {
  const vendorOf = (job: JobName): string | undefined =>
    kept.find((each) => each.job === job)?.vendor;
  const sweep = vendorOf('sweep');
  if (sweep === undefined || sweep !== vendorOf('watch')) return undefined;
  return flagged.includes('watch') && !flagged.includes('sweep')
    ? { job: 'sweep', reason: 'it runs on the vendor of the watch' }
    : { job: 'watch', reason: 'it runs on the vendor of the sweep' };
}

export function jobsToStart(input: JobsToStart): JobsPlan {
  const { flagged, answer, usable } = input;
  const kept: Kept[] = [];
  const leftOut: LeftOutJob[] = [];
  for (const job of JOB_NAMES) {
    const line = answer.jobs.find((each) => each.job === job);
    if (line === undefined) continue;
    const vendor = vendorIn(usable, line);
    if (!input.fromAnswer && !flagged.includes(job)) leftOut.push({ job, reason: JOB_KEY_OFF });
    else if (vendor !== undefined || input.leftOut.includes(line.harness))
      kept.push({ job, vendor });
    else leftOut.push({ job, reason: JOB_NOT_OFFERED });
  }
  const clash = clashOf(kept, flagged);
  if (clash !== undefined) leftOut.push(clash);
  return {
    jobs: kept.map((each) => each.job).filter((job) => job !== clash?.job),
    leftOut,
  };
}
