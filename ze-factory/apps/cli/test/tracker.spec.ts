import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node/internal/airlocks/exec.ts';
import { trackerPort } from '@better-effect/zf-tracker-github/internal/airlocks/tracker.ts';
import { classOf } from '@better-effect/zf-tracker-github/internal/airlocks/tracker-decode.ts';
import { ExecError, TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { Command } from '@better-effect/zf-model/internal/model.ts';
import type { ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import { writeStubCommand } from '@better-effect/zf-testkit';
import type { StubCommand, StubRule } from '@better-effect/zf-testkit';

const REPOSITORY = 'octo/repo';
const API = `repos/${REPOSITORY}`;
const SINCE = '2026-12-18T10:00:00Z';
const BODY_TEXT = 'PLAN READY\nsecret body text';
const COPY_BODY =
  "const fs=require('node:fs');const a=process.argv.slice(2);const f=a.find((x)=>x.startsWith('body=@')).slice(6);fs.writeFileSync(process.argv[1],fs.readFileSync(f,'utf8'));process.stdout.write('{\"id\":1001,\"url\":\"https://example.test/c/1001\"}');";

const COMMENT_ROW = (id: number): string =>
  JSON.stringify({
    id,
    html_url: `https://example.test/c/${String(id)}`,
    user: { login: 'octo' },
    created_at: SINCE,
    updated_at: SINCE,
    body: 'CLAIM',
  });

function outputOf(stderr: string, code = 1): ExecOutput {
  return { code, stdout: '', stderr };
}

function failureOf<A>(result: Result<A, TrackerError>): TrackerError {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

function valueOf<A>(result: Result<A, TrackerError>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

describe('tracker airlock: unit tests generated from this BDD description: Given a stub gh, When each method runs, Then it sends the arguments of its tracker action, sends bodies as files, and maps each HTTP status to its failure class', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-tracker-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const portOn = (
    gh: Command,
    options: { readonly git?: Command; readonly timeout?: number } = {},
  ): TrackerPort =>
    trackerPort({
      repository: REPOSITORY,
      command: gh,
      git: options.git ?? ['git'],
      mainClone: '/main',
      bodyFolder: path.join(folder, 'bodies'),
      exec: execOf(process.env),
      ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    });

  const stubbed = (rules: readonly StubRule[], name = 'gh'): StubCommand =>
    writeStubCommand(path.join(folder, name), rules);

  it('[ADT-01] comments are read with --paginate, since and per_page=100', async () => {
    const gh = stubbed([
      { match: ['api', '--paginate'], stdout: `${COMMENT_ROW(1)}\n${COMMENT_ROW(2)}\n` },
    ]);
    const comments = valueOf(await portOn(gh.command).comments(5, SINCE)({}));
    expect(comments.map((comment) => comment.id)).toStrictEqual([1, 2]);
    expect(gh.calls()[0]).toStrictEqual([
      'api',
      '--paginate',
      `${API}/issues/5/comments?since=${SINCE}&per_page=100`,
      '--jq',
      '.[]',
    ]);
  });

  it('[ADT-02] createRef answers created when the API creates the reference', async () => {
    const gh = stubbed([{ match: ['api', `${API}/git/refs`], stdout: '{}' }]);
    expect(valueOf(await portOn(gh.command).createRef('claim/mbp-red-5', 'abc123')({}))).toBe(
      'created',
    );
    expect(gh.calls()[0]).toStrictEqual([
      'api',
      `${API}/git/refs`,
      '-f',
      'ref=refs/heads/claim/mbp-red-5',
      '-f',
      'sha=abc123',
    ]);
  });

  it('[ADT-03] createRef answers exists on HTTP 422', async () => {
    const gh = stubbed([
      { match: ['api'], stderr: 'gh: Reference already exists (HTTP 422)', exit: 1 },
    ]);
    expect(valueOf(await portOn(gh.command).createRef('claim/mbp-red-5', 'abc123')({}))).toBe(
      'exists',
    );
  });

  it('[ADT-04] deleteRef answers gone on HTTP 422', async () => {
    const gh = stubbed([
      {
        match: ['api', '-X', 'DELETE'],
        stderr: 'gh: Reference does not exist (HTTP 422)',
        exit: 1,
      },
    ]);
    expect(valueOf(await portOn(gh.command).deleteRef('claim/mbp-red-5')({}))).toBe('gone');
    expect(gh.calls()[0]).toStrictEqual([
      'api',
      '-X',
      'DELETE',
      `${API}/git/refs/heads/claim/mbp-red-5`,
    ]);
  });

  it('[ADT-05] postComment sends the body as a file, never in the arguments, and removes the file', async () => {
    const copy = path.join(folder, 'copy.md');
    const gh: Command = [process.execPath, '-e', COPY_BODY, copy];
    const posted = valueOf(await portOn(gh).postComment(5, BODY_TEXT)({}));
    expect(posted).toStrictEqual({ id: 1001, url: 'https://example.test/c/1001' });
    expect(readFileSync(copy, 'utf8')).toBe(BODY_TEXT);
    expect(readdirSync(path.join(folder, 'bodies'))).toStrictEqual([]);
  });

  it('[ADT-06] claimRefs come from git ls-remote of the main clone', async () => {
    const git = stubbed(
      [
        {
          match: ['-C', '/main', 'ls-remote'],
          stdout: 'abc\trefs/heads/claim/a-1\ndef\trefs/heads/claim/b-2\n',
        },
      ],
      'git',
    );
    const refs = valueOf(await portOn(['gh'], { git: git.command }).claimRefs()({}));
    expect(refs).toStrictEqual(['refs/heads/claim/a-1', 'refs/heads/claim/b-2']);
    expect(git.calls()[0]).toStrictEqual([
      '-C',
      '/main',
      'ls-remote',
      'origin',
      'refs/heads/claim/*',
    ]);
  });

  it('[ADT-07] addDependency reads the REST id of the blocker, then posts it with -F', async () => {
    const gh = stubbed([
      { match: ['api', `${API}/issues/8`], stdout: '4242\n' },
      { match: ['api', '-X', 'POST'], stdout: '{}' },
    ]);
    valueOf(await portOn(gh.command).addDependency(7, 8)({}));
    expect(gh.calls()[1]).toStrictEqual([
      'api',
      '-X',
      'POST',
      `${API}/issues/7/dependencies/blocked_by`,
      '-F',
      'issue_id=4242',
    ]);
  });

  it('[ADT-20] addDependency answers added, exists for a blocker that is already taken and cycle for a circular dependency (valid, invalid)', async () => {
    const added = stubbed([
      { match: ['api', `${API}/issues/8`], stdout: '4242\n' },
      { match: ['api', '-X', 'POST'], stdout: '{}' },
    ]);
    expect(valueOf(await portOn(added.command).addDependency(7, 8)({}))).toBe('added');
    const taken = stubbed(
      [
        { match: ['api', `${API}/issues/8`], stdout: '4242\n' },
        {
          match: ['api', '-X', 'POST'],
          stderr: 'gh: Validation Failed: issue_id has already been taken (HTTP 422)',
          exit: 1,
        },
      ],
      'gh-taken',
    );
    expect(valueOf(await portOn(taken.command).addDependency(7, 8)({}))).toBe('exists');
    const circular = stubbed(
      [
        { match: ['api', `${API}/issues/8`], stdout: '4242\n' },
        {
          match: ['api', '-X', 'POST'],
          stderr: 'gh: Validation Failed: would create a circular dependency (HTTP 422)',
          exit: 1,
        },
      ],
      'gh-circular',
    );
    expect(valueOf(await portOn(circular.command).addDependency(7, 8)({}))).toBe('cycle');
  });

  it('[ADT-08] HTTP 403 without a rate limit text is permission-denied', async () => {
    const gh = stubbed([
      { match: ['api'], stderr: 'gh: Resource not accessible (HTTP 403)', exit: 1 },
    ]);
    const failure = failureOf(await portOn(gh.command).login()({}));
    expect(failure).toBeInstanceOf(TrackerError);
    expect([failure.class, failure.status, failure.write]).toStrictEqual([
      'permission-denied',
      403,
      false,
    ]);
  });

  it('[ADT-09] HTTP 429 is rate-limited', async () => {
    const gh = stubbed([{ match: ['api'], stderr: 'gh: Too Many Requests (HTTP 429)', exit: 1 }]);
    expect(failureOf(await portOn(gh.command).issue(5)({})).class).toBe('rate-limited');
  });

  it('[ADT-10] a write that gets no answer in time is an ambiguous-write', async () => {
    const gh = stubbed([{ match: ['issue', 'edit'], delay: 3000 }]);
    const failure = failureOf(
      await portOn(gh.command, { timeout: 150 }).addLabel(5, 'stage:red')({}),
    );
    expect([failure.class, failure.write]).toStrictEqual(['ambiguous-write', true]);
  });

  it('[ADT-11] HTTP 401 is credentials-lost', () => {
    expect(classOf(outputOf('gh: Requires authentication (HTTP 401)'), false)).toBe(
      'credentials-lost',
    );
  });

  it('[ADT-12] HTTP 409 is stale and HTTP 422 is invalid-transition', () => {
    expect(classOf(outputOf('gh: conflict (HTTP 409)'), true)).toBe('stale');
    expect(classOf(outputOf('gh: Unprocessable (HTTP 422)'), true)).toBe('invalid-transition');
  });

  it('[ADT-13] a 5xx is an outage for a read and an ambiguous-write for a write', () => {
    expect(classOf(outputOf('gh: Bad Gateway (HTTP 502)'), false)).toBe('outage');
    expect(classOf(outputOf('gh: Bad Gateway (HTTP 502)'), true)).toBe('ambiguous-write');
  });

  it('[ADT-14] a text with no status, a refused connection or a rate limit text is classified by its words', () => {
    expect(classOf(outputOf('dial tcp: ECONNREFUSED'), true)).toBe('outage');
    expect(classOf(outputOf('API rate limit exceeded for 1.2.3.4'), false)).toBe('rate-limited');
    expect(classOf(outputOf('something odd'), false)).toBe('unrecognized');
    expect(classOf(outputOf('something odd'), true)).toBe('ambiguous-write');
    const timeout = new ExecError({ message: 'late', command: ['gh'], reason: 'timeout' });
    expect(classOf(timeout, false)).toBe('outage');
  });

  it('[ADT-15] an issue read maps the REST row to a snapshot', async () => {
    const row = {
      number: 5,
      id: 99,
      title: 'T',
      html_url: 'https://example.test/i/5',
      state: 'open',
      labels: [{ name: 'stage:red' }],
      body: 'B',
      created_at: SINCE,
      assignees: [{ login: 'octo' }],
    };
    const gh = stubbed([{ match: ['api', `${API}/issues/5`], stdout: JSON.stringify(row) }]);
    const issue = valueOf(await portOn(gh.command).issue(5)({}));
    expect([issue.number, issue.restId, issue.labels, issue.assignees]).toStrictEqual([
      5,
      99,
      ['stage:red'],
      ['octo'],
    ]);
  });

  it('[ADT-19] a pull read holds the check runs and the commit statuses, and review/verdict is found only in the statuses', async () => {
    const sha = 'c'.repeat(40);
    const pullRow = {
      number: 7,
      title: 'P',
      html_url: 'https://example.test/p/7',
      body: '',
      draft: false,
      state: 'open',
      mergeable: true,
      mergeable_state: 'clean',
      head: { ref: 'issue-7', sha },
    };
    const gh = stubbed([
      { match: ['api', `${API}/pulls/7`], stdout: JSON.stringify(pullRow) },
      {
        match: ['api', '--paginate', `${API}/commits/${sha}/check-runs?per_page=100`],
        stdout: `${JSON.stringify({ name: 'lint', conclusion: 'success', html_url: 'https://example.test/r/1' })}\n`,
      },
      {
        match: ['api', '--paginate', `${API}/commits/${sha}/status?per_page=100`],
        stdout: `${JSON.stringify({ context: 'review/verdict', state: 'success', target_url: 'https://example.test/v' })}\n${JSON.stringify({ context: 'legacy/ci', state: 'error', target_url: null })}\n`,
      },
      { match: ['api', '--paginate'], stdout: '' },
    ]);
    const pull = valueOf(await portOn(gh.command).pull(7)({}));
    expect(pull.checks.map((check) => [check.name, check.status])).toStrictEqual([
      ['lint', 'success'],
      ['review/verdict', 'success'],
      ['legacy/ci', 'error'],
    ]);
    expect(gh.calls().map((call) => call[2])).toContain(
      `${API}/commits/${sha}/status?per_page=100`,
    );
  });

  it('[ADT-16] unreadable output is an unrecognized failure, not a throw', async () => {
    const gh = stubbed([{ match: ['api'], stdout: 'not json' }]);
    expect(failureOf(await portOn(gh.command).issue(5)({})).class).toBe('unrecognized');
  });

  it('[ADT-17] a swap of a label for itself is refused without a call', async () => {
    const gh = stubbed([]);
    const failure = failureOf(await portOn(gh.command).swapLabel(5, 'stage:red', 'stage:red')({}));
    expect(failure.class).toBe('invalid-transition');
    expect(gh.calls()).toStrictEqual([]);
  });

  it('[ADT-18] a missing program is a failure of the write flag it was called with', async () => {
    const failure = failureOf(await portOn([path.join(folder, 'no-such-gh')]).assign(5)({}));
    expect(failure.write).toBe(true);
  });
});
