import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';

import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { lintTargetOf, lintTargets } from './support/lint-targets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const FLOATING = '@typescript-eslint/no-floating-promises';
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const EMITTED = 'dep/out-tsc/index.d.ts';
const BUILT = 'dep/dist/index.d.ts';
const WRONG_TYPE = 'export declare function save(): void;\n';

let root = '';

function write(file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

function project(references: readonly string[]): string {
  return JSON.stringify({
    extends: '../tsconfig.base.json',
    compilerOptions: { rootDir: 'src', outDir: 'out-tsc' },
    include: ['src/**/*.ts'],
    references: references.map((reference) => ({ path: reference })),
  });
}

function manifest(): string {
  return JSON.stringify({
    name: 'dep',
    type: 'module',
    exports: {
      '.': { '@better-effect/source': './src/index.ts', types: './dist/index.d.ts' },
    },
  });
}

async function findings(): Promise<readonly string[]> {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        plugins: { '@typescript-eslint': tseslint.plugin },
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: { projectService: true, tsconfigRootDir: root },
        },
        rules: { [FLOATING]: 'error' },
      },
    ],
  });
  const results = await eslint.lintFiles(['use/src']);
  return results.flatMap(({ messages }) =>
    messages.map(({ line, ruleId, message }) => `${String(line)} ${ruleId ?? message}`),
  );
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'lint-own-program-')));
  write('tsconfig.base.json', readFileSync(path.join(REPO_ROOT, 'tsconfig.base.json'), 'utf8'));
  write('package.json', JSON.stringify({ type: 'module' }));
  write('dep/package.json', manifest());
  write('dep/tsconfig.json', project([]));
  write('dep/src/index.ts', 'export async function save(): Promise<void> {}\n');
  write('use/tsconfig.json', project(['../dep']));
  write('use/src/bad.ts', "import { save } from 'dep';\nsave();\n");
  write('use/src/good.ts', "import { save } from 'dep';\nawait save();\n");
  mkdirSync(path.join(root, 'node_modules'));
  symlinkSync('../dep', path.join(root, 'node_modules/dep'), 'dir');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('lint needs no output of the type check: unit tests generated from this BDD description: Given that lint and typecheck of the affected projects start at the same time, When a typed rule reads the type of a dependency, Then it finds the violation with no output of the type check (LOP-01), an output that says another type changes no finding (LOP-02), a type from the source that is wrong does change the finding, so the test can see a difference (LOP-03), no lint target waits for a typecheck or for a build (LOP-04), every lint command loads its rules from the sources, because no build comes before it (LOP-05), and a project with its own options keeps the default ones too while a project with no lint target gives none (LOP-06)', () => {
  it('[LOP-01] a typed rule finds a floating promise of a dependency that was never checked or built (valid)', async () => {
    expect(await findings()).toStrictEqual([`2 ${FLOATING}`]);
  });

  it('[LOP-02] a wrong declaration in the output of the type check and of the build changes no finding (invalid)', async () => {
    write(EMITTED, WRONG_TYPE);
    write(BUILT, WRONG_TYPE);
    expect(await findings()).toStrictEqual([`2 ${FLOATING}`]);
  });

  it('[LOP-03] the finding goes away when the source of the dependency has the other type (exceptional)', async () => {
    write('dep/src/index.ts', 'export function save(): void {}\n');
    expect(await findings()).toStrictEqual([]);
  });

  it('[LOP-04] no lint target waits for a target of another project, and only the website waits for its own content types (valid)', () => {
    const waiting = lintTargets(REPO_ROOT).filter(({ dependsOn }) => dependsOn.length > 0);
    expect(waiting.map(({ name }) => name)).toStrictEqual(['website']);
    expect(
      waiting.flatMap(({ dependsOn }) => dependsOn.map((entry) => JSON.stringify(entry))),
    ).toStrictEqual(['"sync"']);
  });

  it('[LOP-05] each lint target runs its commands with the condition of the sources (valid)', () => {
    const targets = lintTargets(REPO_ROOT);
    expect(targets.length).toBeGreaterThan(50);
    const without = targets.filter(({ env }) => env['NODE_OPTIONS'] !== SOURCE_CONDITION);
    expect(without.map(({ name }) => name)).toStrictEqual([]);
  });

  it('[LOP-06] the defaults of the workspace stand under the options of a project, and a project with no lint target gives none (exceptional)', () => {
    const defaults = { dependsOn: ['^typecheck'], options: { env: { A: '1' } } };
    const own = { name: 'a', targets: { lint: { options: { commands: ['eslint a', 3] } } } };
    const found = lintTargetOf(own, defaults);
    expect(found).toMatchObject({ dependsOn: ['^typecheck'], commands: ['eslint a'] });
    expect(isRecord(found?.env) ? found.env : {}).toStrictEqual({ A: '1' });
    expect(lintTargetOf({ name: 'b', targets: {} }, defaults)).toBeUndefined();
  });
});
