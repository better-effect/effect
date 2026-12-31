import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { NamedError, panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import type { Ports } from '../src/ports.ts';
import type { ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const ID = 'src/migrated/rational.ts';
const DURATION_ID = 'src/migrated/duration.ts';
const SPEC = "'./migrated/rational.ts'";
const ADD = `import { addFractions } from ${SPEC};\nexport const add = addFractions;\n`;
const MULTIPLY = `import { multiplyFractions } from ${SPEC};\nexport const multiply = multiplyFractions;\n`;
const EVERYTHING = `import * as fractions from ${SPEC};\nexport const all = fractions;\n`;
const ALL_NAMES: readonly string[] = [
  'absFraction',
  'addFractions',
  'areFractionsEqual',
  'divideFractions',
  'fractionFromBigInt',
  'isFractionGreaterThan',
  'isFractionGreaterThanOrEqualTo',
  'isFractionLessThan',
  'isFractionLessThanOrEqualTo',
  'isFractionZero',
  'makeFraction',
  'multiplyFractions',
  'negateFraction',
  'nthRootOfFraction',
  'powFraction',
  'signOfFraction',
  'subtractFractions',
];

afterAll(cleanupProjects);

class DeniedError extends NamedError('DeniedError')<{
  readonly message: string;
  readonly code: string;
}> {}

const denied = async (code = 'EACCES'): Promise<never> =>
  Promise.reject(new DeniedError({ message: 'denied', code }));

interface Watched {
  readonly ports: Ports;
  readonly listed: string[];
  readonly read: string[];
  readonly written: string[];
}

function watched(base: Ports = realPorts): Watched {
  const listed: string[] = [];
  const read: string[] = [];
  const written: string[] = [];
  const { createText } = base.fs;
  const ports: Ports = {
    ...base,
    fs: {
      ...base.fs,
      list: async (dir) => {
        listed.push(dir);
        return base.fs.list(dir);
      },
      readText: async (path) => {
        read.push(path);
        return base.fs.readText(path);
      },
      writeText: async (path, content) => {
        written.push(path);
        return base.fs.writeText(path, content);
      },
      ...(createText === undefined
        ? {}
        : {
            createText: async (path: string, content: string) => {
              written.push(path);
              return createText(path, content);
            },
          }),
    },
  };
  return { ports, listed, read, written };
}

async function generate(
  files: Readonly<Record<string, string>>,
  changed: readonly string[],
  ports: Ports = realPorts,
  overrides: Partial<ProjectInfo> = {},
) {
  const dir = await makeProject(files);
  const generated = await generateModules(await projectInfo(dir, overrides), changed, ports);
  return { dir, generated };
}

const written = [{ module: ID, path: ID, status: 'written' }] as const;

async function node(dir: string, script: string): Promise<readonly [number | null, string]> {
  await writeTree(dir, { 'probe.mjs': script });
  const ran = spawnSync(process.execPath, ['probe.mjs'], { cwd: dir, encoding: 'utf8' });
  return [ran.status, ran.stdout];
}

async function exportsOf(
  dir: string,
  path: string = ID,
): Promise<readonly [number | null, string]> {
  return node(
    dir,
    `process.stdout.write(JSON.stringify(Object.keys(await import('./${path}')).toSorted()));`,
  );
}

const exported = (names: readonly string[]): readonly [number, string] => [
  0,
  JSON.stringify(names),
];

async function behaviour(expression: string): Promise<readonly [number | null, string]> {
  const { dir } = await generate({ 'src/input.ts': EVERYTHING }, ['src/input.ts']);
  return node(
    dir,
    `const f = await import('./${ID}');
const make = f.makeFraction;
const show = (value) => typeof value === 'object' ? String(value.num) + '/' + String(value.den) : value;
const outcome = (run) => { try { return show(run()); } catch (error) { return error.name; } };
process.stdout.write(JSON.stringify(${expression}));`,
  );
}

const outcomes = (values: readonly unknown[]): readonly [number, string] => [
  0,
  JSON.stringify(values),
];

const typeOnlyParts = (text: string): readonly boolean[] => [
  /^export (?:interface|type) Fraction\b/m.test(text),
  text.includes('reducedFraction'),
  text.includes('exactRoot'),
];

const rationalTemplate = () => Object.entries(TEMPLATES).find(([id]) => id === ID)?.[1];

function textOf(names: { readonly names: unknown }): unknown {
  const template = rationalTemplate();
  const options = Object.defineProperties(
    { importStyle: 'packages', extension: '.ts' },
    Object.getOwnPropertyDescriptors(names),
  );
  return template === undefined ? undefined : Reflect.apply(template.text, template, [options]);
}

class CountedNames extends Set<string> {
  iterations = 0;

  override [Symbol.iterator](): ReturnType<Set<string>['values']> {
    this.iterations += 1;
    return this.values();
  }
}

describe('cli/templates-rational', () => {
  it('[FRG-01] src/migrated/rational.ts holds only the used functions and their helpers and imports nothing', async () => {
    const source = `import { addFractions, makeFraction } from ${SPEC};\nexport const used = [addFractions, makeFraction];\n`;
    for (const importStyle of ['packages', 'kit'] as const) {
      const { dir, generated } = await generate(
        { 'src/input.ts': source, 'package.json': '{"name":"app"}' },
        ['src/input.ts'],
        realPorts,
        { importStyle },
      );
      expect(generated).toStrictEqual(written);
      expect(await exportsOf(dir)).toStrictEqual(exported(['addFractions', 'makeFraction']));
      const text = await readFileText(dir, ID);
      expect([
        text.includes('import '),
        /^export (?:interface|type) Fraction\b/m.test(text),
        text.includes('reducedFraction'),
        text.includes('exactRoot'),
      ]).toStrictEqual([false, true, true, false]);
      expect(await readFileText(dir, 'package.json')).toBe('{"name":"app"}');

      const root = await generate(
        {
          'src/input.ts': `import { nthRootOfFraction } from ${SPEC};\nexport const root = nthRootOfFraction;\n`,
        },
        ['src/input.ts'],
        realPorts,
        { importStyle },
      );
      expect(root.generated).toStrictEqual(written);
      expect(
        await node(
          root.dir,
          `const f = await import('./${ID}');
const root = f.nthRootOfFraction({ num: 4n, den: 9n }, 2);
process.stdout.write(JSON.stringify([String(root.num) + '/' + String(root.den), Object.keys(f)]));`,
        ),
      ).toStrictEqual(outcomes(['2/3', ['nthRootOfFraction']]));
    }
  });

  it('[FRG-02] an existing rational file stays unchanged and no source is listed', async () => {
    const watch = watched();
    const { dir, generated } = await generate(
      { 'src/input.ts': ADD, [ID]: 'mine\n' },
      ['src/input.ts'],
      watch.ports,
    );
    expect(generated).toStrictEqual([{ module: ID, path: ID, status: 'present' }]);
    expect(await readFileText(dir, ID)).toBe('mine\n');
    expect(watch.listed.filter((path) => path === join(dir, 'src'))).toStrictEqual([]);
  });

  it('[FRG-03] construction reduces, moves the sign to num and refuses a zero den', async () => {
    expect(
      await behaviour(
        '[[6n, 4n], [1n, -2n], [-6n, -4n], [0n, -5n], [1n, 0n]].map(([n, d]) => outcome(() => make(n, d))).concat(outcome(() => f.fractionFromBigInt(-7n)))',
      ),
    ).toStrictEqual(outcomes(['3/2', '-1/2', '3/2', '0/1', 'RangeError', '-7/1']));
  });

  it('[FRG-04] arithmetic is exact with negative values, zero and values above 2^53', async () => {
    expect(
      await behaviour(`[
  outcome(() => f.addFractions(make(1n, 2n), make(1n, 3n))),
  outcome(() => f.addFractions(make(-1n, 2n), make(1n, 3n))),
  outcome(() => f.addFractions(make(0n, 1n), make(-4n, 6n))),
  outcome(() => f.subtractFractions(make(1n, 3n), make(1n, 2n))),
  outcome(() => f.multiplyFractions(make(-2n, 3n), make(3n, 4n))),
  outcome(() => f.divideFractions(make(1n, 2n), make(-3n, 4n))),
  outcome(() => f.divideFractions(make(1n, 2n), make(0n, 1n))),
  outcome(() => f.negateFraction(make(1n, 2n))),
  outcome(() => f.negateFraction(make(0n, 1n))),
  outcome(() => f.absFraction(make(-3n, 7n))),
  outcome(() => f.addFractions(make(2n ** 60n + 1n, 1n), make(1n, 1n))),
  outcome(() => f.multiplyFractions(make(9007199254740993n, 2n), make(2n, 3n))),
  outcome(() => f.addFractions(make(1n, 2n), make(1n, 2n))),
  outcome(() => f.subtractFractions(make(1n, 2n), make(1n, 2n))),
  outcome(() => f.subtractFractions(make(9007199254740993n, 1n), make(9007199254740992n, 1n))),
  outcome(() => f.divideFractions(make(9007199254740993n, 1n), make(3n, 1n))),
  outcome(() => f.multiplyFractions(make(0n, 1n), make(3n, 4n))),
  outcome(() => f.divideFractions(make(0n, 1n), make(3n, 4n))),
  outcome(() => f.subtractFractions(make(1n, 2n), make(-1n, 2n))),
  outcome(() => f.absFraction(make(3n, 7n))),
]`),
    ).toStrictEqual(
      outcomes([
        '5/6',
        '-1/6',
        '-2/3',
        '-1/6',
        '-1/2',
        '-2/3',
        'RangeError',
        '-1/2',
        '0/1',
        '3/7',
        '1152921504606846978/1',
        '3002399751580331/1',
        '1/1',
        '0/1',
        '1/1',
        '3002399751580331/1',
        '0/1',
        '0/1',
        '1/1',
        '3/7',
      ]),
    );
  });

  it('[FRG-05] powers take integer exponents and refuse the others', async () => {
    expect(
      await behaviour(`[
  ...[0, 1, 2, 3, -3].map((exponent) => outcome(() => f.powFraction(make(2n, 3n), exponent))),
  ...[2, 3, -3].map((exponent) => outcome(() => f.powFraction(make(-2n, 3n), exponent))),
  outcome(() => f.powFraction(make(0n, 1n), 0)),
  outcome(() => f.powFraction(make(0n, 1n), -1)),
  ...[0.5, Number.NaN, Number.POSITIVE_INFINITY].map((exponent) => outcome(() => f.powFraction(make(2n, 3n), exponent))),
]`),
    ).toStrictEqual(
      outcomes([
        '1/1',
        '2/3',
        '4/9',
        '8/27',
        '27/8',
        '4/9',
        '-8/27',
        '-27/8',
        '1/1',
        'RangeError',
        'RangeError',
        'RangeError',
        'RangeError',
      ]),
    );
  });

  it('[FRG-06] a root is exact or a RangeError', async () => {
    expect(
      await behaviour(`[
  [4n, 9n, 2], [-8n, 27n, 3], [2n, 1n, 2], [1n, 2n, 2], [-4n, 1n, 2],
  [10n ** 40n, 1n, 2], [10n ** 40n + 1n, 1n, 2], [4n, 9n, 1], [4n, 9n, 0], [4n, 9n, -2], [4n, 9n, 0.5],
].map(([n, d, degree]) => outcome(() => f.nthRootOfFraction(make(n, d), degree)))`),
    ).toStrictEqual(
      outcomes([
        '2/3',
        '-2/3',
        'RangeError',
        'RangeError',
        'RangeError',
        '100000000000000000000/1',
        'RangeError',
        '4/9',
        'RangeError',
        'RangeError',
        'RangeError',
      ]),
    );
  });

  it('[FRG-07] comparisons answer below, at and above equality and read the sign', async () => {
    expect(
      await behaviour(`[
  ...['areFractionsEqual', 'isFractionLessThan', 'isFractionLessThanOrEqualTo', 'isFractionGreaterThan', 'isFractionGreaterThanOrEqualTo'].map((name) =>
    [[make(-1n, 2n), make(-1n, 3n)], [make(-2n, 4n), make(-1n, 2n)], [make(-1n, 3n), make(-1n, 2n)], [make(9007199254740992n, 1n), make(9007199254740993n, 1n)], [make(9007199254740993n, 1n), make(9007199254740992n, 1n)]].map(([a, b]) => f[name](a, b))),
  [make(0n, 1n), make(-1n, 2n), make(1n, 2n)].map((value) => f.isFractionZero(value)),
  [make(-1n, 2n), make(0n, 1n), make(1n, 2n)].map((value) => f.signOfFraction(value)),
]`),
    ).toStrictEqual(
      outcomes([
        [false, true, false, false, false],
        [true, false, false, true, false],
        [true, true, false, true, false],
        [false, false, true, false, true],
        [false, true, true, false, true],
        [true, false, false],
        [-1, 0, 1],
      ]),
    );
  });

  it('[FRG-08] the names of two files are joined under their exported names', async () => {
    const renamed = `import { multiplyFractions as times, missingThing } from ${SPEC};\nexport const used = [times, missingThing];\n`;
    const { dir, generated } = await generate({ 'src/a.ts': ADD, 'src/b.ts': renamed }, [
      'src/a.ts',
      'src/b.ts',
    ]);
    expect(generated).toStrictEqual(written);
    expect(await exportsOf(dir)).toStrictEqual(exported(['addFractions', 'multiplyFractions']));
  });

  it('[FRG-09] a read without names gives the whole file and each extension finds the module', async () => {
    const sources = [
      EVERYTHING,
      `export * from ${SPEC};\n`,
      `export const load = async () => import(${SPEC});\n`,
      "import { addFractions } from './migrated/rational.js';\nexport const add = addFractions;\n",
      "import { addFractions } from './migrated/rational';\nexport const add = addFractions;\n",
      "import { addFractions } from './migrated/rational-extra.ts';\nexport const add = addFractions;\n",
    ];
    const results: unknown[] = [];
    for (const source of sources) {
      const { dir, generated } = await generate({ 'src/input.ts': source }, ['src/input.ts']);
      results.push(generated.length === 0 ? 'none' : await exportsOf(dir));
    }
    expect(results).toStrictEqual([
      exported(ALL_NAMES),
      exported(ALL_NAMES),
      exported(ALL_NAMES),
      exported(['addFractions']),
      exported(['addFractions']),
      'none',
    ]);
  });

  it('[FRG-10][regression] the duration module keeps its text and lists no source', async () => {
    const watch = watched();
    const source =
      "import { parseDurationMs } from './migrated/duration.ts';\nexport const parse = parseDurationMs;\n";
    const { dir, generated } = await generate(
      { 'src/input.ts': source },
      ['src/input.ts'],
      watch.ports,
    );
    expect(generated).toStrictEqual([
      { module: DURATION_ID, path: DURATION_ID, status: 'written' },
    ]);
    expect(await readFileText(dir, DURATION_ID)).toBe(
      TEMPLATES[DURATION_ID].text({ importStyle: 'packages', extension: '.ts' }),
    );
    expect(watch.listed.filter((path) => path === join(dir, 'src'))).toStrictEqual([]);
  });

  it('[FRG-11] a file that the run did not change adds its names', async () => {
    const { dir, generated } = await generate({ 'src/a.ts': ADD, 'src/b.ts': MULTIPLY }, [
      'src/b.ts',
    ]);
    expect(generated).toStrictEqual(written);
    expect(await exportsOf(dir)).toStrictEqual(exported(['addFractions', 'multiplyFractions']));
  });

  it('[FRG-12][regression] a run with no changed file writes nothing and lists no source', async () => {
    const watch = watched();
    const { dir, generated } = await generate({ 'src/a.ts': ADD }, [], watch.ports);
    expect(generated).toStrictEqual([]);
    expect(watch.listed.filter((path) => path === join(dir, 'src'))).toStrictEqual([]);
    expect(watch.written).toStrictEqual([]);
  });

  it('[FRG-13] a failed listing or read stops before each write and a retry writes both functions', async () => {
    const changed = `${MULTIPLY}import { parseDurationMs } from './migrated/duration.ts';\nexport const parse = parseDurationMs;\n`;
    const dir = await makeProject({
      'src/deep/a.ts': ADD.replace("'./", "'../"),
      'src/b.ts': changed,
      'src/LICENSE': 'text\n',
    });
    await mkdir(join(dir, 'src', 'empty'));
    const info = await projectInfo(dir);
    const failures: readonly Partial<Ports['fs']>[] = [
      {
        list: async (path) => (path === dir ? denied() : realPorts.fs.list(path)),
      },
      {
        list: async (path) =>
          path === join(dir, 'src', 'deep') ? denied() : realPorts.fs.list(path),
      },
      {
        readText: async (path) =>
          path === join(dir, 'src', 'deep', 'a.ts') ? denied() : realPorts.fs.readText(path),
      },
    ];
    const results: unknown[] = [];
    for (const failure of failures) {
      const watch = watched({ ...realPorts, fs: { ...realPorts.fs, ...failure } });
      const ran = await attempt(async () => generateModules(info, ['src/b.ts'], watch.ports));
      results.push([ran.kind === 'ok', watch.written]);
    }
    expect(results).toStrictEqual([
      [false, []],
      [false, []],
      [false, []],
    ]);
    const watch = watched();
    await generateModules(info, ['src/b.ts'], watch.ports);
    expect(await exportsOf(dir)).toStrictEqual(exported(['addFractions', 'multiplyFractions']));
    expect(
      [join(dir, 'src', 'b.ts'), join(dir, 'src', 'deep', 'a.ts')].map(
        (source) => watch.read.filter((path) => path === source).length,
      ),
    ).toStrictEqual([1, 1]);
  });

  it('[FRG-14] each interruption leaves no partial module and a rerun completes it', async () => {
    expect(rationalTemplate()).toBeDefined();
    const dir = await makeProject({ 'src/a.ts': ADD, 'src/b.ts': MULTIPLY });
    const info = await projectInfo(dir);
    const target = join(dir, ID);
    const { fs } = realPorts;
    const failures: readonly Partial<Ports['fs']>[] = [
      { exists: async (path) => (path === target ? denied() : fs.exists(path)) },
      { list: async (path) => (path === join(dir, 'src') ? denied() : fs.list(path)) },
      {
        readText: async (path) =>
          path === join(dir, 'src', 'a.ts') ? denied() : fs.readText(path),
      },
      { createText: async () => denied('EIO') },
      {
        realpath: async (path) =>
          path === join(dir, 'src', 'migrated') ? '/elsewhere' : (fs.realpath?.(path) ?? path),
      },
    ];
    await mkdir(join(dir, 'src', 'migrated'));
    const results: unknown[] = [];
    for (const failure of failures) {
      const ports: Ports = { ...realPorts, fs: { ...fs, ...failure } };
      const ran = await attempt(async () => generateModules(info, ['src/b.ts'], ports));
      results.push([ran.kind === 'ok', await fs.exists(target)]);
    }
    expect(results).toStrictEqual([
      [false, false],
      [false, false],
      [false, false],
      [false, false],
      [false, false],
    ]);

    let checks = 0;
    const vanished: Ports = {
      ...realPorts,
      fs: {
        ...fs,
        exists: async (path) => {
          if (path !== target) return fs.exists(path);
          checks += 1;
          return checks === 1;
        },
      },
    };
    const gone = await attempt(async () => generateModules(info, ['src/b.ts'], vanished));
    expect([gone.kind === 'ok', await fs.exists(target)]).toStrictEqual([false, false]);

    const competing: Ports = {
      ...realPorts,
      fs: {
        ...fs,
        createText: async (path) => {
          await writeTree(dir, { [ID]: 'theirs\n' });
          return path === target ? denied('EEXIST') : denied();
        },
      },
    };
    expect(await generateModules(info, ['src/b.ts'], competing)).toStrictEqual([
      { module: ID, path: ID, status: 'present' },
    ]);
    expect(await readFileText(dir, ID)).toBe('theirs\n');

    const batch = await makeProject({
      'src/a.ts': `${ADD}import { parseDurationMs } from './migrated/duration.ts';\nexport const parse = parseDurationMs;\n`,
    });
    const batchInfo = await projectInfo(batch);
    const late: Ports = {
      ...realPorts,
      fs: {
        ...fs,
        createText: async (path, content) =>
          path === join(batch, ID) ? denied('EIO') : (fs.createText?.(path, content) ?? denied()),
      },
    };
    const partial = await attempt(async () => generateModules(batchInfo, ['src/a.ts'], late));
    expect(partial.kind === 'ok').toBe(false);
    expect(await generateModules(batchInfo, ['src/a.ts'], realPorts)).toStrictEqual([
      { module: DURATION_ID, path: DURATION_ID, status: 'present' },
      ...written,
    ]);

    const app = 'apps/api/src/main.ts';
    const original = "import { UnknownFailure } from '../../../airlocks/unknown.ts';\n";
    const world = fakeWorld({
      files: {
        '/p/pnpm-workspace.yaml': "packages: ['apps/*', 'libs/*']\n",
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
        [`/p/${app}`]: original,
      },
    });
    const library: ProjectInfo = {
      cwd: '/p',
      tsconfig: 'tsconfig.json',
      packageJSON: { name: '@acme/root' },
      bundlerEntries: [],
      importStyle: 'packages',
      extension: '.ts',
    };
    let reads = 0;
    const changing: Ports = {
      ...world.ports,
      fs: {
        ...world.ports.fs,
        readText: async (path) => {
          if (path !== `/p/${app}`) return world.ports.fs.readText(path);
          reads += 1;
          const text = await world.ports.fs.readText(path);
          return reads < 3 ? text : `${text}// changed\n`;
        },
      },
    };
    const moved = await attempt(async () => generateModules(library, [app], changing));
    expect([moved.kind === 'ok', world.files.get(`/p/${app}`)]).toStrictEqual([false, original]);
    await generateModules(library, [app], world.ports);
    expect(world.files.get(`/p/${app}`)).toBe(
      original.replace("'../../../airlocks/unknown.ts'", "'@acme/airlocks/unknown'"),
    );
  });

  it('[FRG-15] the names option is read and copied once and a bad value is refused', async () => {
    expect(rationalTemplate()).toBeDefined();
    const counted = new CountedNames();
    counted.add('addFractions').add('__proto__').add('unknownName');
    let reads = 0;
    const once = textOf({
      get names() {
        reads += 1;
        return counted;
      },
    });
    expect([reads, counted.iterations]).toStrictEqual([1, 1]);
    const dir = await makeProject({
      'package.json': '{"type":"module"}',
      'one.ts': String(once),
      'all.ts': String(textOf({ names: undefined })),
      'none.ts': String(textOf({ names: new Set<string>() })),
    });
    expect([
      await exportsOf(dir, 'one.ts'),
      await exportsOf(dir, 'all.ts'),
      await exportsOf(dir, 'none.ts'),
    ]).toStrictEqual([exported(['addFractions']), exported(ALL_NAMES), exported([])]);
    expect(typeOnlyParts(await readFileText(dir, 'none.ts'))).toStrictEqual([true, false, false]);
    expect(() => textOf({ names: null })).toThrow();
    expect(() => textOf({ names: 5 })).toThrow();
    expect(() => textOf({ names: new Set([5]) })).toThrow();
    expect(() =>
      textOf({
        get names(): never {
          return panic(new DeniedError({ message: 'names getter', code: 'EIO' }));
        },
      }),
    ).toThrow('names getter');
  });

  it('[FRG-15-1] FRG-15: each num and den of an operand is read once and a wrong operand is a TypeError', async () => {
    expect(rationalTemplate()).toBeDefined();
    expect(
      await behaviour(`(() => {
  const counted = (num, den) => {
    const reads = [0, 0];
    return { reads, value: {
      get num() { reads[0] += 1; return reads[0] === 1 ? num : 999n; },
      get den() { reads[1] += 1; return reads[1] === 1 ? den : 7n; },
    } };
  };
  const binary = (name) => {
    const a = counted(1n, 2n);
    const b = counted(1n, 3n);
    return [show(f[name](a.value, b.value)), a.reads, b.reads];
  };
  const unary = (name, argument) => {
    const a = counted(4n, 9n);
    return [show(f[name](a.value, argument)), a.reads];
  };
  return [
    binary('addFractions'),
    binary('isFractionLessThan'),
    unary('powFraction', 2),
    unary('nthRootOfFraction', 2),
    ...[null, {}, { num: 1, den: 1n }].map((bad) => outcome(() => f.addFractions(bad, make(1n, 1n)))),
  ];
})()`),
    ).toStrictEqual(
      outcomes([
        ['5/6', [1, 1], [1, 1]],
        [false, [1, 1], [1, 1]],
        ['16/81', [1, 1]],
        ['2/3', [1, 1]],
        'TypeError',
        'TypeError',
        'TypeError',
      ]),
    );
  });

  it('[FRG-16] each form of a module reference asks for its names', async () => {
    const rows: readonly (readonly [string, readonly string[] | 'none'])[] = [
      [`import all from ${SPEC};\nexport const a = all;\n`, ALL_NAMES],
      [`import {} from ${SPEC};\n`, ALL_NAMES],
      [`import * as all from ${SPEC};\nexport const a = all;\n`, ALL_NAMES],
      [`import ${SPEC};\n`, ALL_NAMES],
      [`export * from ${SPEC};\n`, ALL_NAMES],
      [`export { addFractions as plus } from ${SPEC};\n`, ['addFractions']],
      [`export type { Fraction } from ${SPEC};\n`, []],
      [`export type F = import(${SPEC}).Fraction;\n`, ALL_NAMES],
      [`export const load = () => import(${SPEC});\n`, ALL_NAMES],
      [`export const all = require(${SPEC});\n`, ALL_NAMES],
      [`const require = (path: string) => path;\nexport const all = require(${SPEC});\n`, 'none'],
      [
        `import {\r\n  absFraction,\r\n} from ${SPEC};\r\nexport const a = absFraction;\r\n`,
        ['absFraction'],
      ],
      [
        'import { addFractions } from "./migrated/rational.ts";\nimport { negateFraction } from "./migrated/rational.ts";\nexport const a = [addFractions, negateFraction];\n',
        ['addFractions', 'negateFraction'],
      ],
      [
        `import { addFractions } from './migrated/rational.test.ts';\nexport const a = addFractions;\n`,
        'none',
      ],
    ];
    const results: unknown[] = [];
    for (const [index, [source]] of rows.entries()) {
      const { dir, generated } = await generate(
        { 'package.json': '{"type":"module"}', 'src/input.ts': source },
        ['src/input.ts'],
      );
      results.push(generated.length === 0 ? 'none' : await exportsOf(dir));
      if (index === 6) {
        expect(typeOnlyParts(await readFileText(dir, ID))).toStrictEqual([true, false, false]);
      }
    }
    expect(results).toStrictEqual(
      rows.map(([, names]) => (names === 'none' ? 'none' : exported(names))),
    );
  });
});
