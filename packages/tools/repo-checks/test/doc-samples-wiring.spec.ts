import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { checkDocSamples } from '@better-effect/tools-doc-samples/docs-samples';
import { docSampleSettingsOf } from '@better-effect/tools-doc-samples/settings';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { SETTINGS } from '../../doc-samples/test/support/doc-sample-fixture.ts';
import {
  checkScript,
  readRepoFile,
  stepsOf,
  targetsOfStep,
  workflow,
} from './support/ci-workflow-test-support.ts';

const SETTINGS_FILE = 'tools/config/doc-samples/doc-samples.json';
const SETTINGS_PATH = path.join(REPOSITORY_ROOT, SETTINGS_FILE);
const RUN_MAIN_PAGE = 'packages/core/docs/run-main.md';
const SAMPLE_FENCE = /^```ts exit=78$/mu;
const SIGNATURE_FENCE = /^```dts$/mu;
const RUN_MAIN_NAME_PAGES: readonly string[] = [
  'packages/core/docs/main-options.md',
  'packages/core/docs/main-args.md',
  'packages/core/docs/main-signal.md',
  'packages/core/docs/default-signals.md',
  'packages/core/docs/default-exit-timeout.md',
];
const RUN_MAIN_NAME_EXPORTS: Readonly<Record<(typeof RUN_MAIN_NAME_PAGES)[number], string>> = {
  'packages/core/docs/main-options.md': 'MainOptions',
  'packages/core/docs/main-args.md': 'MainArgs',
  'packages/core/docs/main-signal.md': 'MainSignal',
  'packages/core/docs/default-signals.md': 'DEFAULT_SIGNALS',
  'packages/core/docs/default-exit-timeout.md': 'DEFAULT_EXIT_TIMEOUT',
};
const EXAMPLES_HEADING = '\n## Examples\n';
const CORE_SAMPLE = /^```ts\n[^`]*from '@better-effect\/core';\n[^`]*^```$/mu;
const WORK_PAGE = 'packages/core/docs/work.md';
const WORK_SAMPLE =
  /^```ts\n[^`]*import type \{ Work \} from '@better-effect\/core';\n[^`]*^```$/mu;
const GATE = 'docs-samples';

function targetOf(name: string): unknown {
  const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
  const targets = isRecord(project) ? project['targets'] : undefined;
  return isRecord(targets) ? targets[name] : undefined;
}

const commandTarget = (entry: string, projects: string) => ({
  cache: false,
  executor: 'nx:run-commands',
  dependsOn: [{ projects: [projects], target: 'build' }],
  options: {
    command: `node packages/tools/doc-samples/src/${entry} --config ${SETTINGS_FILE}`,
  },
});

describe('doc sample gate: wiring', () => {
  it('[DX-32] [regression] the tools targets docs-samples and doc-samples run the package commands with --config, are not cached and build what they load', () => {
    expect({ check: targetOf(GATE), run: targetOf('doc-samples') }).toStrictEqual({
      check: commandTarget('docs-samples.ts', 'core'),
      run: commandTarget('doc-sample-run.ts', 'packages/*'),
    });
  });

  it('[DX-4076-1] the settings file of this repository gives its globs and folders from both path forms (valid)', () => {
    expect(docSampleSettingsOf(SETTINGS_PATH, import.meta.dirname)).toStrictEqual(SETTINGS);
    expect(
      docSampleSettingsOf(path.relative(REPOSITORY_ROOT, SETTINGS_PATH), REPOSITORY_ROOT),
    ).toStrictEqual(SETTINGS);
  });

  it('[DX-42] [regression] the cheat sheet names the zod version pinned by the schema package', () => {
    const manifest: unknown = JSON.parse(readRepoFile('packages/schema/package.json'));
    const dependencies = isRecord(manifest) ? manifest['devDependencies'] : undefined;
    const version = isRecord(dependencies) ? dependencies['zod'] : undefined;
    const page = readRepoFile('docs/agent-guide/zod-mini-cheat-sheet.md');
    expect(typeof version).toBe('string');
    expect(page).toContain(`zod ${String(version)}`);
  });

  it('[DX-43] [regression] all three test targets depend on the build of core then every package', () => {
    const docSamplesProject: unknown = JSON.parse(
      readRepoFile('packages/tools/doc-samples/project.json'),
    );
    const repoChecksProject: unknown = JSON.parse(
      readRepoFile('packages/tools/repo-checks/project.json'),
    );
    const docSamplesTargets = isRecord(docSamplesProject)
      ? docSamplesProject['targets']
      : undefined;
    const repoChecksTargets = isRecord(repoChecksProject)
      ? repoChecksProject['targets']
      : undefined;
    const dependsOn = [
      { projects: ['core'], target: 'build' },
      { projects: ['packages/*'], target: 'build' },
    ];
    const dependsOnOf = (target: unknown) => (isRecord(target) ? target['dependsOn'] : undefined);
    expect(dependsOnOf(targetOf('test-docs'))).toStrictEqual(dependsOn);
    expect(
      dependsOnOf(isRecord(docSamplesTargets) ? docSamplesTargets['test'] : undefined),
    ).toStrictEqual(dependsOn);
    expect(
      dependsOnOf(isRecord(repoChecksTargets) ? repoChecksTargets['test'] : undefined),
    ).toStrictEqual(dependsOn);
  });

  it('[DX-33] [regression] the check script of the root package.json runs doc-samples', () => {
    expect(checkScript().split(/[\s,]+/u)).toContain('doc-samples');
  });

  it('[DX-34] [regression] the runMain page marks its sample "ts exit=78", and the signature block is still dts', () => {
    const page = readRepoFile(RUN_MAIN_PAGE);
    expect(page).toMatch(SAMPLE_FENCE);
    expect(page).toMatch(SIGNATURE_FENCE);
    expect(page.match(/^```ts$/gmu)).toBeNull();
  });

  it('[DX-35] [regression] each page of the five runMain names holds a ts sample that imports from @better-effect/core, below Examples', () => {
    for (const page of RUN_MAIN_NAME_PAGES) {
      const [, examples = ''] = readRepoFile(page).split(EXAMPLES_HEADING);
      const [prose = ''] = examples.split(/^```/mu);
      const exportName = RUN_MAIN_NAME_EXPORTS[page] ?? '';
      expect(examples, page).not.toContain('No examples yet.');
      const definition = prose.split('\n').find((line) => {
        const [, name] = /^`([^`]+)` is .+[.!?]$/u.exec(line) ?? [];
        return name === exportName || name?.startsWith(`${exportName}<`) === true;
      });
      expect(definition, page).toBeDefined();
      expect(examples, page).toMatch(CORE_SAMPLE);
    }
  });

  it('[DX-36] [regression] the Work page holds a ts sample that imports the type Work from @better-effect/core, below Examples', () => {
    const [, examples = ''] = readRepoFile(WORK_PAGE).split(EXAMPLES_HEADING);
    expect(examples).not.toContain('No examples yet.');
    expect(examples).toMatch(WORK_SAMPLE);
  });

  it('[DSW-09] [regression] the check script and the CI workflow run the docs-samples gate (valid)', () => {
    expect(checkScript().split(/[\s,]+/u)).toContain(GATE);
    expect(stepsOf(workflow()).flatMap(targetsOfStep)).toContain(GATE);
  });

  it('[DS-09] the docs and READMEs of this repository are read, without any exempt folder (valid)', () => {
    const settings = docSampleSettingsOf(SETTINGS_FILE, REPOSITORY_ROOT);
    const report = checkDocSamples(REPOSITORY_ROOT, settings?.check ?? { pages: [], sources: [] });

    expect(report.checked).toEqual(
      expect.arrayContaining([
        'docs/architecture/arc42/D1.md',
        'docs/migration/effect-to-better-effect.md',
        'docs/migration/examples/runners/after.ts',
      ]),
    );
  });
});
