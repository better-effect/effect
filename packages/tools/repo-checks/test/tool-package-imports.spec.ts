import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { toolPackageImports } from '../src/tool-package-imports.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const SCRIPT = 'packages/tools/repo-checks/src/tool-package-imports.ts';
const PROCESS_TIMEOUT_MS = 60_000;
const ALPHA_FILE = 'packages/tools/alpha/src/a.ts';
const ALPHA_NESTED_FILE = 'packages/tools/alpha/src/nested/deep.ts';
const BETA_FILE = 'packages/tools/beta/src/b.ts';
const SCRIPT_FILE = 'tools/scripts/gate.ts';
const AIRLOCK_FILE = 'tools/scripts/airlocks/gate-io.ts';
const TO_BETA = '../../beta/src/b.ts';
const TO_BETA_FROM_NESTED = `../${TO_BETA}`;
const TO_ALPHA = '../../packages/tools/alpha/src/a.ts';
const TO_ALPHA_FROM_AIRLOCK = `../${TO_ALPHA}`;
const TO_SCRIPTS = '../../../../tools/scripts/gate.ts';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function treeOf(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'tool-package-imports-'));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

function runScript(args: readonly string[]) {
  return spawnSync(execPath, [SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: PROCESS_TIMEOUT_MS,
  });
}

function manifestOf(file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  return parsed;
}

function commandsOf(project: unknown): {
  readonly commands: readonly string[];
  readonly parallel: unknown;
} {
  const targets = isRecord(project) ? project['targets'] : undefined;
  const boundaries = isRecord(targets) ? targets['boundaries'] : undefined;
  const options = isRecord(boundaries) ? boundaries['options'] : undefined;
  const commands = isRecord(options) ? options['commands'] : undefined;
  return {
    commands: Array.isArray(commands)
      ? commands.filter((command): command is string => typeof command === 'string')
      : [],
    parallel: isRecord(options) ? options['parallel'] : undefined,
  };
}

function namesBoth(lines: readonly string[], file: string, specifier: string): boolean {
  return lines.some((line) => line.includes(file) && line.includes(specifier));
}

describe('tool-package-imports', () => {
  it('[TPI-01] [regression] the repository has no relative import that crosses a tool package', () => {
    expect(toolPackageImports(REPO_ROOT)).toStrictEqual([]);
    const ran = runScript([]);
    expect(ran.status).toBe(0);
  });

  it('[TPI-02] [regression] a relative import of another tool package is named with its file and specifier', () => {
    const root = treeOf({
      [ALPHA_FILE]: [
        `import { b } from '${TO_BETA}';`,
        `export { c } from '${TO_BETA}';`,
        `import type { D } from '${TO_BETA}';`,
        `export const load = () => import('${TO_BETA}');`,
        'export const a = b;',
      ].join('\n'),
      [ALPHA_NESTED_FILE]: `export { b as deep } from '${TO_BETA_FROM_NESTED}';\n`,
      [BETA_FILE]: 'export const b = 1;\nexport const c = 2;\nexport type D = number;\n',
    });
    const lines = toolPackageImports(root);
    expect(lines).toHaveLength(5);
    expect(namesBoth(lines, ALPHA_FILE, TO_BETA)).toBe(true);
    expect(namesBoth(lines, ALPHA_NESTED_FILE, TO_BETA_FROM_NESTED)).toBe(true);
    expect(lines.some((line) => line.includes(BETA_FILE))).toBe(false);
    const ran = runScript([root]);
    expect(ran.status).toBe(1);
    expect(`${ran.stdout}${ran.stderr}`).toContain(ALPHA_FILE);
  });

  it('[TPI-03] [regression] tools/scripts and a tool package may not import each other by a relative path', () => {
    const root = treeOf({
      [ALPHA_FILE]: `import { gate } from '${TO_SCRIPTS}';\nexport const a = gate;\n`,
      [SCRIPT_FILE]: `import { a } from '${TO_ALPHA}';\nexport const gate = a;\n`,
      [AIRLOCK_FILE]: `import { a } from '${TO_ALPHA_FROM_AIRLOCK}';\nexport const read = a;\n`,
    });
    const lines = toolPackageImports(root);
    expect(lines).toHaveLength(3);
    expect(namesBoth(lines, ALPHA_FILE, TO_SCRIPTS)).toBe(true);
    expect(namesBoth(lines, SCRIPT_FILE, TO_ALPHA)).toBe(true);
    expect(namesBoth(lines, AIRLOCK_FILE, TO_ALPHA_FROM_AIRLOCK)).toBe(true);
  });

  it('[TPI-04] [regression] a relative import inside one package and an import by package name pass', () => {
    const root = treeOf({
      [ALPHA_FILE]: [
        "import { helper } from './helper.ts';",
        "import { deep } from './nested/deep.ts';",
        "import { read } from 'node:fs';",
        "import { b } from '@better-effect/tools-beta';",
        'export const a = [helper, deep, read, b];',
      ].join('\n'),
      'packages/tools/alpha/src/helper.ts': 'export const helper = 1;\n',
      'packages/tools/alpha/src/nested/deep.ts': "export { helper as deep } from '../helper.ts';\n",
      [BETA_FILE]: 'export const b = 1;\n',
      [SCRIPT_FILE]: "import { read } from './airlocks/gate-io.ts';\nexport const gate = read;\n",
      [AIRLOCK_FILE]: "import { b } from '@better-effect/tools-beta';\nexport const read = b;\n",
    });
    expect(toolPackageImports(root)).toStrictEqual([]);
    const ran = runScript([root]);
    expect(ran.status).toBe(0);
  });

  it('[TPI-05] [regression] the boundaries target runs the graph check and then the import check, one after the other', () => {
    const { commands, parallel } = commandsOf(manifestOf('tools/project.json'));
    expect(commands).toStrictEqual([
      'nx run tools-check-boundaries:run --excludeTaskDependencies --output-style=static',
      `node ${SCRIPT}`,
    ]);
    expect(parallel).toBe(false);
  });

  it('[TPI-06] [regression] a root with no source file exits 1 and says so (exceptional)', () => {
    const root = treeOf({ 'README.md': 'nothing to read\n' });
    const ran = runScript([root]);
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('no source file');
  });

  it('[TPI-07] [regression] a crossing import in a test or in a package that is no tool is not read', () => {
    const root = treeOf({
      [ALPHA_FILE]: 'export const a = 1;\n',
      'packages/tools/alpha/test/a.spec.ts': `import { gate } from '${TO_SCRIPTS}';\n`,
      'packages/core/src/c.ts': "import { a } from '../../tools/alpha/src/a.ts';\n",
      'tools/scripts/test/gate.spec.ts': `import { a } from '../${TO_ALPHA}';\n`,
    });
    expect(toolPackageImports(root)).toStrictEqual([]);
    const ran = runScript([root]);
    expect(ran.status).toBe(0);
  });
});
