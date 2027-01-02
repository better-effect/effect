import { reviewAnalytics } from './review-analytics.ts';
import { boardEvents } from './events.ts';
import { findingsOf } from './findings.ts';
import { jobRows } from './jobs.ts';
import { markedComments, skippedComments } from './marked.ts';
import { mergedCounts, textOrder } from './order.ts';
import { pullRows, stageRows } from './pulls.ts';
import { runnerCards } from './runners.ts';
import { runRows } from './runs.ts';
import { leftAtStop } from './slots.ts';
import { dayTotals } from './totals.ts';
import type { BoardHead, BoardInput, FactoryBoardState, RunnerCard } from './types.ts';

function headOf(
  input: BoardInput,
  runners: readonly RunnerCard[],
  skipped: readonly { readonly url: string }[],
): BoardHead {
  const rows = runners.flatMap((card) => card.rows);
  const count = (status: string): number => rows.filter((row) => row.status === status).length;
  return {
    runnersLive: runners.filter((card) => card.status === 'RUNS').length,
    slotsWork: count('WORKS'),
    slotsIdle: count('IDLE'),
    slotsExpired: count('EXPIRED'),
    openPulls: input.pullsTotal,
    questionsWaiting: input.questionsWaiting,
    skipped: skipped.length,
    firstSkippedURL: skipped.at(0)?.url,
  };
}

export function factoryBoardState(input: BoardInput): FactoryBoardState {
  const { comments, issues, now } = input;
  const sweep = comments.filter((comment) => comment.issue === input.sweepLog);
  const marked = markedComments(comments);
  const runners = runnerCards(marked, sweep, issues, now);
  const totals = dayTotals(marked, sweep, now);
  const events = boardEvents(marked, sweep, now);
  const pulls = pullRows(input.pulls, issues, marked, now);
  const runs = runRows(marked, now, leftAtStop(runners));
  const jobs = jobRows(sweep, now);
  const head = headOf(input, runners, skippedComments(comments));
  const logins = [
    ...runners.map((card) => card.login),
    ...pulls.map((row) => row.author),
    ...totals.rows.map((row) => row.login),
    ...events.map((event) => event.author),
    ...runs.map((row) => row.login),
  ];
  return {
    reviewAnalytics: reviewAnalytics(input, runs),
    head,
    runners,
    jobs,
    pulls,
    totals,
    events,
    runs,
    findings: findingsOf({ head, runners, jobs, pulls, runs, now }),
    stages: stageRows(pulls),
    contributors: [...new Set(logins)].toSorted(textOrder),
  };
}

export function filterByContributor(
  state: FactoryBoardState,
  login: string | undefined,
): FactoryBoardState {
  if (login === undefined || login === '') return state;
  const rows = state.totals.rows.filter((row) => row.login === login);
  const pulls = state.pulls.filter((row) => row.author === login);
  return {
    ...state,
    runners: state.runners.filter((card) => card.login === login),
    pulls,
    totals: {
      rows,
      byModel: mergedCounts(rows.flatMap((row) => row.models)),
      stops: state.totals.stops.filter((stop) => stop.runner.split('/')[0] === login),
    },
    events: state.events.filter((event) => event.author === login),
    runs: state.runs.filter((run) => run.login === login),
    findings: state.findings.filter(
      (finding) => finding.login === undefined || finding.login === login,
    ),
    stages: stageRows(pulls),
  };
}
