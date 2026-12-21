import { notImplemented } from '@better-effect/kernel';
import type { FactoryBoardState } from '../model/types.ts';
import type { ReadStatus } from '../reader/types.ts';

export const renderBoard: (state: FactoryBoardState, status: ReadStatus, now: number) => string =
  notImplemented;

export const renderTokenForm: () => string = notImplemented;

export const pageHTML: () => string = notImplemented;
