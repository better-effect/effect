import { settledProbe } from './unhandled.ts';

export type Settled<T> =
  | { readonly state: 'pending' }
  | { readonly state: 'resolved'; readonly value: T }
  | { readonly state: 'rejected'; readonly reason: unknown };

export function observe<T>(pending: Promise<T>): () => Settled<T> {
  let seen: Settled<T> = { state: 'pending' };
  const watch = async (): Promise<void> => {
    try {
      const value = await pending;
      seen = { state: 'resolved', value };
    } catch (error) {
      seen = { state: 'rejected', reason: error };
    }
  };
  settledProbe(watch());
  return () => seen;
}

export function countAbortAdds(signal: AbortSignal): () => number {
  let adds = 0;
  const original = signal.addEventListener.bind(signal);
  Reflect.set(
    signal,
    'addEventListener',
    (...args: Parameters<AbortSignal['addEventListener']>) => {
      if (args[0] === 'abort') adds += 1;
      original(...args);
    },
  );
  return () => adds;
}
