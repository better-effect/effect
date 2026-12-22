import { BOARD_CONFIG, DAY_MS } from '../config.ts';
import { firstDiff, groupOf, textOrder, timeOf } from './order.ts';
import { BLOCKED_LABEL, NO_STAGE } from './pulls.ts';
import { LEFT_AT_STOP } from './slots.ts';
import { durationText, hhmm, issueURL } from './texts.ts';
import type {
  FactoryBoardState,
  Finding,
  FindingLevel,
  FindingRule,
  PullRow,
  RunRow,
  RunTrace,
  RunnerCard,
  SlotRow,
} from './types.ts';

export type FindingInput = Pick<
  FactoryBoardState,
  'head' | 'runners' | 'jobs' | 'pulls' | 'runs'
> & { readonly now: number };

interface Rule {
  readonly level: FindingLevel;
  readonly todo: string;
}

interface Placed {
  readonly card: RunnerCard;
  readonly row: SlotRow;
}

interface Traced {
  readonly run: RunRow;
  readonly trace: RunTrace;
}

type Check = (input: FindingInput) => readonly Finding[];
type PullCheck = (pull: PullRow, now: number) => readonly Finding[];

const { limits } = BOARD_CONFIG;
const NOBODY_WAITS: readonly string[] = Object.freeze([
  'merge',
  'code-review',
  'red-review',
  'plan-review',
]);
const LEVEL_RANK: Readonly<Record<FindingLevel, number>> = Object.freeze({
  HIGH: 0,
  MEDIUM: 1,
  LOW: 2,
});
const RULES: Readonly<Record<FindingRule, Rule>> = Object.freeze({
  'D-01': Object.freeze({
    level: 'HIGH',
    todo: 'Look at the machine of the runner. The sweep releases the claim when it runs.',
  }),
  'D-02': Object.freeze({
    level: 'HIGH',
    todo: 'Start the runner again, or release the claim by hand.',
  }),
  'D-03': Object.freeze({
    level: 'HIGH',
    todo: 'Look at the machine of the runner. Stop it with a stop line, or start it again.',
  }),
  'D-04': Object.freeze({
    level: 'HIGH',
    todo: 'Read the TRACE markers of the issue and fix the cause before the next run.',
  }),
  'D-05': Object.freeze({
    level: 'MEDIUM',
    todo: 'Read the newest markers of the run. Stop the run when it makes no progress.',
  }),
  'D-06': Object.freeze({
    level: 'MEDIUM',
    todo: 'Start a runner with a sweep slot, or run the sweep by hand.',
  }),
  'D-07': Object.freeze({ level: 'MEDIUM', todo: 'Fix the failed checks, then merge.' }),
  'D-08': Object.freeze({
    level: 'MEDIUM',
    todo: 'Start a runner for this stage, or take the item by hand.',
  }),
  'D-09': Object.freeze({ level: 'MEDIUM', todo: 'Answer the question of the issue.' }),
  'D-10': Object.freeze({
    level: 'MEDIUM',
    todo: 'Add a Closes line with the issue to the body of the PR.',
  }),
  'D-11': Object.freeze({ level: 'LOW', todo: 'Add the stage label to the issue.' }),
  'D-12': Object.freeze({
    level: 'LOW',
    todo: 'Set the stage label of the PR to the stage of its issue.',
  }),
  'D-13': Object.freeze({
    level: 'LOW',
    todo: 'Remove the cause of the block, then remove the label blocked.',
  }),
  'D-14': Object.freeze({
    level: 'LOW',
    todo: 'Read the TRACE of the run and fix the step that left the path.',
  }),
  'D-15': Object.freeze({
    level: 'LOW',
    todo: 'Update the runner so that its TRACE reports the tokens and the price.',
  }),
  'D-16': Object.freeze({
    level: 'LOW',
    todo: 'Update the runner and start it with a start line.',
  }),
  'D-17': Object.freeze({
    level: 'LOW',
    todo: 'Open the first comment that is not read and fix its marker.',
  }),
});

export function ruleTodo(rule: FindingRule): string {
  return RULES[rule].todo;
}

function made(rule: FindingRule, fields: Omit<Finding, 'rule' | 'level'>): Finding {
  return { rule, level: RULES[rule].level, ...fields };
}

function placed(input: FindingInput): readonly Placed[] {
  return input.runners.flatMap((card) => card.rows.map((row) => ({ card, row })));
}

function leaseEnd(row: SlotRow): number | undefined {
  return row.leaseUntil === undefined ? undefined : timeOf(row.leaseUntil);
}

function expiredLease({ card, row }: Placed, now: number): readonly Finding[] {
  const end = leaseEnd(row);
  if (row.status !== 'EXPIRED' || row.issue === undefined || end === undefined) return [];
  if (now - end <= limits.expiredMs) return [];
  const run = row.runStartedAt === undefined ? 'unknown' : durationText(now - row.runStartedAt);
  const text = `${row.agentID} holds #${String(row.issue)} with a lease that ended ${durationText(now - end)} ago · run ${run}`;
  return [
    made('D-01', { text, url: row.markerURL ?? issueURL(row.issue), at: end, login: card.login }),
  ];
}

function leftAtStop({ card, row }: Placed, now: number): readonly Finding[] {
  if (row.status !== 'EXPIRED' || row.note !== LEFT_AT_STOP || row.issue === undefined) return [];
  const stopped = card.stop?.at;
  const when = stopped === undefined ? '-' : hhmm(stopped);
  const text = `${row.agentID} holds #${String(row.issue)} and its runner stopped at ${when}`;
  const at = stopped === undefined ? now : timeOf(stopped);
  return [made('D-02', { text, url: row.markerURL ?? issueURL(row.issue), at, login: card.login })];
}

function longRun({ card, row }: Placed, now: number): readonly Finding[] {
  const started = row.runStartedAt;
  if (row.status !== 'WORKS' || row.issue === undefined || started === undefined) return [];
  if (now - started <= limits.longRunMs) return [];
  const text = `${row.agentID} works on #${String(row.issue)} for ${durationText(now - started)} · step ${row.step ?? '-'}`;
  return [
    made('D-05', {
      text,
      url: row.markerURL ?? issueURL(row.issue),
      at: started,
      login: card.login,
    }),
  ];
}

function slotChecks(input: FindingInput): readonly Finding[] {
  return placed(input).flatMap((slot) => [
    ...expiredLease(slot, input.now),
    ...leftAtStop(slot, input.now),
    ...longRun(slot, input.now),
  ]);
}

function runnerName(card: RunnerCard): string {
  return `${card.login}/${card.machine ?? 'unknown'}`;
}

function noStopLine(input: FindingInput): readonly Finding[] {
  return input.runners
    .filter((card) => card.status === 'NO STOP LINE')
    .map((card) => {
      const sign = card.lastSign;
      const text = `${runnerName(card)} gave no sign since ${sign === undefined ? '-' : hhmm(sign)} and has no stop line`;
      const at = sign === undefined ? input.now : timeOf(sign);
      return made('D-03', { text, url: issueURL(BOARD_CONFIG.sweepLog), at, login: card.login });
    });
}

function oldWorkerSlots(input: FindingInput): readonly Finding[] {
  return input.runners
    .filter((card) => card.status === 'NO START LINE')
    .map((card) => {
      const text = `${card.login} runs ${String(card.rows.length)} slots with the old worker id`;
      const url = card.rows.find((row) => row.markerURL !== undefined)?.markerURL;
      const evidence = url ?? issueURL(BOARD_CONFIG.sweepLog);
      return made('D-16', { text, url: evidence, at: input.now, login: card.login });
    });
}

function tracedOf(runs: readonly RunRow[], now: number): readonly Traced[] {
  return runs.flatMap((run) =>
    run.trace !== undefined && run.trace.at >= now - DAY_MS ? [{ run, trace: run.trace }] : [],
  );
}

function byTrace(a: Traced, b: Traced): number {
  return a.trace.at - b.trace.at;
}

function repeatedFailures(input: FindingInput): readonly Finding[] {
  const failed = tracedOf(input.runs, input.now).filter((item) => item.trace.outcome === 'failed');
  return [...groupOf(failed, (item) => String(item.run.issue))].flatMap(([issue, group]) => {
    const [oldest, ...rest] = group.toSorted(byTrace);
    const newest = rest.at(-1);
    if (oldest === undefined || newest === undefined || group.length < limits.failures) return [];
    const text = `#${issue} failed ${String(group.length)} times in 24 hours`;
    const fields = { text, url: newest.trace.url, at: oldest.trace.at, login: newest.run.login };
    return [made('D-04', fields)];
  });
}

function offPath(input: FindingInput): readonly Finding[] {
  return tracedOf(input.runs, input.now)
    .filter((item) => item.trace.offPath >= limits.offPath)
    .map(({ run, trace }) => {
      const text = `the run of ${run.worker} on #${String(run.issue)} left the path ${String(trace.offPath)} times`;
      return made('D-14', { text, url: trace.url, at: trace.at, login: run.login });
    });
}

function unpriced(trace: RunTrace): boolean {
  if (trace.tokens === 'unknown' || trace.cost === 'unknown') return true;
  return trace.tokens > 0 && trace.cost === 0;
}

function missingPrices(input: FindingInput): readonly Finding[] {
  const traced = tracedOf(input.runs, input.now);
  return [...groupOf(traced, ({ run }) => `${run.login}/${run.machine}`)].flatMap(
    ([runner, group]) => {
      const bad = group.filter((item) => unpriced(item.trace)).toSorted(byTrace);
      const [oldest] = bad;
      if (oldest === undefined) return [];
      const text = `${String(bad.length)} of ${String(group.length)} runs of ${runner} have no tokens or no price`;
      const fields = { text, url: oldest.trace.url, at: oldest.trace.at, login: oldest.run.login };
      return [made('D-15', fields)];
    },
  );
}

function sweepHolder(input: FindingInput): readonly Finding[] {
  const sweep = input.jobs.find((job) => job.job === 'sweep');
  if (sweep?.holder !== undefined || input.head.slotsWork < 1) return [];
  const text = `nobody holds the job sweep and ${String(input.head.slotsWork)} slots work`;
  return [made('D-06', { text, url: issueURL(BOARD_CONFIG.sweepLog), at: input.now })];
}

function unreadComments(input: FindingInput): readonly Finding[] {
  const { skipped, firstSkippedURL } = input.head;
  if (skipped < 1) return [];
  const text = skipped === 1 ? '1 comment is not read' : `${String(skipped)} comments are not read`;
  const url = firstSkippedURL ?? issueURL(BOARD_CONFIG.sweepLog);
  return [made('D-17', { text, url, at: input.now })];
}

function aboutPull(rule: FindingRule, pull: PullRow, text: string): readonly Finding[] {
  const fields = { text, url: pull.url, at: timeOf(pull.updatedAt), login: pull.author };
  return [made(rule, fields)];
}

const approvedAndFailing: PullCheck = (pull) =>
  pull.verdict.startsWith('APPROVED') && (pull.failedChecks ?? 0) > 0
    ? aboutPull(
        'D-07',
        pull,
        `#${String(pull.number)} is approved and ${String(pull.failedChecks)} checks failed`,
      )
    : [];

const waitsLong: PullCheck = (pull, now) => {
  const age = now - timeOf(pull.updatedAt);
  if (!NOBODY_WAITS.includes(pull.stage) || pull.heldBy !== undefined) return [];
  const text = `#${String(pull.number)} waits in ${pull.stage} for ${durationText(age)} and nobody holds it`;
  return age > limits.waitMs ? aboutPull('D-08', pull, text) : [];
};

const waitsForOwner: PullCheck = (pull) =>
  pull.issue !== undefined && pull.extra.includes(BOARD_CONFIG.waitLabel)
    ? aboutPull(
        'D-09',
        pull,
        `#${String(pull.number)} waits for the owner (#${String(pull.issue)})`,
      )
    : [];

const closesNothing: PullCheck = (pull) =>
  pull.issue === undefined
    ? aboutPull('D-10', pull, `#${String(pull.number)} closes no issue`)
    : [];

const issueHasNoStage: PullCheck = (pull) =>
  pull.issue !== undefined && pull.stage === NO_STAGE
    ? aboutPull('D-11', pull, `#${String(pull.issue)} of #${String(pull.number)} has no stage`)
    : [];

const labelDiffers: PullCheck = (pull) =>
  pull.prLabel === 'differs' && pull.prStage !== undefined && pull.stage !== NO_STAGE
    ? aboutPull(
        'D-12',
        pull,
        `#${String(pull.number)} has the label ${pull.prStage} and its issue has ${pull.stage}`,
      )
    : [];

const isBlocked: PullCheck = (pull) =>
  pull.issue !== undefined && pull.extra.includes(BLOCKED_LABEL)
    ? aboutPull('D-13', pull, `#${String(pull.number)} is blocked (#${String(pull.issue)})`)
    : [];

const PULL_CHECKS: readonly PullCheck[] = Object.freeze([
  approvedAndFailing,
  waitsLong,
  waitsForOwner,
  closesNothing,
  issueHasNoStage,
  labelDiffers,
  isBlocked,
]);

function pullChecks(input: FindingInput): readonly Finding[] {
  return input.pulls.flatMap((pull) => PULL_CHECKS.flatMap((check) => check(pull, input.now)));
}

const CHECKS: readonly Check[] = Object.freeze([
  slotChecks,
  noStopLine,
  repeatedFailures,
  sweepHolder,
  pullChecks,
  offPath,
  missingPrices,
  oldWorkerSlots,
  unreadComments,
]);

function findingOrder(a: Finding, b: Finding): number {
  return firstDiff(
    LEVEL_RANK[a.level] - LEVEL_RANK[b.level],
    textOrder(a.rule, b.rule),
    a.at - b.at,
    textOrder(a.text, b.text),
  );
}

export function findingsOf(input: FindingInput): readonly Finding[] {
  return CHECKS.flatMap((check) => check(input)).toSorted(findingOrder);
}
