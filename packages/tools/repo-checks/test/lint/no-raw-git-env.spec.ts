import { describe, expect, it } from '@rstest/core';
import { lintRule } from '../lint-rules/support/local-rule-lint.ts';

const RULE = 'no-raw-git-env';
const RULE_ID = 'local/no-raw-git-env';
const SPEC = 'packages/sample/test/sample.spec.ts';
const RUNNER_SPEC = 'ze-factory/apps/cli/test/sample.spec.ts';
const RISK =
  'A raw environment spread keeps `GIT_*` variables that can point Git at the caller’s repository.';
const SHARED_MESSAGE = `${RISK} Replace the spread with \`...isolatedGitEnvironment(home)\` using a test-owned home. The runner equivalent is \`GIT_ENVIRONMENT\` from \`./support/git-fixture.ts\`.`;
const RUNNER_MESSAGE = `${RISK} Replace the spread with \`...GIT_ENVIRONMENT\` from \`./support/git-fixture.ts\`. The shared test helper is \`isolatedGitEnvironment(home)\`.`;

const shared = (line: number, column: number) =>
  [RULE_ID, 'rawGitEnv', SHARED_MESSAGE, line, column, undefined, undefined] as const;

const runner = (line: number, column: number) =>
  [RULE_ID, 'runnerGitEnv', RUNNER_MESSAGE, line, column, undefined, undefined] as const;

const findingsIn = (code: string, filename = SPEC, cwd?: string) =>
  lintRule(RULE, code, filename, [], cwd).map(
    ({ ruleId, messageId, message, line, column, fix, suggestions }) =>
      [ruleId, messageId, message, line, column, fix, suggestions] as const,
  );

function expectReports(
  codes: readonly string[],
  expected: readonly (readonly ReturnType<typeof shared | typeof runner>[])[],
): void {
  expect(codes.map((code) => findingsIn(code))).toStrictEqual(expected);
}

function expectSilent(codes: readonly string[]): void {
  expectReports(
    codes,
    codes.map(() => []),
  );
}

describe('[no-raw-git-env] a test does not build a git environment from the variables of its caller', () => {
  it('[RGE-01] a raw spread of process.env is reported once with the whole message and no fix', () => {
    expectReports([`const env = { ...process.env, GIT_NO_LAZY_FETCH: '1' };`], [[shared(1, 15)]]);
  });

  it('[RGE-02] a frozen environment is reported at the spread, and only a runner spec is sent to the runner fixture first', () => {
    const code = `const env = Object.freeze({ ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' });`;
    const files = [
      RUNNER_SPEC,
      'ze-factory/apps/cli/test/deep/nested.spec.ts',
      'ze-factory/domain/sample/test/sample.spec.ts',
      'packages/cli/test/sample.spec.ts',
      'ze-factory/apps/cli/src/example.spec.ts',
    ];

    expect(files.map((file) => findingsIn(code, file))).toStrictEqual([
      [runner(1, 29)],
      [runner(1, 29)],
      [shared(1, 29)],
      [shared(1, 29)],
      [shared(1, 29)],
    ]);
  });

  it('[RGE-03] env imported from node:process is reported by its own name, by another name and when the import comes later', () => {
    expectReports(
      [
        `import { env } from 'node:process';\nconst a = { ...env, GIT_AUTHOR_NAME: 'Test' };`,
        `import { env as inherited } from 'node:process';\nconst a = { ...inherited, GIT_DIR: dir };`,
        `const a = { ...env, GIT_DIR: dir };\nimport { env } from 'node:process';`,
      ],
      [[shared(2, 13)], [shared(2, 13)], [shared(1, 13)]],
    );
  });

  it('[RGE-04] env of a default or namespace import of node:process is reported, also under another name', () => {
    expectReports(
      [
        `import process from 'node:process';\nconst a = { ...process.env, GIT_DIR: dir };`,
        `import host from 'node:process';\nconst a = { ...host.env, GIT_DIR: dir };`,
        `import * as host from 'node:process';\nconst a = { ...host.env, GIT_DIR: dir };`,
        `const a = { ...host.env, GIT_DIR: dir };\nimport * as host from 'node:process';`,
      ],
      [[shared(2, 13)], [shared(2, 13)], [shared(2, 13)], [shared(1, 13)]],
    );
  });

  it('[RGE-05] a clean environment with a git key, and a raw environment with another key, are not reported', () => {
    expectSilent([
      `const a = { ...isolatedGitEnvironment(home), GIT_AUTHOR_NAME: 'Test' };`,
      `const a = { ...process.env, NO_COLOR: '1' };`,
      `const a = { ...process.argv, GIT_DIR: dir };`,
      `const a = { ...cleanEnvironment, GIT_DIR: dir };`,
      `const a = { ...env, GIT_DIR: dir };`,
    ]);
  });

  it('[RGE-06] source outside the tests is not reported, also in a package named test', () => {
    const codes = [
      `const env = { ...process.env, GIT_NO_LAZY_FETCH: '1' };`,
      `const env = Object.freeze({ ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' });`,
    ];
    const files = [
      'packages/sample/src/sample.ts',
      'packages/test/src/example.ts',
      'tools/scripts/sample.ts',
      'ze-factory/apps/cli/src/sample.ts',
    ];

    expect(files.map((file) => codes.map((code) => findingsIn(code, file)))).toStrictEqual(
      files.map(() => [[], []]),
    );
  });

  it('[RGE-07] a type-only import, another export or module and a nested env are not reported', () => {
    expectSilent([
      `import type { env } from 'node:process';\nconst a = { ...env, GIT_DIR: dir };`,
      `import { type env } from 'node:process';\nconst a = { ...env, GIT_DIR: dir };`,
      `import type process from 'node:process';\nconst a = { ...process.env, GIT_DIR: dir };`,
      `import type * as host from 'node:process';\nconst a = { ...host.env, GIT_DIR: dir };`,
      `import { argv as env } from 'node:process';\nconst a = { ...env, GIT_DIR: dir };`,
      `import { env } from 'node:process/env';\nconst a = { ...env, GIT_DIR: dir };`,
      `import { env } from 'process';\nconst a = { ...env, GIT_DIR: dir };`,
      `import { env } from './settings.ts';\nconst a = { ...env, GIT_DIR: dir };`,
      `import process from './process.ts';\nconst a = { ...process.env, GIT_DIR: dir };`,
      `import * as host from 'node:process';\nconst a = { ...host.promises.env, GIT_DIR: dir };`,
      `const a = { ...promises.env, GIT_DIR: dir };`,
      `const a = { ...service.process.env, GIT_DIR: dir };`,
    ]);
  });

  it('[RGE-08] a local name that hides process or env is not reported, and the outer import still is', () => {
    expectReports(
      [
        `function build(process) {\n  return { ...process.env, GIT_DIR: dir };\n}`,
        `const process = host;\nconst a = { ...process.env, GIT_DIR: dir };`,
        `function build() {\n  const a = { ...process.env, GIT_DIR: dir };\n  if (on) {\n    var process = host;\n  }\n  return a;\n}`,
        `enum process {\n  env,\n}\nconst a = { ...process.env, GIT_DIR: dir };`,
        `namespace process {\n  export const env = {};\n}\nconst a = { ...process.env, GIT_DIR: dir };`,
        `import { env } from 'node:process';\nfunction build(env) {\n  return { ...env, GIT_DIR: dir };\n}`,
        `import { env } from 'node:process';\nfunction build(env) {\n  return { ...env, GIT_DIR: dir };\n}\nconst a = { ...env, GIT_DIR: dir };`,
        `function build() {\n  return { ...process.env, GIT_DIR: dir };\n}`,
        `items.map(() => {\n  return { ...process.env, GIT_DIR: dir };\n});`,
        `import host from 'node:process';\nfunction build() {\n  return { ...host.env, GIT_DIR: dir };\n}`,
        `import { env as inherited } from 'node:process';\nfunction build() {\n  return { ...inherited, GIT_DIR: dir };\n}`,
      ],
      [
        [],
        [],
        [],
        [],
        [],
        [],
        [shared(5, 13)],
        [shared(2, 12)],
        [shared(2, 12)],
        [shared(3, 12)],
        [shared(3, 12)],
      ],
    );
  });

  it('[RGE-09] each static form of a GIT_ key is reported, before or after the spread', () => {
    expectReports(
      [
        `const a = { ...process['env'], GIT_DIR: dir };`,
        `const a = { ...process.env, GIT_DIR };`,
        `const a = { ...process.env, 'GIT_DIR': dir };`,
        `const a = { ...process.env, ['GIT_DIR']: dir };`,
        `const a = { ...process.env, [\`GIT_DIR\`]: dir };`,
        `const a = { ...process.env, GIT_: dir };`,
        `const a = { GIT_DIR: dir, ...process.env };`,
      ],
      [
        [shared(1, 13)],
        [shared(1, 13)],
        [shared(1, 13)],
        [shared(1, 13)],
        [shared(1, 13)],
        [shared(1, 13)],
        [shared(1, 27)],
      ],
    );
    expectSilent([
      `const a = { ...process.env, GIT: dir };`,
      `const a = { ...process.env, git_dir: dir };`,
      `const a = { ...process.env, XGIT_DIR: dir };`,
      `const a = { ...process.env, '': dir };`,
      `const a = { ...process.env, 1: dir };`,
      `const a = { ...process.env, [name]: dir };`,
      `const a = { ...process.env, [GIT_DIR]: dir };`,
      `const a = { ...process.env, [\`GIT_\${name}\`]: dir };`,
      `const a = { ...process[env], GIT_DIR: dir };`,
      `const a = { ...null, GIT_DIR: dir };`,
      `const a = { ...process.env };`,
      `const a = {};`,
      `const a = [];`,
    ]);
  });

  it('[RGE-10] parentheses, type assertions and optional chains do not hide the spread or the key', () => {
    const codes = [
      `const a = { ...(process.env), GIT_DIR: dir };`,
      `const a = { ...(process).env, GIT_DIR: dir };`,
      `const a = { ...process.env as Env, GIT_DIR: dir };`,
      `const a = { ...process.env!, GIT_DIR: dir };`,
      `const a = { ...process.env satisfies Env, GIT_DIR: dir };`,
      `const a = { ...process?.env, GIT_DIR: dir };`,
      `const a = { ...(process as Host).env, GIT_DIR: dir };`,
      `const a = { ...process!.env, GIT_DIR: dir };`,
      `const a = { ...(process satisfies Host).env, GIT_DIR: dir };`,
      `const a = { ...process.env, ['GIT_DIR' as const]: dir };`,
    ];
    const imported = [
      `import { env } from 'node:process';\nconst a = { ...env!, GIT_DIR: dir };`,
      `import { env } from 'node:process';\nconst a = { ...(env as Env), GIT_DIR: dir };`,
      `import * as host from 'node:process';\nconst a = { ...host?.env, GIT_DIR: dir };`,
    ];

    expectReports(
      codes,
      codes.map(() => [shared(1, 13)]),
    );
    expectReports(
      imported,
      imported.map(() => [shared(2, 13)]),
    );
  });

  it('[RGE-11] each raw spread is reported once, at any depth, and keys of one object do not count for another', () => {
    expectReports(
      [
        `wrap(Object.freeze({ env: { ...process.env, GIT_DIR: dir } }));`,
        `const a = { ...process.env, ...process.env, GIT_DIR: dir };`,
        `const a = { ...process.env, GIT_DIR: dir, GIT_WORK_TREE: tree };`,
        `const a = { ...isolatedGitEnvironment(home), ...process.env, GIT_DIR: dir };`,
        `const a = { ...process.env, ...isolatedGitEnvironment(home), GIT_DIR: dir };`,
      ],
      [
        [shared(1, 29)],
        [shared(1, 13), shared(1, 29)],
        [shared(1, 13)],
        [shared(1, 46)],
        [shared(1, 13)],
      ],
    );
    expectSilent([
      `const a = { ...process.env, nested: { GIT_DIR: dir } };`,
      `const a = { GIT_DIR: dir, nested: { ...process.env } };`,
      `const a = { ...{ ...process.env }, GIT_DIR: dir };`,
    ]);
  });

  it('[RGE-12] type positions and uses of the environment that spread nothing are not reported', () => {
    expectSilent([
      `type Env = typeof process.env;`,
      `let a: NodeJS.ProcessEnv;`,
      `interface Env extends process.env {\n  GIT_DIR: string;\n}`,
      `class Env implements process.env {\n  GIT_DIR = '';\n}`,
      `export type { ProcessEnv } from 'node:process';`,
      `type Env = NodeJS.ProcessEnv | { GIT_DIR: string };`,
      `const inherited = process.env;\nconst a = { ...inherited, GIT_DIR: dir };`,
      `run(process.env, { GIT_DIR: dir });`,
      `export { env } from 'node:process';`,
      `target.env = process.env;\ntarget.GIT_DIR = dir;`,
      `const a = { kind: typeof process.env, GIT_DIR: dir };`,
      `const a = { value: void process.env, GIT_DIR: dir };`,
      `new Runner(process.env, { GIT_DIR: dir });`,
    ]);
  });

  it('[RGE-13] text that looks like a spread is not reported, and a comment or a quote does not hide a real one', () => {
    expectSilent([
      `const a = '{ ...process.env, GIT_DIR: dir }';`,
      `// { ...process.env, GIT_DIR: dir }\nconst a = {};`,
      `/* { ...process.env, GIT_DIR: dir } */\nconst a = {};`,
      `const a = { ...'process.env', GIT_DIR: dir };`,
      `const a = { ...process.env, note: 'GIT_DIR' };`,
    ]);
    expectReports(
      [
        `const a = { .../* caller */process.env, GIT_DIR: dir };`,
        `const a = { ...process.env, "GIT_CONFIG_KEY_'0'": dir };`,
      ],
      [[shared(1, 13)], [shared(1, 13)]],
    );
  });

  it('[RGE-14] a partly converted CRLF file gets the same report twice, and no file changes the result of the next', () => {
    const partlyConverted = `const safe = { ...isolatedGitEnvironment(home), GIT_DIR: dir };\r\nconst raw = { ...process.env, GIT_DIR: dir };\r\n`;

    expectReports(
      [
        partlyConverted,
        partlyConverted,
        `import { env } from 'node:process';\nconst a = { ...env, GIT_DIR: dir };`,
        `const a = { ...env, GIT_DIR: dir };`,
      ],
      [[shared(2, 15)], [shared(2, 15)], [shared(2, 13)], []],
    );
  });

  it('[RGE-15] only a spec file or a test folder of a package or a tool, relative to the working folder, is checked', () => {
    const code = `const a = { ...process.env, GIT_DIR: dir };`;
    const tests = [
      'sample.spec.ts',
      'packages/sample/test/support/help.ts',
      'packages/test/test/example.ts',
      'tools/test/help.ts',
      'tools/hooks/test/support/help.ts',
      'packages\\sample\\test\\help.ts',
    ];
    const sources = [
      'packages/tools/io/test/support/help.ts',
      'ze-factory/apps/cli/test/support/help.ts',
      'apps/website/test/support/help.ts',
      'packages/sample/tests/help.ts',
      'packages/sample/src/sample.test.ts',
      'packages/sample/src/spec.ts',
      'packages/sample/test.ts',
      'tools/hooks/test.ts',
    ];

    expect(tests.map((file) => findingsIn(code, file))).toStrictEqual(
      tests.map(() => [shared(1, 13)]),
    );
    expect(sources.map((file) => findingsIn(code, file))).toStrictEqual(sources.map(() => []));
    expect([
      findingsIn(code, '/work/packages/sample/test/help.ts', '/work'),
      findingsIn(code, '/work/packages/sample/test/src/help.ts', '/work/packages/sample/test'),
    ]).toStrictEqual([[shared(1, 13)], []]);
  });
});
