import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { parseGeneratedPatterns } from '../generated-paths-attributes.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PROJECT_FILE = path.join(ROOT, 'tools/project.json');
const ATTRIBUTES_FILE = path.join(ROOT, '.gitattributes');
const FORMAT_CONFIG_FILE = path.join(ROOT, '.oxfmtrc.json');
const BUNDLE_PATH = 'tools/gates/check-pr-frozen.mjs';
const BUNDLE_FILE = path.join(ROOT, BUNDLE_PATH);
const PROBE_PARENT = path.join(ROOT, 'node_modules/.cache');
const PROBE_SOURCE =
  "import { ok } from '@better-effect/core';\n\nprocess.stdout.write(ok(1).kind);\n";
const TARGET = 'gate-bundle';
const FIX_COMMAND = 'pnpm nx run tools:gate-bundle';
const OPTION_PREFIX = '--';
const OUTFILE_OPTION = '--outfile=';
const ENTRY_PATH = 'tools/scripts/check-pr-frozen.ts';
const REQUIRED_OPTIONS: readonly string[] = [
  '--bundle',
  '--platform=node',
  '--format=esm',
  '--target=node24',
  '--conditions=@better-effect/source',
  `${OUTFILE_OPTION}${BUNDLE_PATH}`,
];
const GATES_PATTERN = 'tools/gates/**';
const FORMAT_IGNORE = '"tools/gates/**"';
const NODE_SCHEME = 'node:';
const OURS_SCOPE = '@better-effect';
const NEEDS_BASELINE = 'needs a RED-SHA line';
const FROZEN_SPEC = 'pkg/test/a.spec.ts';
const KIND_OK = 'ok';
const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const EXIT_ERROR = 2;
const NO_STATUS = -1;
const MISSING_TARGET = 'the nx target tools:gate-bundle is missing';
const IMPORT_SPECIFIER =
  /^(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']|^import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']/gmu;

interface Outcome {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

interface Scratch {
  readonly repo: string;
  readonly runner: string;
  readonly baseSha: string;
}

const folders: string[] = [];

function folder(): string {
  const created = mkdtempSync(path.join(tmpdir(), 'gate-bundle-'));
  folders.push(created);
  return created;
}

afterEach(() => {
  for (const created of folders.splice(0)) {
    rmSync(created, { recursive: true, force: true });
  }
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function gateTarget(): Record<string, unknown> {
  const project: unknown = JSON.parse(readFileSync(PROJECT_FILE, 'utf8'));
  const targets = isRecord(project) ? project['targets'] : undefined;
  const target = isRecord(targets) ? targets[TARGET] : undefined;
  return isRecord(target) ? target : {};
}

function targetCommand(): string {
  const options = gateTarget()['options'];
  const command = isRecord(options) ? options['command'] : undefined;
  return typeof command === 'string' ? command : '';
}

function probeEntry(): string {
  mkdirSync(PROBE_PARENT, { recursive: true });
  const created = mkdtempSync(path.join(PROBE_PARENT, 'gate-bundle-'));
  folders.push(created);
  const entry = path.join(created, 'probe.ts');
  writeFileSync(entry, PROBE_SOURCE);
  return entry;
}

function textOf(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function build(entry: string, outfile: string): Outcome {
  const [tool, ...options] = targetCommand().split(' ');
  if (tool !== 'esbuild') {
    return { status: NO_STATUS, stdout: '', stderr: MISSING_TARGET };
  }
  const args = options.map((option) => {
    if (option.startsWith(OUTFILE_OPTION)) return `${OUTFILE_OPTION}${outfile}`;
    return option.startsWith(OPTION_PREFIX) ? option : entry;
  });
  const result = spawnSync('pnpm', ['exec', 'esbuild', ...args], { cwd: ROOT, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function importsOf(text: string): readonly string[] {
  return Array.from(
    text.matchAll(IMPORT_SPECIFIER),
    (match) => match[1] ?? match[2] ?? match[3] ?? '',
  );
}

function git(cwd: string, ...args: readonly string[]): string {
  const identity = ['-c', 'user.name=gate', '-c', 'user.email=gate@example.com'];
  const signing = ['-c', 'commit.gpgsign=false'];
  return execFileSync('git', [...identity, ...signing, ...args], { cwd, encoding: 'utf8' }).trim();
}

function scratch(): Scratch {
  const root = folder();
  const repo = path.join(root, 'repo');
  const runner = path.join(root, 'runner');
  mkdirSync(repo);
  mkdirSync(runner);
  git(repo, 'init', '--quiet', '--initial-branch=main');
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'base');
  if (existsSync(BUNDLE_FILE)) {
    copyFileSync(BUNDLE_FILE, path.join(runner, path.basename(BUNDLE_FILE)));
  }
  return { repo, runner, baseSha: git(repo, 'rev-parse', 'HEAD') };
}

function runBundle(scene: Scratch, variables: Readonly<Record<string, string>>): Outcome {
  const result = spawnSync(execPath, [path.join(scene.runner, path.basename(BUNDLE_FILE))], {
    cwd: scene.repo,
    encoding: 'utf8',
    env: { PATH: env['PATH'] ?? '', HOME: scene.runner, ...variables },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function driftMessage(committed: string, rebuilt: string): string {
  return committed === rebuilt
    ? ''
    : `${BUNDLE_PATH} differs from a build of the sources; run \`${FIX_COMMAND}\` and commit the result`;
}

describe('[gate-bundle] the committed frozen-tests gate bundle', () => {
  it('[GB-01] the bundle imports only node: modules', () => {
    const out = path.join(folder(), 'gate.mjs');
    const built = build(ENTRY_PATH, out);
    expect(built.stderr).toBe('');
    expect(built.status).toBe(EXIT_PASS);
    const fresh = importsOf(textOf(out));
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.filter((specifier) => !specifier.startsWith(NODE_SCHEME))).toStrictEqual([]);
    const committed = importsOf(textOf(BUNDLE_FILE));
    expect(committed.length).toBeGreaterThan(0);
    expect(committed.filter((specifier) => !specifier.startsWith(NODE_SCHEME))).toStrictEqual([]);
  });

  it('[GB-02a] the bundle alone exits 0 in a repository where no frozen path changed', () => {
    const scene = scratch();
    const result = runBundle(scene, { BASE_SHA: scene.baseSha });
    expect(result.stderr).not.toContain('BASE_SHA is missing');
    expect(result.status).toBe(EXIT_PASS);
  });

  it('[GB-02b] the bundle alone exits 2 when BASE_SHA is missing', () => {
    const scene = scratch();
    const result = runBundle(scene, {});
    expect(result.stderr).toContain('BASE_SHA is missing');
    expect(result.status).toBe(EXIT_ERROR);
  });

  it('[GB-02c] the bundle alone exits 1 when a ready pull request changes a frozen path without a RED-SHA', () => {
    const scene = scratch();
    mkdirSync(path.join(scene.repo, path.dirname(FROZEN_SPEC)), { recursive: true });
    writeFileSync(path.join(scene.repo, FROZEN_SPEC), '');
    git(scene.repo, 'add', FROZEN_SPEC);
    git(scene.repo, 'commit', '--quiet', '-m', 'red');
    const result = runBundle(scene, { BASE_SHA: scene.baseSha });
    expect(result.stdout).toContain(NEEDS_BASELINE);
    expect(result.status).toBe(EXIT_VIOLATION);
  });

  it('[GB-03] the committed bytes equal a build of the sources', () => {
    const out = path.join(folder(), 'gate.mjs');
    const built = build(ENTRY_PATH, out);
    expect(built.stderr).toBe('');
    expect(built.status).toBe(EXIT_PASS);
    const committed = textOf(BUNDLE_FILE);
    expect(committed.length).toBeGreaterThan(0);
    expect(driftMessage(committed, textOf(out))).toBe('');
    expect(driftMessage(committed, `${committed}\n`)).toContain(FIX_COMMAND);
  });

  it('[GB-04] the nx target holds the one copy of the esbuild options', () => {
    const target = gateTarget();
    const command = targetCommand();
    expect(target['executor']).toBe('nx:run-commands');
    expect(target['cache']).toBe(false);
    expect(command.startsWith(`esbuild ${ENTRY_PATH} `)).toBe(true);
    for (const option of REQUIRED_OPTIONS) {
      expect(command.split(' ')).toContain(option);
    }
  });

  it('[GB-05] a tools file that imports core bundles with no @better-effect import left and runs under node', () => {
    const out = path.join(folder(), 'probe.mjs');
    const built = build(probeEntry(), out);
    expect(built.stderr).toBe('');
    expect(built.status).toBe(EXIT_PASS);
    const specifiers = importsOf(textOf(out));
    expect(specifiers.filter((specifier) => specifier.startsWith(OURS_SCOPE))).toStrictEqual([]);
    const ran = spawnSync(execPath, [out], { cwd: path.dirname(out), encoding: 'utf8' });
    expect(ran.stdout).toBe(KIND_OK);
    expect(ran.status).toBe(EXIT_PASS);
  });

  it('[GB-06] the bundle folder is marked generated and skipped by the formatter', () => {
    const patterns = parseGeneratedPatterns(textOf(ATTRIBUTES_FILE)).map(({ pattern }) => pattern);
    expect(patterns).toContain(GATES_PATTERN);
    expect(textOf(FORMAT_CONFIG_FILE)).toContain(FORMAT_IGNORE);
  });
});
