import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { parseSource } from '@better-effect/tools-io/typescript-source';

const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const PACKAGES = 'packages';
const TARGET = 'dist-scan';
const GATE_COMMAND = 'node packages/cli/scripts/dist-scan-gate.ts';
const PUBLISHED_PACKAGES_AT_LEAST = 9;
const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;
const PREFLIGHT_TARGETS = /pnpm nx affected -t ([\w,:-]+) --base=origin\/main/m;
const BUILD_TARGET = 'es2022';
const SIZE_CHECK = 'tools/scripts/size-check.ts';
const SIZE_CHECK_IO = 'tools/scripts/airlocks/size-check-io.ts';
const SIZE_TARGET_NAME = 'SIZE_BUILD_TARGET';
const BUILD_TASK = 'build';
const LOAD_TIMEOUT_MS = 30_000;
const PRINT_SYNTAXES = [
  'const found = [];',
  'for (const file of process.argv.slice(1)) {',
  '  const { default: config } = await import(file);',
  '  found.push(config.lib.map((entry) => entry.syntax ?? null));',
  '}',
  'process.stdout.write(JSON.stringify(found));',
].join('\n');
const CLI_ENTRY = "entry: { index: ['./src/**/*.ts'] }";

const textOf = (file: string): string => readFileSync(path.join(WORKSPACE, file), 'utf8');

function recordOf(value: unknown, what: string): Readonly<Record<string, unknown>> {
  assert(
    typeof value === 'object' && value !== null && !Array.isArray(value),
    `expected an object: ${what}`,
  );
  return Object.fromEntries(Object.entries(value));
}

const jsonOf = (file: string): Readonly<Record<string, unknown>> =>
  recordOf(JSON.parse(textOf(file)), file);

const packageFolders = (): readonly string[] =>
  readdirSync(path.join(WORKSPACE, PACKAGES)).filter((folder) =>
    existsSync(path.join(WORKSPACE, PACKAGES, folder, 'package.json')),
  );

const publishedFolders = (): readonly string[] =>
  packageFolders().filter(
    (folder) => jsonOf(`${PACKAGES}/${folder}/package.json`)['private'] !== true,
  );

function targetOf(folder: string, name = TARGET): unknown {
  const file = `${PACKAGES}/${folder}/project.json`;
  return recordOf(jsonOf(file)['targets'], file)[name];
}

function nodesOf(node: ts.Node): readonly ts.Node[] {
  const nodes: ts.Node[] = [node];
  node.forEachChild((child) => {
    nodes.push(...nodesOf(child));
  });
  return nodes;
}

const treeOf = (file: string): readonly ts.Node[] => nodesOf(parseSource(file, textOf(file)));

function suppliedSyntaxes(files: readonly string[]): readonly (readonly [string, unknown])[] {
  const urls = files.map((file) => pathToFileURL(path.join(WORKSPACE, file)).href);
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', PRINT_SYNTAXES, ...urls], {
    encoding: 'utf8',
    timeout: LOAD_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, `could not load the rslib configs: ${run.stderr}`);
  const found: unknown = JSON.parse(run.stdout);
  assert(Array.isArray(found) && found.length === files.length, `unexpected answer: ${run.stdout}`);
  return files.map((file, index): readonly [string, unknown] => [file, found[index]]);
}

const plainName = (property: ts.ObjectLiteralElementLike): string | undefined =>
  property.name !== undefined && ts.isIdentifier(property.name) ? property.name.text : undefined;

function pinnedTarget(options: ts.Expression | undefined): string | undefined {
  if (options === undefined || !ts.isObjectLiteralExpression(options)) return undefined;
  if (options.properties.some((property) => plainName(property) === undefined)) return undefined;
  const targets = options.properties.filter((property) => plainName(property) === 'target');
  const [only] = targets;
  if (targets.length !== 1 || only === undefined || !ts.isPropertyAssignment(only))
    return undefined;
  return only.initializer.getText();
}

function buildTargets(
  file: string,
  callee = 'build',
  argument = 0,
): readonly (string | undefined)[] {
  return treeOf(file)
    .filter(ts.isCallExpression)
    .filter((call) => call.expression.getText() === callee)
    .map((call) => pinnedTarget(call.arguments[argument]));
}

function targetList(pattern: RegExp, text: string, separator: string): readonly string[] {
  const list = pattern.exec(text)?.[1];
  assert(list !== undefined, `no target list matches ${String(pattern)}`);
  return list.split(separator);
}

describe('dist scan gate wiring', () => {
  it('[DG-11] every published package has the dist-scan target (valid)', () => {
    const folders = publishedFolders();
    expect(folders.length).toBeGreaterThanOrEqual(PUBLISHED_PACKAGES_AT_LEAST);
    for (const folder of folders) {
      expect(targetOf(folder), folder).toEqual({
        executor: 'nx:run-commands',
        options: { command: `${GATE_COMMAND} ${folder}` },
      });
    }
  });

  it('[DG-12] the target runs after the build and is never cached (valid)', () => {
    const defaults = recordOf(jsonOf('nx.json')['targetDefaults'], 'targetDefaults');
    expect(defaults[TARGET]).toMatchObject({ dependsOn: ['build'], cache: false });
  });

  it('[DG-13] pnpm check and the local preflight run the target (valid)', () => {
    const scripts = recordOf(jsonOf('package.json')['scripts'], 'scripts');
    expect(targetList(CHECK_TARGETS, String(scripts['check']), ',')).toContain(TARGET);
    expect(
      targetList(PREFLIGHT_TARGETS, textOf('ai-sdlc/repository/setup/build.md'), ','),
    ).toContain(TARGET);
  });

  it(
    '[DG-14] [regression] every build and the size measure target ES2022 (valid)',
    async () => {
      const built = packageFolders().filter((folder) => targetOf(folder, BUILD_TASK) !== undefined);
      expect(built.length).toBeGreaterThanOrEqual(PUBLISHED_PACKAGES_AT_LEAST);
      const configs = built.map((folder) => `${PACKAGES}/${folder}/rslib.config.ts`);
      for (const [file, syntaxes] of suppliedSyntaxes(configs)) {
        expect([...new Set(Array.isArray(syntaxes) ? syntaxes : [])], file).toEqual([BUILD_TARGET]);
      }
      const sizeTarget: unknown = Reflect.get(await import('../size-check.ts'), SIZE_TARGET_NAME);
      expect(sizeTarget).toBe(BUILD_TARGET);
      expect(buildTargets(SIZE_CHECK, 'bundleSize', 1)).toEqual([SIZE_TARGET_NAME]);
      expect(buildTargets(SIZE_CHECK_IO)).toEqual([undefined]);
    },
    LOAD_TIMEOUT_MS,
  );

  it('[DG-15] [regression] the runner is never shipped (valid)', () => {
    expect(jsonOf('packages/cli/package.json')['files']).toEqual(['dist', 'README.md']);
    expect(textOf('packages/cli/rslib.config.ts')).toContain(CLI_ENTRY);
  });
});
