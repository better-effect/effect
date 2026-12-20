import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, panic } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { CoreError } from '../agent-director/src/errors.ts';
import { CORE_CODES, TrackerError } from '../agent-director/src/errors.ts';
import { patchSlot } from '../agent-director/src/state-cell.ts';
import { testDeps } from './support/agent-director/context.ts';
import { fakeFiles } from './support/agent-director/fake-files.ts';
import { fakeGit } from './support/agent-director/fake-git.ts';
import {
  FAKE_HARNESS_IDS,
  fakeHarness,
  fakeHarnesses,
} from './support/agent-director/fake-harness.ts';
import { fakeCore } from './support/agent-director/fake-core.ts';
import { fakePrompter } from './support/agent-director/fake-prompter.ts';
import { fakeExec, fakeLog, fakeSignals } from './support/agent-director/fake-runtime.ts';
import { fakeSteps } from './support/agent-director/fake-steps.ts';
import { fakeTracker } from './support/agent-director/fake-tracker.ts';
import { sampleSlot, sampleState } from './support/agent-director/fixtures.ts';
import { writeStubCommand } from './support/agent-director/stub-command.ts';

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

describe('fakes: unit tests generated from this BDD description: Given each fake, When it is used as its port, Then it keeps the rules that §A12 names and the race hooks act as C needs', () => {
  it('[ADFK-01] an opened terminal holds a shell, and the harness line that is typed into it starts an idle agent', async () => {
    const core = fakeCore();
    const place = await value(core.open({ name: 'slot', cwd: '/clone', shell: 'zsh', where: 'w' }));
    expect(place).toStrictEqual({ name: 'slot', address: 't1' });
    expect(await value(core.agent('slot'))).toBeUndefined();
    expect(await value(core.foreground('slot'))).toStrictEqual(['zsh']);
    await value(core.send('slot', "'claude' '--model' 'm'"));
    const agent = await value(core.agent('slot'));
    expect(agent).toStrictEqual({
      name: 'slot',
      address: 't1',
      kind: 'claude',
      status: 'idle',
      turn: 0,
    });
    expect(await value(core.read('slot'))).toContain('claude model m');
    expect(core.labelsOf('slot')).toStrictEqual({
      ad: 'agent-director',
      'ad-slot': 'slot',
      'ad-summary': 'free',
      where: 'w',
    });
  });

  it('[ADFK-02] a text turns the agent to working, a set status reads back and the env line leaves its mark on the screen', async () => {
    const core = fakeCore();
    await value(core.open({ name: 'a', cwd: '/clone', shell: 'zsh', where: 'w' }));
    await value(core.send('a', "export A='1' && printf 'ad-env-%s-%s\\n' ok n1"));
    expect(await value(core.read('a'))).toContain('ad-env-ok-n1');
    await value(core.send('a', "'codex'"));
    await value(core.send('a', 'do the work'));
    expect((await value(core.agent('a')))?.status).toBe('working');
    expect((await value(core.agent('a')))?.turn).toBe(1);
    core.setStatus('a', 'done');
    expect((await value(core.agent('a')))?.status).toBe('done');
    expect(core.calls.map((call) => call.method)).toContain('send');
  });

  it('[ADFK-03] the clear command keeps the agent idle, bumps the turn and clears the screen', async () => {
    const core = fakeCore();
    await value(core.open({ name: 'a', cwd: '/clone', shell: 'zsh', where: 'w' }));
    await value(core.send('a', "'claude'"));
    core.setScreen('a', 'Work order r1');
    await value(core.send('a', '/clear'));
    const cleared = await value(core.agent('a'));
    expect(cleared?.status).toBe('idle');
    expect(cleared?.turn).toBe(1);
    expect(await value(core.read('a'))).not.toContain('Work order');
  });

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

  it('[ADFK-10] the fake harnesses hold the constants of §A6 in the order of the kinds', () => {
    const all = fakeHarnesses({ codex: { version: null, login: 'api-key' } });
    expect(all.map((harness) => harness.id)).toStrictEqual([...FAKE_HARNESS_IDS]);
    const [claude, codex, opencode, grok] = all;
    expect(
      claude?.session.startCommand({ model: 'claude-sonnet-5-5', slot: 'mbp-1' }),
    ).toStrictEqual([
      'claude',
      '--model',
      'claude-sonnet-5-5',
      '--permission-mode',
      'bypassPermissions',
      '-n',
      'mbp-1',
    ]);
    expect([claude?.clear.command, codex?.clear.command, opencode?.clear.command]).toStrictEqual([
      '/clear',
      '/new',
      '/new',
    ]);
    expect(grok?.session.startCommand({ model: 'grok-4', slot: 's' })).toStrictEqual([
      'grok',
      '-m',
      'grok-4',
      '--always-approve',
    ]);
    expect(opencode?.session.startEnv('p/m')).toStrictEqual({
      OPENCODE_CONFIG_CONTENT: '{"model":"p/m"}',
    });
  });

  it('[ADFK-19] a harness seed sets the version, the login kind and the models', async () => {
    const codex = fakeHarness('codex', { version: null, login: 'api-key', models: ['m1'] });
    expect(await value(codex.install.installed())).toBeUndefined();
    expect(await value(codex.auth.loginKind())).toBe('api-key');
    expect(await value(codex.models.list())).toStrictEqual(['m1']);
    expect(await value(fakeHarness('claude').install.installed())).toBe('1.0.0');
    expect(fakeHarness('grok').session.reportsStatus).toBe(true);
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

  it('[ADFK-13] fakeExec without a matching rule fails as not installed, and a delay waits on the clock', async () => {
    const exec = fakeExec([
      { match: ['gh', 'api'], output: { stdout: 'ok' } },
      { match: ['slow'], delay: 3_600_000, error: 'timeout' },
    ]);
    const missing = await go(exec({ command: 'nothing', args: [], timeout: 1 }));
    expect(missing.kind === 'failure' && missing.error.reason).toBe('not-installed');
    const found = await value(exec({ command: 'gh', args: ['api', 'user'], timeout: 1 }));
    expect(found).toStrictEqual({ code: 0, stdout: 'ok', stderr: '' });
    const clock = fakeClock({ now: START, sleep: 'virtual' });
    const waiting = exec({ command: 'slow', args: [], timeout: 1 })({}, { clock });
    await clock.advance(3_600_000);
    const slow = await waiting;
    expect(slow.kind === 'failure' && slow.error.reason).toBe('timeout');
    expect(exec.calls.map((call) => call.command)).toStrictEqual(['nothing', 'gh', 'slow']);
  });

  it('[ADFK-14] the cell of testDeps keeps two parallel slot updates', async () => {
    const state = sampleState({
      slots: [sampleSlot(), sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' })],
    });
    const parts = testDeps({ state });
    await Promise.all([
      value(patchSlot(parts.cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 1 }))),
      value(patchSlot(parts.cell, 'mbp-worker-2', (slot) => ({ ...slot, runsDone: 2 }))),
    ]);
    expect(parts.cell.get().slots.map((slot) => slot.runsDone)).toStrictEqual([1, 2]);
    expect(parts.files.written).toHaveLength(2);
    expect(parts.deps.core(['hc'])).toBe(parts.core);
  });

  it('[ADFK-15] two exit keys remove the agent, a failNext code is returned, a taken name fails and a foreign terminal takes no write', async () => {
    const core = fakeCore({ coreId: 'server-9' });
    await value(core.open({ name: 'a', cwd: '/c', shell: 'zsh', where: 'l' }));
    await value(core.send('a', "'grok'"));
    await value(core.keys('a', ['ctrl+c']));
    expect(await value(core.agent('a'))).toBeDefined();
    await value(core.keys('a', ['ctrl+c', 'ctrl+c']));
    expect(await value(core.agent('a'))).toBeUndefined();
    expect(await value(core.foreground('a'))).toStrictEqual(['zsh']);
    expect(await value(core.coreID())).toBe('server-9');
    core.failNext('send', CORE_CODES.notReady);
    expect(await failure(core.send('a', 'x'))).toBe(CORE_CODES.notReady);
    expect(await failure(core.send('b', 'x'))).toBe(CORE_CODES.notFound);
    expect(await failure(core.open({ name: 'a', cwd: '/c', shell: 'zsh', where: 'l' }))).toBe(
      CORE_CODES.nameTaken,
    );
    core.addForeign('t9', 'x9');
    expect(await failure(core.send('t9', 'x'))).toBe(CORE_CODES.notOurs);
    expect(await failure(core.keys('t9', ['esc']))).toBe(CORE_CODES.notOurs);
    expect(await failure(core.label('t9', { a: 'b' }))).toBe(CORE_CODES.notOurs);
    const rows = await value(core.terminals());
    expect(rows.map((row) => [row.name, row.address, row.ours])).toStrictEqual([
      ['a', 't1', true],
      ['t9', 'x9', false],
    ]);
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
    await value(git.markWorktree('/w/a', 'run-1'));
    expect(await value(git.readWorktreeMark('/w/a'))).toBe('run-1');
    await value(git.push('/w/a', 'HEAD:b', { GH_TOKEN: undefined }));
    expect(git.pushes).toStrictEqual([
      { cwd: '/w/a', refspec: 'HEAD:b', env: { GH_TOKEN: undefined } },
    ]);
    expect(await value(git.standOn('origin/main'))).toBe('c'.repeat(40));
    expect(await value(git.revParse('origin/none'))).toBeUndefined();
    git.failNext('fetch', 'cannot lock ref');
    expect((await go(git.fetch())).kind).toBe('failure');
    await value(git.removeWorktree('/w/a', true));
    expect(await value(git.worktrees())).toStrictEqual([]);
  });

  it('[ADFK-17] an unset hook of fakeSteps fails with its name and a set hook is recorded', () => {
    const steps = fakeSteps({ mayLiftHold: () => true });
    expect(steps.mayLiftHold({ hold: null, teamStop: undefined })).toBe(true);
    expect(() => steps.tickJobs({ retiring: [] })).toThrow('fake step tickJobs is not set');
    expect(steps.calls).toStrictEqual(['mayLiftHold', 'tickJobs']);
    expect(Object.keys(steps).filter((key) => key !== 'calls')).toHaveLength(27);
  });

  it('[ADFK-18] the fake log files its lines, and the fake signals count and wake the waiter', async () => {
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
    const arrived = signals.arrival().then(() => signals.counts());
    signals.send('SIGINT');
    expect(await arrived).toStrictEqual({ sigint: 1, sigterm: 0 });
    signals.send('SIGTERM');
    expect(signals.counts()).toStrictEqual({ sigint: 1, sigterm: 1 });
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
});
