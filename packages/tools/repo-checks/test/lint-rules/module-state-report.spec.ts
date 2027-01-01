import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';
import { MODULE_STATE_ARGS } from './support/lint-rules-targets.ts';

const WORKSPACE = path.resolve(import.meta.dirname, '../../../../..');
const SCRIPT = path.join(WORKSPACE, 'packages/tools/lint-rules/src/module-state-report.ts');
const FIXTURES = path.join(WORKSPACE, 'tools/fixtures/module-state');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const GLOB = 'packages/*/src/**/*.ts';
const ROOT_CONFIGS = ['.oxlintrc.json', 'eslint.config.ts'];
const ALPHA = 'packages/alpha/src/state.ts';
const BETA = 'packages/beta/src/tables.ts';
const LITERAL_MESSAGE =
  'Any caller can change this module-level object or array. Fix: wrap it in `Object.freeze`, and each nested literal too. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';
const REGEX_MESSAGE =
  'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';
const ERROR_BASE_MESSAGE =
  'A module-level error base class can change. Fix: wrap the call in `Object.freeze`, keep the `NamedErrorConstructor` type on the const, and extend the const. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';
const LET_MESSAGE =
  'A module-level `let` or `var` holds state that every caller of this module shares. Fix: use `const` with an immutable value, or move the state into a function, an op or a scope';
const HAND_REPAIR =
  '. No mechanical fix applies here. If nothing changes the value, wrap it by hand. If this module changes it, create it inside the function, op or scope that changes it';
const LITERAL_BASE =
  'Any caller can change this module-level object or array. Fix: wrap it in `Object.freeze`, and each nested literal too';
const FIRST = 'packages/alpha/src/one.ts';
const SECOND = 'packages/beta/src/two.ts';
const SPEC = 'packages/alpha/src/one.spec.ts';
const EXPECTED: readonly string[] = [
  `${ALPHA}:1:5 moduleLet`,
  `${ALPHA}:2:25 unfrozenLiteral`,
  `${ALPHA}:3:14 statefulRegex`,
  `${BETA}:1:14 mutableCollection`,
  `${BETA}:2:30 mutableCollection`,
];

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const tempDirs: string[] = [];

function runScript(
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): Run {
  const childEnv = { ...env };
  if ((childEnv['FORCE_COLOR'] ?? '') !== '') delete childEnv['NO_COLOR'];
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [SOURCE_CONDITION, SCRIPT, ...MODULE_STATE_ARGS, ...args],
    {
      cwd,
      encoding: 'utf8',
      env: childEnv,
    },
  );
  return { status, stdout, stderr };
}

function report(root: string): Run {
  return runScript(['--root', root], WORKSPACE);
}

function linesOf(output: string): readonly string[] {
  return output.split('\n').filter((line) => line !== '');
}

function manifestOf(entries: readonly string[]): string {
  const exported = entries.map(
    (entry, index) => [`./entry-${String(index)}`, `./${entry}`] as const,
  );
  return JSON.stringify({ exports: Object.fromEntries(exported) });
}

function manifestsOf(files: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  const sources = Object.keys(files).filter(
    (file) => /^packages\/[^/]+\/src\/.+\.ts$/u.test(file) && !file.endsWith('.spec.ts'),
  );
  const folders = new Set(sources.map((file) => file.split('/').slice(0, 2).join('/')));
  return Object.fromEntries(
    [...folders].map((folder) => [
      `${folder}/package.json`,
      manifestOf(
        sources
          .filter((file) => file.startsWith(`${folder}/`))
          .map((file) => file.slice(folder.length + 1)),
      ),
    ]),
  );
}

function temporaryTree(files: Readonly<Record<string, string>>, published = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'module-state-'));
  tempDirs.push(root);
  const manifests = published ? manifestsOf(files) : {};
  for (const [file, content] of Object.entries({ ...manifests, ...files })) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

function bytesOf(
  root: string,
  files: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.keys(files).map((file) => [file, readFileSync(path.join(root, file), 'utf8')]),
  );
}

function read(file: string): string {
  return readFileSync(path.join(WORKSPACE, file), 'utf8');
}

function jsonValue(file: string, ...keys: readonly string[]): unknown {
  let value: unknown = JSON.parse(read(file));
  for (const key of keys) value = isRecord(value) ? value[key] : undefined;
  return value;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('module-state-report', () => {
  it('[MR-01] findings in two packages are listed and counted', () => {
    const root = path.join(FIXTURES, 'findings');
    for (const result of [report(root), runScript([], root)]) {
      expect(result.status, result.stderr).toBe(0);
      const lines = linesOf(result.stdout);
      const findings = lines.slice(0, -3);
      expect(findings.map((line) => line.split(' ').slice(0, 2).join(' '))).toStrictEqual(EXPECTED);
      for (const finding of findings) expect(finding).toContain('Fix:');
      expect(lines.slice(-3)).toStrictEqual(['alpha: 3', 'beta: 2', 'total: 5']);
    }
  });

  it('[MR-02] a clean tree, with the root taken from the current folder', () => {
    const result = runScript([], path.join(FIXTURES, 'clean'));
    expect(result.status, result.stderr).toBe(0);
    expect(linesOf(result.stdout)).toStrictEqual(['total: 0']);
  });

  it('[MR-03] a tree where nothing matches is not a clean run (exceptional)', () => {
    const result = report(temporaryTree({}));
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain(GLOB);
    expect(result.stdout).not.toContain('total:');
  });

  it('[MR-04] a file that does not parse is not a clean run (exceptional)', () => {
    const result = report(temporaryTree({ 'packages/delta/src/broken.ts': 'const = ;\n' }));
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('broken.ts');
    expect(result.stdout).not.toContain('total:');
  });

  it('[MR-05] the report has an Nx target', () => {
    expect(jsonValue('tools/project.json', 'targets', 'module-state')).toMatchObject({
      cache: false,
      options: { command: 'nx run tools-lint-rules:module-state' },
    });
    expect(
      jsonValue('packages/tools/lint-rules/project.json', 'targets', 'module-state'),
    ).toMatchObject({
      cache: false,
      dependsOn: ['^build'],
      options: {
        command:
          "node packages/tools/lint-rules/src/module-state-report.ts --plugin tools/lint-local/local.plugin.ts --public-exports tools/scripts/changed-lint-public.ts --glob 'packages/*/src/**/*.ts' --ignore 'packages/*/src/**/test/**'",
      },
    });
  });

  it('[MR-06] [regression] the report is not a check script and no root config file names the rule', () => {
    const check = jsonValue('package.json', 'scripts', 'check');
    expect(check).toStrictEqual(expect.any(String));
    expect(check).not.toContain('module-state');
    for (const config of ROOT_CONFIGS)
      expect(read(config), config).not.toContain('no-module-state');
  });

  it('[MR-07] [regression] an unknown option is not a clean run (invalid)', () => {
    const result = runScript(['--bogus'], WORKSPACE);
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain("Unknown option '--bogus'");
    expect(result.stdout).not.toContain('total:');
  });

  it('[MR-08] [regression] --root without a value is not a clean run (invalid)', () => {
    const result = runScript(['--root'], WORKSPACE);
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain("Option '--root <value>' argument missing");
    expect(result.stdout).not.toContain('total:');
  });

  it('[MR-09] --fix with named files rewrites only those files and reports what remains of them', () => {
    const files = {
      [FIRST]:
        "export const NAMES = ['a', 'b'];\n// eslint-disable-next-line no-console -- reason\nconsole.log(NAMES);\nexport const WORD = /a+/u;\nexport const STATEFUL = /a+/g;\n",
      [SECOND]: 'export const LIMITS = { max: 3 };\n',
      'packages/gamma/src/three.ts': 'export const OTHER = [1];\n',
    };
    const root = temporaryTree(files);
    const result = runScript(['--root', root, '--fix', FIRST, path.join(root, SECOND)], WORKSPACE, {
      ...process.env,
      FORCE_COLOR: '1',
      NO_COLOR: '1',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    const lines = linesOf(result.stdout);
    expect(lines.slice(0, 2)).toStrictEqual([`fixed: ${FIRST}`, `fixed: ${SECOND}`]);
    expect(lines.slice(2, -2)).toHaveLength(1);
    expect(lines[2]).toMatch(new RegExp(`^${FIRST}:5:25 statefulRegex .*Fix: `, 'u'));
    expect(lines.slice(-2)).toStrictEqual(['alpha: 1', 'total: 1']);
    expect(bytesOf(root, files)).toStrictEqual({
      ...files,
      [FIRST]:
        "export const NAMES = Object.freeze(['a', 'b']);\n// eslint-disable-next-line no-console -- reason\nconsole.log(NAMES);\nexport const WORD = Object.freeze(/a+/u);\nexport const STATEFUL = /a+/g;\n",
      [SECOND]: 'export const LIMITS = Object.freeze({ max: 3 });\n',
    });
  });

  it('[MR-10] --fix without files fixes every file the report reads, leaves spec files, and a second run fixes nothing', () => {
    const files = {
      [FIRST]: "export const NAMES = ['a', 'b'];\n",
      [SECOND]: 'export const LIMITS = { max: 3 };\n',
      [SPEC]: 'export const SAMPLE = [1];\n',
    };
    const root = temporaryTree(files);
    const first = runScript(['--root', root, '--fix'], WORKSPACE);
    expect(first.status, first.stderr).toBe(0);
    expect(linesOf(first.stdout)).toStrictEqual([
      `fixed: ${FIRST}`,
      `fixed: ${SECOND}`,
      'total: 0',
    ]);
    expect(bytesOf(root, files)).toStrictEqual({
      [FIRST]: "export const NAMES = Object.freeze(['a', 'b']);\n",
      [SECOND]: 'export const LIMITS = Object.freeze({ max: 3 });\n',
      [SPEC]: files[SPEC],
    });
    const second = runScript(['--root', root, '--fix'], WORKSPACE);
    expect(second.status, second.stderr).toBe(0);
    expect(linesOf(second.stdout)).toStrictEqual(['total: 0']);
  });

  it('[MR-11] --fix with a file the report does not read, or files without --fix, exits 2 and writes nothing (invalid)', () => {
    const files = {
      [FIRST]: "export const NAMES = ['a', 'b'];\n",
      [SECOND]: 'export const LIMITS = { max: 3 };\n',
      [SPEC]: 'export const SAMPLE = [1];\n',
      'packages/alpha/src/script.js': 'export const SCRIPT = [1];\n',
      'tools/outside.ts': 'export const OUTSIDE = [1];\n',
      'packages/alpha/src/broken.ts': 'const = ;\n',
    };
    const refused: readonly string[] = [
      'packages/alpha/src',
      'packages/alpha/src/*.ts',
      SPEC,
      'packages/alpha/src/script.js',
      'tools/outside.ts',
      'packages/alpha/src/missing.ts',
      'packages/alpha/src/broken.ts',
    ];
    for (const argument of refused) {
      const root = temporaryTree(files);
      const result = runScript(['--root', root, '--fix', FIRST, argument, SECOND], WORKSPACE);
      expect(result.status, `${argument}: ${result.stderr}`).toBe(2);
      expect(result.stderr, argument).toContain(
        argument.includes('broken') ? 'broken.ts' : argument,
      );
      expect(result.stdout, argument).not.toMatch(/^(fixed:|total:)/mu);
      expect(bytesOf(root, files), argument).toStrictEqual(files);
    }
    const root = temporaryTree(files);
    const withoutFix = runScript(['--root', root, FIRST], WORKSPACE);
    expect(withoutFix.status, withoutFix.stderr).toBe(2);
    expect(withoutFix.stderr).toContain('files are taken only with --fix');
    expect(withoutFix.stdout).not.toMatch(/^(fixed:|total:)/mu);
    expect(bytesOf(root, files)).toStrictEqual(files);
  });

  it('[MR-11] a file whose name looks like a pattern is taken as the name it spells', () => {
    const bracketed = 'packages/alpha/src/[id].ts';
    const lookalike = 'packages/alpha/src/i.ts';
    const files = {
      [bracketed]: "export const NAMES = ['a'];\n",
      [lookalike]: "export const OTHER = ['b'];\n",
    };
    const root = temporaryTree(files);
    const result = runScript(['--root', root, '--fix', bracketed], WORKSPACE);
    expect(result.status, result.stderr).toBe(0);
    expect(linesOf(result.stdout).slice(0, 1)).toStrictEqual([`fixed: ${bracketed}`]);
    expect(bytesOf(root, files)).toStrictEqual({
      ...files,
      [bracketed]: "export const NAMES = Object.freeze(['a']);\n",
    });
  });

  it('[MR-12] the ordinary report shows the full message text with the command, and writes nothing', () => {
    const files = {
      [FIRST]:
        "export const NAMES = ['a', 'b'];\nexport const WORD = /a+/u;\nexport let depth = 0;\n",
    };
    const root = temporaryTree(files);
    const result = runScript(['--root', root], WORKSPACE, {
      ...process.env,
      FORCE_COLOR: '1',
      NO_COLOR: '1',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(linesOf(result.stdout)).toStrictEqual([
      `${FIRST}:1:22 unfrozenLiteral ${LITERAL_MESSAGE}`,
      `${FIRST}:2:21 unfrozenRegex ${REGEX_MESSAGE}`,
      `${FIRST}:3:12 moduleLet ${LET_MESSAGE}`,
      'alpha: 3',
      'total: 3',
    ]);
    expect(bytesOf(root, files)).toStrictEqual(files);
  });

  it('[MR-13] a finding with no fix shows the hand repair, and --fix writes nothing', () => {
    const files = { [FIRST]: "export const NAMES = ['a'];\nNAMES.push('b');\n" };
    const root = temporaryTree(files);
    for (const result of [
      runScript(['--root', root], WORKSPACE, {
        ...process.env,
        FORCE_COLOR: '1',
        NO_COLOR: '1',
      }),
      runScript(['--root', root, '--fix'], WORKSPACE, {
        ...process.env,
        FORCE_COLOR: '1',
        NO_COLOR: '1',
      }),
    ]) {
      expect(result.status, result.stderr).toBe(0);
      expect(result.stderr).toBe('');
      expect(linesOf(result.stdout)).toStrictEqual([
        `${FIRST}:1:22 unfrozenLiteral ${LITERAL_BASE}${HAND_REPAIR}`,
        'alpha: 1',
        'total: 1',
      ]);
      expect(result.stdout).not.toContain('fixed:');
      expect(bytesOf(root, files)).toStrictEqual(files);
    }
  });

  it('[MR-14] an unfrozen NamedError base is reported with the command, and --fix writes the freeze', () => {
    const files = {
      [FIRST]:
        "import { NamedError, type NamedErrorConstructor } from '@better-effect/kernel';\nconst ParseErrorBase: NamedErrorConstructor<'ParseError'> = NamedError('ParseError');\nexport class ParseError extends ParseErrorBase<object> {}\n",
    };
    const root = temporaryTree(files);
    const plain = report(root);
    expect(plain.status, plain.stderr).toBe(0);
    expect(linesOf(plain.stdout)).toStrictEqual([
      `${FIRST}:2:61 unfrozenErrorBase ${ERROR_BASE_MESSAGE}`,
      'alpha: 1',
      'total: 1',
    ]);
    expect(bytesOf(root, files)).toStrictEqual(files);
    const fixed = runScript(['--root', root, '--fix'], WORKSPACE);
    expect(fixed.status, fixed.stderr).toBe(0);
    expect(linesOf(fixed.stdout)).toStrictEqual([`fixed: ${FIRST}`, 'total: 0']);
    const [line] = (bytesOf(root, files)[FIRST] ?? '').split('\n').slice(1, 2);
    expect(line).toMatch(/Object\.freeze\(NamedError\('ParseError'\)\);$/u);
  });

  it('[MR-15] [regression] an unresolved NamedError call is reported as opaqueValue, and --fix writes nothing', () => {
    const files = {
      [FIRST]: "import { NamedError } from './fake.ts';\nexport const Base = NamedError('Base');\n",
    };
    const root = temporaryTree(files);
    const plain = report(root);
    expect(plain.status, plain.stderr).toBe(0);
    const [finding] = linesOf(plain.stdout);
    expect(finding).toMatch(new RegExp(`^${FIRST}:2:21 opaqueValue `, 'u'));
    expect(finding).not.toContain('--fix');
    const fixed = runScript(['--root', root, '--fix'], WORKSPACE);
    expect(fixed.status, fixed.stderr).toBe(0);
    expect(linesOf(fixed.stdout).at(-1)).toBe('total: 1');
    expect(fixed.stdout).not.toContain('fixed:');
    expect(bytesOf(root, files)).toStrictEqual(files);
  });

  it('[MR-4590-1] --fix on a tree that publishes nothing writes as const on a joined list and leaves an exported constant', () => {
    const exported =
      "export function joined(): string {\n  return NAMES.join('-');\n}\nexport const LIMITS = { max: 3 };\nexport const WORDS: readonly string[] = ['a'];\n";
    const files = { [FIRST]: `const NAMES = ['a', 'b'];\n${exported}` };
    const root = temporaryTree(files, false);
    const result = runScript(['--root', root, '--fix'], WORKSPACE);
    expect(result.status, result.stderr).toBe(0);
    expect(linesOf(result.stdout)).toStrictEqual([
      `fixed: ${FIRST}`,
      `${FIRST}:5:23 unfrozenLiteral Any caller can change this module-level object or array. Fix: give it a type that is \`readonly\` at every level. No mechanical fix applies here`,
      'alpha: 1',
      'total: 1',
    ]);
    expect(bytesOf(root, files)).toStrictEqual({
      [FIRST]: `const NAMES = ['a', 'b'] as const;\n${exported}`,
    });
  });
});
