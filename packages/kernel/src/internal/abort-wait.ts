import { onAborted } from './context.ts';

export async function waitOrAbort<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal === undefined) return await work;
  const gone = Promise.withResolvers<undefined>();
  const stop = onAborted(signal, () => {
    gone.resolve(undefined);
  });
  try {
    await Promise.race([gone.promise, work]);
    signal.throwIfAborted();
    return await work;
  } finally {
    stop();
  }
}
