export const KIT = String.raw`
import { idempotent, NamedError, op, run } from '@better-effect/core';
import { createWorld, drizzleFake, kyselyFake } from './fakes.mjs';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';

export const LIBRARIES = {
  kysely: { transaction: kysely, database: kyselyFake },
  drizzle: { transaction: drizzle, database: drizzleFake },
};

class Refused extends NamedError('Refused') {}

export const reason = new Error('stop');
export const refused = new Refused({ message: 'refused' });
export const boom = new Error('boom');
export const cleanup = new Error('cleanup');
export const commitError = Object.assign(new Error('connection lost'), { code: '08006' });
export const releaseError = new Error('release failed');

const KNOWN = new Map([
  [reason, 'reason'],
  [refused, 'refused'],
  [boom, 'boom'],
  [cleanup, 'cleanup'],
  [commitError, 'commitError'],
  [releaseError, 'releaseError'],
]);

export const label = (value) => KNOWN.get(value) ?? (value instanceof Error ? value.name : value);

const endingValue = (result) => {
  if (result.kind === 'ok') return result.value;
  if (result.kind === 'failure') return result.error;
  return result.kind === 'defect' ? result.defect : result.reason;
};

export function told(result) {
  const value = endingValue(result);
  const errors = result.errors ?? [];
  return {
    kind: result.kind,
    value: label(value),
    name: value?.name,
    message: value?.message,
    causeIs: label(value?.cause),
    causeMessage: value?.cause?.message,
    errors: errors.map(label),
    errorCauses: errors.map((error) => label(error?.cause)),
  };
}

export async function ticks() {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

export function attempt(read) {
  try {
    read();
    return 'read';
  } catch (error) {
    return error instanceof Error ? error.message : 'thrown';
  }
}

export async function play(library, setup = {}) {
  const { transaction, database } = LIBRARIES[library];
  const world = createWorld(setup.world);
  const controller = new AbortController();
  const notes = {};
  const body = op('body')(async (ctx) => {
    world.log.push('body');
    if (setup.act === undefined) return 'value';
    return await setup.act({ ctx, world, controller, transaction, notes });
  });
  const waits = [];
  const clock = {
    now: () => 0,
    sleep: async (ms, options) => {
      waits.push(ms);
      options?.signal?.throwIfAborted();
    },
  };
  const db = database(world, setup.driver);
  const result = await run(
    transaction(idempotent(body)),
    { db },
    { signal: controller.signal, clock, random: () => 1 },
  );
  return {
    ...told(result),
    ...notes,
    waits,
    log: world.log,
    configs: world.configs,
    released: world.released,
    connections: world.connections,
  };
}

export async function report(table) {
  const results = {};
  for (const [id, scenario] of Object.entries(table)) {
    try {
      results[id] = await scenario();
    } catch (error) {
      results[id] = { crashed: String(error) };
    }
  }
  process.stdout.write(JSON.stringify(results));
  process.exit(0);
}
`;
