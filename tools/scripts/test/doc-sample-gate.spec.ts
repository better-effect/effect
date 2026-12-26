import { describe, expect, it } from '@rstest/core';
import {
  checkScript,
  readRepoFile,
} from '../../../packages/tools/repo-checks/test/support/ci-workflow-test-support.ts';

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

function projectTargets(): unknown {
  const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
  return typeof project === 'object' && project !== null && 'targets' in project
    ? project.targets
    : undefined;
}

describe('doc sample gate: wiring', () => {
  it('[DX-32] the tools target doc-samples runs node tools/scripts/doc-sample-run.ts, is not cached and depends on the build of every package', () => {
    expect(projectTargets()).toMatchObject({
      'doc-samples': {
        cache: false,
        executor: 'nx:run-commands',
        dependsOn: [{ projects: ['packages/*'], target: 'build' }],
        options: { command: 'node tools/scripts/doc-sample-run.ts' },
      },
    });
  });

  it('[DX-43] the tools target test-docs depends on the build of core and of every package', () => {
    expect(projectTargets()).toMatchObject({
      'test-docs': {
        dependsOn: [
          { projects: ['core'], target: 'build' },
          { projects: ['packages/*'], target: 'build' },
        ],
      },
    });
  });

  it('[DX-33] the check script of the root package.json runs doc-samples', () => {
    expect(checkScript().split(/[\s,]+/u)).toContain('doc-samples');
  });

  it('[DX-34] the runMain page marks its sample "ts exit=78", and the signature block is still dts', () => {
    const page = readRepoFile(RUN_MAIN_PAGE);
    expect(page).toMatch(SAMPLE_FENCE);
    expect(page).toMatch(SIGNATURE_FENCE);
    expect(page.match(/^```ts$/gmu)).toBeNull();
  });

  it('[DX-35] each page of the five runMain names holds a ts sample that imports from @better-effect/core, below Examples', () => {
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
});
