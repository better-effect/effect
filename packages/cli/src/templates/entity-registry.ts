import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

const BODY = `/** The number of messages that may wait for one entity when the caller gives no limit. */
export const DEFAULT_MAILBOX_CAPACITY = 4096;

/** The options of entityRegistry. */
export interface EntityRegistryOptions {
  readonly mailboxCapacity?: number;
}

/** The failure of a send to an entity whose mailbox is full. */
export class MailboxFull extends NamedError('MailboxFull')<{
  readonly id: string;
  readonly capacity: number;
}> {}

/** Entities of this process; each one handles one message at a time, in the order of the sends. */
export interface EntityRegistry<M, A, E> extends Disposable {
  readonly send: (id: string, message: M) => Op<A, E | MailboxFull>;
  readonly delete: (id: string) => boolean;
}

interface Envelope<M, A, E> {
  readonly message: M;
  readonly signal: AbortSignal | undefined;
  readonly reply: (result: Result<A, E>) => void;
}

interface Entity<M, A, E, R> {
  readonly handle: (message: M) => Op<A, E, R>;
  readonly mailbox: Envelope<M, A, E>[];
  busy: boolean;
}

async function answer<M, A, E, R>(
  entity: Entity<M, A, E, R>,
  envelope: Envelope<M, A, E>,
  deps: R,
  ctx: RunContext | undefined,
): Promise<Result<A, E>> {
  const signals = [ctx?.signal, envelope.signal].filter((signal) => signal !== undefined);
  const target: Op<A, E, R> = async (own, context) => entity.handle(envelope.message)(own, context);
  const settled = await settle(target)(deps, { ...ctx, signal: AbortSignal.any(signals) });
  return settled.kind === 'ok' ? settled.value : settled;
}

function serve<M, A, E, R>(entity: Entity<M, A, E, R>): Op<undefined, never, R> {
  return async (deps, ctx) => {
    while (entity.mailbox.length > 0) {
      ctx?.signal?.throwIfAborted();
      const next = entity.mailbox.shift();
      if (next !== undefined) next.reply(await answer(entity, next, deps, ctx));
    }
    entity.busy = false;
    return ok(undefined);
  };
}

/** Makes a registry over taskMap; create runs once for each id, at its first message. */
export function entityRegistry<M, A, E, R, F>(
  scope: Scope<F, R>,
  create: (id: string) => (message: M) => Op<A, E, R>,
  options?: EntityRegistryOptions,
): EntityRegistry<M, A, E> {
  const capacity = options?.mailboxCapacity ?? DEFAULT_MAILBOX_CAPACITY;
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError('entityRegistry: invalid mailboxCapacity ' + String(capacity));
  }
  const entities = new Map<string, Entity<M, A, E, R>>();
  const tasks = taskMap(scope);

  const entityOf = (id: string): Entity<M, A, E, R> => {
    const known = entities.get(id);
    if (known !== undefined) return known;
    const entity: Entity<M, A, E, R> = { handle: create(id), mailbox: [], busy: false };
    entities.set(id, entity);
    return entity;
  };

  const start = async (id: string, entity: Entity<M, A, E, R>): Promise<void> => {
    entity.busy = true;
    const ended = await tasks.run(id, serve(entity)).done;
    if (ended.kind === 'ok') return;
    entity.busy = false;
    const reason = causeOf(ended);
    for (const left of entity.mailbox.splice(0)) left.reply({ kind: 'aborted', reason });
  };

  return {
    send: (id, message) => async (_deps, ctx) => {
      const signal = ctx?.signal;
      signal?.throwIfAborted();
      const entity = entityOf(id);
      if (entity.mailbox.length >= capacity) return err(new MailboxFull({ id, capacity }));
      const { promise, resolve } = Promise.withResolvers<Result<A, E>>();
      const envelope: Envelope<M, A, E> = { message, signal, reply: resolve };
      const withdraw = (): void => {
        const at = entity.mailbox.indexOf(envelope);
        if (at === -1) return;
        entity.mailbox.splice(at, 1);
        resolve({ kind: 'aborted', reason: signal?.reason });
      };
      entity.mailbox.push(envelope);
      signal?.addEventListener('abort', withdraw, { once: true });
      if (!entity.busy) void start(id, entity);
      const result = await promise;
      signal?.removeEventListener('abort', withdraw);
      return result;
    },
    delete: (id) => entities.get(id)?.busy === false && entities.delete(id),
    [Symbol.dispose]: () => {
      tasks[Symbol.dispose]();
    },
  };
}
`;

export const entityRegistryTemplate: Template = Object.freeze<Template>({
  path: 'src/migrated/entity-registry.ts',
  text: ({ importStyle }) =>
    [
      ...importLines(importStyle, [
        {
          from: 'core',
          values: ['NamedError', 'causeOf', 'err', 'ok', 'settle'],
          types: ['Op', 'Result', 'RunContext', 'Scope'],
        },
        { from: 'sync', values: ['taskMap'] },
      ]),
      '',
      BODY,
    ].join('\n'),
});
