import { afterAll, describe, expect, it } from '@rstest/core';
import { CREATED, FACTORY, HEAD, HOLDER, findingsOf, migrate } from './support/managed-runtime.ts';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';

afterAll(cleanupProjects);

const CACHE_HEAD = HEAD.replace('{ Context,', '{ Cache, Context,');
const DECLARED = `const rt = ${CREATED};`;
const WIRED =
  "const rt = wire({ store: (): Store => ({ get: (id: string) => id.length }) }, { onBuildFailure: 'keep' });";
const MAKE = 'Cache.make({ lookup: (key: string) => load(key), capacity: 10 })';
const MAKE_WITH = 'Cache.makeWith((key: string) => load(key), { capacity: 10 })';
const NO_TTL = 'Cache.make({ lookup: (key: string) => load(key), timeToLive: ttlOf() })';
const MEMO = 'memo((key: string) => load(key), { key: (key) => key, capacity: 10 })';
const CONVERTED = `export const c = ${MEMO};`;
const READ = "export const first = rt.runPromise(Cache.get(c, 'a'));";
const READ_AFTER =
  "export const first = run(((effect) => op<{ errors: ErrorOf<ReturnType<typeof c>> }>('sample_L11')(async ({ use }) => use(provide(effect, await use(rt)))))(c('a')), {}).then(unwrap);";
const CORE = "import { op, provide } from '@better-effect/core';";
const ignored = (binding: string, name: string): string =>
  `export const c = ((effect) => op('c')(async ({ use, ${binding} }) => use(provide(${name}, deps))))(Effect.flatMap(${MAKE}, (cache) => cache));`;
const SHAPE = 'migrate-cache/fallbackCacheShape';
const PENDING = 'migrate-combinators/pendingInner';
const LAYER = 'migrate-services/fallbackLayer';
const MEMBER = 'migrate-services/fallbackRuntimeMember';
const RUN_SYNC = ['`ManagedRuntime.runSync`'];

interface Migration {
  readonly name: string;
  readonly rows: readonly string[];
  readonly output?: readonly string[];
  readonly findings?: readonly string[];
  readonly members?: readonly string[];
}

const synced = (construction: string, receiver = 'rt'): string =>
  `export const c = ${receiver}.runSync(${construction});`;

const hidden = (name: string, construction: string, findings = [SHAPE]): Migration => {
  const row = `export const other = (rt: any) => rt.runSync(${construction});`;
  return { name, rows: [DECLARED, row], output: [WIRED, row], findings };
};

const MIGRATIONS: readonly Migration[] = [
  {
    name: '[RTC-220][regression] a runSync over Cache.make becomes the memo and the runtime is rewritten @DL-294',
    rows: [DECLARED, synced(MAKE)],
    output: [WIRED, CONVERTED],
  },
  {
    name: '[RTC-221][regression] a runSync over Cache.makeWith becomes the memo and the runtime is rewritten @DL-294',
    rows: [DECLARED, synced(MAKE_WITH)],
    output: [WIRED, CONVERTED],
  },
  {
    name: '[RTC-222] a read after a runSync over Cache.make runs over the wire handle @DL-294',
    rows: [DECLARED, synced(MAKE), READ],
    output: [WIRED, CONVERTED, READ_AFTER],
  },
  {
    name: '[RTC-223] a read after a runSync over Cache.makeWith runs over the wire handle @DL-294',
    rows: [DECLARED, synced(MAKE_WITH), READ],
    output: [WIRED, CONVERTED, READ_AFTER],
  },
  {
    name: '[RTC-224][regression] a runSync over Effect.map of a construction becomes the callback over the memo @DL-294',
    rows: [DECLARED, synced(`Effect.map(${MAKE}, (cache) => cache)`)],
    output: [WIRED, `export const c = ((cache) => cache)(${MEMO});`],
  },
  {
    name: '[RTC-225] a runSync over Cache.make on a factory handle stays and is reported @DL-294',
    rows: [FACTORY, HOLDER, synced(MAKE)],
    findings: [SHAPE, LAYER, MEMBER],
    members: RUN_SYNC,
  },
  {
    name: '[RTC-226] a runSync over Cache.makeWith on a factory handle stays and is reported @DL-294',
    rows: [FACTORY, HOLDER, synced(MAKE_WITH)],
    findings: [SHAPE, LAYER, MEMBER],
    members: RUN_SYNC,
  },
  {
    name: '[RTC-227][regression] a runSync over Cache.make on a factory call stays and is reported @DL-294',
    rows: [FACTORY, synced(MAKE, 'build()')],
    findings: [SHAPE, LAYER, MEMBER],
    members: RUN_SYNC,
  },
  {
    name: '[RTC-228][regression] a runSync over Cache.make on ManagedRuntime.make stays and is reported @DL-294',
    rows: [synced(MAKE, CREATED)],
    findings: [SHAPE, LAYER, MEMBER],
    members: RUN_SYNC,
  },
  {
    name: '[RTC-229] a runSync over a construction that has no memo form stays and is reported @DL-294',
    rows: ["const ttlOf = () => '1 minute';", DECLARED, synced(NO_TTL)],
    findings: ['migrate-cache/fallbackTtl', MEMBER],
    members: RUN_SYNC,
  },
  {
    name: '[RTC-230] a runFork over Cache.make on a declared runtime stays and is reported @DL-294',
    rows: [DECLARED, `export const c = rt.runFork(${MAKE});`],
    findings: [SHAPE, MEMBER],
    members: ['`ManagedRuntime.runFork`'],
  },
  hidden(
    '[RTC-274] a runSync over Cache.make on a parameter that hides the runtime stays @DL-294',
    MAKE,
  ),
  hidden(
    '[RTC-275] a runSync over Cache.makeWith on a parameter that hides the runtime stays @DL-294',
    MAKE_WITH,
  ),
  hidden(
    '[RTC-276] a runSync over a mapped Cache.make on a parameter that hides the runtime stays @DL-294',
    `Effect.map(${MAKE}, (cache) => cache)`,
    [SHAPE, PENDING],
  ),
  hidden(
    '[RTC-277] a runSync over a mapped Cache.makeWith on a parameter that hides the runtime stays @DL-294',
    `Effect.map(${MAKE_WITH}, (cache) => cache)`,
    [SHAPE, PENDING],
  ),
  {
    name: '[RTC-278][regression] a flatMap that a wrapper captures and then hides stays and is reported @DL-294',
    rows: [CORE, ignored('effect', 'effect')],
    output: [ignored('effect: effect2', 'effect2')],
    findings: [SHAPE, PENDING],
  },
];

async function expectMigrated({
  rows,
  output = rows,
  findings = [],
  members = [],
}: Migration): Promise<void> {
  const expected = `${output.join('\n')}\n`;
  const { text, result } = await migrate(`${CACHE_HEAD}${rows.join('\n')}\n`);
  expect(text.slice(-expected.length)).toBe(expected);
  expect(findingsOf(result).toSorted()).toStrictEqual(findings);
  const reported = result.residual.filter((site) => site.messageID === 'fallbackRuntimeMember');
  expect(reported.map((site) => site.message.split(' ')[0])).toStrictEqual(members);
}

describe('codemod over a cache construction inside a managed runtime call', () => {
  for (const migration of MIGRATIONS) {
    it(
      migration.name,
      async () => {
        await expectMigrated(migration);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
});
