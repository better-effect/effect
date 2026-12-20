import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { firstStop, runChecks } from '../agent-director/src/checks.ts';
import type { CheckLine, MachineReport } from '../agent-director/src/checks.ts';
import { decodeConfig } from '../agent-director/src/cli-config.ts';
import { summaryLines } from '../agent-director/src/summary.ts';
import { failuresOf, MAX_REASONS } from '../agent-director/src/telemetry-check.ts';
import { world } from './support/agent-director/check-world.ts';
import type { World, WorldOverrides } from './support/agent-director/check-world.ts';
import { sampleAnswer, sampleConfig, sampleFlags } from './support/agent-director/fixtures.ts';

const GOOD = { stdout: 'OK   Claude Code (env)\nOK   Codex (block)\nSKIP Grok is not installed\n' };
const CODEX_RED = {
  stdout: 'OK   Claude Code (env)\nFAIL Codex (~/.codex/config.toml: our block missing)\n',
  code: 1,
};
const KNOWN: readonly string[] = ['Claude Code', 'Codex', 'Grok', 'OpenCode'];
const CHECK = ['bash', 'telemetry.sh', '--check'];
const SETUP = ['bash', 'telemetry.sh'];

async function value<A, E>(w: World, step: Op<A, E>): Promise<A> {
  const result = await run(step, {}, { clock: w.clock });
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

async function checked(over: WorldOverrides = {}): Promise<{ w: World; report: MachineReport }> {
  const w = world(over);
  return { w, report: await value(w, runChecks(w.input, w.deps)) };
}

function lineOf(report: MachineReport): CheckLine {
  return report.lines.find((line) => line.id === '13') ?? unreachable('no line 13');
}

function commandsOf(w: World): readonly string[] {
  return w.exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

describe('telemetry enable: unit tests generated from this BDD description: Given the check of telemetry and an enable command in the config, When the checks run, Then a configured machine says so and runs nothing else, a red check of the collector or of a harness on the roster runs the enable command and the check again before any session starts, a harness that is not on the roster is no reason to enable, a dry run enables nothing and says what it would enable, a check that stays red stops the run with a fix that names the doc, and the failure filter keeps a name that no list holds and drops a known harness that is off the roster (ADTE-16, ADTE-17)', () => {
  it('[ADTE-01] a configured machine gets OK configured and the enable command never runs (valid)', async () => {
    const { w, report } = await checked({ telemetry: GOOD });
    expect(lineOf(report)).toStrictEqual({
      id: '13',
      name: 'telemetry',
      level: 'OK',
      detail: 'configured',
      fix: undefined,
      stops: false,
    });
    expect(report.telemetry).toBe(true);
    expect(report.telemetryEnabled).toBeUndefined();
    expect(commandsOf(w)).toStrictEqual([CHECK.join(' ')]);
  });

  it('[ADTE-02] a red harness on the roster runs the enable command, then the check again, and says what it enabled (valid)', async () => {
    const { w, report } = await checked({ telemetryRuns: [CODEX_RED, GOOD] });
    const line = lineOf(report);
    expect(line.level).toBe('OK');
    expect(line.detail).toBe('enabled now (Codex (~/.codex/config.toml: our block missing))');
    expect(report.telemetry).toBe(true);
    expect(report.telemetryEnabled).toBe('Codex (~/.codex/config.toml: our block missing)');
    expect(commandsOf(w).filter((command) => command.startsWith('bash'))).toStrictEqual([
      CHECK.join(' '),
      SETUP.join(' '),
      CHECK.join(' '),
    ]);
    expect(firstStop(report)).toBeUndefined();
  });

  it('[ADTE-03] a check that stays red after the enable step is a FAIL that stops the run and names the doc (invalid)', async () => {
    const { w, report } = await checked({ telemetryRuns: [CODEX_RED, CODEX_RED] });
    const line = lineOf(report);
    expect(line.level).toBe('FAIL');
    expect(line.detail).toBe(
      'not configured after the enable step (Codex (~/.codex/config.toml: our block missing))',
    );
    expect(line.fix).toBe('follow process/telemetry.md');
    expect(firstStop(report)).toBe(line);
    expect(report.telemetry).toBe(false);
    expect(report.telemetryEnabled).toBeUndefined();
    expect(commandsOf(w).filter((command) => command === SETUP.join(' '))).toHaveLength(1);
  });

  it('[ADTE-04] a red harness that is not on the roster, and a red T3 Code line, are no reason to enable (valid)', async () => {
    const stdout =
      'OK   Claude Code (env)\nFAIL Grok (~/.grok/config.toml: our otel block is missing)\nFAIL OpenCode (x)\nFAIL T3 Code: missing a\n';
    const { w, report } = await checked({ telemetry: { stdout, code: 1 } });
    expect(lineOf(report).detail).toBe('configured');
    expect(commandsOf(w)).toStrictEqual([CHECK.join(' ')]);
  });

  it('[ADTE-05] a red line of the collector counts for every roster, and a failed exit with no FAIL line counts too (invalid)', async () => {
    const collector = await checked({
      telemetryRuns: [{ stdout: 'FAIL collector service is not running\n', code: 1 }, GOOD],
    });
    expect(lineOf(collector.report).detail).toBe('enabled now (collector service is not running)');
    const silent = await checked({ telemetryRuns: [{ stdout: 'OK   a\n', code: 2 }, GOOD] });
    expect(lineOf(silent.report).detail).toBe('enabled now (the command exited with 2)');
  });

  it('[ADTE-06] an enable command that cannot run leaves the check red: a FAIL that stops (exceptional)', async () => {
    const broken = await checked({
      telemetryRuns: [{ code: 1 }, { code: 1 }],
      telemetrySetup: { error: 'not-installed' },
    });
    expect(lineOf(broken.report).level).toBe('FAIL');
    expect(lineOf(broken.report).detail).toBe(
      'not configured after the enable step (the command exited with 1)',
    );
  });

  it('[ADTE-07] a dry run enables nothing and says what a run would enable, with no stop (valid)', async () => {
    const { w, report } = await checked({ dryRun: true, telemetryRuns: [CODEX_RED, GOOD] });
    const line = lineOf(report);
    expect(line.level).toBe('WARN');
    expect(line.detail).toBe(
      'not configured; a run without --dry-run would enable it (Codex (~/.codex/config.toml: our block missing))',
    );
    expect(firstStop(report)).toBeUndefined();
    expect(report.telemetry).toBe(false);
    expect(commandsOf(w)).toStrictEqual([CHECK.join(' ')]);
    const fine = await checked({ dryRun: true, telemetry: GOOD });
    expect(lineOf(fine.report).detail).toBe('configured');
  });

  it('[ADTE-08] failuresOf reads only FAIL lines, keeps a failure of a rostered harness by its display name and shortens a long list (valid, invalid)', () => {
    const text =
      'FAIL Claude Code (a)\nFAIL Codex (b)\nOK   Grok (c)\nFAILED nothing\nFAIL port 4317: nothing listens\n';
    expect(failuresOf(text, ['Claude Code'], KNOWN)).toStrictEqual([
      'Claude Code (a)',
      'port 4317: nothing listens',
    ]);
    expect(failuresOf(text, [], KNOWN)).toStrictEqual(['port 4317: nothing listens']);
    expect(failuresOf('', ['Codex'], KNOWN)).toStrictEqual([]);
    expect(MAX_REASONS).toBe(3);
  });

  it('[ADTE-09] more than three reasons are shown as three and "and more" (valid)', async () => {
    const lines = ['a', 'b', 'c', 'd'].map((name) => `FAIL collector ${name}`).join('\n');
    const { report } = await checked({ telemetryRuns: [{ stdout: lines, code: 1 }, GOOD] });
    expect(lineOf(report).detail).toBe(
      'enabled now (collector a; collector b; collector c; and more)',
    );
  });

  it('[ADTE-10] the summary names the enable step only when it changed a config (valid, invalid)', async () => {
    const { report } = await checked({ telemetryRuns: [CODEX_RED, GOOD] });
    const base = {
      report,
      answer: sampleAnswer(),
      slots: ['mbp-worker-1'],
      flags: sampleFlags(),
      hold: undefined,
      repository: 'better-effect/effect',
      tested: '0.1.23',
      space: undefined,
      notices: [],
    };
    const lines = summaryLines(base);
    expect(lines).toContain(
      'Telemetry: enabled now (Codex (~/.codex/config.toml: our block missing)). The setup script changed the settings of a harness. The sessions start after it and read the new settings.',
    );
    const plain = await checked({ telemetry: GOOD });
    expect(
      summaryLines({ ...base, report: plain.report }).some((line) => line.startsWith('Telemetry:')),
    ).toBe(false);
  });

  it('[ADTE-11] the config needs telemetrySetup, and the config file of the repository has it (invalid, valid)', () => {
    const { telemetrySetup, ...rest } = sampleConfig();
    expect(telemetrySetup).toStrictEqual(['bash', 'telemetry.sh']);
    const missing = decodeConfig(JSON.stringify(rest));
    expect(missing.kind === 'failure' ? missing.error.message : '').toBe(
      'the config file has no valid telemetrySetup',
    );
    const empty = decodeConfig(JSON.stringify({ ...rest, telemetrySetup: [] }));
    expect(empty.kind).toBe('failure');
    expect(decodeConfig(JSON.stringify(sampleConfig())).kind).toBe('ok');
  });

  it('[ADTE-16] a failure of a harness that is not on the roster is dropped for each known display name, and a failure of a name that no list holds is kept (valid, invalid)', () => {
    const text = 'FAIL OpenCode (x)\nFAIL Grok: no key\nFAIL T3 Code (y)\nFAIL Grokker (z)\n';
    expect(failuresOf(text, ['Grok'], KNOWN)).toStrictEqual(['Grok: no key', 'Grokker (z)']);
    expect(failuresOf(text, KNOWN, KNOWN)).toStrictEqual([
      'OpenCode (x)',
      'Grok: no key',
      'Grokker (z)',
    ]);
  });

  it('[ADTE-17] a failure of a harness that is registered later is kept while its display name is on the roster and dropped when it is known and off the roster (exceptional)', () => {
    const text = 'FAIL Pi (config missing)\nFAIL Codex (b)\n';
    const known = [...KNOWN, 'Pi'];
    expect(failuresOf(text, ['Pi'], known)).toStrictEqual(['Pi (config missing)']);
    expect(failuresOf(text, ['Codex'], known)).toStrictEqual(['Codex (b)']);
    expect(failuresOf(text, [], KNOWN)).toStrictEqual(['Pi (config missing)']);
  });
});
