import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SKIPPED_FOLDERS: readonly string[] = ['node_modules', 'out-tsc', 'test', 'dist', '.nx'];
const GIT_ADAPTER = 'adapters/git/';
const HARDENED_COPY = 'apps/worker-report/src/airlocks/git-run.ts';
const LOCAL_READ = 'adapters/telemetry/src/airlocks/process-root.ts';

const EXEC_OF_GIT: Readonly<RegExp> = Object.freeze(
  /\b(?:execFileSync|execFile|spawnSync|spawn|execSync|execAnswer|spawnCommand|exec)\(\s*['"]git['"]/u,
);
const COMMAND_OF_GIT: Readonly<RegExp> = Object.freeze(
  /\b(?:command|program)\s*:\s*(?:\[\s*)?['"]git['"]/u,
);
const GIT_COMMAND_LIST: Readonly<RegExp> = Object.freeze(/(?<![\w)\]])\[\s*['"]git['"]\s*\]/u);

function execsGit(text: string): boolean {
  return EXEC_OF_GIT.test(text) || COMMAND_OF_GIT.test(text) || GIT_COMMAND_LIST.test(text);
}

function sourcesIn(folder: string): readonly string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return SKIPPED_FOLDERS.includes(entry.name) ? [] : sourcesIn(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [full] : [];
  });
}

function offenders(): readonly string[] {
  return sourcesIn(ROOT)
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
    .filter((file) => !file.includes(GIT_ADAPTER))
    .filter((file) => execsGit(readFileSync(path.join(ROOT, file), 'utf8')));
}

describe('the git exec guard: unit tests generated from this BDD description: Given the source of ze-factory, When a source file outside adapters/git starts the git program, Then the guard names the file, because every git call must go through the hardened call of the git adapter and a plain git with the full environment can run a program of a model (GXG-01), the guard sees the shapes of an exec of git and ignores other words (GXG-02, GXG-03), and the two allowed files are the hardened call of worker-report and the local read of the process root (GXG-04), and the local read of the process root has a short environment (GXG-05)', () => {
  it('[GXG-01] no source file outside adapters/git starts git, except the hardened copy of worker-report and the local read of the process root (valid)', () => {
    expect(offenders()).toStrictEqual([LOCAL_READ, HARDENED_COPY]);
  });

  it('[GXG-02] the guard sees an exec of git in the shapes of node, of the exec port and of a command list (invalid)', () => {
    expect(execsGit("execFileSync(\n 'git',\n ['-C', x])")).toBe(true);
    expect(execsGit("exec({ command: 'git', args: [] })")).toBe(true);
    expect(execsGit("const git: Command = ['git'];")).toBe(true);
    expect(execsGit("spawnSync('git', ['status'])")).toBe(true);
  });

  it('[GXG-03] the guard ignores a word git in a type, a name and a text (exceptional)', () => {
    expect(execsGit("type Kind = 'git' | 'gh';")).toBe(false);
    expect(execsGit("const git: Deps['git'] = make();")).toBe(false);
    expect(execsGit("const gitSeed = 'git is fine in a text';")).toBe(false);
    expect(execsGit("exec({ command: 'gh', args: ['git', 'x'] })")).toBe(false);
  });

  it('[GXG-05] the local read of the process root passes a short environment of its own, never the full one (invalid)', () => {
    const text = readFileSync(path.join(ROOT, LOCAL_READ), 'utf8');
    expect(text).toMatch(/env:\s*\{/u);
    expect(text).not.toContain('...process.env');
    expect(text).toContain('rev-parse');
    expect(text).not.toMatch(/'(?:fetch|push|ls-remote|clone|pull)'/u);
  });

  it('[GXG-04] the hardened copy of worker-report sets the hardened words and the hardened environment (valid)', () => {
    const text = readFileSync(path.join(ROOT, HARDENED_COPY), 'utf8');
    expect(text).toContain('HARDENED_WORDS');
    expect(text).toContain('hardenedEnvironment');
  });
});
