import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { CoreError, PullSnapshot } from '@better-effect/zf-model';
import { CORE_CODES, CORE_LABELS, TrackerError } from '@better-effect/zf-model';
import {
  FAKE_SHA,
  FAKE_TREE,
  fakeFiles,
  fakeGit,
  fakePrompter,
  fakeExec,
  fakeLog,
  fakeSessionHost,
  fakeSignals,
  fakeTracker,
  sampleState,
  writeStubCommand,
} from '@better-effect/zf-testkit';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);

const SEED = { repository: 'octo/repo', login: 'octo' };

async function go<A, E>(operation: Op<A, E>): Promise<Result<A, E>> {
  return operation({});
}

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await go(operation);
  return result.kind === 'ok' ? result.value : panic(result);
}

function codeOf(error: TrackerError | CoreError): string {
  return error instanceof TrackerError ? error.class : error.code;
}

async function failure<A>(operation: Op<A, TrackerError | CoreError>): Promise<string> {
  const result = await go(operation);
  return result.kind === 'failure' ? codeOf(result.error) : result.kind;
}

describe('fakes: unit tests generated from this BDD description: Given each fake of the test kit, When it is used as its port, Then it keeps the rules that §A12 names and the race hooks act as C needs', () => {
  it('[ADFK-04] a second createRef answers exists and a missing deleteRef answers gone', async () => {
    const tracker = fakeTracker(SEED, fakeClock({ now: START }));
    expect(await value(tracker.createRef('refs/heads/claim/plan-1', 'sha'))).toBe('created');
    expect(await value(tracker.createRef('refs/heads/claim/plan-1', 'sha'))).toBe('exists');
    expect(tracker.refs()).toStrictEqual(['refs/heads/claim/plan-1']);
    expect(await value(tracker.deleteRef('refs/heads/claim/plan-1'))).toBe('deleted');
    expect(await value(tracker.deleteRef('refs/heads/claim/plan-1'))).toBe('gone');
  });

  it('[ADFK-05] comment ids rise from 1000 and the time is the time of the fake clock', async () => {
    const clock = fakeClock({ now: START });
    const tracker = fakeTracker(SEED, clock);
    const first = await value(tracker.postComment(7, 'one'));
    await clock.advance(60_000);
    const second = await value(tracker.postComment(7, 'two'));
    expect([first.id, second.id]).toStrictEqual([1000, 1001]);
    expect(tracker.commentsOf(7).map((c) => c.createdAt)).toStrictEqual([
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T10:01:00.000Z',
    ]);
    const since = await value(tracker.comments(7, '2026-12-18T10:00:30.000Z'));
    expect(since.map((c) => c.body)).toStrictEqual(['two']);
  });

  it('[ADFK-06] failNext with applied true makes the write and then fails', async () => {
    const tracker = fakeTracker(SEED, fakeClock({ now: START }));
    tracker.failNext('createRef', 'ambiguous-write', { applied: true });
    expect(await failure(tracker.createRef('refs/heads/claim/red-2', 'sha'))).toBe(
      'ambiguous-write',
    );
    expect(tracker.refs()).toStrictEqual(['refs/heads/claim/red-2']);
    expect(await value(tracker.createRef('refs/heads/claim/red-2', 'sha'))).toBe('exists');
  });

  it('[ADFK-07] failNext with applied false fails without a write, once', async () => {
    const tracker = fakeTracker(SEED, fakeClock({ now: START }));
    tracker.failNext('createRef', 'outage');
    expect(await failure(tracker.createRef('refs/heads/claim/red-2', 'sha'))).toBe('outage');
    expect(tracker.refs()).toStrictEqual([]);
    expect(await value(tracker.createRef('refs/heads/claim/red-2', 'sha'))).toBe('created');
    tracker.failNext('login', 'credentials-lost');
    const result = await go(tracker.login());
    expect(result.kind === 'failure' && result.error.write).toBe(false);
  });

  it('[ADFK-08] before runs between two calls, in the middle of a claim', async () => {
    const tracker = fakeTracker(SEED, fakeClock({ now: START }));
    tracker.before('createRef', async () => {
      await value(tracker.postComment(9, 'another agent claims'));
    });
    await value(tracker.postComment(9, 'mine'));
    await value(tracker.createRef('refs/heads/claim/plan-9', 'sha'));
    await value(tracker.createRef('refs/heads/claim/plan-9', 'sha'));
    expect(tracker.commentsOf(9).map((c) => c.body)).toStrictEqual([
      'mine',
      'another agent claims',
    ]);
    expect(tracker.calls.map((call) => call.method)).toStrictEqual([
      'postComment',
      'createRef',
      'postComment',
      'createRef',
    ]);
  });

  it('[ADFK-09] editComment of an unknown id is an invalid transition, and labels and dependencies work', async () => {
    const tracker = fakeTracker(SEED, fakeClock({ now: START }));
    expect(await failure(tracker.editComment(5, 'x'))).toBe('invalid-transition');
    expect(await failure(tracker.swapLabel(3, 'a', 'b'))).toBe('unrecognized');
    await value(tracker.addDependency(3, 4));
    expect(tracker.dependenciesOf(3)).toStrictEqual([4]);
    await value(tracker.removeDependency(3, 4));
    expect(tracker.dependenciesOf(3)).toStrictEqual([]);
  });

  it('[ADFK-47] groupRuns answers the seeded runs of a known pull, an empty list when none is seeded, and not found for an unknown pull (valid, invalid)', async () => {
    const pull: PullSnapshot = {
      number: 41,
      title: 'the pull',
      url: 'https://example.test/pull/41',
      body: '',
      draft: false,
      state: 'open',
      mergeable: 'true',
      mergeState: 'clean',
      branch: 'issue-7',
      headSha: 'a'.repeat(40),
      headRepository: 'octo/repo',
      trusted: true,
      checks: [],
      reviews: [],
      reviewComments: [],
    };
    const runs = [{ name: 'CI', conclusion: 'failure', runId: 501 }];
    const seeded = fakeTracker(
      { ...SEED, pulls: [pull], groupRuns: { 41: runs } },
      fakeClock({ now: START }),
    );
    expect(await value(seeded.groupRuns(41, '2026-12-18T10:00:00Z'))).toStrictEqual(runs);
    expect(await failure(seeded.groupRuns(42, '2026-12-18T10:00:00Z'))).toBe('unrecognized');
    const plain = fakeTracker({ ...SEED, pulls: [pull] }, fakeClock({ now: START }));
    expect(await value(plain.groupRuns(41, '2026-12-18T10:00:00Z'))).toStrictEqual([]);
    expect(plain.calls.map((call) => call.method)).toStrictEqual(['groupRuns']);
  });

  it('[ADFK-11] a prompter that reaches end or runs out of answers fails with a PromptError', async () => {
    const prompter = fakePrompter(['yes', 'end']);
    expect(await value(prompter.ask('go?'))).toBe('yes');
    const ended = await go(prompter.ask('again?'));
    expect(ended.kind === 'failure' && ended.error.name).toBe('PromptError');
    const empty = await go(prompter.ask('more?'));
    expect(empty.kind).toBe('failure');
    prompter.say('hello');
    expect(prompter.asked).toStrictEqual(['go?', 'again?', 'more?']);
    expect(prompter.said).toStrictEqual(['hello']);
  });

  it('[ADFK-12] fake files keep each state write, the lock and the run folder', async () => {
    const files = fakeFiles({ pid: 7 });
    const first = sampleState();
    const second = sampleState({ baseRef: 'origin/other' });
    await value(files.state.write(first));
    await value(files.state.write(second));
    expect(files.written).toStrictEqual([first, second]);
    expect(await value(files.state.read())).toStrictEqual(second);
    files.failNextWrite();
    expect((await go(files.state.write(first))).kind).toBe('failure');
    expect(files.written).toHaveLength(2);
    expect(await value(files.state.lock())).toBe('locked');
    expect(await value(files.state.lock())).toStrictEqual({ pid: 7 });
    await value(files.state.unlock());
    expect(await value(files.state.holder())).toBeUndefined();
    const dir = await value(files.runs.make('octo/mbp/s@1'));
    await value(files.runs.write(dir, 'result.json', '{}'));
    expect(await value(files.runs.exists(dir, 'result.json'))).toBe(true);
    expect(files.runFiles()).toStrictEqual({ [`${dir}/result.json`]: '{}' });
    await value(files.runs.remove(dir));
    expect(files.runFiles()).toStrictEqual({});
    await value(files.appendEvent('{"event":"x"}'));
    expect(files.events).toStrictEqual(['{"event":"x"}']);
  });

  it('[ADFK-13] [regression] fakeExec without a matching rule fails as not installed, and a delay waits on the clock', async () => {
    const exec = fakeExec([
      { match: ['gh', 'api'], output: { stdout: 'ok' } },
      { match: ['slow'], delay: 3_600_000, error: 'timeout' },
    ]);
    const missing = await go(exec({ command: 'nothing', args: [], timeout: 1 }));
    expect(missing.kind === 'failure' && missing.error.reason).toBe('not-installed');
    const found = await value(exec({ command: 'gh', args: ['api', 'user'], timeout: 1 }));
    expect(found).toStrictEqual({ code: 0, stdout: 'ok', stderr: '' });
    const clock = fakeClock({ now: START, sleep: 'virtual' });
    const waiting = run(exec({ command: 'slow', args: [], timeout: 1 }), {}, { clock });
    await clock.advance(3_600_000);
    const slow = await waiting;
    expect(slow.kind === 'failure' && slow.error.reason).toBe('timeout');
    expect(exec.calls.map((call) => call.command)).toStrictEqual(['nothing', 'gh', 'slow']);
  });

  it('[ADFK-16] fake git keeps worktrees and marks, records pushes, and fails a taken path', async () => {
    const git = fakeGit({ remote: { 'origin/main': 'c'.repeat(40) } });
    await value(
      git.addWorktree({ kind: 'new-branch', path: '/w/a', branch: 'b', base: 'origin/main' }),
    );
    expect((await value(git.worktrees())).map((tree) => tree.head)).toStrictEqual(['c'.repeat(40)]);
    expect(
      (await go(git.addWorktree({ kind: 'detached', path: '/w/a', commitish: 'HEAD' }))).kind,
    ).toBe('failure');
    expect(await value(git.readWorktreeInstance('/w/a'))).toBeUndefined();
    await value(git.markWorktree('/w/a', 'run-1', 'inst-1'));
    expect(await value(git.readWorktreeMark('/w/a'))).toBe('run-1');
    expect(await value(git.readWorktreeInstance('/w/a'))).toBe('inst-1');
    await value(git.pushSha({ sha: 'c'.repeat(40), branch: 'issue-1' }));
    expect(git.shaPushes).toStrictEqual([{ sha: 'c'.repeat(40), branch: 'issue-1' }]);
    expect(await value(git.standOn('origin/main'))).toBe('c'.repeat(40));
    await value(git.checkoutDetached('/w/a', 'd'.repeat(40)));
    expect((await value(git.worktrees())).map((tree) => tree.head)).toStrictEqual(['d'.repeat(40)]);
    expect((await go(git.checkoutDetached('/w/none', 'd'.repeat(40)))).kind).toBe('failure');
    expect((await go(git.checkoutDetached('/w/a', 'main'))).kind).toBe('failure');
    await value(git.checkoutBranch('/w/a', 'issue-2', 'origin/main'));
    expect(await value(git.worktrees())).toStrictEqual([
      { path: '/w/a', head: 'c'.repeat(40), branch: 'issue-2' },
    ]);
    await value(git.addWorktree({ kind: 'detached', path: '/w/b', commitish: 'origin/main' }));
    for (const [cwd, branch] of [
      ['/w/b', 'issue-2'],
      ['/w/none', 'issue-3'],
    ] as const) {
      expect((await go(git.checkoutBranch(cwd, branch))).kind).toBe('failure');
    }
    await value(git.removeWorktree('/w/b', true));
    expect(await value(git.revParse('origin/none'))).toBeUndefined();
    git.failNext('fetch', 'cannot lock ref');
    expect((await go(git.fetch())).kind).toBe('failure');
    await value(git.removeWorktree('/w/a', true));
    expect(await value(git.worktrees())).toStrictEqual([]);
  });

  it('[ADFK-16B] fake git answers a seeded mark, head, status, range count and log for each path, and falls back to the shared seed (valid)', async () => {
    const git = fakeGit({
      marks: { '/w/a': 'run-9' },
      instances: { '/w/a': 'inst-9' },
      heads: { '/w/a': 'd'.repeat(40) },
      statuses: { '/w/a': ['?? x'] },
      ranges: { '/w/a origin/main..HEAD': 3 },
      logs: { '/w/a': ['abc one'] },
      commits: 1,
    });
    expect(await value(git.readWorktreeMark('/w/a'))).toBe('run-9');
    expect(await value(git.readWorktreeInstance('/w/a'))).toBe('inst-9');
    expect(await value(git.readWorktreeInstance('/w/b'))).toBeUndefined();
    expect(await value(git.head('/w/a'))).toBe('d'.repeat(40));
    expect(await value(git.head('/w/b'))).toBe(FAKE_SHA);
    expect(await value(git.status('/w/a'))).toStrictEqual(['?? x']);
    expect(await value(git.status('/w/b'))).toStrictEqual([]);
    expect(await value(git.countCommits('/w/a', 'origin/main..HEAD'))).toBe(3);
    expect(await value(git.countCommits('/w/b', 'origin/main..HEAD'))).toBe(1);
    expect(await value(git.log('/w/a', 'origin/main..HEAD'))).toStrictEqual(['abc one']);
    expect(await value(git.log('/w/b', 'origin/main..HEAD'))).toStrictEqual([]);
  });

  it('[ADFK-18] [regression] the fake log files its lines, and the fake signals count and wake the waiter', async () => {
    const log = fakeLog();
    log.say('a');
    log.line('slot', 'b');
    log.warn('c');
    log.event({ event: 'd' });
    expect([log.said, log.lines, log.warnings, log.events]).toStrictEqual([
      ['a'],
      ['slot  b'],
      ['c'],
      [{ event: 'd' }],
    ]);
    const signals = fakeSignals();
    const countsOnArrival = async () => {
      await signals.arrival();
      return signals.counts();
    };
    const arrived = countsOnArrival();
    signals.send('SIGINT');
    expect(await arrived).toStrictEqual({ sigint: 1, sigterm: 0 });
    signals.send('SIGTERM');
    expect(signals.counts()).toStrictEqual({ sigint: 1, sigterm: 1 });
  });

  it('[ADFK-30] a fake host with an instance labels a terminal that it opens with that instance (valid)', async () => {
    const host = fakeSessionHost({ instance: 'inst-a' });
    await value(host.open({ name: 'work', cwd: '/w', shell: 'zsh', where: 'here' }));
    expect(host.labelsOf('work')?.[CORE_LABELS.instance]).toBe('inst-a');
  });

  it('[ADFK-31] a fake host refuses a terminal of another instance with notOurs and keeps it unchanged (invalid)', async () => {
    const host = fakeSessionHost({
      instance: 'inst-a',
      terminals: [{ name: 'other', instance: 'inst-b' }],
    });
    expect(await failure(host.send('other', 'hi'))).toBe(CORE_CODES.notOurs);
    expect(await failure(host.label('other', { x: 'y' }))).toBe(CORE_CODES.notOurs);
    expect(host.labelsOf('other')?.[CORE_LABELS.instance]).toBe('inst-b');
  });

  it('[ADFK-32] a fake host accepts a terminal without an instance label once and labels it, and a host without an instance checks nothing (exceptional)', async () => {
    const host = fakeSessionHost({ instance: 'inst-a', terminals: [{ name: 'old' }] });
    expect(host.labelsOf('old')?.[CORE_LABELS.instance]).toBeUndefined();
    await value(host.send('old', 'hi'));
    expect(host.labelsOf('old')?.[CORE_LABELS.instance]).toBe('inst-a');
    const free = fakeSessionHost({ terminals: [{ name: 'any', instance: 'inst-z' }] });
    await value(free.send('any', 'hi'));
    expect(free.labelsOf('any')?.[CORE_LABELS.instance]).toBe('inst-z');
  });

  it('[ADFK-43] the fake git records a sha push and moves the remote head of the branch (valid)', async () => {
    const git = fakeGit({ remote: { 'issue-7': 'c'.repeat(40) } });
    const sha = 'd'.repeat(40);
    await value(git.pushSha({ sha, branch: 'issue-7' }));
    expect(git.shaPushes).toStrictEqual([{ sha, branch: 'issue-7' }]);
    expect(await value(git.remoteHead('issue-7'))).toBe(sha);
    expect(await value(git.revParse('issue-7'))).toBe(sha);
    expect(await value(git.remoteHead('issue-8'))).toBeUndefined();
  });

  it('[ADFK-44] the fake git answers a seeded merge check, a seeded commit list and seeded config findings, and the defaults clean, [] and [] (valid)', async () => {
    const conflict = { kind: 'conflict', tree: 'e'.repeat(40), files: ['a.ts'] } as const;
    const git = fakeGit({
      mergeChecks: { 'HEAD|origin/issue-7': conflict },
      commitLists: { '/main|origin/issue-7|HEAD,origin/main|true': ['f'.repeat(40)] },
      configFindings: { '/w/a': [{ scope: 'local', key: 'core.fsmonitor' }] },
    });
    expect(await value(git.mergeCheck('HEAD', 'origin/issue-7'))).toStrictEqual(conflict);
    expect(await value(git.mergeCheck('HEAD', 'origin/other'))).toStrictEqual({
      kind: 'clean',
      tree: FAKE_TREE,
    });
    const range = { include: 'origin/issue-7', exclude: ['HEAD', 'origin/main'], noMerges: true };
    expect(await value(git.listCommits('/main', range))).toStrictEqual(['f'.repeat(40)]);
    expect(await value(git.listCommits('/main', { ...range, noMerges: false }))).toStrictEqual([]);
    expect(await value(git.configFindings('/w/a'))).toStrictEqual([
      { scope: 'local', key: 'core.fsmonitor' },
    ]);
    expect(await value(git.configFindings('/w/b'))).toStrictEqual([]);
  });

  it('[ADFK-45] failNext of pushSha with a message gives that message and the stderr (invalid)', async () => {
    const git = fakeGit();
    git.failNext('pushSha', 'remote: denied', 'push refused');
    const result = await go(git.pushSha({ sha: 'a'.repeat(40), branch: 'issue-7' }));
    expect(result.kind === 'failure' ? result.error.message : result.kind).toBe('push refused');
    expect(result.kind === 'failure' ? result.error.stderr : '').toBe('remote: denied');
    expect(git.shaPushes).toStrictEqual([]);
  });

  it('[ADFK-46] failNext with no message keeps the text fake <method> failed (exceptional)', async () => {
    const git = fakeGit();
    git.failNext('fetch', 'cannot lock ref');
    const result = await go(git.fetch());
    expect(result.kind === 'failure' ? result.error.message : result.kind).toBe(
      'fake fetch failed',
    );
    expect(result.kind === 'failure' ? result.error.stderr : '').toBe('cannot lock ref');
  });
});

describe('stub command: unit tests generated from this BDD description: Given a stub executable with rules, When it is called, Then it prints by the first matching prefix, records the calls and answers 127 with no rule', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-stub-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const call = (command: readonly string[], args: readonly string[]) =>
    spawnSync(command[0] ?? '', [...command.slice(1), ...args], { encoding: 'utf8' });

  it('[ADST-01] the stub prints the answer of the first rule whose match is a prefix of the arguments', () => {
    const stub = writeStubCommand(folder, [
      { match: ['api', 'user'], stdout: 'octo\n' },
      { match: ['api'], stdout: 'any\n', exit: 3, stderr: 'warn' },
    ]);
    expect(call(stub.command, ['api', 'user', '--jq', '.login']).stdout).toBe('octo\n');
    const other = call(stub.command, ['api', 'repos']);
    expect([other.stdout, other.stderr, other.status]).toStrictEqual(['any\n', 'warn', 3]);
  });

  it('[ADST-02] the stub records the arguments of each call', () => {
    const stub = writeStubCommand(folder, [{ match: [] }]);
    call(stub.command, ['one', 'two']);
    call(stub.command, ['three']);
    expect(stub.calls()).toStrictEqual([['one', 'two'], ['three']]);
  });

  it('[ADST-03] with no matching rule the stub exits 127 and names the arguments on stderr', () => {
    const stub = writeStubCommand(folder, [{ match: ['known'] }]);
    const answer = call(stub.command, ['unknown', 'x']);
    expect(answer.status).toBe(127);
    expect(answer.stderr).toContain('unknown');
  });

  it('[ADFK-40] the fake run folder reads a seeded file as text with its size (valid)', async () => {
    const files = fakeFiles();
    await value(files.runs.write('/run/a', 'result.json', 'héllo'));
    expect(await value(files.runs.readSafe('/run/a', 'result.json', 1024))).toStrictEqual({
      kind: 'text',
      text: 'héllo',
      size: 6,
    });
  });

  it('[ADFK-41] the fake run folder refuses a seeded link, a seeded fifo, a file over the cap and a name with .. (invalid)', async () => {
    const files = fakeFiles({
      special: { '/run/a/link.json': 'link', '/run/a/pipe.json': 'fifo' },
    });
    for (const name of ['link.json', 'pipe.json', 'big.json']) {
      await value(files.runs.write('/run/a', name, '0123456789'));
    }
    expect(await value(files.runs.readSafe('/run/a', 'link.json', 1024))).toStrictEqual({
      kind: 'refused',
      why: 'link',
    });
    expect(await value(files.runs.readSafe('/run/a', 'pipe.json', 1024))).toStrictEqual({
      kind: 'refused',
      why: 'not-regular',
    });
    expect(await value(files.runs.readSafe('/run/a', 'big.json', 9))).toStrictEqual({
      kind: 'refused',
      why: 'too-large',
    });
    expect(await value(files.runs.readSafe('/run/a', '../secret.json', 1024))).toStrictEqual({
      kind: 'refused',
      why: 'outside',
    });
    expect(await value(files.runs.readSafe('/run/a', '/etc/passwd', 1024))).toStrictEqual({
      kind: 'refused',
      why: 'outside',
    });
  });

  it('[ADFK-42] the fake run folder gives missing for an absent file, and the fake exec records a hang input (exceptional)', async () => {
    const files = fakeFiles();
    expect(await value(files.runs.readSafe('/run/a', 'nothing.json', 1024))).toStrictEqual({
      kind: 'missing',
    });
    const exec = fakeExec([{ match: ['sleep'], output: { stdout: '' } }]);
    await value(exec({ command: 'sleep', args: ['1'], timeout: 5000, hang: { checkMs: 300 } }));
    expect(exec.calls[0]?.hang).toStrictEqual({ checkMs: 300 });
  });
});
