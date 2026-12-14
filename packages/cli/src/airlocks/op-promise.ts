import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';

export const promiseOfOp: <Value>(target: Op<Value>) => Promise<Value> = notImplemented;

export const promisedOp: <Args extends readonly unknown[], Value>(
  build: (...args: Args) => Op<Value>,
) => (...args: Args) => Promise<Value> = notImplemented;
