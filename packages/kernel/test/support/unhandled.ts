export async function collectUnhandled(body: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const record = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', record);
  try {
    await body();
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  } finally {
    process.off('unhandledRejection', record);
  }
  return seen;
}

export interface SettledProbe {
  readonly settled: Promise<unknown>;
  readonly isDone: () => boolean;
}

export function settledProbe<T>(pending: Promise<T>): SettledProbe {
  let done = false;
  const watch = async (): Promise<void> => {
    try {
      await pending;
    } finally {
      done = true;
    }
  };
  return { settled: Promise.allSettled([watch()]), isDone: () => done };
}
