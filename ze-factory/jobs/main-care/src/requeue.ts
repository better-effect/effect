import { retriesOf, notesOf, missedOf, storedNotes } from './run-notes.ts';
import { RUNS_READ_MS } from './cause-count.ts';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import type { TrackerError, TrackerComment, PullSnapshot } from '@better-effect/zf-model';
import type { RunsInput } from './cause-count.ts';

export type SeenRuns = Pick<RunsInput, 'runs' | 'notes'>;

export type Repair =
  | { readonly kind: 'open' }
  | { readonly kind: 'unmerged' }
  | { readonly kind: 'merged'; readonly at: number };

import { op } from '@better-effect/kernel';
import { closesLineOf, pullsByIssue, PRIORITY_ORDER, priorityOf } from '@better-effect/tools-pick';
import { attempt } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import { mergedAtOf, causeRows, openIssueOf } from './cause-issue.ts';
import { judgedKeysOf } from './cause-count.ts';
import { linkOf, ejectingRunOf, ejection } from './link.ts';
import type { Link } from './link.ts';
import { optionsOf } from './options.ts';
import { known } from './fact.ts';
import { pullFactsOf, pathsOf, requeueProblem, PERSON, NOT_KNOWN } from './requeue-problem.ts';
import { SHA } from './outside-cause.ts';

interface Waiting {
  readonly pr: number;
  readonly issue: number;
}
interface Linked extends Waiting {
  readonly link: Link;
}
interface Session {
  readonly seen: SeenRuns;
  readonly repairs: Map<number, Repair>;
  fetched?: boolean;
}
export function repairedAt(ports: JobPassPorts, cause: number): Op<Repair, TrackerError> {
  return op<{ errors: TrackerError }>('main-care-repaired')(async (ctx): Promise<Repair> => {
    const issue = await ctx.use(ports.tracker.issue(cause));
    if (issue.state !== 'closed') return { kind: 'open' };
    const at = await ctx.use(mergedAtOf(ports, cause));
    return Number.isFinite(at) ? { kind: 'merged', at } : { kind: 'unmerged' };
  });
}
function earliest(ports: JobPassPorts, session: Session, link: Link): Op<Repair, TrackerError> {
  return op<{ errors: TrackerError }>('main-care-earliest')(async (ctx): Promise<Repair> => {
    let at = Number.POSITIVE_INFINITY;
    for (const n of link.causes) {
      const repair = session.repairs.get(n) ?? (await ctx.use(repairedAt(ports, n)));
      session.repairs.set(n, repair);
      if (repair.kind !== 'merged') return repair;
      at = Math.min(at, repair.at);
    }
    return { kind: 'merged', at };
  });
}
type Result =
  | 'silent'
  | 'not ready'
  | 'not read'
  | 'for a person'
  | 'refused by the queue'
  | 'with a cause closed with no merged pull request'
  | 'not queued: no jobOptions.main-care.personMerges'
  | 'queued'
  | 'ready';
function retryMarker(link: Link): string {
  const list = link.causes.map((n) => `#${String(n)}`).join(', ');
  return `QUEUE RETRY the repair of ${list} is on main`;
}
function receipt(pr: number, link: Link): string {
  return `${String(pr)}|${link.at}`;
}
function remember(ports: JobPassPorts, pr: number, link: Link): Op<void, JobFault> {
  return op<{ errors: JobFault }>('main-care-remember')(async (ctx) => {
    const value = await ctx.use(ports.store.read());
    const cutoff = ports.clock.now() - RUNS_READ_MS;
    const recent = retriesOf(value).filter(
      (key) => Date.parse(key.slice(key.indexOf('|') + 1)) >= cutoff,
    );
    await ctx.use(
      ports.store.write(
        storedNotes(notesOf(value), missedOf(value), [...recent, receipt(pr, link)]),
      ),
    );
  });
}
function writeRetry(
  ports: JobPassPorts,
  { pr, issue, link }: Linked,
  head: string,
): Op<Result, JobFault> {
  return op<{ errors: JobFault }>('main-care-write-retry')(async (ctx): Promise<Result> => {
    const tracker = ports.tracker;
    const first = await ctx.use(attempt(tracker.queuePull(pr, head)));
    const state = await ctx.use(tracker.queueState(pr));
    if (state.headSha !== head) return 'refused by the queue';
    if (state.entry === null) {
      if (first.kind !== 'ok' || ejection(state) !== link.at) return 'refused by the queue';
      const second = await ctx.use(attempt(tracker.enqueuePull(pr, head)));
      if (second.kind !== 'ok') {
        const after = await ctx.use(tracker.queueState(pr));
        if (after.headSha !== head || after.entry === null) return 'refused by the queue';
      }
    }
    await ctx.use(attempt(remember(ports, pr, link)));
    await ctx.use(attempt(tracker.postComment(issue, retryMarker(link))));
    return 'queued';
  });
}
function retry(
  ports: JobPassPorts,
  session: Session,
  item: Linked,
  pass: JobPass,
): Op<Result, JobFault> {
  return op<{ errors: JobFault }>('main-care-try-repair')(async (ctx): Promise<Result> => {
    const { pr, link } = item;
    const { tracker, setup } = ports;
    if (retriesOf(await ctx.use(ports.store.read())).includes(receipt(pr, link))) return 'silent';
    const repair = await ctx.use(earliest(ports, session, link));
    if (repair.kind === 'open') return 'silent';
    if (repair.kind === 'unmerged') return 'with a cause closed with no merged pull request';
    if (ejection(await ctx.use(tracker.queueState(pr))) !== link.at) return 'silent';
    const { personMerges } = optionsOf(setup.options);
    if (personMerges.length === 0) return 'not queued: no jobOptions.main-care.personMerges';
    return ctx.use(recheck(ports, session, item, { personMerges, pass, at: repair.at }));
  });
}
interface Check {
  readonly personMerges: readonly string[];
  readonly pass: JobPass;
  readonly at: number;
}
function targetProblem(pull: PullSnapshot, issue: number): Result | undefined {
  if ((pull.baseBranch ?? '') === '') return 'not read';
  return pull.baseBranch === 'main' && closesLineOf(pull.body) === issue ? undefined : 'not ready';
}
function hasReceipt(comments: readonly TrackerComment[], link: Link): boolean {
  const body = retryMarker(link);
  return comments.some(
    (c) => c.trusted && c.body === body && Date.parse(c.createdAt) >= Date.parse(link.at),
  );
}
function hasHead(
  git: JobPassPorts['git'],
  session: Session,
  headSha: string,
): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('main-care-head')(async (ctx) => {
    session.fetched ??= (await ctx.use(attempt(git.fetch()))).kind === 'ok';
    if (!session.fetched || (await ctx.use(git.revParse(headSha))) === undefined) return false;

    return true;
  });
}
function recheck(
  ports: JobPassPorts,
  session: Session,
  item: Linked,
  check: Check,
): Op<Result, JobFault> {
  return op<{ errors: JobFault }>('main-care-fresh')(async (ctx): Promise<Result> => {
    const { tracker, git, setup } = ports;
    const { pr, link, issue } = item;
    const { personMerges, pass } = check;
    const { headSha } = await ctx.use(tracker.pull(pr));
    if (!SHA.test(headSha)) return 'not read';
    if (!(await ctx.use(hasHead(git, session, headSha)))) return 'not read';
    const paths = pathsOf(
      await ctx.use(git.diff(setup.mainClone, `origin/main...${headSha}`, false)),
    );
    const queue = await ctx.use(tracker.queueState(pr));
    const run = ejectingRunOf(queue, pr, session.seen.runs);
    if (!run || ejection(queue) !== link.at) return 'not read';
    const keys = judgedKeysOf(session.seen, run);
    if (!keys) return 'not read';
    const rows = await ctx.use(causeRows(ports));
    const open = await ctx.use(openIssueOf(ports, rows, keys));
    const pull = await ctx.use(tracker.pull(pr));
    if (headSha !== pull.headSha) return 'not read';
    const target = targetProblem(pull, issue);
    if (target !== undefined) return target;
    const facts = {
      ...pullFactsOf(known(pull)),
      paths,
      queue: known(queue),
      repairedAt: known(check.at),
      openCauses: known([...open.values()]),
      threads: known(await ctx.use(tracker.unresolvedThreads(pr))),
      decision: known(await ctx.use(tracker.reviewDecision(pr))),
      blockers: known(await ctx.use(tracker.dependencies(issue))),
      issue: known(await ctx.use(tracker.issue(issue))),
      claimRefs: known(await ctx.use(tracker.claimRefs())),
      pullComments: known(await ctx.use(tracker.comments(pr))),
      issueComments: known(await ctx.use(tracker.comments(issue))),
    };
    if (hasReceipt(facts.issueComments.value, link)) return 'silent';
    const problem = requeueProblem(facts, {
      now: ports.clock.now(),
      repository: setup.repository,
      causes: link.causes,
      personMerges,
    });
    return ctx.use(tryWrite(ports, item, { problem, headSha, pass }));
  });
}
interface Reviewed {
  readonly problem: string | undefined;
  readonly headSha: string;
  readonly pass: JobPass;
}
function tryWrite(
  ports: JobPassPorts,
  item: Linked,
  { problem, headSha, pass }: Reviewed,
): Op<Result, JobFault> {
  return op<{ errors: JobFault }>('main-care-try-write')(async (ctx): Promise<Result> => {
    if (problem === NOT_KNOWN) return 'not read';
    if (problem === PERSON) return 'for a person';
    if (problem !== undefined) return 'not ready';
    if (!ports.setup.may('queue-again')) return 'ready';
    if (!pass.mayGoOn()) return 'silent';
    return ctx.use(writeRetry(ports, item, headSha));
  });
}
function waiting(ports: JobPassPorts): Op<readonly Waiting[], JobFault> {
  return op<{ errors: JobFault }>('main-care-waiting')(async (ctx) => {
    const { board } = await ctx.use(ports.board(ports.clock.now()));
    const pulls = pullsByIssue(board.pulls);
    return board.issues
      .filter((i) => i.labels.includes('stage:merge'))
      .flatMap((i) => {
        const pull = pulls.get(i.number);
        return pull
          ? [{ issue: i.number, pr: pull.number, priority: PRIORITY_ORDER.indexOf(priorityOf(i)) }]
          : [];
      })
      .toSorted((a, b) => (a.priority === b.priority ? a.pr - b.pr : a.priority - b.priority));
  });
}
function summary(
  counts: ReadonlyMap<Result, number>,
  causes: ReadonlySet<number>,
): readonly string[] {
  const list = [...causes]
    .toSorted((a, b) => a - b)
    .map((n) => `#${String(n)}`)
    .join(', ');
  const lines: string[] = [];
  const queued = counts.get('queued');
  const ready = counts.get('ready');
  if (queued !== undefined) lines.push(`queued ${String(queued)} again after ${list}`);
  if (ready !== undefined) lines.push(`${String(ready)} ready after ${list}, no right queue-again`);
  for (const [result, n] of counts)
    if (!['silent', 'queued', 'ready'].includes(result)) lines.push(`${String(n)} ${result}`);
  return lines;
}
export function requeueRepaired(
  ports: JobPassPorts,
  pass: JobPass,
  seen: SeenRuns,
): Op<readonly string[], JobFault> {
  return op<{ errors: JobFault }>('main-care-queue')(async (ctx) => {
    const session: Session = { seen, repairs: new Map() };
    const counts = new Map<Result, number>();
    const causes = new Set<number>();
    for (const item of await ctx.use(waiting(ports))) {
      if (!pass.mayGoOn()) break;
      const result = await ctx.use(consider(ports, item, { session, pass, causes }));
      counts.set(result, (counts.get(result) ?? 0) + 1);
    }
    return summary(counts, causes);
  });
}

interface Step {
  readonly session: Session;
  readonly pass: JobPass;
  readonly causes: Set<number>;
}
function consider(ports: JobPassPorts, item: Waiting, input: Step): Op<Result, JobFault> {
  return op<{ errors: JobFault }>('main-care-linked')(async (ctx): Promise<Result> => {
    const read = await ctx.use(attempt(mayOf(ports.tracker).comments(item.pr)));
    if (read.kind !== 'ok') return 'not read';
    const link = linkOf(read.value);
    if (!link) return 'silent';
    const tried = await ctx.use(
      attempt(retry(ports, input.session, { ...item, link }, input.pass)),
    );
    const result = tried.kind === 'ok' ? tried.value : 'not read';
    if (result === 'queued' || result === 'ready') for (const n of link.causes) input.causes.add(n);

    return result;
  });
}
