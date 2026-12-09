export interface Res extends AsyncDisposable {
  readonly name: string;
  live: boolean;
}

export function acquire(log: string[], name: string): Res {
  log.push(`acquire ${name}`);
  const value: Res = {
    name,
    live: true,
    [Symbol.asyncDispose]: async () => {
      value.live = false;
      log.push(`release ${name}`);
      return Promise.resolve();
    },
  };
  return value;
}

export function failingRelease(log: string[], name: string, thrown: unknown): Res {
  log.push(`acquire ${name}`);
  const value: Res = {
    name,
    live: true,
    [Symbol.asyncDispose]: async () => {
      value.live = false;
      log.push(`release ${name}`);
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the scenarios throw plain strings on purpose
      return Promise.reject(thrown);
    },
  };
  return value;
}

export function chainOf(thrown: unknown): unknown[] {
  if (thrown instanceof SuppressedError) {
    return [...chainOf(thrown.suppressed), ...chainOf(thrown.error)];
  }
  return [thrown];
}
