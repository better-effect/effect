import { boardEvents } from './events.ts';
import { jobRows } from './jobs.ts';
import { markedComments, skippedComments } from './marked.ts';
import { pullRows } from './pulls.ts';
import { runnerCards } from './runners.ts';
import { dayTotals } from './totals.ts';
import { mergedCounts, textOrder } from './order.ts';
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
    openPulls: input.pullsTotal ?? input.pulls.length,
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
  const logins = [
    ...runners.map((card) => card.login),
    ...pulls.map((row) => row.author),
    ...totals.rows.map((row) => row.login),
    ...events.map((event) => event.author),
  ];
  return {
    head: headOf(input, runners, skippedComments(comments)),
    runners,
    jobs: jobRows(sweep, now),
    pulls,
    totals,
    events,
    contributors: [...new Set(logins)].toSorted(textOrder),
  };
}

export function filterByContributor(
  state: FactoryBoardState,
  login: string | undefined,
): FactoryBoardState {
  if (login === undefined || login === '') return state;
  const rows = state.totals.rows.filter((row) => row.login === login);
  return {
    ...state,
    runners: state.runners.filter((card) => card.login === login),
    pulls: state.pulls.filter((row) => row.author === login),
    totals: {
      rows,
      byModel: mergedCounts(rows.flatMap((row) => row.models)),
      stops: state.totals.stops.filter((stop) => stop.runner.split('/')[0] === login),
    },
    events: state.events.filter((event) => event.author === login),
  };
}
