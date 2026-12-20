import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { claudeTarget } from '../../../ze-factory/harnesses/claude/src/otel/index.ts';
import { codexTarget } from '../../../ze-factory/harnesses/codex/src/otel/index.ts';
import { grokTarget } from '../../../ze-factory/harnesses/grok/src/otel/index.ts';
import { opencodeTarget } from '../../../ze-factory/harnesses/opencode/src/otel/index.ts';
import {
  OTEL_ENTRIES,
  OTEL_TARGETS,
  orderedTargets,
  SETUP_CHECK_ORDER,
  SETUP_INSTALL_ORDER,
} from '../../../ze-factory/apps/registry/src/index.ts';
import { SETUP_SYSTEM, t3TargetFor } from '../../../ze-factory/adapters/telemetry/src/index.ts';
import { pathsOf, Report } from '../../../ze-factory/adapters/telemetry/src/setup-context.ts';
import type { Setup } from '../../../ze-factory/adapters/telemetry/src/setup-context.ts';

const t3Target = t3TargetFor(OTEL_ENTRIES);
const TARGETS: readonly OtelTarget[] = orderedTargets(SETUP_CHECK_ORDER, [
  ...OTEL_TARGETS,
  t3Target,
]);
const INSTALL_TARGETS: readonly OtelTarget[] = orderedTargets(SETUP_INSTALL_ORDER, [
  ...OTEL_TARGETS,
  t3Target,
]);

type OtelTarget = typeof claudeTarget;

function writeFile(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const NOW = Date.parse('2026-12-20T10:00:00Z');
const CLAUDE_FILE = '{\n  "theme": "dark"\n}\n';
const CODEX_FILE = 'model = "gpt-x"\n';
const GROK_FILE = 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n';
const OPENCODE_FILE = '{\n  "theme": "dark"\n}\n';
const T3_FILE = '{\n  "theme": "dark"\n}\n';
const GROK_OWN = '[telemetry]\ntrace_upload = false\n';
const GROK_OWN_OTEL = [
  '[telemetry]',
  'otel_enabled = true',
  'otel_metrics_exporter = "otlp"',
  'otel_logs_exporter = "otlp"',
  'otel_endpoint = "http://127.0.0.1:4318"',
  'otel_protocol = "http/protobuf"',
  '',
].join('\n');

interface Bed {
  readonly root: string;
  readonly home: string;
  readonly setup: Setup;
  readonly lines: string[];
}

function bedAt(root: string): Bed {
  const home = path.join(root, 'home');
  const lines: string[] = [];
  const env = {
    HOME: home,
    BE_OTEL_HOME: path.join(root, 'otel'),
    T3_SETTINGS: path.join(root, 't3', 'settings.json'),
    PATH: '',
  };
  const setup: Setup = {
    paths: pathsOf(env),
    env,
    platform: { os: 'linux', cpu: 'amd64', uid: 1000 },
    report: new Report((line) => {
      lines.push(line);
    }),
    now: NOW,
    system: SETUP_SYSTEM,
  };
  return { root, home, setup, lines };
}

interface Files {
  readonly claude: string;
  readonly codex: string;
  readonly grok: string;
  readonly opencodeDir: string;
  readonly t3: string;
}

function filesOfBed(bed: Bed): Files {
  return {
    claude: path.join(bed.home, '.claude', 'settings.json'),
    codex: path.join(bed.home, '.codex', 'config.toml'),
    grok: path.join(bed.home, '.grok', 'config.toml'),
    opencodeDir: path.join(bed.home, '.config', 'opencode'),
    t3: path.join(bed.root, 't3', 'settings.json'),
  };
}

function seedAll(bed: Bed): void {
  const paths = filesOfBed(bed);
  writeFile(paths.claude, CLAUDE_FILE);
  writeFile(paths.codex, CODEX_FILE);
  writeFile(paths.grok, GROK_FILE);
  writeFile(path.join(paths.opencodeDir, 'opencode.json'), OPENCODE_FILE);
  writeFile(paths.t3, T3_FILE);
}

function filesOf(folder: string): Readonly<Record<string, string>> {
  const found: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const name of readdirSync(current)) {
      const entry = path.join(current, name);
      if (statSync(entry).isDirectory()) walk(entry);
      else found[path.relative(folder, entry)] = readFileSync(entry, 'utf8');
    }
  };
  walk(folder);
  return found;
}

async function ran(target: OtelTarget, phase: 'check' | 'enable' | 'disable', bed: Bed) {
  return run(target[phase](bed.setup));
}

async function ranAll(
  targets: readonly OtelTarget[],
  phase: 'check' | 'enable' | 'disable',
  bed: Bed,
): Promise<void> {
  for (const target of targets) {
    const result = await ran(target, phase, bed);
    expect(result.kind).toBe('ok');
  }
}

describe('otel targets: unit tests generated from this BDD description: Given a temp home with each harness folder, When each target checks, enables and disables, Then the printed lines and the files match the old setup-otel (OTT-01, OTT-02, OTT-03, OTT-04, OTT-05, OTT-06, OTT-07)', () => {
  let root = '';
  let bed: Bed = bedAt('/nonexistent');

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'otel-targets-'));
    bed = bedAt(root);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[OTT-01] each target keeps the display name that setup-otel --check printed before the split, the ids are unique, and the lists keep the old orders (valid)', () => {
    expect(TARGETS.map((target) => target.displayName)).toStrictEqual([
      'Claude Code',
      'Codex',
      'Grok',
      'OpenCode',
      'T3 Code',
    ]);
    expect(TARGETS.map((target) => target.id)).toStrictEqual([
      'claude',
      'codex',
      'grok',
      'opencode',
      't3',
    ]);
    expect(INSTALL_TARGETS.map((target) => target.id)).toStrictEqual([
      'claude',
      'codex',
      'opencode',
      't3',
      'grok',
    ]);
    expect(
      [claudeTarget, codexTarget, grokTarget, opencodeTarget].map((target) => target.displayName),
    ).toStrictEqual(['Claude Code', 'Codex', 'Grok', 'OpenCode']);
    expect(new Set(TARGETS.map((target) => target.id)).size).toBe(TARGETS.length);
    expect(Object.isFrozen(t3Target)).toBe(true);
  });

  it('[OTT-02] enable then check passes for each target, and a second enable changes no file and prints no change (valid)', async () => {
    seedAll(bed);
    await ranAll(INSTALL_TARGETS, 'enable', bed);
    const after = filesOf(root);
    bed.lines.length = 0;
    await ranAll(TARGETS, 'check', bed);
    const paths = filesOfBed(bed);
    expect(bed.lines).toStrictEqual([
      `OK   Claude Code (${paths.claude} env)`,
      `OK   Codex (${paths.codex}, one [otel] table)`,
      `OK   Grok (${paths.grok}, otel block in the config)`,
      `OK   OpenCode (${path.join(paths.opencodeDir, 'opencode.json')})`,
      'OK   T3 Code (observability, grok and opencode environments)',
    ]);
    expect(bed.setup.report.failed).toBe(false);
    bed.lines.length = 0;
    await ranAll(INSTALL_TARGETS, 'enable', bed);
    expect(bed.lines).toStrictEqual([]);
    expect(filesOf(root)).toStrictEqual(after);
  });

  it('[OTT-03] disable after enable gives back each file byte for byte (valid)', async () => {
    seedAll(bed);
    const before = filesOf(root);
    await ranAll(INSTALL_TARGETS, 'enable', bed);
    expect(filesOf(root)).not.toStrictEqual(before);
    await ranAll(TARGETS, 'disable', bed);
    const paths = filesOfBed(bed);
    const restored = filesOf(root);
    for (const file of [
      paths.claude,
      paths.codex,
      paths.grok,
      path.join(paths.opencodeDir, 'opencode.json'),
      paths.t3,
    ]) {
      expect(restored[path.relative(root, file)]).toBe(before[path.relative(root, file)]);
    }
  });

  it('[OTT-04] a home without the harnesses gives the old SKIP lines for check and for enable and writes nothing (invalid)', async () => {
    await ranAll(TARGETS, 'check', bed);
    expect(bed.lines).toStrictEqual([
      'SKIP Claude Code is not installed',
      'SKIP Codex is not installed',
      'SKIP Grok is not installed',
      'SKIP OpenCode is not installed',
      'SKIP T3 Code settings not found',
    ]);
    bed.lines.length = 0;
    await ranAll(INSTALL_TARGETS, 'enable', bed);
    expect(bed.lines).toStrictEqual([
      'SKIP Claude Code is not installed',
      'SKIP Codex is not installed',
      'SKIP OpenCode is not installed',
      `SKIP T3 Code settings not found (${filesOfBed(bed).t3})`,
      'SKIP Grok is not installed',
    ]);
    await ranAll(TARGETS, 'disable', bed);
    expect(filesOf(root)).toStrictEqual({});
    expect(bed.setup.report.failed).toBe(false);
    expect(bed.setup.report.changed).toBe(false);
  });

  it('[OTT-05] a Grok config with its own telemetry table and no otel keys fails the check and the enable with the old line and is not rewritten (exceptional)', async () => {
    const paths = filesOfBed(bed);
    writeFile(paths.grok, GROK_OWN);
    const line = `FAIL Grok (${paths.grok} has its own [telemetry] table: set the otel_* keys by hand)`;
    await ran(grokTarget, 'check', bed);
    expect(bed.lines).toStrictEqual([line]);
    bed.lines.length = 0;
    await ran(grokTarget, 'enable', bed);
    expect(bed.lines).toStrictEqual([line]);
    expect(readFileSync(paths.grok, 'utf8')).toBe(GROK_OWN);
    expect(filesOf(root)).toStrictEqual({ [path.relative(root, paths.grok)]: GROK_OWN });
    expect(bed.setup.report.failed).toBe(true);
  });

  it('[OTT-06] a Grok config whose own telemetry table holds each otel key passes the check and the enable and stays as it was (valid)', async () => {
    const paths = filesOfBed(bed);
    writeFile(paths.grok, GROK_OWN_OTEL);
    const line = `OK   Grok (${paths.grok}, otel keys in its own [telemetry] table)`;
    await ran(grokTarget, 'check', bed);
    await ran(grokTarget, 'enable', bed);
    expect(bed.lines).toStrictEqual([line, line]);
    expect(readFileSync(paths.grok, 'utf8')).toBe(GROK_OWN_OTEL);
    expect(bed.setup.report.failed).toBe(false);
  });

  it('[OTT-07] a settings file that is not JSON gives a failure that names the file, and the file stays as it was (exceptional)', async () => {
    const paths = filesOfBed(bed);
    writeFile(paths.claude, '{ not json');
    const result = await ran(claudeTarget, 'check', bed);
    expect(result.kind).toBe('failure');
    if (result.kind === 'failure') expect(result.error.message).toContain(paths.claude);
    const enabled = await ran(claudeTarget, 'enable', bed);
    expect(enabled.kind).toBe('failure');
    expect(readFileSync(paths.claude, 'utf8')).toBe('{ not json');
  });
});
