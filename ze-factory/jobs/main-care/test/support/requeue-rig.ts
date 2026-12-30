import { GitError, TrackerError } from '@better-effect/zf-model';
import type { IssueSnapshot } from '@better-effect/zf-model';
import { mainCareJob } from '../../src/job.ts';
import { CAUSE, callsOf, postedIn, value, waitingKit } from './main-care-rig.ts';
import type { MainCareKit, RigOver, World } from './main-care-rig.ts';

export const GATE_LOG = [
  '##[group]❌ > nx run tools:jscpd',
  ' - src/own.ts [5:1 - 13:4]',
  '##[endgroup]',
].join('\n');
export const quiet = (runs: number): string =>
  `read ${String(runs)} failed queue runs; ${String(runs)} outside their pull request; no shared cause`;
export const QUIET = quiet(1);
export const QUIET_TWO = quiet(2);
export const NO_RUN = 'no failed queue run';
export const NOT_READ = /; no shared cause; 1 not read$/u;
export const ONE = { pr: 70, issue: 7 };
export const TWO = { pr: 90, issue: 9 };
export const MARKER = 'QUEUE RETRY the repair of #5 is on main';
export const ONCE = `${QUIET}; queued 1 again after #5`;

export const pass = async (rig: MainCareKit, mayGoOn = rig.pass.mayGoOn): Promise<string> => {
  const plan = await value(mainCareJob.prepare(rig.ports, { ...rig.pass, mayGoOn }));
  return plan.kind === 'done' ? plan.summary : plan.kind;
};

export const outage = (): TrackerError =>
  new TrackerError({ message: 'lost', class: 'outage', status: 502, write: false });
export const noGit = (): GitError => new GitError({ message: 'lost', args: [], stderr: '' });

export const queuedIn = (rig: MainCareKit): readonly unknown[] => callsOf(rig.tracker, 'queuePull');

export const writesIn = (rig: MainCareKit): number =>
  queuedIn(rig).length + callsOf(rig.tracker, 'enqueuePull').length + postedIn(rig.tracker).length;

export const run = async (world: World, over: RigOver = {}): Promise<[MainCareKit, string]> => {
  const rig = waitingKit(world, over);
  return [rig, await pass(rig)];
};

export const ran = async (world: World, over: RigOver = {}): Promise<[string, number]> => {
  const [rig, said] = await run(world, over);
  return [said, writesIn(rig)];
};

export const causeAs = (world: World, cause: IssueSnapshot, merged = true): World => ({
  ...world,
  seed: {
    ...world.seed,
    issues: [cause, ...world.seed.issues.filter(({ number }) => number !== CAUSE)],
    pulls: merged ? world.seed.pulls : world.seed.pulls.filter(({ number }) => number !== 50),
  },
});
