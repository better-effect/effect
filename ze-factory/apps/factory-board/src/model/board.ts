import { notImplemented } from '@better-effect/kernel';
import { mergedCounts } from './order.ts';
import type { BoardInput, FactoryBoardState } from './types.ts';

export const factoryBoardState: (input: BoardInput) => FactoryBoardState = notImplemented;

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
