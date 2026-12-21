import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node/internal/airlocks/exec.ts';
import { trackerPort } from '@better-effect/zf-tracker-github/internal/airlocks/tracker.ts';
import type { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { Command } from '@better-effect/zf-model/internal/model.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import { writeStubCommand } from '@better-effect/zf-testkit';
import type { StubCommand, StubRule } from '@better-effect/zf-testkit';

const REPOSITORY = 'octo/repo';

function valueOf<A>(result: Result<A, TrackerError>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function failureOf<A>(result: Result<A, TrackerError>): TrackerError {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

const THREAD = (id: string): string => `${JSON.stringify({ id })}\n`;

describe('tracker review reads: unit tests generated from this BDD description: Given a stub gh, When the runner reads the unresolved review threads and the review decision of a PR, or the newest question number, Then it counts the threads of every page, passes the decision through, takes the highest Q number of the question queue, the decision issue titles and the recent question comments, and fails with a class instead of counting an unreadable answer as zero', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-tracker-review-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const portOn = (gh: Command): TrackerPort =>
    trackerPort({
      repository: REPOSITORY,
      command: gh,
      git: ['git'],
      mainClone: '/main',
      bodyFolder: path.join(folder, 'bodies'),
      exec: execOf(process.env),
    });

  const stubbed = (rules: readonly StubRule[]): StubCommand =>
    writeStubCommand(path.join(folder, 'gh'), rules);

  it('[TRV-01] counts the unresolved threads of every page with one paginated GraphQL call (valid)', async () => {
    const gh = stubbed([
      {
        match: ['api', 'graphql', '--paginate'],
        stdout: `${THREAD('PRRT_1')}${THREAD('PRRT_2')}${THREAD('PRRT_3')}`,
      },
    ]);
    expect(valueOf(await portOn(gh.command).unresolvedThreads(7)({}))).toBe(3);
    const [call] = gh.calls();
    expect(call?.slice(0, 3)).toStrictEqual(['api', 'graphql', '--paginate']);
    expect(call?.[4]).toContain('pullRequest(number:7)');
    expect(call?.[4]).toContain('owner:"octo",name:"repo"');
    expect(call?.[6]).toContain('select(.isResolved==false)');
  });

  it('[TRV-02] an answer with no unresolved thread is zero (valid)', async () => {
    const gh = stubbed([{ match: ['api', 'graphql', '--paginate'], stdout: '' }]);
    expect(valueOf(await portOn(gh.command).unresolvedThreads(7)({}))).toBe(0);
  });

  it('[TRV-03] an answer that is not a thread list is an unrecognized failure, never zero (invalid)', async () => {
    const gh = stubbed([{ match: ['api', 'graphql', '--paginate'], stdout: 'not json' }]);
    const failure = failureOf(await portOn(gh.command).unresolvedThreads(7)({}));
    expect(failure.class).toBe('unrecognized');
    expect(failure.message).toBe('unreadable gh output: review threads');
  });

  it('[TRV-04] a failed page is a failure of its class, never zero (exceptional)', async () => {
    const gh = stubbed([
      { match: ['api', 'graphql', '--paginate'], stderr: 'HTTP 502: Bad Gateway', exit: 1 },
    ]);
    const failure = failureOf(await portOn(gh.command).unresolvedThreads(7)({}));
    expect(failure.class).toBe('outage');
    expect(failure.write).toBe(false);
  });

  it('[TRV-05] the review decision is the text that gh prints (valid)', async () => {
    const gh = stubbed([{ match: ['pr', 'view', '7'], stdout: 'CHANGES_REQUESTED\n' }]);
    expect(valueOf(await portOn(gh.command).reviewDecision(7)({}))).toBe('CHANGES_REQUESTED');
    expect(gh.calls()[0]).toStrictEqual([
      'pr',
      'view',
      '7',
      '-R',
      REPOSITORY,
      '--json',
      'reviewDecision',
      '--jq',
      '.reviewDecision',
    ]);
  });

  it('[TRV-06] no decision, as an empty answer or null, is the empty text (valid)', async () => {
    const empty = stubbed([{ match: ['pr', 'view'], stdout: '\n' }]);
    expect(valueOf(await portOn(empty.command).reviewDecision(7)({}))).toBe('');
    const missing = stubbed([{ match: ['pr', 'view'], stdout: 'null\n' }]);
    expect(valueOf(await portOn(missing.command).reviewDecision(7)({}))).toBe('');
  });

  it('[TRV-07] a failed decision read is a failure of its class (exceptional)', async () => {
    const gh = stubbed([{ match: ['pr', 'view'], stderr: 'HTTP 401: Bad credentials', exit: 1 }]);
    const failure = failureOf(await portOn(gh.command).reviewDecision(7)({}));
    expect(failure.class).toBe('credentials-lost');
  });
  const questionRules = (queue: string, titles: string, comments: string): readonly StubRule[] => [
    { match: ['issue', 'view', '730'], stdout: queue },
    { match: ['issue', 'list'], stdout: titles },
    { match: ['api', '--paginate'], stdout: comments },
  ];

  it('[TRV-08] the newest question number is the highest Q number of the queue, the decision titles and the question comments (valid)', async () => {
    const gh = stubbed(
      questionRules(
        '- Q7 waits\n- Q12 waits\n',
        'Q9: pick a name\nQ31: a late one\n',
        '"## Q28: a comment"\nQUESTION Q15 text\n',
      ),
    );
    expect(valueOf(await portOn(gh.command).newestQuestion(730)({}))).toBe(31);
    expect(gh.calls().map((call) => call.slice(0, 3))).toStrictEqual([
      ['issue', 'view', '730'],
      ['issue', 'list', '-R'],
      ['api', '--paginate', expect.stringMatching(/^repos\/octo\/repo\/issues\/comments\?since=/u)],
    ]);
  });

  it('[TRV-09] words that only look like a question number are not counted, and no number is zero (invalid)', async () => {
    const gh = stubbed(
      questionRules('QUESTION text, FAQ12, q44, Q-5, Q\n', 'no number here\n', ''),
    );
    expect(valueOf(await portOn(gh.command).newestQuestion(730)({}))).toBe(0);
  });

  it('[TRV-10] a failed read of any of the three sources is a failure of its class, never a smaller number (exceptional)', async () => {
    const queue = stubbed([
      { match: ['issue', 'view', '730'], stderr: 'HTTP 502: Bad Gateway', exit: 1 },
    ]);
    expect(failureOf(await portOn(queue.command).newestQuestion(730)({})).class).toBe('outage');
    const comments = stubbed([
      { match: ['issue', 'view'], stdout: 'Q3\n' },
      { match: ['issue', 'list'], stdout: 'Q4\n' },
      { match: ['api', '--paginate'], stderr: 'HTTP 502: Bad Gateway', exit: 1 },
    ]);
    expect(failureOf(await portOn(comments.command).newestQuestion(730)({})).class).toBe('outage');
  });
});
