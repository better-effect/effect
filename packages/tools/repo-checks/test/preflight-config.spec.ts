import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { preflightSettingsOf } from '@better-effect/tools-preflight/settings';
import { checkScript } from './support/ci-workflow-test-support.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const CONFIG_FILE = 'tools/config/preflight/preflight.json';
const PROJECT_FILE = 'packages/tools/preflight/project.json';
const ROOT_MANIFEST = 'package.json';
const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;
const GROUP_TARGETS =
  /^nx (?:run tools:([\w-]+)|run-many -t ([\w,:-]+) -p tools|affected -t ([\w,:-]+) --base=origin\/main)$/;

interface CiOnlyGate {
  readonly target: string;
  readonly reason: string;
}

interface GateLists {
  readonly check: readonly string[];
  readonly groups: readonly string[];
  readonly ciOnly: readonly CiOnlyGate[];
}

function settings() {
  return preflightSettingsOf(path.join(REPO_ROOT, CONFIG_FILE));
}

function namesOf(list: string | undefined): readonly string[] {
  return (list ?? '').split(',').filter((name) => name !== '');
}

function targetsOfGroup(args: readonly string[]): readonly string[] {
  const found = GROUP_TARGETS.exec(args.join(' '));
  return namesOf(found?.[1] ?? found?.[2] ?? found?.[3]);
}

function textField(value: unknown, key: string): string {
  const entry = isRecord(value) ? value[key] : undefined;
  return typeof entry === 'string' ? entry : '';
}

function ciOnlyGates(): readonly CiOnlyGate[] {
  const config: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, CONFIG_FILE), 'utf8'));
  const listed = isRecord(config) ? config['ciOnly'] : undefined;
  if (!Array.isArray(listed)) return [];
  return listed.map((entry: unknown) => ({
    target: textField(entry, 'target'),
    reason: textField(entry, 'reason'),
  }));
}

function gateListFaults({ check, groups, ciOnly }: GateLists): readonly string[] {
  const named = ciOnly.map((gate) => gate.target);
  const neither = check.filter((target) => !groups.includes(target) && !named.includes(target));
  const both = named.filter((target) => groups.includes(target));
  const stale = named.filter((target) => !check.includes(target));
  const silent = ciOnly.filter((gate) => gate.reason.trim() === '');
  return [
    ...neither.map((target) => `${target}: in no preflight group and not in ciOnly`),
    ...both.map((target) => `${target}: in a preflight group and in ciOnly`),
    ...stale.map((target) => `${target}: in ciOnly and not in pnpm check`),
    ...silent.map((gate) => `${gate.target}: in ciOnly with no reason`),
  ];
}

describe('[preflight-config] the preflight groups of this repository', () => {
  it('[PF-15] lists the four command groups, the cheap and common failures first, and never skips the Nx cache', () => {
    const groups = settings()?.groups ?? [];
    expect(groups.map((group) => group.name)).toEqual([
      'no-stubs',
      'repository',
      'build-lint',
      'affected',
    ]);
    for (const group of groups) {
      expect(group.command).toBe('pnpm');
      expect(group.args).not.toContain('--skip-nx-cache');
      expect(group.args[0]).toBe('nx');
    }
  });

  it('[PF-16] compares the affected projects with origin/main on the CI targets', () => {
    const affected = settings()?.groups.find((group) => group.name === 'affected')?.args ?? [];
    expect(affected).toContain('--base=origin/main');
    const targets = (affected[affected.indexOf('-t') + 1] ?? '').split(',');
    for (const target of ['lint', 'typecheck', 'test', 'e2e', 'build', 'size', 'dist-scan']) {
      expect(targets).toContain(target);
    }
    expect(targets).toContain('api-report');
  });

  it('[PF-23] the affected group names every test-* target of the tools project, because the target test of tools has no inputs and is never marked by a change of a script (valid, invalid)', () => {
    const project: unknown = JSON.parse(
      readFileSync(path.join(REPO_ROOT, 'tools/project.json'), 'utf8'),
    );
    const targets =
      isRecord(project) && isRecord(project['targets']) ? Object.keys(project['targets']) : [];
    const groups = targets.filter((name) => name.startsWith('test-'));
    expect(groups.length).toBeGreaterThan(10);
    const affected = settings()?.groups.find((group) => group.name === 'affected')?.args ?? [];
    const listed = (affected[affected.indexOf('-t') + 1] ?? '').split(',');
    expect(groups.filter((name) => !listed.includes(name))).toEqual([]);
  });

  it('[PF-17] runs the stub check in error mode only', () => {
    const groups = settings()?.groups ?? [];
    expect(groups.find((group) => group.name === 'no-stubs')?.env).toEqual({ STUBS: 'error' });
    const others = groups.filter((group) => group.name !== 'no-stubs');
    expect(others.every((group) => group.env['STUBS'] === undefined)).toBe(true);
  });

  it('[PF-18] the run target passes the config file and the root script calls the target', () => {
    const project = readFileSync(path.join(REPO_ROOT, PROJECT_FILE), 'utf8');
    expect(project).toContain(`--config ${CONFIG_FILE}`);
    const manifest = readFileSync(path.join(REPO_ROOT, ROOT_MANIFEST), 'utf8');
    expect(manifest).toContain('"preflight": "nx run tools-preflight:run"');
  });

  it('[PF-19] the repository group runs generated-paths and every target of the action repository-gates', () => {
    const repository = settings()?.groups.find((group) => group.name === 'repository');
    expect(repository).toBeDefined();
    const args = repository?.args ?? [];
    const targetIndex = args.indexOf('-t');
    const configured = args[targetIndex + 1]?.split(',') ?? [];
    const guide = readFileSync(path.join(REPO_ROOT, 'ai-sdlc/repository/setup/build.md'), 'utf8');
    const match = /^- `repository-gates`: `pnpm nx run-many -t ([\w,-]+) -p tools`[^\n]*$/m.exec(
      guide,
    );
    expect(match).not.toBeNull();
    const documented = match?.[1]?.split(',') ?? [];
    const required = [...documented, 'generated-paths', 'lint-api', 'docs-samples'];
    const message = `configured: ${configured.join(',')}; documented: ${documented.join(',')}`;
    expect(configured, message).toEqual(expect.arrayContaining(required));
  });

  it('[PF-21] only the stub check, which fails at red by design, lets the run go on after a failure (valid)', () => {
    const groups = settings()?.groups ?? [];
    expect(groups.filter((group) => group.continueOnFail).map((group) => group.name)).toEqual([
      'no-stubs',
    ]);
  });

  it('[PF-22] the affected group stops at its first failed task only for the green and code-review states, never for red (valid, invalid)', () => {
    const rule = settings()?.groups.find((group) => group.name === 'affected')?.argsByEnv;
    expect(rule).toEqual({
      variable: 'PREFLIGHT_STATE',
      values: { green: ['--nx-bail'], 'code-review': ['--nx-bail'] },
    });
    expect(Object.keys(rule?.values ?? {})).not.toContain('red');
    const others = (settings()?.groups ?? []).filter((group) => group.name !== 'affected');
    expect(others.every((group) => group.argsByEnv === undefined)).toBe(true);
  });

  it('[PF-24] every target of pnpm check runs in a preflight group or stands in ciOnly with a reason, and never in both (valid)', () => {
    const check = namesOf(CHECK_TARGETS.exec(checkScript())?.[1]);
    const groups = (settings()?.groups ?? []).flatMap((group) => targetsOfGroup(group.args));
    expect(check).toContain('jscpd');
    expect(groups).toContain('no-stubs');
    expect(gateListFaults({ check, groups, ciOnly: ciOnlyGates() })).toStrictEqual([]);
  });

  it('[PF-25] [regression] the comparison names a missing target, a doubled target, an unknown target and an empty reason (invalid)', () => {
    const faults = gateListFaults({
      check: ['lint', 'jscpd', 'red-scope', 'doc-samples'],
      groups: ['lint', 'red-scope'],
      ciOnly: [
        { target: 'red-scope', reason: 'It needs a pull request.' },
        { target: 'gone', reason: 'It builds every package.' },
        { target: 'doc-samples', reason: ' ' },
      ],
    });
    expect(faults).toStrictEqual([
      'jscpd: in no preflight group and not in ciOnly',
      'red-scope: in a preflight group and in ciOnly',
      'gone: in ciOnly and not in pnpm check',
      'doc-samples: in ciOnly with no reason',
    ]);
  });

  it('[PF-26] the repository group runs the gates that need no build of every package (valid)', () => {
    const repository = settings()?.groups.find((group) => group.name === 'repository')?.args ?? [];
    const targets = targetsOfGroup(repository);
    const needed = [
      'generated-paths',
      'jscpd',
      'banned-words',
      'api-changeset',
      'behaviour-coverage',
      'lint-rule-rows',
      'vocabulary',
    ];
    expect(needed.filter((target) => !targets.includes(target))).toStrictEqual([]);
  });
});
