export async function untilAborted<T>(
  signal: AbortSignal,
  pending: T | PromiseLike<T>,
): Promise<Awaited<T>> {
  signal.throwIfAborted();
  const gone = Promise.withResolvers<never>();
  const onAbort = (): void => {
    gone.reject(signal.reason);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([pending, gone.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
