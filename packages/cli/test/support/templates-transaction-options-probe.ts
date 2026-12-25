export const OPTIONS_PROBE = String.raw`
import { op, settle } from '@better-effect/core';
import { beginError, boom, commitError, LIBRARIES, play, report, told } from './kit.mjs';

const nestedWith = (library, options) =>
  play(library, {
    act: async ({ ctx, world, transaction, notes }) => {
      const sub = op('sub')(async () => {
        world.log.push('sub');
        return 'inner';
      });
      notes.nested = told(await ctx.use(settle(transaction(sub, options))));
      return 'value';
    },
  });

const throwing = {
  get isolation() {
    throw boom;
  },
};

async function changing(library) {
  const reads = { isolation: 0, readOnly: 0 };
  const options = {
    get isolation() {
      reads.isolation += 1;
      return reads.isolation === 1 ? 'serializable' : 'read committed';
    },
    get readOnly() {
      reads.readOnly += 1;
      return reads.readOnly === 1;
    },
  };
  const played = await play(library, { options });
  return { ...played, reads };
}

const coded = (fields) => Object.assign(new Error('refused by the server'), fields);
const atBegin = (error, options) =>
  play('kysely', { world: { faults: { begin: error } }, options });
const snapshot = { isolation: 'snapshot' };
const readOnly = { readOnly: true };

const REFUSALS = {
  invalidLevel: [new Error('invalid transaction isolation level bogus'), snapshot],
  invalidAccess: [new Error('invalid transaction access mode bogus'), readOnly],
  unknownLevel: [new Error('Unknown isolation level: snapshot'), snapshot],
  postgresSyntax: [coded({ code: '42601' }), snapshot],
  postgresUnsupported: [coded({ code: '0A000' }), readOnly],
  mysqlSyntax: [coded({ errno: 1064, sqlState: '42000' }), snapshot],
  mysqlUnsupported: [coded({ errno: 1235, sqlState: '42000' }), readOnly],
};

const table = {};
for (const library of Object.keys(LIBRARIES)) {
  table[library + ':none'] = () => play(library);
  table[library + ':empty'] = () => play(library, { options: {} });
  table[library + ':both'] = () =>
    play(library, { options: { isolation: 'serializable', readOnly: true } });
  table[library + ':getterThrows'] = () => play(library, { options: throwing });
  table[library + ':changing'] = () => changing(library);
  table[library + ':nestedIsolation'] = () => nestedWith(library, { isolation: 'serializable' });
  table[library + ':nestedReadOnly'] = () => nestedWith(library, { readOnly: false });
  table[library + ':nestedUndefined'] = () => nestedWith(library, { readOnly: undefined });
}
table['drizzle:nestedDeferrable'] = () => nestedWith('drizzle', { deferrable: true });
table['drizzle:nestedBehavior'] = () => nestedWith('drizzle', { behavior: 'immediate' });

const OPTIONS = {
  isolation: { isolation: 'read committed' },
  readOnly: { readOnly: true },
  both: { isolation: 'serializable', readOnly: true },
  deferrable: { deferrable: true },
  behavior: { behavior: 'immediate' },
  none: {},
};
for (const driver of ['pg', 'mysql', 'sqlite', 'other']) {
  for (const [id, options] of Object.entries(OPTIONS)) {
    table['drizzle:' + driver + ':' + id] = () => play('drizzle', { driver, options });
  }
}

for (const [id, [error, options]] of Object.entries(REFUSALS)) {
  table['kysely:' + id] = async () => {
    const played = await atBegin(error, options);
    return { ...played, sameError: played.message === error.message };
  };
}
table['kysely:exactError'] = () =>
  atBegin(Object.assign(beginError, { code: '0A000' }), snapshot);
table['kysely:serverWithoutOption'] = () => atBegin(coded({ code: '42601' }), {});
table['kysely:lostWithOption'] = () => atBegin(commitError, readOnly);
table['kysely:uncodedWithOption'] = () =>
  atBegin(new Error('Connection terminated unexpectedly'), readOnly);

const sqlite = { supportsMultipleConnections: false, supportsOutput: false };
const mssql = { supportsMultipleConnections: true, supportsOutput: true };
const dropped = (adapter, options) => play('kysely', { world: { adapter }, options });
table['kysely:sqliteIsolation'] = () => dropped(sqlite, { isolation: 'serializable' });
table['kysely:sqliteReadOnly'] = () => dropped(sqlite, { readOnly: true });
table['kysely:sqliteReadWrite'] = () => dropped(sqlite, { readOnly: false });
table['kysely:mssqlReadOnly'] = () => dropped(mssql, { readOnly: true });
table['kysely:sqliteNone'] = () => dropped(sqlite, undefined);
table['kysely:mssqlIsolation'] = () => dropped(mssql, { isolation: 'serializable' });
await report(table);
`;
