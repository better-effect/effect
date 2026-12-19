import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  BASE_REF_FIX,
  contractGaps,
  firstStop,
  HERDR_FIX,
  isHerdrDouble,
  runChecks,
  checkHerdr,
} from '../agent-director/src/checks.ts';
import type { CheckLine, MachineReport } from '../agent-director/src/checks.ts';
import { HERDR_FIELD_NAMES, HERDR_METHODS } from '../agent-director/src/herdr-decode.ts';
import { CHECK_LIMIT_MS } from '../agent-director/src/model.ts';
import { world } from './support/agent-director/check-world.ts';
import type { World, WorldOverrides } from './support/agent-director/check-world.ts';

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

describe('checks: unit tests generated from this BDD description: Given herdr, gh, git, the harnesses and the config, When the checks of the machine run, Then each check gives its line in order, a failed check stops the start with its fix, and a check that needs an earlier one is not printed', () => {
  it('[AD-CHK-01] herdr, gh, a clean clone on origin/main and two harnesses pass every check (valid)', async () => {
    const { report } = await checkedWorld();
    expect(firstStop(report)).toBeUndefined();
    expect(idsOf(report)).toStrictEqual(
      ['1b', '1', '2', '2b', '3', '4', '5', '6', '7', '7b', '7c'].concat([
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
        '12',
        '12',
        '13',
      ]),
    );
    expect(
      report.lines.filter((line) => line.level === 'WARN').map((line) => line.name),
    ).toStrictEqual(['opencode installed', 'grok installed']);
    expect(report.login).toBe('octo');
    expect(report.herdrVersion).toBe('0.0.0-fake');
    expect(report.telemetry).toBe(true);
    expect(report.usable.map((item) => item.harness.kind)).toStrictEqual(['claude', 'codex']);
    expect(report.usable[1]?.offer.kept).toStrictEqual([{ model: 'gpt-6-luna', vendor: 'OpenAI' }]);
    expect(report.integrationsToInstall).toStrictEqual([]);
    expect(report.policy?.reviewModel).toBe('gpt-6-luna');
  });

  it('[AD-CHK-02] herdr is missing: one FAIL line with "brew install herdr", no line for 2, 2b and 12, and no write on any port (invalid)', async () => {
    const w = world();
    w.herdr.failNext('version', 'not-installed');
    const report = await value(w, runChecks(w.input, w.deps));
    expect(lineOf(report, '1')).toStrictEqual({
      id: '1',
      name: 'herdr installed',
      level: 'FAIL',
      detail: 'herdr is not installed',
      fix: HERDR_FIX,
      stops: true,
    });
    expect(idsOf(report)).not.toContain('2');
    expect(idsOf(report)).not.toContain('2b');
    expect(idsOf(report)).not.toContain('12');
    expect(firstStop(report)?.id).toBe('1');
    expect(w.herdr.calls.map((call) => call.method)).toStrictEqual(['version']);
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
    const real = await checkedWorld({ harnesses, herdrDouble: true, herdrVersion: '1.4.0' });
    expect(real.report.usable).toStrictEqual([]);
    expect(lineOf(real.report, '8b', 'claude verified with Herdr').level).toBe('WARN');
    const stub = await checkedWorld({ harnesses, herdrDouble: true });
    expect(stub.report.usable.map((item) => item.harness.kind)).toStrictEqual(['claude', 'codex']);
    const unasked = await checkedWorld({ harnesses, herdrVersion: '0.0.0-stub' });
    expect(unasked.report.usable).toStrictEqual([]);
    expect(isHerdrDouble('0.0.0-stub')).toBe(true);
    expect(isHerdrDouble('1.4.0')).toBe(false);
    expect(isHerdrDouble('0.0.0-stubborn')).toBe(false);
    expect(isHerdrDouble(undefined)).toBe(false);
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
      world().harnesses.map((harness) => harness.docs),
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
    expect(left.report.usable.map((item) => item.harness.kind)).toStrictEqual(['codex']);
    expect(firstStop(left.report)).toBeUndefined();
    const none = await checkedWorld({
      harnesses: { claude: { login: 'api-key' }, codex: { version: null } },
    });
    expect(lineOf(none.report, '10', 'harnesses').detail).toBe(
      'no harness has a subscription login',
    );
    expect(firstStop(none.report)?.id).toBe('10');
  });

  it('[AD-CHK-08] a harness with verifiedWithHerdr false is left out; with the double it is offered (invalid)', async () => {
    const harnesses = { claude: { verified: false }, codex: { verified: false } };
    const left = await checkedWorld({ harnesses });
    expect(lineOf(left.report, '8b', 'claude verified with Herdr').level).toBe('WARN');
    expect(lineOf(left.report, '8b', 'harnesses').detail).toBe('no harness is verified with Herdr');
    expect(left.report.usable).toStrictEqual([]);
    const double = await checkedWorld({ harnesses, herdrDouble: true });
    expect(double.report.usable.map((item) => item.harness.kind)).toStrictEqual([
      'claude',
      'codex',
    ]);
    expect(firstStop(double.report)).toBeUndefined();
  });

  it('[AD-CHK-09] the herdr schema lacks agent.start: FAIL names the method (invalid)', async () => {
    const { report } = await checkedWorld({
      schema: { methods: HERDR_METHODS.filter((name) => name !== 'agent.start') },
    });
    const line = lineOf(report, '2b');
    expect(line.level).toBe('FAIL');
    expect(
      line.detail.startsWith('missing methods: agent.start; missing fields: result, error'),
    ).toBe(true);
    expect(line.fix).toBe('correct herdr-decode.ts for this version of herdr');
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

  it('[AD-CHK-11] the missing integration is WARN "will install" and does not stop (valid)', async () => {
    const { report } = await checkedWorld({ installed: false });
    expect(lineOf(report, '12', 'claude integration')).toStrictEqual({
      id: '12',
      name: 'claude integration',
      level: 'WARN',
      detail: 'will install',
      fix: undefined,
      stops: false,
    });
    expect(report.integrationsToInstall).toStrictEqual(['claude', 'codex']);
    expect(firstStop(report)).toBeUndefined();
  });

  it('[AD-CHK-11B] a harness that needs no Herdr integration is not listed and not installed (valid)', async () => {
    const { report } = await checkedWorld({
      installed: false,
      harnesses: { codex: { integration: false } },
    });
    expect(report.integrationsToInstall).toStrictEqual(['claude']);
    expect(report.lines.map((line) => line.name)).not.toContain('codex integration');
  });

  it('[AD-CHK-12] a FAIL line of setup-otel is WARN "no usage numbers" and does not stop (valid)', async () => {
    const { report } = await checkedWorld({ telemetry: { stdout: 'OK   a\nFAIL logs\n' } });
    expect(lineOf(report, '13').level).toBe('WARN');
    expect(lineOf(report, '13').detail).toBe('no usage numbers; see process/telemetry.md');
    expect(report.telemetry).toBe(false);
    expect(firstStop(report)).toBeUndefined();
    const failed = await checkedWorld({ telemetry: { code: 1 } });
    expect(failed.report.telemetry).toBe(false);
  });

  it('[AD-CHK-13] --dry-run skips 1, 2, 2b, 8b and 12 (valid)', async () => {
    const { w, report } = await checkedWorld({
      dryRun: true,
      harnesses: { claude: { verified: false } },
    });
    for (const id of ['1', '2', '2b', '8b', '12']) expect(idsOf(report)).not.toContain(id);
    expect(report.herdrVersion).toBeUndefined();
    expect(report.usable.map((item) => item.harness.kind)).toStrictEqual(['claude', 'codex']);
    expect(w.herdr.calls).toStrictEqual([]);
    expect(firstStop(report)).toBeUndefined();
  });

  it('[AD-CHK-14] herdr status server does not answer in 20 s: FAIL "herdr server did not answer in 20 s" (exceptional)', async () => {
    const w = world();
    const herdr = { ...w.herdr, serverRuns: () => slow(true) };
    const report = await late(w, runChecks(w.input, { ...w.deps, herdr }));
    expect(lineOf(report, '2')).toStrictEqual({
      id: '2',
      name: 'herdr server',
      level: 'FAIL',
      detail: 'herdr server did not answer in 20 s',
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
    w.herdr.failNext('version', 'failed');
    const report = await value(w, runChecks(w.input, w.deps));
    const failing = report.lines.filter((line) => line.stops).map((line) => line.id);
    expect(failing).toStrictEqual(['1', '4', '6', '7', '9']);
    expect(firstStop(report)?.id).toBe('1');
    expect(idsOf(report)).toContain('13');
    expect(lineOf(report, '4').detail).toBe('octo may not push to better-effect/effect');
  });

  it('[AD-CHK-17] contractGaps finds methods in values and keys, fields in keys only, and stops at 100 000 nodes (valid, exceptional)', async () => {
    expect(
      contractGaps(
        { list: ['a.run'], 'b.run': {}, nested: { field: 1 } },
        ['a.run', 'b.run', 'c.run'],
        ['field', 'a.run', 'other'],
      ),
    ).toStrictEqual({ methods: ['c.run'], fields: ['a.run', 'other'] });
    const deep = { last: { 'late.run': true }, items: Array.from({ length: 100_001 }, () => ({})) };
    expect(contractGaps(deep, ['late.run'], []).methods).toStrictEqual(['late.run']);
    expect(contractGaps(undefined, ['x'], ['y'])).toStrictEqual({ methods: ['x'], fields: ['y'] });
    const w = world();
    expect(await value(w, checkHerdr(w.herdr))).toStrictEqual({ methods: [], fields: [] });
    const bare = world({ schema: {} });
    expect((await value(bare, checkHerdr(bare.herdr))).methods).toStrictEqual([...HERDR_METHODS]);
    expect((await value(bare, checkHerdr(bare.herdr))).fields).toStrictEqual([
      ...HERDR_FIELD_NAMES,
    ]);
  });
});
