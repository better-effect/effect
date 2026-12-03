/*
@tools @DL-37
Feature: every published package builds to ES2022 and runs the dist scan as a gate (owner decision Q8)
  The cases read files of this repository as text, JSON or a syntax tree. This is repository tooling with no upstream
  behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [DG-11] every published package has the dist-scan target (valid)
    Given every folder under "packages" whose package.json is not private, at least nine
    When its project.json is read
    Then its target "dist-scan" is exactly the executor "nx:run-commands" with the one option
    "command": "node packages/cli/scripts/dist-scan-gate.ts <folder>"

  Scenario: [DG-12] the target runs after the build and is never cached (valid)
    Given nx.json
    When "targetDefaults" is read
    Then "dist-scan" has "dependsOn": ["build"] and "cache": false

  Scenario: [DG-13] pnpm check and the local preflight run the target (valid)
    Given "scripts.check" in package.json and the "nx run-many -t typecheck" line of docs/process.md
    When the "-t" list of each is read
    Then both name "dist-scan"

  Scenario: [DG-14] every build and the size measure target ES2022 (valid)
    Given the rslib.config.ts of every folder under "packages", and "tools/scripts/size-check.ts"
    When their syntax trees are read, so a comment or another word in a file counts for nothing
    Then every entry of the "lib" list of each config has the "syntax" "es2022"
    And size-check exports "SIZE_BUILD_TARGET" with the value "es2022"
    And its one esbuild "build" call has "SIZE_BUILD_TARGET" as its "target"

  Scenario: [DG-15] [regression] the runner is never shipped (valid)
    Given packages/cli/package.json and packages/cli/rslib.config.ts
    When the published files and the build entry are read
    Then "files" is exactly ["dist", "README.md"]
    And the build entry is the one pattern for every ".ts" file at any depth below "./src"

Unit tests are generated from this BDD description.
*/

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';

// the `tools` test target runs in `tools/`, so every path starts at the workspace root
const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const PACKAGES = 'packages';
const TARGET = 'dist-scan';
const GATE_COMMAND = 'node packages/cli/scripts/dist-scan-gate.ts';
const PUBLISHED_PACKAGES_AT_LEAST = 9;
const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;
const PREFLIGHT_TARGETS = /^pnpm nx run-many -t (typecheck [\w :-]+?) --/m;
const BUILD_TARGET = 'es2022';
const SIZE_CHECK = 'tools/scripts/size-check.ts';
const SIZE_TARGET_NAME = 'SIZE_BUILD_TARGET';
const CLI_ENTRY = "entry: { index: ['./src/**/*.ts'] }";

const textOf = (file: string): string => readFileSync(path.join(WORKSPACE, file), 'utf8');

function recordOf(value: unknown, what: string): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`expected an object: ${what}`);
  }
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

function targetOf(folder: string): unknown {
  const file = `${PACKAGES}/${folder}/project.json`;
  return recordOf(jsonOf(file)['targets'], file)[TARGET];
}

function nodesOf(node: ts.Node): readonly ts.Node[] {
  const nodes: ts.Node[] = [node];
  node.forEachChild((child) => {
    nodes.push(...nodesOf(child));
  });
  return nodes;
}

const treeOf = (file: string): readonly ts.Node[] =>
  nodesOf(ts.createSourceFile(file, textOf(file), ts.ScriptTarget.Latest, true));

/** The value written for the property `name` of an object literal, or undefined. */
function propertyOf(node: ts.Node | undefined, name: string): ts.Expression | undefined {
  if (node === undefined || !ts.isObjectLiteralExpression(node)) return undefined;
  return node.properties
    .filter(ts.isPropertyAssignment)
    .find((property) => property.name.getText() === name)?.initializer;
}

const stringOf = (node: ts.Node | undefined): string | undefined =>
  node !== undefined && ts.isStringLiteral(node) ? node.text : undefined;

/** The `syntax` of every entry of each `lib` list of an rslib config. */
function libSyntaxes(file: string): readonly (string | undefined)[] {
  return treeOf(file).flatMap((node) => {
    const lib = propertyOf(node, 'lib');
    if (lib === undefined) return [];
    if (!ts.isArrayLiteralExpression(lib)) return [undefined];
    return lib.elements.map((entry) => stringOf(propertyOf(entry, 'syntax')));
  });
}

/** The text written as `target` in each call of `build`. */
function buildTargets(file: string): readonly (string | undefined)[] {
  return treeOf(file)
    .filter(ts.isCallExpression)
    .filter((call) => call.expression.getText() === 'build')
    .map((call) => propertyOf(call.arguments[0], 'target')?.getText());
}

function targetList(pattern: RegExp, text: string, separator: string): readonly string[] {
  const list = pattern.exec(text)?.[1];
  if (list === undefined) throw new Error(`no target list matches ${String(pattern)}`);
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
    expect(targetList(PREFLIGHT_TARGETS, textOf('docs/process.md'), ' ')).toContain(TARGET);
  });

  it('[DG-14] every build and the size measure target ES2022 (valid)', async () => {
    for (const folder of packageFolders()) {
      const file = `${PACKAGES}/${folder}/rslib.config.ts`;
      const syntaxes = libSyntaxes(file);
      expect(syntaxes.length, file).toBeGreaterThan(0);
      expect(syntaxes, file).toEqual(syntaxes.map(() => BUILD_TARGET));
    }
    const sizeTarget: unknown = Reflect.get(await import('../size-check.ts'), SIZE_TARGET_NAME);
    expect(sizeTarget).toBe(BUILD_TARGET);
    expect(buildTargets(SIZE_CHECK)).toEqual([SIZE_TARGET_NAME]);
  });

  it('[DG-15] [regression] the runner is never shipped (valid)', () => {
    expect(jsonOf('packages/cli/package.json')['files']).toEqual(['dist', 'README.md']);
    expect(textOf('packages/cli/rslib.config.ts')).toContain(CLI_ENTRY);
  });
});
