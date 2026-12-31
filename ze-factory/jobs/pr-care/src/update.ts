import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { UNSTAGED_EXCLUDED_LABELS } from '@better-effect/zf-claims';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { DAY_MS, tried } from '@better-effect/zf-model';
import { freshPullStands, mayWriteOn, showsClosing } from './link.ts';
import { pullFactsOf } from './pull-facts.ts';
import type { PullFacts } from './pull-facts.ts';

export const BEHIND_COMMITS = 50;
export const UPDATE_EVERY_MS: number = DAY_MS;
export const UPDATES_PER_PASS = 2;

type Tried = 'updated' | 'lost' | 'unknown' | 'held';

export interface Updates {
  readonly updated: number;
  readonly notRead: readonly number[];
}

export function updateDue(facts: PullFacts): boolean {
  const { merge, comments, issue } = facts.input;
  if (issue === undefined || !showsClosing(facts.input.pull.body, issue.number)) return false;
  return (
    !issue.labels.some((label) => UNSTAGED_EXCLUDED_LABELS.includes(label)) &&
    mayWriteOn(facts) &&
    facts.stage === 'green' &&
    !facts.held &&
    !facts.waits &&
    merge?.kind === 'clean' &&
    comments !== undefined
  );
}

function isFarBehind(ports: JobPassPorts, { headSha, input }: PullFacts): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('pr-care-behind')(async (ctx): Promise<boolean> => {
    const { mainClone } = ports.setup;
    const count = await ctx.use(ports.git.countCommits(mainClone, `${headSha}..${input.baseRef}`));
    if (count <= BEHIND_COMMITS) return false;
    const recent = await ctx.use(
      ports.git.listCommits(mainClone, {
        include: headSha,
        exclude: [input.baseRef],
        noMerges: false,
        since: new Date(ports.clock.now() - UPDATE_EVERY_MS).toISOString(),
      }),
    );
    for (const sha of recent) {
      const parents = await ctx.use(ports.git.parentsOf(mainClone, sha));
      if (parents.length > 1) return false;
    }
    return true;
  });
}

function stillDue(ports: JobPassPorts, facts: PullFacts): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('pr-care-still-due')(async (ctx): Promise<boolean> => {
    const { input, headSha } = facts;
    if (input.issue === undefined) return false;
    const issue = await ctx.use(ports.tracker.issue(input.issue.number));
    const blockers = await ctx.use(ports.tracker.dependencies(input.issue.number));
    if (blockers.some((blocker) => blocker.open)) return false;
    const comments = await ctx.use(ports.tracker.comments(input.issue.number));
    const claimRefs = new Set(await ctx.use(ports.tracker.claimRefs()));
    if (issue.state !== 'open' || !(await ctx.use(freshPullStands(ports, facts)))) return false;
    const fresh = pullFactsOf({
      ...input,
      issue: { ...input.issue, labels: issue.labels, body: issue.body },
      comments,
      claimRefs,
      now: ports.clock.now(),
    });
    if (!updateDue(fresh)) return false;
    return (await ctx.use(ports.git.remoteHead(input.pull.branch))) === headSha;
  });
}

function updateOne(ports: JobPassPorts, facts: PullFacts): Op<Tried, JobFault> {
  return op<{ errors: JobFault }>('pr-care-update-one')(async (ctx): Promise<Tried> => {
    if (!(await ctx.use(isFarBehind(ports, facts)))) return 'held';
    if (!(await ctx.use(stillDue(ports, facts)))) return 'held';
    const done = await ctx.use(tried(ports.tracker.updateBranch(facts.number)));
    if (done.ok) return 'updated';
    const after = await ctx.use(tried(ports.git.remoteHead(facts.input.pull.branch)));
    if (!after.ok) return 'unknown';
    return after.value === facts.headSha ? 'lost' : 'updated';
  });
}

export function updateBranches(
  ports: JobPassPorts,
  pass: JobPass,
  pulls: readonly PullFacts[],
): Op<Updates, JobFault> {
  return op<{ errors: JobFault }>('pr-care-update')(async (ctx): Promise<Updates> => {
    const notRead: number[] = [];
    let calls = 0;
    let updated = 0;
    for (const facts of pulls.filter(updateDue)) {
      if (calls >= UPDATES_PER_PASS || !pass.mayGoOn()) break;
      const done = await ctx.use(tried(updateOne(ports, facts)));
      if (!done.ok || done.value === 'unknown') notRead.push(facts.number);
      if (!done.ok || done.value === 'held') continue;
      calls += 1;
      updated += done.value === 'updated' ? 1 : 0;
    }
    return { updated, notRead };
  });
}
