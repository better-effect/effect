export const POOL_TYPES = String.raw`
import { pool } from './migrated/pool.ts';
import type { Pool, PoolOptions } from './migrated/pool.ts';

interface Connection {
  readonly id: number;
  query(text: string): Promise<string>;
}

declare function connect(signal: AbortSignal): Promise<Connection>;

const options: PoolOptions<Connection> = {
  open: connect,
  close: (connection) => {
    connection.id.toFixed(0);
  },
  size: 2,
};

export async function typed(signal: AbortSignal): Promise<string> {
  await using connections: Pool<Connection> = pool(options);
  const closing = pool({ open: connect, close: async () => undefined, size: 1 });
  await closing[Symbol.asyncDispose]();
  // @ts-expect-error a pool needs its size
  pool({ open: connect, close: () => undefined });
  // @ts-expect-error a body returns a promise
  await connections.use((connection) => connection.id);
  return await connections.use((connection) => connection.query('select 1'), { signal });
}
`;

export const POOL_PROBE = String.raw`
import { pool } from './src/migrated/pool.ts';

const turn = () => new Promise((resolve) => setImmediate(resolve));
const outcomeOf = (promise) =>
  promise.then((value) => ({ value }), (reason) => ({ reason }));
const shown = (outcome) =>
  'reason' in outcome ? { rejected: outcome.reason.name } : { resolved: outcome.value };
const watched = (promise) => {
  let seen = 'pending';
  promise.then((outcome) => {
    seen = outcome;
  });
  return () => seen;
};
const same = async (item) => item;
const nothing = () => undefined;

const numbered = (size, close = nothing) => {
  const opened = [];
  const items = pool({
    size,
    open: async () => {
      opened.push(opened.length + 1);
      return opened.length;
    },
    close,
  });
  return { items, opened };
};

const held = (items, started, options) => {
  const gate = Promise.withResolvers();
  const body = async (item) => {
    started.push(item);
    await gate.promise;
    return item;
  };
  return { outcome: outcomeOf(items.use(body, options)), release: () => gate.resolve() };
};

const rejectWith = (error) => (signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(error(signal)), { once: true });
  });

const scenarios = {
  async reused() {
    const { items, opened } = numbered(3);
    const lent = [];
    for (let left = 3; left > 0; left -= 1) lent.push(await items.use(same));
    return { lent, opened: opened.length };
  },

  async limited() {
    const { items, opened } = numbered(2);
    const gates = Array.from({ length: 6 }, () => Promise.withResolvers());
    const lent = [];
    let running = 0;
    let most = 0;
    const borrowers = gates.map((gate, index) =>
      items.use(async (item) => {
        running += 1;
        most = Math.max(most, running);
        lent.push([index, item]);
        await gate.promise;
        running -= 1;
        return 'done ' + index;
      }),
    );
    await turn();
    const first = lent.map(([index]) => index);
    for (const gate of gates) {
      gate.resolve();
      await turn();
    }
    const results = await Promise.all(borrowers);
    return { first, lent, most, opened: opened.length, results };
  },

  async requestOrder() {
    const { items } = numbered(1);
    const served = [];
    const gate = Promise.withResolvers();
    const named = (name) => async () => {
      served.push(name);
    };
    const first = items.use(async () => {
      served.push('a');
      await gate.promise;
    });
    const rest = ['b', 'c', 'd'].map((name) => items.use(named(name)));
    const late = first.then(() => items.use(named('late')));
    await turn();
    gate.resolve();
    await Promise.all([first, ...rest, late]);
    return served;
  },

  async lastBack() {
    const { items, opened } = numbered(3);
    const [a, b, c] = [held(items, []), held(items, []), held(items, [])];
    await turn();
    for (const borrower of [b, a, c]) {
      borrower.release();
      await turn();
    }
    const lent = [];
    const next = [held(items, lent), held(items, lent), held(items, lent)];
    await turn();
    for (const borrower of next) borrower.release();
    await Promise.all(next.map((borrower) => borrower.outcome));
    return { lent, opened: opened.length };
  },

  async bodyFails() {
    const { items, opened } = numbered(1);
    const rejected = new Error('query failed');
    const thrown = new Error('bad input');
    const first = await outcomeOf(items.use(async () => Promise.reject(rejected)));
    const second = await outcomeOf(
      items.use(() => {
        throw thrown;
      }),
    );
    const next = await outcomeOf(items.use(same));
    return {
      rejected: first.reason === rejected,
      thrown: second.reason === thrown,
      next,
      opened: opened.length,
    };
  },

  async openFails() {
    const rejected = new Error('refused');
    const thrown = new Error('no address');
    let calls = 0;
    let ran = 0;
    const items = pool({
      size: 1,
      open: (signal) => {
        calls += 1;
        if (calls === 1) return Promise.reject(rejected);
        if (calls === 2) throw thrown;
        return Promise.resolve('item');
      },
      close: nothing,
    });
    const body = async (item) => {
      ran += 1;
      return item;
    };
    const first = await outcomeOf(items.use(body));
    const second = await outcomeOf(items.use(body));
    const third = await outcomeOf(items.use(body));
    return {
      rejected: first.reason === rejected,
      thrown: second.reason === thrown,
      third,
      calls,
      ran,
    };
  },

  async abortWaiting() {
    const { items, opened } = numbered(1);
    const ran = [];
    const gate = Promise.withResolvers();
    const named = (name) => async () => {
      ran.push(name);
    };
    const first = items.use(async () => {
      ran.push('a');
      await gate.promise;
    });
    const controller = new AbortController();
    const reason = new Error('stop');
    const waiting = watched(outcomeOf(items.use(named('b'), { signal: controller.signal })));
    const next = items.use(named('c'));
    await turn();
    controller.abort(reason);
    await turn();
    const early = waiting();
    gate.resolve();
    await Promise.all([first, next]);
    return { sameReason: early.reason === reason, ran, opened: opened.length };
  },

  async abortedBefore() {
    const { items, opened } = numbered(1);
    const controller = new AbortController();
    const reason = new Error('too late');
    controller.abort(reason);
    let ran = 0;
    const refused = await outcomeOf(
      items.use(
        async () => {
          ran += 1;
        },
        { signal: controller.signal },
      ),
    );
    const openedByRefused = opened.length;
    const next = await outcomeOf(items.use(same));
    return { sameReason: refused.reason === reason, openedByRefused, ran, next };
  },

  async abortOpenResolves() {
    const gate = Promise.withResolvers();
    const signals = [];
    const items = pool({
      size: 1,
      open: (signal) => {
        signals.push(signal);
        return gate.promise;
      },
      close: nothing,
    });
    const controller = new AbortController();
    const reason = new Error('stop');
    const ran = [];
    const opening = outcomeOf(
      items.use(
        async () => {
          ran.push('a');
        },
        { signal: controller.signal },
      ),
    );
    const next = outcomeOf(
      items.use(async (item) => {
        ran.push('b');
        return item;
      }),
    );
    await turn();
    controller.abort(reason);
    await turn();
    gate.resolve('late');
    const outcome = await opening;
    return {
      sameReason: outcome.reason === reason,
      toldOpen: signals[0].reason === reason,
      next: await next,
      ran,
      calls: signals.length,
    };
  },

  async abortInBody() {
    const { items } = numbered(1);
    const first = new AbortController();
    const second = new AbortController();
    const failure = new Error('query failed');
    const kept = await outcomeOf(
      items.use(
        async () => {
          first.abort(new Error('stop'));
          await turn();
          return 'kept';
        },
        { signal: first.signal },
      ),
    );
    const failed = await outcomeOf(
      items.use(
        async () => {
          second.abort(new Error('stop'));
          await turn();
          return Promise.reject(failure);
        },
        { signal: second.signal },
      ),
    );
    return { kept, sameError: failed.reason === failure };
  },

  async disposeLent() {
    const closed = [];
    const { items } = numbered(2, (item) => {
      closed.push(item);
    });
    const ran = [];
    const a = held(items, ran);
    const b = held(items, ran);
    const waiting = watched(outcomeOf(items.use(same)));
    await turn();
    const disposal = items[Symbol.asyncDispose]();
    const again = items[Symbol.asyncDispose]();
    const ended = watched(outcomeOf(disposal));
    const later = watched(outcomeOf(items.use(same)));
    await turn();
    const early = { waiting: shown(waiting()), later: shown(later()), ended: ended() };
    b.release();
    await turn();
    const closedWhileLent = [...closed];
    a.release();
    await disposal;
    await items[Symbol.asyncDispose]();
    return {
      early,
      closedWhileLent,
      closed,
      lent: [await a.outcome, await b.outcome],
      samePromise: again === disposal,
    };
  },

  async disposeOpening() {
    const closed = [];
    let calls = 0;
    let ran = 0;
    const items = pool({
      size: 1,
      open: (signal) => {
        calls += 1;
        return rejectWith((aborted) => aborted.reason)(signal);
      },
      close: (item) => {
        closed.push(item);
      },
    });
    const body = async () => {
      ran += 1;
    };
    const opening = outcomeOf(items.use(body));
    const waiting = outcomeOf(items.use(body));
    await turn();
    await items[Symbol.asyncDispose]();
    return {
      opening: shown(await opening),
      waiting: shown(await waiting),
      calls,
      ran,
      closed,
    };
  },

  async closeFails() {
    const closed = [];
    const failure = new Error('close failed');
    const { items } = numbered(3, async (item) => {
      closed.push(item);
      if (item === 2) return Promise.reject(failure);
    });
    await Promise.all([items.use(same), items.use(same), items.use(same)]);
    const outcome = await outcomeOf(items[Symbol.asyncDispose]());
    await outcomeOf(items[Symbol.asyncDispose]());
    return { sameError: outcome.reason === failure, closed };
  },

  async sizes() {
    let calls = 0;
    const open = async () => {
      calls += 1;
    };
    const made = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1].map((size) => {
      try {
        pool({ size, open, close: nothing });
        return 'made';
      } catch (error) {
        return error.name + ': ' + error.message;
      }
    });
    return { made, calls };
  },

  async undefinedItem() {
    let calls = 0;
    const closed = [];
    const items = pool({
      size: 1,
      open: async () => {
        calls += 1;
        return undefined;
      },
      close: (item) => {
        closed.push(String(item));
      },
    });
    const show = async (item) => String(item);
    const lent = [await items.use(show), await items.use(show)];
    await items[Symbol.asyncDispose]();
    return { lent, calls, closed };
  },

  async readOnce() {
    const reads = [];
    const closed = [];
    const options = {
      size: 1,
      open: async () => 'original',
      close: (item) => {
        closed.push('original ' + item);
      },
    };
    const items = pool(
      new Proxy(options, {
        get: (target, key) => {
          reads.push(key);
          return target[key];
        },
      }),
    );
    options.size = 2;
    options.open = async () => 'changed';
    options.close = (item) => {
      closed.push('changed ' + item);
    };
    const lent = [];
    const first = held(items, lent);
    const second = held(items, lent);
    await turn();
    const atOnce = lent.length;
    first.release();
    second.release();
    await Promise.all([first.outcome, second.outcome]);
    await items[Symbol.asyncDispose]();
    return { reads: reads.map(String).toSorted(), atOnce, lent, closed };
  },

  async abortOpenRejects() {
    const own = new Error('connect cancelled');
    let calls = 0;
    const items = pool({
      size: 1,
      open: (signal) => {
        calls += 1;
        return calls > 1 ? Promise.resolve('fresh') : rejectWith(() => own)(signal);
      },
      close: nothing,
    });
    const controller = new AbortController();
    const reason = new Error('stop');
    const ran = [];
    const opening = outcomeOf(
      items.use(
        async () => {
          ran.push('a');
        },
        { signal: controller.signal },
      ),
    );
    const next = outcomeOf(
      items.use(async (item) => {
        ran.push('b');
        return item;
      }),
    );
    await turn();
    controller.abort(reason);
    const outcome = await opening;
    return { sameReason: outcome.reason === reason, ran, next: await next, calls };
  },

  async disposeOpenRejects() {
    const own = new Error('connect cancelled');
    const closed = [];
    const items = pool({
      size: 1,
      open: rejectWith(() => own),
      close: (item) => {
        closed.push(item);
      },
    });
    const opening = outcomeOf(items.use(same));
    await turn();
    await items[Symbol.asyncDispose]();
    const { reason } = await opening;
    return { name: reason.name, own: reason === own, closed };
  },

  async disposeLateItem() {
    const gate = Promise.withResolvers();
    const closed = [];
    let ran = 0;
    const items = pool({
      size: 1,
      open: () => gate.promise,
      close: (item) => {
        closed.push(item);
      },
    });
    const opening = outcomeOf(
      items.use(async () => {
        ran += 1;
      }),
    );
    await turn();
    const disposal = items[Symbol.asyncDispose]();
    await turn();
    gate.resolve('late');
    const borrower = shown(await opening);
    await disposal;
    return { borrower, ran, closed };
  },
};

const stuck = async () => {
  for (let left = 1000; left > 0; left -= 1) await turn();
  return 'stuck';
};

const results = {};
for (const [name, scenario] of Object.entries(scenarios)) {
  results[name] = await Promise.race([
    scenario().catch((error) => ({ threw: String(error) })),
    stuck(),
  ]);
}
process.stdout.write(JSON.stringify(results));
`;
