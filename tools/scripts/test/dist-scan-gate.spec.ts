/*
@tools @DL-37
Feature: every published package builds to ES2022 and runs the dist scan as a gate (owner decision Q8)
  The cases read files of this repository as text or JSON. This is repository tooling with no upstream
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
    When their texts are read
    Then each holds "es2022" and none holds "es2023"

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

// the `tools` test target runs in `tools/`, so every path starts at the workspace root
const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const PACKAGES = 'packages';
const TARGET = 'dist-scan';
const GATE_COMMAND = 'node packages/cli/scripts/dist-scan-gate.ts';
const PUBLISHED_PACKAGES_AT_LEAST = 9;
const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;
const PREFLIGHT_TARGETS = /^pnpm nx run-many -t (typecheck [\w :-]+?) --/m;
const BUILD_TARGET = 'es2022';
const OLD_BUILD_TARGET = 'es2023';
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

  it('[DG-14] every build and the size measure target ES2022 (valid)', () => {
    const configs = packageFolders().map((folder) => `${PACKAGES}/${folder}/rslib.config.ts`);
    for (const file of [...configs, 'tools/scripts/size-check.ts']) {
      const text = textOf(file);
      expect(text, file).toContain(BUILD_TARGET);
      expect(text, file).not.toContain(OLD_BUILD_TARGET);
    }
  });

  it('[DG-15] [regression] the runner is never shipped (valid)', () => {
    expect(jsonOf('packages/cli/package.json')['files']).toEqual(['dist', 'README.md']);
    expect(textOf('packages/cli/rslib.config.ts')).toContain(CLI_ENTRY);
  });
});
