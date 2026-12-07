import { NamedError, airlock, run } from '@better-effect/core';

class StoreError extends NamedError('store-error')<{ readonly cause: unknown }> {}

// One airlock per boundary: it maps whatever the promise API throws to a typed error.
const fromStore = airlock({ classify: (thrown) => new StoreError({ cause: thrown }) });

interface Store {
  get(key: string, options: { readonly signal: AbortSignal }): Promise<number>;
}

const read = (store: Store, key: string) => fromStore((signal) => store.get(key, { signal }));

function messageOf(error: StoreError): string {
  return error.cause instanceof Error ? error.cause.message : 'unknown';
}

/** Observable log of the wrap a promise api with an airlock example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const good = await run(read({ get: () => Promise.resolve(5) }, 'a'));
  if (good.kind === 'ok') log.push(`value:${String(good.value)}`);
  const bad = await run(read({ get: () => Promise.reject(new Error('boom')) }, 'a'));
  if (bad.kind === 'failure') log.push(`err:${bad.error.name}:${messageOf(bad.error)}`);
  // The call receives the run's own signal, so cancelling the run reaches the store.
  let seen: AbortSignal | undefined;
  const hanging: Store = {
    get: (_key, { signal }) => {
      seen = signal;
      return new Promise<number>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(signal.reason);
        });
      });
    },
  };
  const controller = new AbortController();
  const pending = run(read(hanging, 'a'), {}, { signal: controller.signal });
  controller.abort();
  await pending;
  log.push(`aborted:${String(seen?.aborted === true)}`);
  return log;
}
