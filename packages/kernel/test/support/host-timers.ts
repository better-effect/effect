export async function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function hostWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function afterTask(run: () => void): void {
  setTimeout(run, 0);
}

export function activeTimeouts(): number {
  return process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
}

export interface TimerTracker {
  readonly created: () => number;
  readonly live: () => number;
  readonly restore: () => void;
}

export function trackTimers(): TimerTracker {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const handles = new Set<unknown>();
  let created = 0;
  Reflect.set(globalThis, 'setTimeout', (handler: () => void, ms?: number) => {
    created += 1;
    const handle = realSet(() => {
      handles.delete(handle);
      handler();
    }, ms);
    handles.add(handle);
    return handle;
  });
  globalThis.clearTimeout = (handle: NodeJS.Timeout | string | number | undefined) => {
    handles.delete(handle);
    realClear(handle);
  };
  return {
    created: () => created,
    live: () => handles.size,
    restore() {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    },
  };
}

export async function deadline<T>(pending: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
    }, ms);
  });
  try {
    return await Promise.race([pending, expired]);
  } finally {
    clearTimeout(timer);
  }
}
