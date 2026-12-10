import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  NODE,
  coreWith,
  exportsOf,
  goodPackage,
  installSmokeHarness,
  lineNaming,
  logged,
  outputOf,
  packageOf,
  readLog,
  smoke,
} from './support/runtime-smoke-fixtures.ts';

const { scratch, makeRoot } = installSmokeHarness();

describe('tools/runtime-smoke', () => {
  it('[RS-13] the built file of a sibling is loaded, not the source its exports name', () => {
    const sibling = packageOf(
      'sibling',
      logged('sibling', 'export const kind = "built";'),
      {
        exports: { '.': { import: './src/index.ts', default: './src/index.ts' } },
        publishConfig: { exports: exportsOf('./dist/index.js') },
      },
      { 'src/index.ts': 'throw new Error("source loaded");\n' },
    );
    const declares = packageOf(
      'declares',
      logged(
        'declares',
        [
          "import { kind } from '@fixture/sibling';",
          "if (kind !== 'built') throw new Error('not the built file');",
        ].join('\n'),
      ),
      { dependencies: { '@fixture/sibling': 'workspace:*' } },
    );
    const report = smoke(makeRoot([coreWith(), sibling, declares]));
    expect(report.exitCode).toBe(0);
    const siblingLog = readLog().filter((line) => line.label === 'sibling');
    expect(siblingLog.length).toBeGreaterThan(0);
    for (const line of siblingLog) {
      expect(line.file).toContain(`${path.sep}dist${path.sep}index.js`);
    }
  });

  it('[RS-14] an undeclared module installed at the repository root is not found', () => {
    const ghost = {
      'node_modules/ghost-pkg/package.json':
        '{"name":"ghost-pkg","type":"module","main":"index.js"}',
      'node_modules/ghost-pkg/index.js': 'export const ghost = 1;\n',
    };
    const ghostly = packageOf('ghostly', "import 'ghost-pkg';\n");
    const report = smoke(makeRoot([coreWith(), ghostly, goodPackage('good')], ghost));
    expect(report.exitCode).toBe(1);
    expect(lineNaming(report, '@fixture/ghostly').join('\n')).toMatch(
      /Cannot find package 'ghost-pkg'/,
    );
    expect(readLog().map((line) => line.label)).toContain('good');
  });

  it('[RS-14] a published sibling the importer does not declare is not found, while a declared one is', () => {
    const sibling = packageOf('sibling', logged('sibling', 'export const kind = "built";'));
    const declares = packageOf('declares', logged('declares', "import '@fixture/sibling';"), {
      dependencies: { '@fixture/sibling': 'workspace:*' },
    });
    const uses = packageOf('uses', logged('uses', "import '@fixture/sibling';"));
    const report = smoke(makeRoot([coreWith(), sibling, declares, uses]));
    expect(report.exitCode).toBe(1);
    expect(lineNaming(report, '@fixture/uses').join('\n')).toMatch(
      /Cannot find package '@fixture\/sibling'/,
    );
    expect(lineNaming(report, '@fixture/declares')).toStrictEqual([]);
  });

  it('[RS-15] a declared dependency that is not installed ends with exit code 2 naming both', () => {
    const needs = packageOf('needs', logged('needs'), {
      dependencies: { 'missing-dep': '^1.0.0' },
    });
    const report = smoke(makeRoot([coreWith(), needs]));
    expect(report.exitCode).toBe(2);
    expect(outputOf(report)).toContain('@fixture/needs');
    expect(outputOf(report)).toContain('missing-dep');
    expect(readLog()).toStrictEqual([]);
  });

  it('[RS-15] a missing optional dependency or optional peer dependency is left out', () => {
    const optional = packageOf('optional', logged('optional'), {
      optionalDependencies: { 'absent-optional': '^1.0.0' },
      peerDependencies: { 'absent-peer': '^1.0.0' },
      peerDependenciesMeta: { 'absent-peer': { optional: true } },
    });
    const report = smoke(makeRoot([coreWith(), optional]));
    expect(report.exitCode).toBe(0);
    expect(readLog().map((line) => line.label)).toContain('optional');
  });

  it('[RS-15] an installed declared dependency is resolved from the package folder', () => {
    const leafFiles = {
      'node_modules/leaf-dep/package.json':
        '{"name":"leaf-dep","type":"module","exports":"./index.js"}',
      'node_modules/leaf-dep/index.js': 'export const leaf = 7;\n',
    };
    const uses = packageOf(
      'uses',
      logged(
        'uses',
        "import { leaf } from 'leaf-dep';\nif (leaf !== 7) throw new Error('wrong leaf');",
      ),
      { dependencies: { 'leaf-dep': '^1.0.0' } },
      leafFiles,
    );
    const report = smoke(makeRoot([coreWith(), uses]));
    expect(report.exitCode).toBe(0);
  });

  it('[RS-16] the staged folder is gone after a passing run', () => {
    const stageRoot = scratch();
    const report = smoke(makeRoot([coreWith(), goodPackage('good')]), NODE, { stageRoot });
    expect(report.exitCode).toBe(0);
    expect(readLog().length).toBeGreaterThan(0);
    expect(readdirSync(stageRoot)).toStrictEqual([]);
  });

  it('[RS-16] the staged folder is gone after a failing run and after a setup failure', () => {
    const stageRoot = scratch();
    const failing = makeRoot([
      coreWith(),
      packageOf('bad', logged('bad', "throw new Error('boom from bad');")),
    ]);
    expect(smoke(failing, NODE, { stageRoot }).exitCode).toBe(1);
    expect(readdirSync(stageRoot)).toStrictEqual([]);
    const needs = packageOf('needs', logged('needs'), { dependencies: { 'missing-dep': '1' } });
    expect(smoke(makeRoot([coreWith(), needs]), NODE, { stageRoot }).exitCode).toBe(2);
    expect(readdirSync(stageRoot)).toStrictEqual([]);
  });
});
