import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import type { Exec } from '@better-effect/zf-ports';
import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { BASE_REF_FIX, firstStop, isCoreDouble, runChecks, SHELL_FIX } from '../src/checks.ts';
import type { CheckLine, MachineReport } from '../src/checks.ts';
import { CORE_FIELDS, CORE_METHODS, herdrHost } from '@better-effect/zf-session-host-herdr';
import { CHECK_LIMIT_MS } from '@better-effect/zf-model';
import { FULL_SCHEMA, world } from './support/check-world.ts';
import type { World, WorldOverrides } from './support/check-world.ts';

const FLUSHES = 10;
const HOUR = 3_600_000;
const OTHER_SHA = 'c'.repeat(40);

async function value<A, E>(w: World, step: Op<A, E>): Promise<A> {
  const result = await run(step, {}, { clock: w.clock });
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

async function late<A>(w: World, step: Op<A>): Promise<A> {
  const pending = run(step, {}, { clock: w.clock });
  for (let count = 0; count < FLUSHES; count += 1) await w.clock.advance(0);
  await w.clock.advance(CHECK_LIMIT_MS);
  const result = await pending;
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

async function checkedWorld(over: WorldOverrides = {}): Promise<{
  readonly w: World;
  readonly report: MachineReport;
}> {
  const w = world(over);
  return { w, report: await value(w, runChecks(w.input, w.deps)) };
}

function idsOf(report: MachineReport): readonly string[] {
  return report.lines.map((line) => line.id);
}

function lineOf(report: MachineReport, id: string, name?: string): CheckLine {
  const found = report.lines.find(
    (line) => line.id === id && (name === undefined || line.name === name),
  );
  return found ?? unreachable(`no line ${id}`);
}

function slow<A>(answer: A): Op<A> {
  return op('slow')(async (ctx) => {
    await ctx.sleep(HOUR);
    return answer;
  });
}

describe('checks: unit tests generated from this BDD description: Given core, gh, git, the harnesses and the config, When the checks of the machine run, Then each check gives its line in order, a failed check stops the start with its fix, and a check that needs an earlier one is not printed', () => {
  it('[AD-CHK-01] core, gh, a clean clone on origin/main and two harnesses pass every check (valid)', async () => {
    const { report } = await checkedWorld();
    expect(firstStop(report)).toBeUndefined();
    expect(idsOf(report)).toStrictEqual(
      ['1b', '1c', '1', '2', '2b', '3', '4', '4b', '5', '6', '7', '7b', '7c'].concat([
        '8',
        '8',
        '8',
        '8',
        '8b',
        '8b',
        '9',
        '10',
        '10',
        '11',
        '11',
        '13',
      ]),
    );
    expect(
      report.lines.filter((line) => line.level === 'WARN').map((line) => line.name),
    ).toStrictEqual(['opencode installed', 'grok installed']);
    expect(report.login).toBe('octo');
    expect(report.coreVersion).toBe('0.0.0-fake');
    expect(report.telemetry).toBe(true);
    expect(report.usable.map((item) => item.harness.id)).toStrictEqual(['claude', 'codex']);
    expect(report.usable[1]?.offer.kept).toStrictEqual([
      { model: 'gpt-6-luna', vendor: 'OpenAI' },
      { model: 'gpt-6-sol', vendor: 'OpenAI' },
    ]);
    expect(report.policy?.reviewModel).toBe('gpt-6-luna');
  });

  it('[AD-CHK-02] herdr-core is missing: one FAIL line with the install fix, no line for 2 and 2b, and no write on any port (invalid)', async () => {
    const w = world();
    w.core.failNext('version', 'not-installed');
    const report = await value(w, runChecks(w.input, w.deps));
    expect(lineOf(report, '1')).toStrictEqual({
      id: '1',
      name: 'herdr-core installed',
      level: 'FAIL',
      detail: 'hc is not installed',
      fix: herdrHost.texts.installFix,
      stops: true,
    });
    expect(idsOf(report)).not.toContain('2');
    expect(idsOf(report)).not.toContain('2b');
    expect(firstStop(report)?.id).toBe('1');
    expect(w.core.calls.map((call) => call.method)).toStrictEqual(['version']);
    expect(w.tracker.calls.map((call) => call.method)).toStrictEqual(['login', 'canWrite']);
    expect(w.git.calls.map((call) => call.method)).not.toContain('standOn');
  });

  it('[AD-CHK-03] the head is behind origin/main and the clone is clean: the check passes and the clone does not move before go (valid)', async () => {
    const { w, report } = await checkedWorld({ head: OTHER_SHA });
    expect(lineOf(report, '7').detail).toBe(`will move to ${'a'.repeat(12)} after go`);
    expect(lineOf(report, '7').level).toBe('OK');
    expect(w.git.calls.map((call) => call.method)).not.toContain('standOn');
  });

  it('[AD-CHK-24] a dry run says that it would move and never moves the clone (valid)', async () => {
    const { w, report } = await checkedWorld({ head: OTHER_SHA, dryRun: true });
    expect(lineOf(report, '7').detail).toBe(`would move to ${'a'.repeat(12)}`);
    expect(lineOf(report, '7').level).toBe('OK');
    expect(w.git.calls.map((call) => call.method)).not.toContain('standOn');
  });

  it('[AD-CHK-25] the double is the stub by its version only: a command that was given with a real version is no double (invalid)', async () => {
    const harnesses = { claude: { verified: false }, codex: { verified: false } };
    const real = await checkedWorld({ harnesses, coreDouble: true, coreVersion: '1.4.0' });
    expect(real.report.usable).toStrictEqual([]);
    expect(lineOf(real.report, '8b', 'claude reports its status to herdr-core').level).toBe('WARN');
    const stub = await checkedWorld({ harnesses, coreDouble: true });
    expect(stub.report.usable.map((item) => item.harness.id)).toStrictEqual(['claude', 'codex']);
    const unasked = await checkedWorld({ harnesses, coreVersion: '0.0.0-stub' });
    expect(unasked.report.usable).toStrictEqual([]);
    expect(isCoreDouble('0.0.0-stub')).toBe(true);
    expect(isCoreDouble('1.4.0')).toBe(false);
    expect(isCoreDouble('0.0.0-stubborn')).toBe(false);
    expect(isCoreDouble(undefined)).toBe(false);
  });

  it('[AD-CHK-26] the fix for a base ref with no file names no branch of an epic (invalid)', () => {
    expect(BASE_REF_FIX).not.toContain('issue-3562');
    expect(BASE_REF_FIX).toContain('--base-ref');
  });

  it('[AD-CHK-04] the clone has a changed file: FAIL names the file and standOn never runs (invalid)', async () => {
    const { w, report } = await checkedWorld({ head: OTHER_SHA, status: ['M src/a.ts'] });
    expect(lineOf(report, '6').detail).toBe('M src/a.ts');
    expect(lineOf(report, '6').level).toBe('FAIL');
    expect(lineOf(report, '7').detail).toBe('head is not on origin/main and the clone is dirty');
    expect(w.git.calls.map((call) => call.method)).not.toContain('standOn');
    const many = await checkedWorld({
      status: Array.from({ length: 12 }, (_unused, at) => `M f${String(at)}`),
    });
    expect(lineOf(many.report, '6').detail.endsWith('M f9 and 2 more')).toBe(true);
    expect(lineOf(many.report, '7').level).toBe('OK');
  });

  it('[AD-CHK-05] no harness is installed: four WARN lines with the four docs links and one FAIL (invalid)', async () => {
    const { report } = await checkedWorld({
      harnesses: {
        claude: { version: null },
        codex: { version: null },
        opencode: { version: null },
        grok: { version: null },
      },
    });
    const warns = report.lines.filter((line) => line.id === '8' && line.level === 'WARN');
    expect(warns).toHaveLength(4);
    expect(warns.map((line) => line.detail.split('Docs: ')[1])).toStrictEqual(
      world().harnesses.map((harness) => harness.install.docs),
    );
    expect(report.lines.filter((line) => line.level === 'FAIL')).toStrictEqual([
      {
        id: '8',
        name: 'harnesses',
        level: 'FAIL',
        detail: 'no harness is installed',
        fix: undefined,
        stops: true,
      },
    ]);
    expect(report.usable).toStrictEqual([]);
  });

  it('[AD-CHK-06] ANTHROPIC_API_KEY is set: FAIL names the variable and never its value (invalid)', async () => {
    const { report } = await checkedWorld({ env: { ANTHROPIC_API_KEY: 'sk-secret-value' } });
    const line = lineOf(report, '9');
    expect(line.level).toBe('FAIL');
    expect(line.detail).toBe('ANTHROPIC_API_KEY (claude)');
    expect(line.fix).toBe('unset ANTHROPIC_API_KEY');
    expect(JSON.stringify(report.lines)).not.toContain('sk-secret-value');
  });

  it('[AD-CHK-07] claude reports api-key: claude is left out; with no other harness, FAIL (invalid)', async () => {
    const left = await checkedWorld({ harnesses: { claude: { login: 'api-key' } } });
    expect(lineOf(left.report, '10', 'claude login').detail).toBe(
      'claude login is api-key; left out',
    );
    expect(lineOf(left.report, '10', 'claude login').fix).toBe('claude auth login');
    expect(left.report.usable.map((item) => item.harness.id)).toStrictEqual(['codex']);
    expect(firstStop(left.report)).toBeUndefined();
    const none = await checkedWorld({
      harnesses: { claude: { login: 'api-key' }, codex: { version: null } },
    });
    expect(lineOf(none.report, '10', 'harnesses').detail).toBe(
      'no harness has a subscription login',
    );
    expect(firstStop(none.report)?.id).toBe('10');
  });

  it('[AD-CHK-08] a harness that does not report its status to herdr-core is left out; with the double it is offered (invalid)', async () => {
    const harnesses = { claude: { verified: false }, codex: { verified: false } };
    const left = await checkedWorld({ harnesses });
    expect(lineOf(left.report, '8b', 'claude reports its status to herdr-core').level).toBe('WARN');
    expect(lineOf(left.report, '8b', 'harnesses').detail).toBe(
      'no harness reports its status to herdr-core',
    );
    expect(left.report.usable).toStrictEqual([]);
    const double = await checkedWorld({ harnesses, coreDouble: true });
    expect(double.report.usable.map((item) => item.harness.id)).toStrictEqual(['claude', 'codex']);
    expect(firstStop(double.report)).toBeUndefined();
  });

  it('[AD-CHK-09] the contract of herdr-core lacks terminal.run and the field labels: FAIL names both (invalid)', async () => {
    const { report } = await checkedWorld({
      contract: {
        methods: CORE_METHODS.filter((name) => name !== 'terminal.run'),
        generation: 1,
        doc: { methods: CORE_METHODS.filter((name) => name !== 'terminal.run') },
      },
    });
    const line = lineOf(report, '2b');
    expect(line.level).toBe('FAIL');
    expect(line.detail.startsWith('missing methods: terminal.run; missing fields: ')).toBe(true);
    expect(line.detail).toContain('labels');
    expect(line.fix).toBe('correct core-decode.ts for this version of herdr-core');
  });

  it('[AD-CHK-10] the base ref holds no work order task: FAIL with the fix --base-ref (invalid)', async () => {
    const { report } = await checkedWorld({
      files: { 'origin/main:process/models.md': 'x' },
    });
    expect(lineOf(report, '7b').detail).toBe('origin/main holds no work order task');
    expect(lineOf(report, '7b').fix).toBe(BASE_REF_FIX);
    expect(lineOf(report, '7c').level).toBe('FAIL');
    expect(report.policy).toBeUndefined();
    const missing = await checkedWorld({ baseSha: null });
    expect(lineOf(missing.report, '7').detail).toBe('origin/main does not exist');
    expect(lineOf(missing.report, '7').fix).toBe('git fetch origin');
    expect(idsOf(missing.report)).not.toContain('7b');
  });

  it('[AD-CHK-11] $SHELL that is neither posix nor fish: FAIL 1c with the shell fix; a missing $SHELL falls back to /bin/sh and passes (invalid, valid)', async () => {
    const bad = await checkedWorld({ env: { SHELL: '/usr/bin/nu' } });
    expect(lineOf(bad.report, '1c')).toStrictEqual({
      id: '1c',
      name: 'shell',
      level: 'FAIL',
      detail: '$SHELL is /usr/bin/nu; the runner types posix or fish lines',
      fix: SHELL_FIX,
      stops: true,
    });
    const fish = await checkedWorld({ env: { SHELL: '/usr/bin/fish' } });
    expect(lineOf(fish.report, '1c').detail).toBe('fish (fish)');
    const none = await checkedWorld({ env: {} });
    expect(lineOf(none.report, '1c').detail).toBe('sh (posix)');
    expect(lineOf(none.report, '1c').level).toBe('OK');
  });

  it('[AD-CHK-11B] isCoreDouble holds only for the stub version of the double (valid, invalid)', () => {
    expect(isCoreDouble('0.0.0-stub')).toBe(true);
    expect(isCoreDouble('0.1.23')).toBe(false);
    expect(isCoreDouble(undefined)).toBe(false);
  });

  it('[AD-CHK-12] a FAIL line of a harness on the roster is enabled and checked again, and a check that stays red stops the run with the fix that names the doc (valid)', async () => {
    const { report } = await checkedWorld({
      telemetryRuns: [
        { stdout: 'OK   a\nFAIL Codex (x)\n' },
        { stdout: 'OK   a\nFAIL Codex (x)\n' },
      ],
    });
    expect(lineOf(report, '13').level).toBe('FAIL');
    expect(lineOf(report, '13').detail).toBe('not configured after the enable step (Codex (x))');
    expect(lineOf(report, '13').fix).toBe('follow process/telemetry.md');
    expect(report.telemetry).toBe(false);
    expect(firstStop(report)?.id).toBe('13');
    const failed = await checkedWorld({ telemetry: { code: 1 } });
    expect(failed.report.telemetry).toBe(false);
  });

  it('[AD-CHK-13] --dry-run skips 1, 1c, 2, 2b and 8b (valid)', async () => {
    const { w, report } = await checkedWorld({
      dryRun: true,
      harnesses: { claude: { verified: false } },
    });
    for (const id of ['1', '1c', '2', '2b', '8b']) expect(idsOf(report)).not.toContain(id);
    expect(report.coreVersion).toBeUndefined();
    expect(report.usable.map((item) => item.harness.id)).toStrictEqual(['claude', 'codex']);
    expect(w.core.calls).toStrictEqual([]);
    expect(firstStop(report)).toBeUndefined();
  });

  it('[AD-CHK-14] herdr-core does not answer in 20 s: FAIL "herdr-core answers did not answer in 20 s" (exceptional)', async () => {
    const w = world();
    const core = { ...w.core, answers: () => slow(true) };
    const report = await late(w, runChecks(w.input, { ...w.deps, core }));
    expect(lineOf(report, '2')).toStrictEqual({
      id: '2',
      name: 'herdr-core answers',
      level: 'FAIL',
      detail: 'herdr-core answers did not answer in 20 s',
      fix: undefined,
      stops: true,
    });
  });

  it('[AD-CHK-15] gh does not answer in 20 s: the same for "gh login" (exceptional)', async () => {
    const w = world();
    const tracker = { login: () => slow('octo'), canWrite: w.tracker.canWrite };
    const report = await late(w, runChecks(w.input, { ...w.deps, tracker }));
    expect(lineOf(report, '3').detail).toBe('gh login did not answer in 20 s');
    expect(lineOf(report, '3').level).toBe('FAIL');
    expect(idsOf(report)).not.toContain('4');
  });

  it('[AD-CHK-16] every check runs, and firstStop gives the first FAIL in order (exceptional)', async () => {
    const w = world({
      canWrite: false,
      status: ['M a'],
      head: OTHER_SHA,
      env: { OPENAI_API_KEY: 'x' },
    });
    w.core.failNext('version', 'failed');
    const report = await value(w, runChecks(w.input, w.deps));
    const failing = report.lines.filter((line) => line.stops).map((line) => line.id);
    expect(failing).toStrictEqual(['1', '4', '6', '7', '9']);
    expect(firstStop(report)?.id).toBe('1');
    expect(idsOf(report)).toContain('13');
    expect(lineOf(report, '4').detail).toBe('octo may not push to better-effect/effect');
  });

  it('[AD-CHK-17] the gaps of the host report no gap for the full contract, and every method and field for an empty one (valid, invalid)', async () => {
    const w = world();
    expect(await value(w, w.core.gaps())).toStrictEqual([]);
    const bare = world({ contract: { methods: [], generation: 1, doc: {} } });
    const gaps = await value(bare, bare.core.gaps());
    expect(gaps.map((gap) => gap.summary)).toStrictEqual([
      `missing methods: ${CORE_METHODS.join(', ')}`,
      `missing fields: ${CORE_FIELDS.join(', ')}`,
    ]);
  });

  it('[AD-HRC-70] a herdr-core that is installed but does not answer gives FAIL 2 with the start fix and stops (invalid)', async () => {
    const w = world();
    const core = { ...w.core, answers: () => async () => Promise.resolve(ok(false)) };
    const report = await value(w, runChecks(w.input, { ...w.deps, core }));
    expect(lineOf(report, '2')).toStrictEqual({
      id: '2',
      name: 'herdr-core answers',
      level: 'FAIL',
      detail: 'herdr-core does not answer',
      fix: herdrHost.texts.startFix,
      stops: true,
    });
    expect(firstStop(report)?.id).toBe('2');
  });

  it('[AD-HRC-71] a generation of herdr-core that is not generation 1 gives FAIL 2b that names the generation and the decode fix (invalid)', async () => {
    const { report } = await checkedWorld({
      contract: { methods: CORE_METHODS, generation: 2, doc: FULL_SCHEMA },
    });
    expect(lineOf(report, '2b')).toStrictEqual({
      id: '2b',
      name: 'herdr-core contract',
      level: 'FAIL',
      detail: 'generation 2',
      fix: herdrHost.texts.decodeFix,
      stops: true,
    });
    const none = await checkedWorld({
      contract: { methods: CORE_METHODS, generation: undefined, doc: FULL_SCHEMA },
    });
    expect(lineOf(none.report, '2b').detail).toBe('generation 0');
  });

  it('[AD-HRC-72] any other failure of the version call gives FAIL 1 with its first line and no fix (exceptional)', async () => {
    const w = world();
    w.core.failNext('version', 'failed');
    const report = await value(w, runChecks(w.input, w.deps));
    expect(lineOf(report, '1')).toStrictEqual({
      id: '1',
      name: 'herdr-core installed',
      level: 'FAIL',
      detail: 'fake version failed: failed',
      fix: undefined,
      stops: true,
    });
    expect(idsOf(report)).not.toContain('2');
  });
  it('[AD-CHK-42] a harness that does not answer in 20 s is left out with a WARN line and the other harness stays (exceptional)', async () => {
    const w = world();
    const harnesses = w.harnesses.map((harness) =>
      harness.id === 'claude'
        ? { ...harness, install: { ...harness.install, installed: () => slow(undefined) } }
        : harness,
    );
    const report = await late(w, runChecks(w.input, { ...w.deps, harnesses: () => harnesses }));
    const warn = report.lines.find((line) => line.detail.includes('did not answer'));
    expect(warn?.level).toBe('WARN');
    expect(warn?.detail).toBe('claude did not answer in 20 s; left out');
    expect(report.usable.map((entry) => entry.harness.id)).not.toContain('claude');
    expect(report.usable.map((entry) => entry.harness.id)).toContain('codex');
  });

  it('[AD-CHK-43] a telemetry check that never ends is cut after 20 s: a dry run warns with the reason and a real run stops with the same reason (exceptional)', async () => {
    const hang = (w: World): Exec => {
      return (input) =>
        input.command === 'bash'
          ? op('hang')(async (ctx) => {
              await ctx.sleep(HOUR);
              return { code: 0, stdout: '', stderr: '' };
            })
          : w.exec(input);
    };
    const dry = world({ dryRun: true });
    const dryReport = await late(dry, runChecks(dry.input, { ...dry.deps, exec: hang(dry) }));
    const dryLine = lineOf(dryReport, '13');
    expect(dryLine.level).toBe('WARN');
    expect(dryLine.detail).toContain('the command did not answer in time');
    const real = world();
    const pending = run(
      runChecks(real.input, { ...real.deps, exec: hang(real) }),
      {},
      { clock: real.clock },
    );
    for (let count = 0; count < FLUSHES; count += 1) await real.clock.advance(0);
    await real.clock.advance(CHECK_LIMIT_MS);
    for (let count = 0; count < FLUSHES; count += 1) await real.clock.advance(0);
    await real.clock.advance(300_000);
    for (let count = 0; count < FLUSHES; count += 1) await real.clock.advance(0);
    await real.clock.advance(CHECK_LIMIT_MS);
    const done = await pending;
    const report = done.kind === 'ok' ? done.value : unreachable(`expected ok, got ${done.kind}`);
    const line = lineOf(report, '13');
    expect(line.level).toBe('FAIL');
    expect(line.detail).toContain('the command did not answer in time');
    expect(firstStop(report)?.id).toBe('13');
  });

  it('[AD-CHK-44] a key that can run code in the main clone config: FAIL names each key and the fix of each, stops the start (invalid)', async () => {
    const { w, report } = await checkedWorld({
      mainConfig: [
        { scope: 'local', key: 'filter.x.clean' },
        { scope: 'worktree', key: 'core.fsmonitor' },
      ],
    });
    const line = lineOf(report, '4b');
    expect(line.level).toBe('FAIL');
    expect(line.stops).toBe(true);
    expect(line.detail).toBe('local filter.x.clean; worktree core.fsmonitor');
    expect(line.fix).toBe(
      "git -C <main clone> config --unset-all 'filter.x.clean'; git -C <main clone> config --worktree --unset-all 'core.fsmonitor'",
    );
    expect(firstStop(report)?.id).toBe('4b');
    expect(w.git.calls.map((call) => call.method)).toContain('configFindings');
  });

  it('[AD-CHK-45] a main clone config with no such key passes and names no key (valid)', async () => {
    const { report } = await checkedWorld({ mainConfig: [] });
    expect(lineOf(report, '4b')).toStrictEqual({
      id: '4b',
      name: 'main clone config',
      level: 'OK',
      detail: 'no key that can run code',
      fix: undefined,
      stops: false,
    });
  });
});
