import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { main } from '@better-effect/tools-export-migration/export-paths';
import type { MigrationPaths } from '@better-effect/tools-export-migration/migration-paths';
import {
  drift,
  generate,
  loadGuide,
  readBundles,
} from '@better-effect/tools-export-migration/render-export-migration';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { valueOf } from '@better-effect/tools-test-support/results';
import { REPOSITORY_ROOT } from '../src/index.ts';

const PATHS: MigrationPaths = {
  bundles: 'docs/conversion',
  pages: 'docs/migration/exports',
  guide: 'docs/migration/effect-to-better-effect.md',
  mapping: 'packages/lint/src/mapping.ts',
};
const REPORT_LOCATIONS: readonly string[] = [
  '--bundles',
  PATHS.bundles,
  '--mapping',
  PATHS.mapping,
];
const REPORT_NAMES: readonly string[] = [
  'export-drift.ts',
  'export-drift-report.ts',
  'tools-export-migration:drift',
];

function fieldOf(value: unknown, name: string): unknown {
  return isRecord(value) ? value[name] : undefined;
}

function targetsOf(project: string): unknown {
  const parsed: unknown = JSON.parse(
    readFileSync(path.join(REPOSITORY_ROOT, project, 'project.json'), 'utf8'),
  );
  return fieldOf(parsed, 'targets');
}

function commandOf(targets: unknown, name: string): unknown {
  return fieldOf(fieldOf(fieldOf(targets, name), 'options'), 'command');
}

function runOf(targets: unknown, name: string): Readonly<Record<string, unknown>> {
  const target = fieldOf(targets, name);
  return {
    command: commandOf(targets, name),
    cwd: fieldOf(fieldOf(target, 'options'), 'cwd'),
    dependsOn: fieldOf(target, 'dependsOn'),
    cache: fieldOf(target, 'cache'),
  };
}

describe('[export-migration] the pages and the reports of this repository', () => {
  const capture = useConsoleCapture();

  it('[EM-13] the committed pages equal a fresh render of the committed bundles', async () => {
    const bundles = valueOf(readBundles(REPOSITORY_ROOT, PATHS.bundles));
    const guide = valueOf(await loadGuide(REPOSITORY_ROOT, PATHS.mapping));
    const out = valueOf(generate(bundles, PATHS, guide));
    expect(drift(REPOSITORY_ROOT, PATHS.pages, out)).toStrictEqual([]);
    expect(out.size).toBeGreaterThan(bundles.size);
    expect(
      readFileSync(path.join(REPOSITORY_ROOT, 'docs/migration/exports/README.md'), 'utf8'),
    ).toContain('# Every Effect export and what it becomes');
  });

  it('[EP-10] the default run prints the summary and the undecided rows and exits 0', async () => {
    const code = await main(REPORT_LOCATIONS, REPOSITORY_ROOT);
    expect(code).toBe(0);
    const [first] = capture.logs;
    expect(first).toMatch(
      /^export-paths: \d+ of \d+ Effect export rows have no single automatic path/u,
    );
    expect(first).toContain('export-paths: undecided ');
  });

  it('[EP-11] --strict exits 1 while a finding is left', async () => {
    expect(await main([...REPORT_LOCATIONS, '--strict'], REPOSITORY_ROOT)).toBe(1);
  });

  it('[ED-13] [regression] no gate runs the report', () => {
    const workflows = readdirSync(path.join(REPOSITORY_ROOT, '.github/workflows')).map(
      (name) => `.github/workflows/${name}`,
    );
    expect(workflows.length).toBeGreaterThan(0);
    for (const file of [...workflows, 'package.json', 'tools/project.json']) {
      const text = readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');
      expect({ file, named: REPORT_NAMES.filter((name) => text.includes(name)) }).toStrictEqual({
        file,
        named: [],
      });
    }
  });

  it('[EM-18] the package targets give every location with no source condition, and the tools targets run them', () => {
    const own = targetsOf('packages/tools/export-migration');
    const shared = { cwd: '{workspaceRoot}', dependsOn: ['^build'], cache: false };
    expect({
      pages: runOf(own, 'pages'),
      paths: runOf(own, 'paths'),
      drift: runOf(own, 'drift'),
    }).toStrictEqual({
      pages: {
        command:
          'node packages/tools/export-migration/src/export-pages-entry.ts --bundles docs/conversion --mapping packages/lint/src/mapping.ts --pages docs/migration/exports --guide docs/migration/effect-to-better-effect.md --write',
        ...shared,
      },
      paths: {
        command:
          'node packages/tools/export-migration/src/export-paths-entry.ts --bundles docs/conversion --mapping packages/lint/src/mapping.ts',
        ...shared,
      },
      drift: {
        command:
          'node packages/tools/export-migration/src/export-drift.ts --bundles docs/conversion --upstream ai-plans/upstream/effect-4.2.0',
        ...shared,
      },
    });
    const tools = targetsOf('tools');
    expect({
      'export-migration': commandOf(tools, 'export-migration'),
      'export-paths': commandOf(tools, 'export-paths'),
    }).toStrictEqual({
      'export-migration': 'nx run tools-export-migration:pages',
      'export-paths': 'nx run tools-export-migration:paths',
    });
  });
});
