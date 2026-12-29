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

interface Ran {
  readonly name: string;
  readonly source: string;
  readonly check: string;
  readonly output: readonly string[];
  readonly closed?: number;
}

const throwingSource = (operand: string, extra = ''): string => `${HEAD}const rt = ${CREATED};
const before = new Error('before');
const get = (): Effect.Effect<number> => {
  throw before;
};
const later = async (): Promise<Effect.Effect<number>> => {
  throw before;
};
${extra}export const factories = [get, later];
export const promised = async () => {
  try {
    const pending = rt.runPromise(${operand});
    await pending.catch(() => undefined);
    return 'lost';
  } catch (error) {
    return error === before ? 'before' : 'different';
  }
};
export const exited = async () => {
  try {
    await rt.runPromiseExit(${operand});
    return 'lost';
  } catch (error) {
    return error === before ? 'before' : 'different';
  }
};
`;

const CHECK_THROWING = `import { exited, promised } from './sample.ts';
console.log(JSON.stringify([await promised(), await exited()]));
`;

const hiddenSymbol = (holder: string): string => `${HEAD}${holder}
const Symbol = { asyncDispose: 'different' };
export const label = Symbol.asyncDispose;
export const first = async () => {
  await rt.dispose();
  return 'closed';
};
export const second = async (Symbol: string) => {
  await rt.dispose();
  return Symbol;
};
`;

const CHECK_CLOSED = `import { first, second } from './sample.ts';
console.log(JSON.stringify([await first(), await second('closed')]));
`;

const LIVE_TASK = `Object.defineProperty(globalThis, 'liveTask', {
  get: () => {
    throw before;
  },
});
`;

const RAN: readonly Ran[] = [
  {
    name: '[RTC-207] a throw while the operand is built reaches the catch around both runs @DL-294',
    source: throwingSource('get()'),
    check: CHECK_THROWING,
    output: ['before', 'before'],
  },
  {
    name: '[RTC-208] a rejection while the operand is awaited reaches the catch around both runs @DL-294',
    source: throwingSource('await later()'),
    check: CHECK_THROWING,
    output: ['before', 'before'],
  },
  {
    name: '[RTC-248] a global that throws when it is read reaches the catch around both runs @DL-294',
    source: throwingSource(
      'liveTask',
      `${LIVE_TASK}declare global {\n  var liveTask: Effect.Effect<number>;\n}\n`,
    ),
    check: CHECK_THROWING,
    output: ['before', 'before'],
  },
  {
    name: '[RTC-249] an ambient constant that throws when it is read reaches the catch around both runs @DL-294',
    source: throwingSource(
      'liveTask',
      `${LIVE_TASK}declare const liveTask: Effect.Effect<number>;\n`,
    ),
    check: CHECK_THROWING,
    output: ['before', 'before'],
  },
  {
    name: '[RTC-209] a runtime closes where the file and a parameter hide Symbol @DL-294',
    source: hiddenSymbol(`const rt = ${CREATED};`),
    check: CHECK_CLOSED,
    output: ['closed', 'closed'],
    closed: 2,
  },
  {
    name: '[RTC-210] a handle of a local factory closes where Symbol is hidden @DL-294',
    source: hiddenSymbol(`${FACTORY}\n${HOLDER}`),
    check: CHECK_CLOSED,
    output: ['closed', 'closed'],
    closed: 2,
  },
];

const FAILING = 'declare function task(id: string): Effect.Effect<number, Boom>;';
const SAFE = 'declare function task(id: number): Effect.Effect<number, never>;';
const HIDDEN_TYPE = "type ReturnType = string;\nexport const label: ReturnType = 'a';";

const overloaded = (...rows: readonly string[]): string =>
  `${HEAD}${rows.join('\n')}\nconst rt = ${CREATED};\n${typedRuns('rt').replaceAll('load(id)', 'task(id)')}`;

const OVERLOADED: readonly (readonly [name: string, source: string])[] = [
  [
    '[RTC-211] the errors come from the overload that the call selects @DL-294',
    overloaded(FAILING, SAFE),
  ],
  [
    '[RTC-216][regression] the errors of the last overload type-check @DL-294',
    overloaded(SAFE, FAILING),
  ],
  [
    '[RTC-217] the selected overload gives the errors in a file that declares ReturnType @DL-294',
    overloaded(HIDDEN_TYPE, FAILING, SAFE),
  ],
];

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

async function printed(dir: string, check: string): Promise<unknown> {
  await writeFile(join(dir, 'src/check.ts'), check);
  const { stdout } = await run(
    process.execPath,
    ['--conditions=@better-effect/source', 'src/check.ts'],
    { cwd: dir, timeout: 20_000 },
  );
  return JSON.parse(stdout);
}

async function expectFirstValue({ dir, text }: Migrated): Promise<void> {
  expect(text).not.toContain('rt.runPromise');
  expect(await printed(dir, CHECK_ORDER)).toStrictEqual([1, 1]);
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
    '[RTC-111] [regression] a runtime named use type-checks after both rewrites @DL-294',
    async () => {
      const { text } = await expectTyped(`${HEAD}const use = ${CREATED};\n${typedRuns('use')}`);
      expect(text.split('await useOp(use)')).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-112] [regression] a handle of a local factory named use type-checks after both rewrites @DL-294',
    async () => {
      const { text } = await expectTyped(
        `${HEAD}${FACTORY}\nconst use = build();\n${typedRuns('use')}`,
      );
      expect(text.split('await useOp(use)')).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-171] [regression] a factory with a non-null assertion type-checks after the rewrite with its runs @DL-294',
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
    '[RTC-118] [regression] a client that is not a runtime stays when a parameter with its name is disposed @DL-294',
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
      expect(text.split('ErrorOf<typeof effect>')).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const { name, source, check, output, closed = 0 } of RAN) {
    it(
      name,
      async () => {
        const { dir, text } = await expectTyped(source);
        expect(text).not.toContain('rt.runPromise');
        expect(text.split('await rt[globalThis.Symbol.asyncDispose]();')).toHaveLength(closed + 1);
        expect(await printed(dir, check)).toStrictEqual(output);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [name, source] of OVERLOADED) {
    it(
      name,
      async () => {
        const { text } = await expectTyped(source);
        expect(text).not.toContain('rt.runPromise');
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
});
