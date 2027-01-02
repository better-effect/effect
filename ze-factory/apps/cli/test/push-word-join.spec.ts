import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { runBench, seedBench } from '@better-effect/zf-effects/testkit';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { GIT_ENVIRONMENT, sh } from './support/git-fixture.ts';

const CASE_MS = 120_000;
const BRANCH = `issue-${String(SAMPLE_ISSUE)}`;
const HOOK_LINE = `error: GH013: Repository rule violations found for refs/heads/${BRANCH}.`;

function refusingRemote(root: string): { readonly main: string; readonly remote: string } {
  const remote = path.join(root, 'remote.git');
  const main = path.join(root, 'main');
  sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
  sh(root, 'init', '-q', '-b', 'main', main);
  writeFileSync(path.join(main, 'f.txt'), 'one\n');
  sh(main, 'add', 'f.txt');
  sh(main, 'commit', '-q', '-m', 'first');
  sh(main, 'push', '-q', remote, 'main');
  const hook = path.join(remote, 'hooks', 'pre-receive');
  writeFileSync(hook, `#!/bin/sh\necho '${HOOK_LINE}' >&2\nexit 1\n`);
  chmodSync(hook, 0o755);
  return { main, remote };
}

describe('the push word of the git airlock and the effects', () => {
  let root = '';
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-push-word-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[PWJ-01] [regression] a real push that the remote refuses for its content blocks the item with the wait label and is tried once (invalid)',
    async () => {
      const { main, remote } = refusingRemote(root);
      const git = gitPort({
        mainClone: main,
        exec: execOf(GIT_ENVIRONMENT),
        env: GIT_ENVIRONMENT,
        network: { kind: 'url', url: remote },
      });
      const pushed = await run(git.pushSha({ sha: sh(main, 'rev-parse', 'HEAD'), branch: BRANCH }));
      const refused =
        pushed.kind === 'failure'
          ? { message: pushed.error.message, stderr: pushed.error.stderr }
          : { message: pushed.kind, stderr: '' };
      expect(refused.message).toBe('push-content-refused');

      const bench = seedBench({
        state: 'green',
        effects: [{ kind: 'push' }],
        git: { remote: { [BRANCH]: 'f'.repeat(40) } },
      });
      bench.git.failNext('pushSha', refused.stderr, refused.message);
      const end = await runBench(bench);

      expect(end.kind).toBe('blocked');
      expect(end.kind === 'blocked' ? end.cause : '').toBe(`push-content-refused: ${HOOK_LINE}`);
      expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
      expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:green', 'wait:owner']);
      const asked = bench.tracker
        .commentsOf(SAMPLE_ISSUE)
        .map((comment) => comment.body)
        .filter((body) => body.startsWith('NEEDS-HUMAN'));
      expect(asked).toStrictEqual([
        `NEEDS-HUMAN push-content-refused: the remote refused the push of run ${bench.input.run.runId} by a content rule of the repository (${HOOK_LINE}). The commits stay in the worktree. A person must remove the secret or the large file from the commits, or allow the push in the repository settings.`,
      ]);
    },
    CASE_MS,
  );
});
