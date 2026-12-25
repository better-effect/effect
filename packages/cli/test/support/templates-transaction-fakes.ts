export const FAKES = String.raw`
const ENTITY_KIND = Symbol.for('drizzle:entityKind');

export function createWorld(settings = {}) {
  let open;
  const world = {
    log: [],
    faults: { ...settings.faults },
    adapter: settings.adapter ?? { supportsMultipleConnections: true, supportsOutput: false },
    missing: settings.missing ?? [],
    foreign: settings.foreign === true,
    released: 0,
    connections: 0,
    savepoints: 0,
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

const command = (work) => ({ execute: async () => work() });

class KyselyHandle {
  #world;
  #label;
  constructor(world, label) {
    this.#world = world;
    this.#label = label;
  }
  get label() {
    return this.#label;
  }
  get isTransaction() {
    return this.#label === 'tx' || this.#world.foreign;
  }
  getExecutor() {
    return { adapter: this.#world.adapter };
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
        world.connections += 1;
        world.signals.push(options?.signal);
        await pool(world, options?.signal);
        const held = { open: false };
        try {
          return await work({ startTransaction: () => builder(world, held, {}) });
        } finally {
          if (!held.open) world.released += 1;
          fault(world, 'releaseConnection');
        }
      },
    };
  }
}

function builder(world, held, chosen) {
  return {
    setIsolationLevel: (isolation) => builder(world, held, { ...chosen, isolation }),
    setAccessMode: (accessMode) => builder(world, held, { ...chosen, accessMode }),
    execute: async () => {
      if (chosen.isolation !== undefined) world.log.push('isolation ' + chosen.isolation);
      if (chosen.accessMode !== undefined) world.log.push('access ' + chosen.accessMode);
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

class DrizzleHandle {
  #world;
  #depth;
  constructor(world, depth) {
    this.#world = world;
    this.#depth = depth;
  }
  get label() {
    return this.#depth === 0 ? 'pool' : 'tx';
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
class MySqlDatabase extends DrizzleHandle {
  static [ENTITY_KIND] = 'MySqlDatabase';
}
class BaseSQLiteDatabase extends DrizzleHandle {
  static [ENTITY_KIND] = 'BaseSQLiteDatabase';
}
class D1Database extends BaseSQLiteDatabase {
  static [ENTITY_KIND] = 'D1Database';
}
class NeonHttpDatabase extends PgDatabase {
  static [ENTITY_KIND] = 'NeonHttpDatabase';
}
class OtherDatabase extends DrizzleHandle {
  static [ENTITY_KIND] = 'OtherDatabase';
}
class AppD1Database extends D1Database {}
class AppNeonDatabase extends NeonHttpDatabase {}

const DRIVERS = {
  pg: PgDatabase,
  mysql: MySqlDatabase,
  sqlite: BaseSQLiteDatabase,
  d1: AppD1Database,
  neon: AppNeonDatabase,
  other: OtherDatabase,
};

export const drizzleFake = (world, driver = 'pg') => new DRIVERS[driver](world, 0);
`;
