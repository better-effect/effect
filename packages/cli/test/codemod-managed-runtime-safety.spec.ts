import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from '@rstest/core';
import { CREATED, FACTORY, HEAD, HOLDER, findingsOf, migrate } from './support/managed-runtime.ts';
import type { Migrated } from './support/managed-runtime.ts';
import { cleanupProjects, PIPELINE_TEST_TIMEOUT_MS, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

const run = promisify(execFile);
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const typedRuns = (
  handle: string,
): string => `export const get = async (id: string) => await ${handle}.runPromise(load(id));
export const read = async (id: string) => {
  const exit = await ${handle}.runPromiseExit(load(id));
  return Exit.isSuccess(exit) ? exit.value : 0;
};
`;

interface Order {
  readonly name: string;
  readonly prelude: string;
  readonly first: string;
  readonly second: string;
  readonly operand: string;
}

const orderSource = ({ prelude, first, second, operand }: Order): string => `${HEAD}${prelude}
const rt = ${CREATED};
const opts = () => {
  ${second};
  return { signal: new AbortController().signal };
};
export const get = async () => {
  ${first};
  return await rt.runPromise(${operand}, opts());
};
export const read = async () => {
  ${first};
  const exit = await rt.runPromiseExit(${operand}, opts());
  return Exit.isSuccess(exit) ? exit.value : 0;
};
`;

const REPLACED = { first: "replace(load('a'))", second: "replace(load('long'))" };

const ORDERS: readonly Order[] = [
  {
    name: '[RTC-150] an imported name is read before the options, in both runs @DL-294',
    prelude: "import { current, replace } from './state.ts';",
    operand: 'current',
    ...REPLACED,
  },
  {
    name: '[RTC-151] a name that is imported under another name is read before the options, in both runs @DL-294',
    prelude: "import { current as task, replace } from './state.ts';",
    operand: 'task',
    ...REPLACED,
  },
  {
    name: '[RTC-152] a default import is read before the options, in both runs @DL-294',
    prelude: "import task, { replace } from './state.ts';",
    operand: 'task',
    ...REPLACED,
  },
  {
    name: '[RTC-153] a global that the file does not declare is read before the options, in both runs @DL-294',
    prelude:
      "const replace = (value: unknown) => {\n  Reflect.set(globalThis, 'liveTask', value);\n};",
    operand: 'liveTask',
    ...REPLACED,
  },
  {
    name: '[RTC-154][regression] a constant of the file gives its value to both runs @DL-294',
    prelude: "const task = load('a');\nconst replace = (value: unknown) => value;",
    operand: 'task',
    ...REPLACED,
  },
];

const KEY_ORDER: Order = {
  name: '[RTC-110] an operand is evaluated once and before the options, in both runs @DL-294',
  prelude: "let key = 'a';",
  first: "key = 'a'",
  second: "key = 'long'",
  operand: 'load(key)',
};

const STATE = `export let current: any;
export const replace = (value: any) => {
  current = value;
};
export { current as default };
`;

const CHECK_ORDER = `import { get, read } from './sample.ts';
console.log(JSON.stringify([await get(), await read()]));
`;

const CLIENT = `export const build = () => ({
  runPromise: async (id: string) => id,
  runPromiseExit: async (id: string) => id,
  dispose: () => undefined,
});
`;

async function expectTyped(source: string): Promise<Migrated> {
  const migrated = await migrate(source);
  expect(migrated.text).not.toContain("from 'effect'");
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    migrated.dir,
  );
  expect(ran.stdout + ran.stderr).toBe('');
  expect(ran.code).toBe(0);
  return migrated;
}

async function expectFirstValue({ dir, text }: Migrated): Promise<void> {
  expect(text).not.toContain('rt.runPromise');
  await writeFile(join(dir, 'src/check.ts'), CHECK_ORDER);
  const { stdout } = await run(
    process.execPath,
    ['--conditions=@better-effect/source', 'src/check.ts'],
    { cwd: dir, timeout: 20_000 },
  );
  expect(JSON.parse(stdout)).toStrictEqual([1, 1]);
}

describe('codemod over a managed runtime and its consumers', () => {
  it(
    KEY_ORDER.name,
    async () => {
      await expectFirstValue(await expectTyped(orderSource(KEY_ORDER)));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const order of ORDERS) {
    it(
      order.name,
      async () => {
        await expectFirstValue(await migrate(orderSource(order), { 'src/state.ts': STATE }));
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[RTC-111] a runtime named use type-checks after both rewrites @DL-294',
    async () => {
      const { text } = await expectTyped(`${HEAD}const use = ${CREATED};\n${typedRuns('use')}`);
      expect(text.split('await useOp(use)')).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-112] a handle of a local factory named use type-checks after both rewrites @DL-294',
    async () => {
      const { text } = await expectTyped(
        `${HEAD}${FACTORY}\nconst use = build();\n${typedRuns('use')}`,
      );
      expect(text.split('await useOp(use)')).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-171] a factory with a non-null assertion type-checks after the rewrite with its runs @DL-294',
    async () => {
      const { text, result } = await expectTyped(
        `${HEAD}const build = () => ${CREATED}!;\n${HOLDER}\n${typedRuns('rt')}`,
      );
      expect(text).not.toContain('rt.runPromise');
      expect(findingsOf(result)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-118] a client that is not a runtime stays when a parameter with its name is disposed @DL-294',
    async () => {
      const source = `import { build } from './client.ts';
const rt = build();
export const go = async () => [await rt.runPromise('a'), await rt.runPromiseExit('b')];
export const stop = (rt: { readonly dispose: () => void }) => {
  rt.dispose();
};
`;
      const { text, result } = await migrate(source, { 'src/client.ts': CLIENT });
      expect(text).toBe(source);
      expect(findingsOf(result)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-119] a file that declares ReturnType type-checks after both rewrites @DL-294',
    async () => {
      const { text } = await expectTyped(
        `${HEAD}type ReturnType = string;\nexport const label: ReturnType = 'a';\nconst rt = ${CREATED};\n${typedRuns('rt')}`,
      );
      expect(text.split('infer R ? R : never')).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
