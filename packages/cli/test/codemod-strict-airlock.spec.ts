import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NamedError, panic, run } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { ESLint, Rule } from 'eslint';
import { ScriptTarget, createSourceFile, forEachChild, isCallExpression } from 'typescript';
import type { CallExpression, Node } from 'typescript';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import type { Ports } from '../src/ports.ts';
import { runTsc } from '../src/repair.ts';
import { EFFECT_B } from './support/codemod-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  failingWritePorts,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import {
  CORE_STUB,
  EDGE_RULE,
  HELPER_TEXT,
  edgeFindings,
  emitProject,
  emittingConfig,
  eslintConfigOf,
  presetProject,
  textOf,
} from './support/strict-project.ts';

const HELPER = 'airlocks/no-retry.ts';
const HELPER_IMPORT = `import { noRetryAirlock } from '../airlocks/no-retry.ts';`;
const CORE_IMPORT = `import { airlock } from '@better-effect/core';`;
const EFFECT_IMPORT = `import { Effect } from 'effect';`;
const ERRORS_IMPORT = `import { LoadError } from './errors.ts';`;
const DECLARED = 'declare const load: () => Promise<number>;';
const RETHROW = '(cause) => { throw cause; }';
const FRESH = 'export const fresh = Effect.promise(load);';
const FRESH_MOVED = `export const fresh = noRetryAirlock(${RETHROW})(load);`;
const FRESH_INLINE = `export const fresh = airlock({ classify: ${RETHROW}, retryOnError: false })(load);`;
const MINE = `export const mine = airlock({ classify: ${RETHROW}, retryOnError: false })(load);`;
const PROMISE_SOURCE = textOf(EFFECT_IMPORT, DECLARED, FRESH);
const PROMISE_INLINE = textOf(CORE_IMPORT, DECLARED, FRESH_INLINE);
const PROMISE_MOVED = textOf(HELPER_IMPORT, DECLARED, FRESH_MOVED);
const FOREIGN = textOf('export const theirs = 1;');
const BROKEN_CONFIG = textOf(`import './no-such-file.mjs';`, 'export default [];');

const ERRORS = textOf(
  `import { NamedError } from '@better-effect/core';`,
  `export class LoadError extends NamedError('LoadError')<{ readonly cause: unknown }> {}`,
);
const LOAD_SOURCE = textOf(
  EFFECT_IMPORT,
  ERRORS_IMPORT,
  'export const load = (id: string) =>',
  '  Effect.tryPromise({ try: () => fetch(id), catch: (cause) => new LoadError({ cause }) });',
);
const LOAD_FILES = { 'src/errors.ts': ERRORS, 'src/load.ts': LOAD_SOURCE };

const EMIT_SOURCE = textOf(
  EFFECT_IMPORT,
  'export const load = (id: string) =>',
  '  Effect.tryPromise({ try: () => fetch(id), catch: (cause) => ({ cause }) });',
);
const EMIT_MOVED = textOf(
  `import { noRetryAirlock } from './airlocks/no-retry.js';`,
  'export const load = (id: string) =>',
  '  noRetryAirlock((cause) => ({ cause }))(() => fetch(id));',
);

class RuleCrashError extends NamedError('RuleCrashError')<{ readonly message: string }> {}

afterAll(cleanupProjects);

async function migrate(
  dir: string,
  files: readonly string[],
  options: { readonly ports?: Ports; readonly plugin?: ESLint.Plugin } = {},
): Promise<CodemodResult> {
  const plugin = options.plugin ?? (await loadRealPlugin());
  return valueOfOp(runCodemod({ cwd: dir, files, plugin }, options.ports ?? realPorts));
}

const countOf = (text: string, part: string): number => text.split(part).length - 1;

const rowOf = (text: string, name: string): string =>
  text.split('\n').find((row) => row.includes(`const ${name} =`)) ?? 'missing';

const withoutImports = (text: string): string =>
  text
    .split('\n')
    .filter((row) => !row.startsWith('import '))
    .join('\n');

function lastHelperCall(text: string): CallExpression | undefined {
  const file = createSourceFile('a.ts', text, ScriptTarget.Latest, true);
  let found: CallExpression | undefined;
  const visit = (node: Node): void => {
    if (isCallExpression(node) && node.expression.getText(file) === 'noRetryAirlock') {
      if (found === undefined || node.getStart(file) > found.getStart(file)) found = node;
    }
    forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function writtenBack(text: string): string {
  const call = lastHelperCall(text);
  if (call === undefined) return text;
  const classify = call.arguments.map((argument) => argument.getText()).join(', ');
  const inline = `airlock({ classify: ${classify}, retryOnError: false })`;
  return writtenBack(`${text.slice(0, call.getStart())}${inline}${text.slice(call.getEnd())}`);
}

const crashRule: Rule.RuleModule = {
  meta: { type: 'problem', schema: [], messages: {} },
  create(context) {
    if (readFileSync(context.filename, 'utf8').includes('airlock(')) {
      return panic(new RuleCrashError({ message: 'the rule crashed after the first pass' }));
    }
    return {};
  },
};

function withoutOptions(plugin: ESLint.Plugin): ESLint.Plugin {
  const name = 'migrate-promise-interop';
  const rule = plugin.rules?.[name];
  if (rule === undefined) {
    return panic(new RuleCrashError({ message: `the plugin has no rule ${name}` }));
  }
  const optionless: Rule.RuleModule = {
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      messages: { ...rule.meta?.messages },
    },
    create: (context) => rule.create(context),
  };
  return { ...plugin, rules: { ...plugin.rules, [name]: optionless } };
}

describe('the codemod in a strict project', () => {
  it(
    '[ALF-01] writes one airlock file, imports it at the call and leaves no edge finding and no type error',
    async () => {
      const dir = await presetProject('strict', LOAD_FILES);
      const result = await migrate(dir, ['src/errors.ts', 'src/load.ts']);
      expect(result.airlockPlacement).toStrictEqual({ written: [HELPER], clashes: [], notes: [] });
      expect(result.errors).toStrictEqual([]);
      expect(await readFileText(dir, HELPER)).toBe(HELPER_TEXT);
      expect(await readFileText(dir, 'src/load.ts')).toBe(
        textOf(
          ERRORS_IMPORT,
          HELPER_IMPORT,
          'export const load = (id: string) =>',
          '  noRetryAirlock((cause) => new LoadError({ cause }))(() => fetch(id));',
        ),
      );
      expect(await edgeFindings(dir)).toStrictEqual([]);
      const { diagnostics } = await runTsc({ cwd: dir, tsconfig: 'tsconfig.json' }, realPorts);
      expect(diagnostics).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-03] three calls in two files share one airlock file, and each file imports it once',
    async () => {
      const dir = await presetProject('strict', {
        'src/a.ts': textOf(
          EFFECT_IMPORT,
          DECLARED,
          FRESH,
          'export const more = Effect.promise(load);',
        ),
        'src/b.ts': PROMISE_SOURCE,
      });
      const result = await migrate(dir, ['src/a.ts', 'src/b.ts']);
      expect(result.airlockPlacement?.written).toStrictEqual([HELPER]);
      const first = await readFileText(dir, 'src/a.ts');
      expect(countOf(first, HELPER_IMPORT)).toBe(1);
      expect(countOf(first, 'noRetryAirlock(')).toBe(2);
      expect(await readFileText(dir, 'src/b.ts')).toBe(PROMISE_MOVED);
      expect(await readFileText(dir, HELPER)).toBe(HELPER_TEXT);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-04] a foreign file with the name keeps its bytes, the calls stay inline and the clash names both files',
    async () => {
      const dir = await presetProject('strict', {
        [HELPER]: FOREIGN,
        'src/a.ts': PROMISE_SOURCE,
        'src/b.ts': PROMISE_SOURCE,
      });
      const result = await migrate(dir, ['src/a.ts', 'src/b.ts']);
      expect(result.airlockPlacement).toStrictEqual({
        written: [],
        clashes: [{ path: HELPER, inlineFiles: ['src/a.ts', 'src/b.ts'] }],
        notes: [],
      });
      expect(await readFileText(dir, HELPER)).toBe(FOREIGN);
      expect(await readFileText(dir, 'src/a.ts')).toBe(PROMISE_INLINE);
      expect(await readFileText(dir, 'src/b.ts')).toBe(PROMISE_INLINE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-07] an existing usable helper keeps its bytes and the calls import it',
    async () => {
      const own = textOf(
        CORE_IMPORT,
        'const noRetryAirlock = <E>(classify: (thrown: unknown) => E) => {',
        '  return airlock({ classify, retryOnError: false });',
        '};',
        'export { noRetryAirlock };',
      );
      const dir = await presetProject('strict', { [HELPER]: own, 'src/a.ts': PROMISE_SOURCE });
      const result = await migrate(dir, ['src/a.ts']);
      expect(await readFileText(dir, 'src/a.ts')).toBe(PROMISE_MOVED);
      expect(await readFileText(dir, HELPER)).toBe(own);
      expect(result.airlockPlacement?.clashes ?? []).toStrictEqual([]);
      expect(result.airlockPlacement?.written ?? []).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-08] a failed write of the airlock file is an error of the run, and the calls stay inline',
    async () => {
      const dir = await presetProject('strict', { 'src/a.ts': PROMISE_SOURCE });
      const refused: string[] = [];
      const ports = failingWritePorts((path) => {
        if (!path.includes('no-retry.ts')) return false;
        refused.push(path);
        return true;
      });
      const result = await migrate(dir, ['src/a.ts'], { ports });
      expect(result.errors.map((error) => error.file)).toStrictEqual([HELPER]);
      expect(result.errors[0]?.message).toBe(`disk full: ${refused[0] ?? 'no write was refused'}`);
      expect(existsSync(join(dir, HELPER))).toBe(false);
      expect(await readFileText(dir, 'src/a.ts')).toBe(PROMISE_INLINE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-22] an equal airlock that the user wrote stays, above or below the created one',
    async () => {
      for (const rows of [
        [FRESH, MINE],
        [MINE, FRESH],
      ]) {
        const dir = await presetProject('strict', {
          'src/a.ts': textOf(EFFECT_IMPORT, CORE_IMPORT, DECLARED, ...rows),
        });
        await migrate(dir, ['src/a.ts']);
        const text = await readFileText(dir, 'src/a.ts');
        expect(rowOf(text, 'fresh')).toBe(FRESH_MOVED);
        expect(rowOf(text, 'mine')).toBe(MINE);
        expect(text).toContain(CORE_IMPORT);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-23] Effect code inside the classifier of the user moves alone, and the airlock around it stays inline',
    async () => {
      const dir = await presetProject('strict', {
        'src/a.ts': textOf(
          EFFECT_IMPORT,
          CORE_IMPORT,
          DECLARED,
          'export const mine = airlock({ classify: (cause) => { Effect.runSync(Effect.promise(load)); throw cause; }, retryOnError: false })(load);',
        ),
      });
      await migrate(dir, ['src/a.ts']);
      const text = await readFileText(dir, 'src/a.ts');
      expect(countOf(text, 'noRetryAirlock(')).toBe(1);
      expect(text).toContain('export const mine = airlock({ classify: (cause) => {');
      expect(text).toContain('throw cause; }, retryOnError: false })(load);');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-24] no mark stays in a file after a move, a clash, a failed write or a crash after the first pass',
    async () => {
      const source = { 'src/a.ts': PROMISE_SOURCE };
      const moved = await presetProject('strict', source);
      await migrate(moved, ['src/a.ts']);
      expect(await readFileText(moved, 'src/a.ts')).toBe(PROMISE_MOVED);

      const clashed = await presetProject('strict', { ...source, [HELPER]: FOREIGN });
      await migrate(clashed, ['src/a.ts']);
      expect(await readFileText(clashed, 'src/a.ts')).toBe(PROMISE_INLINE);

      const unwritten = await presetProject('strict', source);
      const ports = failingWritePorts((path) => path.includes('no-retry.ts'));
      await migrate(unwritten, ['src/a.ts'], { ports });
      expect(await readFileText(unwritten, 'src/a.ts')).toBe(PROMISE_INLINE);

      const crashed = await presetProject('strict', source);
      const real = await loadRealPlugin();
      const plugin = { ...real, rules: { ...real.rules, 'migrate-crash': crashRule } };
      const ended = await run(runCodemod({ cwd: crashed, files: ['src/a.ts'], plugin }, realPorts));
      expect(ended.kind).toBe('defect');
      const left = await readFileText(crashed, 'src/a.ts');
      expect(left).toContain('airlock(');
      expect(left).not.toContain('be-created-');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-31] an export with the name that cannot be called as the helper is a clash',
    async () => {
      const unusable = {
        'a number': textOf('export const noRetryAirlock = 0;'),
        'a type': textOf('export type noRetryAirlock = number;'),
        'an async function': textOf(
          CORE_IMPORT,
          'export async function noRetryAirlock(classify: (thrown: unknown) => unknown) {',
          '  return airlock({ classify, retryOnError: false });',
          '}',
        ),
        'a wrong return type': textOf(
          'export function noRetryAirlock(classify: (thrown: unknown) => unknown): number {',
          '  return classify.length;',
          '}',
        ),
        'a second required parameter': textOf(
          CORE_IMPORT,
          'export function noRetryAirlock(classify: (thrown: unknown) => unknown, times: number) {',
          '  return airlock({ classify, times });',
          '}',
        ),
        'a required rest tuple element': textOf(
          CORE_IMPORT,
          'export function noRetryAirlock<E>(classify: (cause: unknown) => E, ...args: [number]) {',
          '  return airlock({ classify, retryOnError: false, times: args[0] });',
          '}',
        ),
        'a re-export': textOf(`export { noRetryAirlock } from './other.ts';`),
      };
      for (const [label, text] of Object.entries(unusable)) {
        const dir = await presetProject('strict', { [HELPER]: text, 'src/a.ts': PROMISE_SOURCE });
        const result = await migrate(dir, ['src/a.ts']);
        expect(result.airlockPlacement?.clashes, label).toStrictEqual([
          { path: HELPER, inlineFiles: ['src/a.ts'] },
        ]);
        expect(await readFileText(dir, HELPER), label).toBe(text);
        expect(await readFileText(dir, 'src/a.ts'), label).toBe(PROMISE_INLINE);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-40] a plugin whose rule takes no option keeps the airlock inline and gives one note',
    async () => {
      const dir = await presetProject('strict', { 'src/a.ts': PROMISE_SOURCE });
      const plugin = withoutOptions(await loadRealPlugin());
      const result = await migrate(dir, ['src/a.ts'], { plugin });
      expect(await readFileText(dir, 'src/a.ts')).toBe(PROMISE_INLINE);
      expect(result.airlockPlacement?.notes).toHaveLength(1);
      expect(existsSync(join(dir, 'airlocks'))).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-41] nested, generator, pipe and callback calls differ from the recommended output only in the airlock form',
    async () => {
      const source = textOf(
        EFFECT_IMPORT,
        DECLARED,
        'export const nested = Effect.tryPromise({ try: () => Effect.runPromise(Effect.promise(load)), catch: (cause) => new Error(String(cause)) });',
        `export const gen = Effect.gen(function* () { const a = yield* Effect.tryPromise({ try: load, catch: () => new Error('x') }); return a; });`,
        'export const piped = Effect.promise(load).pipe(Effect.map((n) => n + 1));',
        'export const raced = Effect.callback<number>((resume) => { resume(Effect.succeed(1)); });',
      );
      const strict = await presetProject('strict', { 'src/a.ts': source });
      const recommended = await presetProject('recommended', { 'src/a.ts': source });
      await migrate(strict, ['src/a.ts']);
      await migrate(recommended, ['src/a.ts']);
      const moved = await readFileText(strict, 'src/a.ts');
      expect(countOf(moved, 'noRetryAirlock(')).toBe(5);
      expect(withoutImports(writtenBack(moved))).toBe(
        withoutImports(await readFileText(recommended, 'src/a.ts')),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('the codemod in a project that does not enforce the edge rule', () => {
  it(
    '[ALF-02] [regression] recommended and migrate-from-effect keep the inline airlock and get no folder',
    async () => {
      for (const preset of ['recommended', 'migrate-from-effect']) {
        const dir = await presetProject(preset, LOAD_FILES);
        const result = await migrate(dir, ['src/errors.ts', 'src/load.ts']);
        expect(await readFileText(dir, 'src/load.ts'), preset).toBe(
          textOf(
            CORE_IMPORT,
            ERRORS_IMPORT,
            'export const load = (id: string) =>',
            '  airlock({ classify: (cause) => new LoadError({ cause }), retryOnError: false })(() => fetch(id));',
          ),
        );
        expect(result.airlockPlacement, preset).toBeUndefined();
        expect(existsSync(join(dir, 'airlocks')), preset).toBe(false);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-05] [regression] a project with no ESLint config keeps the inline airlock and gets no note',
    async () => {
      const dir = await makeProject({ 'src/a.ts': PROMISE_SOURCE });
      await linkWorkspace(dir, ['core', 'kernel']);
      const result = await migrate(dir, ['src/a.ts']);
      expect(await readFileText(dir, 'src/a.ts')).toBe(PROMISE_INLINE);
      expect(result.airlockPlacement).toBeUndefined();
      expect(existsSync(join(dir, 'airlocks'))).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-06] a config that cannot be loaded gives one note, and only when the run created an airlock',
    async () => {
      const config = { 'eslint.config.mjs': BROKEN_CONFIG };
      const dir = await presetProject('strict', { ...config, 'src/a.ts': PROMISE_SOURCE });
      const result = await migrate(dir, ['src/a.ts']);
      expect(result.airlockPlacement?.notes).toHaveLength(1);
      expect(result.airlockPlacement?.written).toStrictEqual([]);
      expect(await readFileText(dir, 'src/a.ts')).toBe(PROMISE_INLINE);

      const quiet = await presetProject('strict', { ...config, 'src/b.ts': EFFECT_B });
      const silent = await migrate(quiet, ['src/b.ts']);
      expect(silent.changedFiles).toStrictEqual(['src/b.ts']);
      expect(silent.airlockPlacement).toBeUndefined();
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('the folder of the airlock file', () => {
  it(
    '[ALF-09] the detected folder comes first, and a configured folder is used when the compiler rejects the detected one',
    async () => {
      const files = {
        ...CORE_STUB,
        'eslint.config.mjs': eslintConfigOf('strict', {
          [EDGE_RULE]: ['error', { airlockDirs: ['src/gateway'] }],
        }),
        'src/load.ts': EMIT_SOURCE,
      };
      const detected = await presetProject('strict', {
        ...files,
        'tsconfig.json': emittingConfig({ rootDir: 'src' }),
      });
      const first = await migrate(detected, ['src/load.ts']);
      expect(first.airlockPlacement?.written).toStrictEqual(['src/airlocks/no-retry.ts']);
      expect(await edgeFindings(detected)).toStrictEqual([]);

      const configured = await presetProject('strict', {
        ...files,
        'tsconfig.base.json': emittingConfig({ rootDir: 'src' }, {}),
        'tsconfig.json': JSON.stringify({
          extends: './tsconfig.base.json',
          include: ['src', 'types'],
        }),
      });
      const second = await migrate(configured, ['src/load.ts']);
      expect(second.airlockPlacement?.written).toStrictEqual(['src/gateway/no-retry.ts']);
      expect(await readFileText(configured, 'src/load.ts')).toContain(
        `import { noRetryAirlock } from './gateway/no-retry.js';`,
      );
      expect(await edgeFindings(configured)).toStrictEqual([]);
      expect(await emitProject(configured)).toStrictEqual({
        codes: [],
        dist: ['gateway', 'load.js'],
      });

      const quoted = await presetProject('strict', {
        ...files,
        'eslint.config.mjs': eslintConfigOf('strict', {
          [EDGE_RULE]: ['error', { airlockDirs: ["src/team's-edge"] }],
        }),
        'tsconfig.json': emittingConfig({ rootDir: 'src' }),
      });
      const quotedResult = await migrate(quoted, ['src/load.ts']);
      expect(quotedResult.airlockPlacement?.written).toStrictEqual(["src/team's-edge/no-retry.ts"]);
      expect(await readFileText(quoted, 'src/load.ts')).toContain(
        `from './team\\'s-edge/no-retry.js';`,
      );
      expect(await emitProject(quoted)).toStrictEqual({
        codes: [],
        dist: ["team's-edge", 'load.js'],
      });

      const compositeFiles = {
        ...files,
        'tsconfig.json': JSON.stringify({
          compilerOptions: {
            composite: true,
            rootDir: 'src',
            outDir: 'dist',
            module: 'nodenext',
            moduleResolution: 'nodenext',
          },
          files: ['src/load.ts'],
        }),
      };
      const excluded = await presetProject('strict', compositeFiles);
      const excludedResult = await migrate(excluded, ['src/load.ts']);
      expect(excludedResult.airlockPlacement?.written).toStrictEqual([]);
      expect(excludedResult.airlockPlacement?.notes).toHaveLength(1);
      expect(await readFileText(excluded, 'src/load.ts')).toContain('airlock(');

      const included = await presetProject('strict', {
        ...files,
        'tsconfig.json': JSON.stringify({
          compilerOptions: {
            composite: true,
            rootDir: 'src',
            outDir: 'dist',
            module: 'nodenext',
            moduleResolution: 'nodenext',
          },
          include: ['src'],
        }),
      });
      const includedResult = await migrate(included, ['src/load.ts']);
      expect(includedResult.airlockPlacement?.written).toStrictEqual(['src/airlocks/no-retry.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-28] with rootDir src the file is in src/airlocks, and the compiler and the rule accept it',
    async () => {
      const dir = await presetProject('strict', {
        ...CORE_STUB,
        'tsconfig.json': emittingConfig({ rootDir: 'src' }),
        'src/load.ts': EMIT_SOURCE,
      });
      const result = await migrate(dir, ['src/load.ts']);
      expect(result.airlockPlacement?.written).toStrictEqual(['src/airlocks/no-retry.ts']);
      expect(await readFileText(dir, 'src/airlocks/no-retry.ts')).toBe(HELPER_TEXT);
      expect(await readFileText(dir, 'src/load.ts')).toBe(EMIT_MOVED);
      expect(await edgeFindings(dir)).toStrictEqual([]);
      expect(await emitProject(dir)).toStrictEqual({ codes: [], dist: ['airlocks', 'load.js'] });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-29] with no rootDir the emitted files keep their places',
    async () => {
      const dir = await presetProject('strict', {
        ...CORE_STUB,
        'tsconfig.json': emittingConfig({}),
        'src/load.ts': EMIT_SOURCE,
      });
      expect(await emitProject(dir)).toMatchObject({ dist: ['load.js'] });
      const result = await migrate(dir, ['src/load.ts']);
      expect(result.airlockPlacement?.written).toStrictEqual(['src/airlocks/no-retry.ts']);
      expect(await readFileText(dir, 'src/load.ts')).toBe(EMIT_MOVED);
      expect(await emitProject(dir)).toStrictEqual({ codes: [], dist: ['airlocks', 'load.js'] });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-30] the source root decides: lib/airlocks for rootDir lib, and src/airlocks is no border of a project rooted at its folder',
    async () => {
      const library = await presetProject('strict', {
        ...CORE_STUB,
        'tsconfig.json': emittingConfig({ rootDir: 'lib' }, { include: ['lib'] }),
        'lib/load.ts': EMIT_SOURCE,
      });
      const inLibrary = await migrate(library, ['lib/load.ts']);
      expect(inLibrary.airlockPlacement?.written).toStrictEqual(['lib/airlocks/no-retry.ts']);
      expect(await readFileText(library, 'lib/load.ts')).toBe(EMIT_MOVED);
      expect(await edgeFindings(library)).toStrictEqual([]);

      const rooted = await presetProject('strict', { 'src/airlocks/a.ts': PROMISE_SOURCE });
      const atRoot = await migrate(rooted, ['src/airlocks/a.ts']);
      expect(atRoot.airlockPlacement?.written).toStrictEqual([HELPER]);
      expect(await readFileText(rooted, 'src/airlocks/a.ts')).toBe(
        textOf(
          `import { noRetryAirlock } from '../../airlocks/no-retry.ts';`,
          DECLARED,
          FRESH_MOVED,
        ),
      );
      expect(await edgeFindings(rooted)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
