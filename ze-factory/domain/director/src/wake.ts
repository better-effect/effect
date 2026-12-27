export const WAKE_GAP_MS = 1000;

export interface Wake {
  readonly wake: () => void;
  readonly arrival: () => Promise<void>;
  readonly take: () => boolean;
}

export function newWake(): Wake {
  let pending = false;
  let waiting: PromiseWithResolvers<undefined> | undefined;
  return {
    wake: () => {
      pending = true;
      const held = waiting;
      waiting = undefined;
      held?.resolve(undefined);
    },
    arrival: async () => {
      if (pending) return;
      waiting ??= Promise.withResolvers<undefined>();
      await waiting.promise;
    },
    take: () => {
      const had = pending;
      pending = false;
      return had;
    },
  };
}
