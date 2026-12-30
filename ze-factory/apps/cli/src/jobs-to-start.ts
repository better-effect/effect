import type { JobsPlan, LeftOutJob } from '@better-effect/zf-director';
import { offeredModel } from '@better-effect/zf-eligibility';
import { isCodeOnly, jobOf, partnerIn, vendorPairsOf } from '@better-effect/zf-job-contract';
import type { JobPlugin, VendorPair } from '@better-effect/zf-job-contract';
import { CODE_HARNESS, isCodeHarness } from '@better-effect/zf-model';
import { JOBS } from '@better-effect/zf-registry';
import type { Answer, JobLine, JobName } from '@better-effect/zf-model';
import type { UsableHarness } from './checks.ts';

export const JOB_KEY_OFF = 'the config key jobs.fromAnswer is off and --jobs does not name it';
export const JOB_NEEDS_HARNESS = 'the job has a model: name a harness for it in answer.json';
export const JOB_NOT_OFFERED = 'its harness or model is not offered now';
const JOB_UNKNOWN = 'this build does not know the job';

export interface JobsToStart {
  readonly flagged: readonly JobName[];
  readonly fromAnswer: boolean;
  readonly answer: Pick<Answer, 'jobs'>;
  readonly usable: readonly UsableHarness[];
  readonly leftOut: readonly string[];
  readonly plugins?: readonly JobPlugin[];
}

interface Kept {
  readonly job: JobName;
  readonly vendor: string | undefined;
}

function vendorIn(usable: readonly UsableHarness[], line: JobLine): string | undefined {
  const found = usable.find((item) => item.harness.id === line.harness);
  return found === undefined ? undefined : offeredModel(found.offer, line.model)?.vendor;
}

export function whyNot(line: JobLine | undefined): string {
  const code = line !== undefined && isCodeHarness(line.harness);
  return code ? JOB_NEEDS_HARNESS : JOB_NOT_OFFERED;
}

export function vendorClash(
  kept: readonly Kept[],
  plugins: readonly JobPlugin[] = JOBS,
): VendorPair | undefined {
  const vendorOf = (name: JobName): string | undefined =>
    kept.find((each) => each.job === name)?.vendor;
  return vendorPairsOf(plugins).find(({ job, other }) => {
    const vendor = vendorOf(other);
    return vendor !== undefined && vendor === vendorOf(job);
  });
}

function clashOf(
  kept: readonly Kept[],
  { flagged, plugins }: Pick<JobsToStart, 'flagged' | 'plugins'>,
): LeftOutJob | undefined {
  const pair = vendorClash(kept, plugins);
  if (pair === undefined) return undefined;
  const onlyJob = flagged.includes(pair.job) && !flagged.includes(pair.other);
  const job = onlyJob ? pair.other : pair.job;
  return { job, reason: `it runs on the vendor of the ${partnerIn(pair, job)}` };
}

function unknownIn(
  lines: readonly JobLine[],
  plugins: readonly JobPlugin[],
): readonly LeftOutJob[] {
  return [...new Set(lines.map(({ job }) => job))]
    .filter((job) => jobOf(plugins, job) === undefined)
    .map((job) => ({ job, reason: JOB_UNKNOWN }));
}

export function jobsToStart(input: JobsToStart): JobsPlan {
  const { flagged, answer, usable, plugins = JOBS } = input;
  const kept: Kept[] = [];
  const leftOut: LeftOutJob[] = [];
  for (const { name: job } of plugins) {
    const line = answer.jobs.find((each) => each.job === job);
    if (line === undefined) continue;
    const vendor = isCodeOnly(plugins, job) ? CODE_HARNESS : vendorIn(usable, line);
    if (!input.fromAnswer && !flagged.includes(job)) leftOut.push({ job, reason: JOB_KEY_OFF });
    else if (vendor !== undefined || input.leftOut.includes(line.harness))
      kept.push({ job, vendor });
    else leftOut.push({ job, reason: whyNot(line) });
  }
  const clash = clashOf(kept, input);
  if (clash !== undefined) leftOut.push(clash);
  return {
    jobs: kept.map((each) => each.job).filter((job) => job !== clash?.job),
    leftOut: [...leftOut, ...unknownIn(answer.jobs, plugins)],
  };
}
