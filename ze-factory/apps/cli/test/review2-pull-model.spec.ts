import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { ok } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { trackerPort } from '@better-effect/zf-tracker-github';
import type { StubRule } from '@better-effect/zf-testkit';
import { writeStubCommand } from '@better-effect/zf-testkit';

const API = 'repos/octo/repo';
const HEAD = 'a'.repeat(40);
const PULL = JSON.stringify({
  number: 7,
  title: 't',
  html_url: 'https://example.test/pull/7',
  body: '',
  state: 'open',
  head: { ref: 'issue-5', sha: HEAD },
});

const commit = (message: string, parents: number): string => JSON.stringify({ message, parents });

describe('pull snapshot work model: unit tests generated from this BDD description: Given a stub gh listing the commits of a pull, When the pull is read, Then the model of the newest non-merge commit is in the snapshot and a failed or unreadable commit list leaves it out', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-pull-model-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  async function workModelOf(
    commits: Pick<StubRule, 'stdout' | 'stderr' | 'exit'>,
  ): Promise<string | undefined> {
    const gh = writeStubCommand(path.join(folder, 'gh'), [
      { match: ['api', `${API}/pulls/7`], stdout: PULL },
      {
        match: ['api', '--paginate', `${API}/commits/${HEAD}/check-runs?per_page=100`],
        stdout: '',
      },
      {
        match: ['api', '--paginate', `${API}/commits/${HEAD}/status?per_page=100`],
        stdout: '',
      },
      { match: ['api', '--paginate', `${API}/pulls/7/reviews?per_page=100`], stdout: '' },
      { match: ['api', '--paginate', `${API}/pulls/7/comments?per_page=100`], stdout: '' },
      { match: ['api', '--paginate', `${API}/pulls/7/commits?per_page=100`], ...commits },
    ]);
    const port = trackerPort({
      repository: 'octo/repo',
      trustedLogins: [],
      command: gh.command,
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: path.join(folder, 'bodies'),
      exec: execOf(process.env),
    });
    const result = await port.pull(7)({});
    return result.kind === 'ok' ? result.value.workModel : unreachable(`pull ${result.kind}`);
  }

  it('[IND-11] the newest non-merge commit gives the model', async () => {
    const lines = [
      commit('a\n\nModel: gpt-6-luna', 1),
      commit('b\n\nCo-Authored-By: Claude Sonnet 5.5 <n@a.c>', 1),
      commit('Merge branch main', 2),
    ].join('\n');
    expect(await workModelOf({ stdout: lines })).toBe('claude-sonnet-5.5');
  });

  it('[IND-12] a commit with no trailer leaves the model out', async () => {
    expect(await workModelOf({ stdout: commit('plain', 1) })).toBeUndefined();
  });

  it('[IND-13] a failed commit list leaves the model out and the pull is still read', async () => {
    expect(await workModelOf({ stderr: 'gh: boom (HTTP 500)', exit: 1 })).toBeUndefined();
  });
});
