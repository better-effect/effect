import { describe, expect, it } from '@rstest/core';
import {
  checkScript,
  readRepoFile,
} from '../../../packages/tools/repo-checks/test/support/ci-workflow-test-support.ts';

const RUN_MAIN_PAGE = 'packages/core/docs/run-main.md';
const SAMPLE_FENCE = /^```ts exit=78$/mu;
const SIGNATURE_FENCE = /^```dts$/mu;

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

  it('[DX-33] the check script of the root package.json runs doc-samples', () => {
    expect(checkScript().split(/[\s,]+/u)).toContain('doc-samples');
  });

  it('[DX-34] the runMain page marks its sample "ts exit=78", and the signature block is still dts', () => {
    const page = readRepoFile(RUN_MAIN_PAGE);
    expect(page).toMatch(SAMPLE_FENCE);
    expect(page).toMatch(SIGNATURE_FENCE);
    expect(page.match(/^```ts$/gmu)).toBeNull();
  });
});
