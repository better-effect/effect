import type { AcquireOptions, Semaphore } from '../src/index.ts';
import { semaphore } from '../src/index.ts';

declare const sem: Semaphore;
declare const signal: AbortSignal;

export const assignAvailable = (): void => {
  // @ts-expect-error -- [SEM-16] [regression] `available` is read-only
  sem.available = 1;
};

// @ts-expect-error -- [SEM-17] [regression] the capacity is a number, not an options object
export const optionsForm = (): Semaphore => semaphore({ capacity: 2 });

export const wrapperForm = (): void => {
  // @ts-expect-error -- [SEM-18] [regression] a semaphore is no wrapper
  sem(signal);
};

// @ts-expect-error -- [SEM-19] [regression] the 1.0 options hold no priority
export const priority: AcquireOptions = { priority: 1 };
