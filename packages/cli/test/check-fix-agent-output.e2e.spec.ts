import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { FIXTURE_TSCONFIG, cleanupProjects, makeProject } from './support/project.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  DURATION_SOURCE,
  IGNORED_OUTPUT,
  lateName,
  lateFiles,
  commitAll,
  gitProject,
  head,
  status,
  pathWith,
  fixBatch,
  scriptedHarness,
  agentHooks,
  runAgent,
  isCheckout,
  expectNoCheckout,
  agentPrograms,
  expectBytes,
  CONFINEMENT,
  dogfoodLine,
  STRICT_ONLY,
  OUTSIDE_FILE,
  OUTSIDE_SOURCE,
  AGENT_ARGS,
  drive,
} from './support/fix-agent-fixtures.ts';

afterAll(cleanupProjects);

describe('check --fix: the agent and the output', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  it('[AG-28] the output of the whole project comes before the counts of the scope', async () => {
    const { dir, outcome } = await drive({
      files: { ...lateFiles(1), [OUTSIDE_FILE]: OUTSIDE_SOURCE },
      scope: [lateName(1)],
    });
    const at = (part: string): number => outcome.lines.findIndex((line) => line.includes(part));
    const outside = at(`${OUTSIDE_FILE}:4: `);
    const summary = at('1 errors, 1 warnings, 0 autofixable.');
    expect(at(CONFINEMENT)).toBeGreaterThanOrEqual(0);
    expect(outside).toBeGreaterThan(at(CONFINEMENT));
    expect(summary).toBeGreaterThan(outside);
    expect(outcome.lines.slice(summary + 1)).toStrictEqual([
      dogfoodLine([1, 0, 1, 0], STRICT_ONLY),
    ]);
    expect(outcome.exitCode).toBe(0);
    await expectBytes(dir, { [OUTSIDE_FILE]: OUTSIDE_SOURCE });
  });

  for (const [agent, flags] of [
    ['claude', ['-p', '--permission-mode', 'acceptEdits']],
    ['codex', ['exec', '--sandbox', 'workspace-write']],
  ] as const) {
    it(`[AG-30] ${agent} starts with its confinement flags in the checkout`, async () => {
      const dir = await gitProject(lateFiles(1));
      const { calls, ports } = agentPrograms();
      const env = await pathWith(['claude', 'codex']);
      const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], { env }, ports);
      const started = calls.map((call) => [call.command, ...call.args.slice(0, -1)]);
      expect(started).toStrictEqual([[agent, ...flags]]);
      expect(calls[0]?.args.at(-1)).toContain(lateName(1));
      expect(calls.map((call) => isCheckout(call.cwd) && call.cwd !== dir)).toStrictEqual([true]);
      expect(outcome.exitCode).toBe(0);
    });
  }

  for (const [agent, name, flags] of [
    ['claude', 'claude-code', '--permission-mode acceptEdits'],
    ['codex', 'codex', '--sandbox workspace-write'],
  ] as const) {
    it(`[AG-31] ${agent} is announced once with its sandbox`, async () => {
      const dir = await gitProject(lateFiles(11));
      const hooks = await agentHooks(scriptedHarness(fixBatch, name).harness);
      const outcome = await runAgent(dir, ['--fix', '--yes', `--agent=${agent}`], hooks);
      expect(outcome.lines.filter((line) => line.includes(CONFINEMENT))).toStrictEqual([
        `check --fix: ${agent} ${CONFINEMENT} under its own sandbox (${flags}); better-effect commits only a verified change`,
      ]);
    });
  }

  it('[AG-36] a folder below the root of its repository is refused', async () => {
    const root = await makeProject({
      '.gitignore': IGNORED_OUTPUT,
      'pkg/tsconfig.json': FIXTURE_TSCONFIG,
      'pkg/src/a.ts': DURATION_SOURCE,
    });
    commitAll(root);
    const base = head(root);
    const { harness, requests } = scriptedHarness();
    const outcome = await runAgent(join(root, 'pkg'), AGENT_ARGS, await agentHooks(harness));
    expect(outcome.lines.join('\n')).toMatch(
      /check --fix: the agent step runs from the root of the git repository, not from pkg\/?; run it there and name the files/,
    );
    expect([outcome.exitCode, requests, head(root), status(root)]).toStrictEqual([2, [], base, '']);
    await expectBytes(root, { 'pkg/src/a.ts': DURATION_SOURCE });
    expectNoCheckout(root);
  });
});
