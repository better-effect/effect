import { notImplemented } from '@better-effect/kernel';
import type { BoardInput, FactoryBoardState } from './types.ts';

export const factoryBoardState: (input: BoardInput) => FactoryBoardState = notImplemented;

export const filterByContributor: (
  state: FactoryBoardState,
  login: string | undefined,
) => FactoryBoardState = notImplemented;
