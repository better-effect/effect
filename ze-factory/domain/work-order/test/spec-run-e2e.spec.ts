import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { scriptedExec, stopper } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { runSpec } from '../src/spec-run.ts';
import type { SpecContext } from '../src/spec-run.ts';

const TREE = '/main/.worktrees/red-review-12';
const ROOT = 'packages/cli';
const E2E = `${ROOT}/test/loop.e2e.spec.ts`;
const UNIT = `${ROOT}/test/loop.spec.ts`;
const RSTEST = '/main/node_modules/@rstest/core/bin/rstest.js';
const HEAD = `node ${RSTEST} run --reporter=md --passWithNoTests=false`;
const WITH_CONFIG = `${HEAD} --config rstest.e2e.config.ts test/loop.e2e.spec.ts`;
const PLAIN_E2E = `${HEAD} test/loop.e2e.spec.ts`;
const PLAIN_UNIT = `${HEAD} test/loop.spec.ts`;
const GRAPH = JSON.stringify({ nodes: { cli: { data: { root: ROOT } } } });

function bed(more: Readonly<Record<string, string>>) {
  const files = memoryFolder({
    [`${TREE}/${E2E}`]: 'spec',
    [`${TREE}/${UNIT}`]: 'spec',
    [`${TREE}/.nx/workspace-data/project-graph.json`]: GRAPH,
    [RSTEST]: 'bin',
    ...more,
  });
  const exec = scriptedExec({ [WITH_CONFIG]: [0], [PLAIN_E2E]: [1], [PLAIN_UNIT]: [0] });
  const context: SpecContext = {
    exec,
    files,
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    signal: stopper().signal,
  };
  return { context, exec };
}

const PLACE = { tree: TREE, where: 'the worktree of your order' };
const CONFIG_FILE = { [`${TREE}/${ROOT}/rstest.e2e.config.ts`]: 'config' };

describe('the e2e config of a spec run: unit tests generated from this BDD description: Given a spec file that the agent-director runs for a test report, When the file is an e2e spec and its project has the e2e config of rstest, Then the run names that config so the default config does not leave the file out, a plain spec and a project with no e2e config run as before, and the command line of the report shows the same words', () => {
  it('[E2EC-01] an e2e spec of a project with the e2e config runs with --config, and the report line shows it (valid)', async () => {
    const b = bed(CONFIG_FILE);
    const ran = valueOf(await run(runSpec(b.context, PLACE, E2E)));
    expect(b.exec.calls).toHaveLength(1);
    expect(b.exec.calls[0]?.args).toContain('--config');
    expect(b.exec.calls[0]?.args).toContain('rstest.e2e.config.ts');
    expect(ran.code).toBe(0);
    expect(ran.line).toContain('--config rstest.e2e.config.ts test/loop.e2e.spec.ts');
  });

  it('[E2EC-02] a plain spec of the same project runs with no --config (invalid)', async () => {
    const b = bed(CONFIG_FILE);
    const ran = valueOf(await run(runSpec(b.context, PLACE, UNIT)));
    expect(b.exec.calls[0]?.args).not.toContain('--config');
    expect(ran.line).not.toContain('--config');
  });

  it('[E2EC-03] an e2e spec of a project with no e2e config runs as before, with no --config (exceptional)', async () => {
    const b = bed({});
    const ran = valueOf(await run(runSpec(b.context, PLACE, E2E)));
    expect(b.exec.calls[0]?.args).not.toContain('--config');
    expect(ran.code).toBe(1);
  });
});
