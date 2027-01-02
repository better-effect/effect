export const ENTITY_REGISTRY_TYPES = String.raw`
import { op } from '@better-effect/core';
import type { Op, Scope } from '@better-effect/core';
import { entityRegistry } from './migrated/entity-registry.ts';
import type { MailboxFull } from './migrated/entity-registry.ts';

interface Deps {
  readonly prefix: string;
}

export function typed(owner: Scope<never, Deps>): Op<string, MailboxFull> {
  const registry = entityRegistry(
    owner,
    (id) => (message: number) =>
      op<{ deps: Deps }>('count')(async ({ deps }) => deps.prefix + id + message.toFixed(0)),
  );
  // @ts-expect-error a registry of number messages refuses a string
  registry.send('order-7', '1');
  return registry.send('order-7', 1);
}
`;

export const ENTITY_REGISTRY_PROBE = String.raw`
import { op, run, scope } from '@better-effect/core';
import { MailboxFull, entityRegistry } from './src/migrated/entity-registry.ts';

const turn = () => new Promise((resolve) => setImmediate(resolve));

const turns = async (count) => {
  for (let left = count; left > 0; left -= 1) await turn();
};

const inScope = (body, onExit = 'abort') => run(scope(body, { onExit }), {});

const shownError = (error) =>
  typeof error === 'string'
    ? error
    : {
        name: error.name,
        id: error.id,
        capacity: error.capacity,
        isMailboxFull: error instanceof MailboxFull,
      };

const brief = (result) => {
  if (result.kind === 'ok') return { kind: result.kind, value: result.value };
  if (result.kind === 'failure') return { kind: result.kind, error: shownError(result.error) };
  if (result.kind === 'defect') return { kind: result.kind, defect: result.defect.message };
  return { kind: result.kind, reason: result.reason.message };
};

const briefAll = async (sent) => (await Promise.all(sent)).map(brief);

const handling = (work) => () => (message) => op('handle')(async (ctx) => work(message, ctx));

const untilAborted = (signal) =>
  new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });

const counting = (created) => (id) => {
  created.push(id);
  let count = 0;
  return () =>
    op('count')(async () => {
      count += 1;
      return count;
    });
};

const openUntilAborted = (handled, started) =>
  handling(async (message, { signal }) => {
    handled.push(message);
    started.resolve();
    await untilAborted(signal);
    return message;
  });

const scenarios = {
  oneAtATime: async () => {
    const log = [];
    const work = { a: 5, b: 2, c: 0 };
    const result = await inScope(async (s) => {
      using registry = entityRegistry(
        s,
        handling(async (message) => {
          log.push('start ' + message);
          await turns(work[message]);
          log.push('end ' + message);
          return 'done ' + message;
        }),
      );
      return await briefAll(['a', 'b', 'c'].map((message) => run(registry.send('x', message))));
    });
    return { result: brief(result), log };
  },
  twoIds: async () => {
    const log = [];
    const created = [];
    const opened = Promise.withResolvers();
    const create = (id) => {
      created.push(id);
      let count = 0;
      return (message) =>
        op('handle')(async () => {
          log.push(id + ' ' + message);
          if (message === 'first') await opened.promise;
          if (message === 'third') opened.resolve();
          count += 1;
          return id + ' ' + String(count);
        });
    };
    const result = await inScope(async (s) => {
      using registry = entityRegistry(s, create);
      const messages = [['x', 'first'], ['x', 'second'], ['y', 'third']];
      return await briefAll(messages.map(([id, message]) => run(registry.send(id, message))));
    });
    return { result: brief(result), log, created };
  },
  failures: async () => {
    const create = () => (message) => {
      if (message === 'throw') throw new Error('thrown');
      return op('handle')(async ({ fail }) => {
        if (message === 'fail') return fail('refused');
        if (message === 'reject') return Promise.reject(new Error('rejected'));
        return message;
      });
    };
    const result = await inScope(async (s) => {
      using registry = entityRegistry(s, create);
      const messages = ['fail', 'reject', 'throw', 'good'];
      return await briefAll(messages.map((message) => run(registry.send('x', message))));
    });
    return brief(result);
  },
  abortsWhileWaiting: async () => {
    const handled = [];
    const started = Promise.withResolvers();
    const opened = Promise.withResolvers();
    const result = await inScope(async (s) => {
      using registry = entityRegistry(
        s,
        handling(async (message) => {
          handled.push(message);
          started.resolve();
          if (message === 'a') await opened.promise;
          return message;
        }),
      );
      const sender = new AbortController();
      const first = run(registry.send('x', 'a'));
      await started.promise;
      const second = run(registry.send('x', 'b'), {}, { signal: sender.signal });
      const third = run(registry.send('x', 'c'));
      sender.abort(new Error('gave up'));
      const withdrawn = brief(await second);
      opened.resolve();
      return { withdrawn, others: await briefAll([first, third]) };
    });
    return { result: brief(result), handled };
  },
  abortsWhileHandled: async () => {
    const started = Promise.withResolvers();
    const result = await inScope(async (s) => {
      using registry = entityRegistry(
        s,
        handling(async (message, { signal }) => {
          started.resolve();
          if (message === 'a') await untilAborted(signal);
          return message + ' ' + String(signal.aborted);
        }),
      );
      const sender = new AbortController();
      const first = run(registry.send('x', 'a'), {}, { signal: sender.signal });
      const second = run(registry.send('x', 'b'));
      await started.promise;
      sender.abort(new Error('gave up'));
      return await briefAll([first, second]);
    });
    return brief(result);
  },
  full: async () => {
    const handled = [];
    const started = Promise.withResolvers();
    const opened = Promise.withResolvers();
    const result = await inScope(async (s) => {
      using registry = entityRegistry(
        s,
        handling(async (message) => {
          handled.push(message);
          started.resolve();
          if (message === 'a') await opened.promise;
          return message;
        }),
        { mailboxCapacity: 2 },
      );
      const first = run(registry.send('x', 'a'));
      await started.promise;
      const waiting = ['b', 'c'].map((message) => run(registry.send('x', message)));
      const refused = brief(await run(registry.send('x', 'd')));
      opened.resolve();
      const ended = await briefAll([first, ...waiting]);
      const later = brief(await run(registry.send('x', 'e')));
      return { refused, ended, later };
    });
    return { result: brief(result), handled };
  },
  capacities: async () => {
    const result = await inScope(async (s) =>
      [0, -1, 1.5, Number.NaN, 1].map((mailboxCapacity) => {
        try {
          entityRegistry(s, counting([]), { mailboxCapacity });
          return 'made';
        } catch (error) {
          return error.name + ': ' + error.message;
        }
      }),
    );
    return brief(result);
  },
  scopeEnds: async () => {
    const handled = [];
    const started = Promise.withResolvers();
    let registry;
    let sent;
    const result = await inScope(async (s) => {
      registry = entityRegistry(s, openUntilAborted(handled, started));
      sent = ['a', 'b'].map((message) => run(registry.send('x', message)));
      await started.promise;
      return 'returned';
    });
    const ended = await briefAll(sent);
    const later = brief(await run(registry.send('x', 'c')));
    return { result: brief(result), ended, later, handled };
  },
  disposed: async () => {
    const handled = [];
    const started = Promise.withResolvers();
    const result = await inScope(async (s) => {
      let kept;
      let sent;
      {
        using registry = entityRegistry(s, openUntilAborted(handled, started));
        kept = registry;
        sent = ['a', 'b'].map((message) => run(registry.send('x', message)));
        await started.promise;
      }
      const ended = await briefAll(sent);
      const later = brief(await run(kept.send('x', 'c')));
      return { ended, later, scopeAborted: s.signal.aborted };
    }, 'join');
    return { result: brief(result), handled };
  },
  deletes: async () => {
    const created = [];
    const started = Promise.withResolvers();
    const opened = Promise.withResolvers();
    const create = (id) => {
      created.push(id);
      let count = 0;
      return () =>
        op('count')(async () => {
          started.resolve();
          await opened.promise;
          count += 1;
          return count;
        });
    };
    const result = await inScope(async (s) => {
      using registry = entityRegistry(s, create);
      const unknown = registry.delete('z');
      const first = run(registry.send('x', 'a'));
      await started.promise;
      const busy = registry.delete('x');
      opened.resolve();
      const before = brief(await first);
      const kept = brief(await run(registry.send('x', 'b')));
      const idle = registry.delete('x');
      const after = brief(await run(registry.send('x', 'c')));
      return { deleted: [unknown, busy, idle], replies: [before, kept, after] };
    });
    return { result: brief(result), created };
  },
  offsets: async () => {
    const result = await inScope(async (s) => {
      using registry = entityRegistry(s, counting([]));
      const counts = [];
      for (let offset = 0; offset < 30; offset += 1) {
        counts.push((await registry.send('x', offset)({})).value);
        for (let left = offset; left > 0; left -= 1) await undefined;
      }
      const next = (await registry.send('x', 30)({})).value;
      return { counts, next };
    });
    return brief(result);
  },
  createThrows: async () => {
    const created = [];
    const count = counting(created);
    const create = (id) => {
      const handle = count(id);
      if (created.length === 1) throw new Error('no entity');
      return handle;
    };
    const result = await inScope(async (s) => {
      using registry = entityRegistry(s, create);
      const first = brief(await run(registry.send('x', 'a')));
      const second = brief(await run(registry.send('x', 'b')));
      return [first, second];
    });
    return { result: brief(result), created };
  },
  detached: async () => {
    const log = [];
    const opened = Promise.withResolvers();
    const later = op('later')(async () => {
      await opened.promise;
      log.push('later');
    });
    const handle = (message) =>
      op('handle')(async ({ waitUntil }) => {
        if (message === 'a') waitUntil(later);
        return message;
      });
    const result = await inScope(async (s) => {
      using registry = entityRegistry(s, () => handle);
      const messages = [['x', 'a'], ['x', 'b'], ['y', 'c']];
      const sent = messages.map(([id, message]) => run(registry.send(id, message)));
      const ended = (await Promise.all(sent)).map(brief);
      log.push('replies');
      opened.resolve();
      return ended;
    });
    return { result: brief(result), log };
  },
  sendsToItself: async () => {
    const handled = [];
    const both = Promise.withResolvers();
    const result = await inScope(async (s) => {
      const handle = (message) =>
        op('handle')(async ({ waitUntil }) => {
          handled.push(message);
          if (message === 'a') waitUntil(registry.send('x', 'b'));
          if (message === 'b') both.resolve();
          return message;
        });
      using registry = entityRegistry(s, () => handle);
      const first = brief(await run(registry.send('x', 'a')));
      await both.promise;
      return first;
    });
    return { result: brief(result), handled };
  },
};

const limit = async () => {
  await turns(1000);
  throw new Error('still open after 1000 turns');
};

const results = {};
for (const [id, scenario] of Object.entries(scenarios)) {
  try {
    results[id] = await Promise.race([scenario(), limit()]);
  } catch (error) {
    results[id] = { crashed: String(error) };
  }
}
process.stdout.write(JSON.stringify(results));
`;
