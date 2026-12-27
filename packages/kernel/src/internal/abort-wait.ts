import { notImplemented } from '../not-implemented.ts';

export const waitOrAbort: <T>(work: Promise<T>, signal: AbortSignal | undefined) => Promise<T> =
  notImplemented;
