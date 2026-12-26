export const KYSELY_SHAPE = String.raw`
interface Command {
  execute(): Promise<void>;
}
interface Controlled {
  commit(): Command;
  rollback(): Command;
  savepoint(name: string): Command;
  rollbackToSavepoint(name: string): Command;
  releaseSavepoint(name: string): Command;
}
interface Builder<Handle> {
  execute(): Promise<Handle & Controlled>;
}
interface KyselyShape<Handle> {
  readonly isTransaction: boolean;
  connection(): {
    execute<T>(
      work: (connection: { startTransaction(): Builder<Handle> }) => Promise<T>,
      options?: { readonly signal?: AbortSignal },
    ): Promise<T>;
  };
}
`;

export const FAKES = String.raw`
const ENTITY_KIND = Symbol.for('drizzle:entityKind');

export function createWorld(settings = {}) {
  let open;
  const world = {
    log: [],
    faults: { ...settings.faults },
    missing: settings.missing ?? [],
    foreign: settings.foreign === true,
    depth: settings.depth ?? 0,
    released: 0,
    savepoints: 0,
    newestSerial: 0,
    signals: [],
    configs: [],
    waiting: undefined,
    hold() {
      world.waiting = new Promise((resolve) => {
        open = resolve;
      });
    },
    release() {
      world.waiting = undefined;
      open?.();
    },
  };
  return world;
}

function pool(world, signal) {
  const waiting = world.waiting;
  if (waiting === undefined) return Promise.resolve();
  return new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    waiting.then(resolve);
  });
}

function fault(world, name) {
  const error = world.faults[name];
  if (error !== undefined) throw error;
}

function nextSerial(world) {
  world.newestSerial += 1;
  return world.newestSerial;
}

const command = (work) => ({ execute: async () => work() });

class KyselyHandle {
  #world;
  #label;
  #serial;
  constructor(world, label) {
    this.#world = world;
    this.#label = label;
    this.#serial = label === 'tx' ? nextSerial(world) : 0;
  }
  get serial() {
    return this.#serial;
  }
  get label() {
    return this.#label;
  }
  get isTransaction() {
    return this.#label === 'tx' || this.#world.foreign;
  }
  get fn() {
    return Object.assign((name) => name + '()', { count: (column) => 'count(' + column + ')' });
  }
  async query(statement) {
    this.#world.log.push('query ' + statement);
  }
  connection() {
    const world = this.#world;
    if (world.foreign) {
      throw new Error('calling the connection method for a Transaction is not supported');
    }
    return {
      execute: async (work, options) => {
        world.signals.push(options?.signal);
        await pool(world, options?.signal);
        const held = { open: false };
        try {
          return await work({ startTransaction: () => builder(world, held) });
        } finally {
          if (!held.open) world.released += 1;
          fault(world, 'releaseConnection');
        }
      },
    };
  }
}

function builder(world, held) {
  return {
    execute: async () => {
      world.log.push('begin');
      fault(world, 'begin');
      held.open = true;
      return new KyselyControlled(world, held);
    },
  };
}

class KyselyControlled extends KyselyHandle {
  #world;
  #held;
  constructor(world, held) {
    super(world, 'tx');
    this.#world = world;
    this.#held = held;
  }
  commit() {
    return command(() => {
      this.#world.log.push('commit');
      this.#world.faults.onCommit?.();
      fault(this.#world, 'commit');
      this.#held.open = false;
    });
  }
  rollback() {
    return command(() => {
      this.#world.log.push('rollback');
      this.#held.open = false;
      fault(this.#world, 'rollback');
    });
  }
  savepoint(name) {
    return this.#step('savepoint', 'savepoint ' + name);
  }
  rollbackToSavepoint(name) {
    return this.#step('rollbackToSavepoint', 'rollback to ' + name);
  }
  releaseSavepoint(name) {
    return this.#step('releaseSavepoint', 'release ' + name);
  }
  #step(method, entry) {
    const world = this.#world;
    return command(() => {
      if (world.missing.includes(method)) {
        throw new Error('The \u0060' + method + '\u0060 method is not supported by this driver');
      }
      world.log.push(entry);
      fault(world, method);
    });
  }
}

export const kyselyFake = (world) => new KyselyHandle(world, 'pool');

const rollbackOfHandle = () => {
  throw new Error('rollback');
};

class DrizzleHandle {
  #world;
  #depth;
  #serial;
  constructor(world, depth) {
    this.#world = world;
    this.#depth = depth;
    this.#serial = depth === 0 ? 0 : nextSerial(world);
  }
  get serial() {
    return this.#serial;
  }
  get label() {
    return this.#depth === 0 ? 'pool' : 'tx';
  }
  get rollback() {
    return this.#depth === 0 ? undefined : rollbackOfHandle;
  }
  async query(statement) {
    this.#world.log.push('query ' + statement);
  }
  async transaction(work, ...config) {
    const world = this.#world;
    const child = new this.constructor(world, this.#depth + 1);
    return this.#depth === 0 ? this.#outer(child, work, config) : this.#nested(child, work);
  }
  async #outer(child, work, config) {
    const world = this.#world;
    world.configs.push(config);
    await pool(world);
    world.log.push('begin');
    fault(world, 'begin');
    let value;
    try {
      value = await work(child);
    } catch (thrown) {
      world.log.push('rollback');
      fault(world, 'rollback');
      throw thrown;
    }
    world.log.push('commit');
    world.faults.onCommit?.();
    fault(world, 'commit');
    return value;
  }
  async #nested(child, work) {
    const world = this.#world;
    world.savepoints += 1;
    const name = 'sp' + world.savepoints;
    world.log.push('savepoint ' + name);
    fault(world, 'savepoint');
    let value;
    try {
      value = await work(child);
    } catch (thrown) {
      world.log.push('rollback to ' + name);
      fault(world, 'rollbackToSavepoint');
      throw thrown;
    }
    world.log.push('release ' + name);
    fault(world, 'releaseSavepoint');
    return value;
  }
}

class PgDatabase extends DrizzleHandle {
  static [ENTITY_KIND] = 'PgDatabase';
}
class D1Database extends DrizzleHandle {
  static [ENTITY_KIND] = 'D1Database';
}
class NeonHttpDatabase extends PgDatabase {
  static [ENTITY_KIND] = 'NeonHttpDatabase';
}
class AppPgDatabase extends PgDatabase {
  static [ENTITY_KIND] = 'AppPgDatabase';
}
class AppEdgeDatabase extends D1Database {
  static [ENTITY_KIND] = 'AppEdgeDatabase';
}
class AppHttpDatabase extends NeonHttpDatabase {
  static [ENTITY_KIND] = 'AppHttpDatabase';
}
class OtherDatabase extends DrizzleHandle {
  static [ENTITY_KIND] = 'OtherDatabase';
}

const DRIVERS = {
  pg: AppPgDatabase,
  d1: AppEdgeDatabase,
  neon: AppHttpDatabase,
  other: OtherDatabase,
};

export const drizzleFake = (world, driver = 'pg') => new DRIVERS[driver](world, world.depth);
`;
