import { afterAll, describe, expect, it } from '@rstest/core';
import { CREATED, FACTORY, HEAD, HOLDER, findingsOf, migrate } from './support/managed-runtime.ts';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';

afterAll(cleanupProjects);

const LAYER_FINDING = 'migrate-services/fallbackLayer';
const MEMBER_FINDING = 'migrate-services/fallbackRuntimeMember';
const RUNS = `export const go = async () => {
  await rt.runPromise(load('a'));
  await rt.runPromiseExit(load('b'));
};`;
const ALIASED = [HOLDER, 'const next = rt;', RUNS];

interface Kept {
  readonly name: string;
  readonly rows: readonly string[];
  readonly findings?: readonly string[];
}

async function expectKept({ rows, findings = [LAYER_FINDING] }: Kept): Promise<void> {
  const kept = `${rows.join('\n')}\n`;
  const { text, result } = await migrate(HEAD + kept);
  expect(text.slice(-kept.length)).toBe(kept);
  expect(findingsOf(result)).toStrictEqual(findings);
}

const SUPPORTED = `${RUNS}
export const stop = async () => {
  await rt.dispose();
};`;
const OPTIONAL_FACTORY = FACTORY.replace('ManagedRuntime.make', 'ManagedRuntime?.make');

const KEPT: readonly Kept[] = [
  {
    name: '[RTC-244][regression] a factory behind an assertion stays with only supported calls @DL-294',
    rows: [FACTORY, 'const rt = build!();', SUPPORTED],
  },
  {
    name: '[RTC-245][regression] a factory behind satisfies stays with only supported calls @DL-294',
    rows: [FACTORY, 'const rt = (build satisfies unknown)();', SUPPORTED],
  },
  {
    name: '[RTC-246][regression] an optional call of a factory stays with only supported calls @DL-294',
    rows: [FACTORY, 'const rt = build?.();', SUPPORTED],
  },
  {
    name: '[RTC-247] a factory with an optional make stays with only supported calls @DL-294',
    rows: [OPTIONAL_FACTORY, HOLDER, SUPPORTED],
  },
  {
    name: '[RTC-212] a factory that can end without a runtime stays with its optional run @DL-294',
    rows: [
      `function build() { if (load.length > 0) return ${CREATED}; }`,
      HOLDER,
      "export const go = async () => await rt?.runPromise(load('a'));",
    ],
  },
  {
    name: '[RTC-213] a factory behind an assertion keeps its report and the report of each call @DL-294',
    rows: [
      FACTORY,
      "build!().runFork(load('a'));",
      'const rt = build!();',
      "rt.runSync(load('b'));",
    ],
    findings: [LAYER_FINDING, MEMBER_FINDING, MEMBER_FINDING],
  },
  {
    name: '[RTC-214] a runtime that a factory returns through a variable keeps every report @DL-294',
    rows: [
      `function build() { const inner = ${CREATED}; return inner; }`,
      HOLDER,
      "rt.runFork(load('a'));",
    ],
    findings: [LAYER_FINDING, MEMBER_FINDING],
  },
  {
    name: '[RTC-215] a run of the global use is reported and the runtime stays @DL-294',
    rows: [
      `const rt = ${CREATED};`,
      'export const all = [rt.runPromise(use), rt.runPromiseExit(use.task)];',
    ],
    findings: [MEMBER_FINDING, MEMBER_FINDING],
  },
  {
    name: '[RTC-174] two unmapped calls keep both reports and the factory report @DL-294',
    rows: [FACTORY, HOLDER, "rt.runSync(load('a'));", "rt.runFork(load('b'));"],
    findings: [LAYER_FINDING, MEMBER_FINDING, MEMBER_FINDING],
  },
  {
    name: '[RTC-175] passing the exit to a function keeps its report and the factory report @DL-294',
    rows: [
      FACTORY,
      HOLDER,
      "const exit = await rt.runPromiseExit(load('a'));",
      'console.log(exit);',
    ],
    findings: [LAYER_FINDING, 'migrate-services/fallbackExitUsage'],
  },
  {
    name: '[RTC-176] bare module members get manual advice for all three instance methods @DL-294',
    rows: [
      'export const start = ManagedRuntime.runPromise;',
      'export const finish = ManagedRuntime.runPromiseExit;',
      'export const close = ManagedRuntime.dispose;',
    ],
    findings: [
      'migrate-imports/fallbackMember',
      'migrate-imports/fallbackMember',
      'migrate-imports/fallbackMember',
    ],
  },
  {
    name: '[RTC-113] a second name of a handle keeps the factory and its runs @DL-294',
    rows: [FACTORY, ...ALIASED],
  },
  {
    name: '[RTC-114] a computed disposal keeps the factory and its runs @DL-294',
    rows: [FACTORY, HOLDER, RUNS, 'export const stop = () => rt[Symbol.asyncDispose]();'],
  },
  {
    name: '[RTC-115] a type query of a handle keeps the factory and its runs @DL-294',
    rows: [FACTORY, HOLDER, RUNS, 'export type Client = typeof rt;'],
  },
  {
    name: '[RTC-116] a handle that is an argument keeps the factory and its runs @DL-294',
    rows: [FACTORY, HOLDER, RUNS, 'export const kept = [rt].map((one) => one);'],
  },
  {
    name: '[RTC-117] a blocked second holder keeps the factory and the runs of the first @DL-294',
    rows: [
      FACTORY,
      HOLDER,
      RUNS,
      'export const other = () => {',
      '  const rt = build();',
      '  return [rt];',
      '};',
    ],
  },
  {
    name: '[RTC-120] each call with no counterpart is in the report when the runtime shares its declaration @DL-294',
    rows: [
      `const n = 1, rt = ${CREATED};`,
      "export const all = [n, rt.runSync(load('a')), rt.runSyncExit(load('a')), rt.runFork(load('a')), rt.runCallback(load('a'))];",
    ],
    findings: [LAYER_FINDING, MEMBER_FINDING, MEMBER_FINDING, MEMBER_FINDING, MEMBER_FINDING],
  },
  {
    name: '[RTC-155] a factory with a non-null assertion stays with its blocked handle @DL-294',
    rows: [`const build = () => ${CREATED}!;`, ...ALIASED],
  },
  {
    name: '[RTC-156] a factory with satisfies stays with its blocked handle @DL-294',
    rows: [`const build = () => ${CREATED} satisfies unknown;`, ...ALIASED],
  },
  {
    name: '[RTC-157] a factory with a cast stays with its blocked handle @DL-294',
    rows: [`const build = () => ${CREATED} as any;`, ...ALIASED],
  },
  {
    name: '[RTC-158] a factory with two returns stays with its blocked handle @DL-294',
    rows: [
      `function build() { if (load.length > 0) return ${CREATED}; return ${CREATED}; }`,
      ...ALIASED,
    ],
    findings: [LAYER_FINDING, LAYER_FINDING],
  },
  {
    name: '[RTC-159] a factory with a conditional stays with its blocked handle @DL-294',
    rows: [`const build = () => load.length > 0 ? ${CREATED} : ${CREATED};`, ...ALIASED],
    findings: [LAYER_FINDING, LAYER_FINDING],
  },
  {
    name: '[RTC-160] a runtime that a hook assigns stays with its runs @DL-294',
    rows: [
      'let rt: ManagedRuntime.ManagedRuntime<Store, never>;',
      `export const start = () => { rt = ${CREATED}; };`,
      RUNS,
    ],
    findings: ['migrate-imports/fallbackManagedRuntime', LAYER_FINDING],
  },
];

interface Direct {
  readonly name: string;
  readonly member: string;
  readonly factory?: string;
}

const DIRECT: readonly Direct[] = [
  {
    name: '[RTC-161] a runSync on a runtime that no name holds is reported @DL-294',
    member: 'runSync',
  },
  {
    name: '[RTC-162] a runSyncExit on a runtime that no name holds is reported @DL-294',
    member: 'runSyncExit',
  },
  {
    name: '[RTC-163] a runFork on a runtime that no name holds is reported @DL-294',
    member: 'runFork',
  },
  {
    name: '[RTC-164] a runCallback on a runtime that no name holds is reported @DL-294',
    member: 'runCallback',
  },
  {
    name: '[RTC-165] an unknown member of a runtime that no name holds is reported @DL-294',
    member: 'unknownMember',
  },
  {
    name: '[RTC-166] a runSync on a call of the factory is reported @DL-294',
    member: 'runSync',
    factory: FACTORY,
  },
  {
    name: '[RTC-167] a runSyncExit on a call of the factory is reported @DL-294',
    member: 'runSyncExit',
    factory: FACTORY,
  },
  {
    name: '[RTC-168] a runFork on a call of the factory is reported @DL-294',
    member: 'runFork',
    factory: FACTORY,
  },
  {
    name: '[RTC-169] a runCallback on a call of the factory is reported @DL-294',
    member: 'runCallback',
    factory: FACTORY,
  },
  {
    name: '[RTC-170] an unknown member of a call of the factory is reported @DL-294',
    member: 'unknownMember',
    factory: FACTORY,
  },
];

const messageFor = (member: string): string =>
  `\`ManagedRuntime.${member}\` has no automatic migration. Fix: Rewrite it by hand: build one module-level \`wire(map)\` and run each op with \`run(op, deps)\` over the deps it builds (DL-221); see \`#runtime-lazy\``;

async function expectReported({ member, factory }: Direct): Promise<void> {
  const receiver = factory === undefined ? CREATED : 'build()';
  const call = `export const out = ${receiver}.${member}(load('a'));\n`;
  const kept = factory === undefined ? call : `${factory}\n${call}`;
  const { text, result } = await migrate(HEAD + kept);
  expect(text.slice(-kept.length)).toBe(kept);
  expect(findingsOf(result).toSorted()).toStrictEqual([LAYER_FINDING, MEMBER_FINDING]);
  const reported = result.residual.filter((site) => site.messageID === 'fallbackRuntimeMember');
  expect(reported.map((site) => site.message)).toStrictEqual([messageFor(member)]);
}

describe('codemod over a managed runtime that stays', () => {
  for (const kept of KEPT) {
    it(
      kept.name,
      async () => {
        await expectKept(kept);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const direct of DIRECT) {
    it(
      direct.name,
      async () => {
        await expectReported(direct);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
});
