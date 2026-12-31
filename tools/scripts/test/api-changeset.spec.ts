import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { changesetVerdict } from '../api-changeset.ts';

const SCRIPT = path.resolve(import.meta.dirname, '../api-changeset.ts');
const COMMAND_TIMEOUT_MS = 30_000;
const SLOW_START = `data:text/javascript,${encodeURIComponent(
  [
    "import { existsSync } from 'node:fs';",
    "if (existsSync('slow-start')) await new Promise(resolve => setTimeout(resolve, 31000));",
  ].join('\n'),
)}`;
const CORE_REPORT = 'packages/core/etc/core.api.md';
const TWO_REPORT = 'packages/two/etc/two.api.md';
const OLD_CHANGESET = '.changeset/old-cats.md';
const NEW_CHANGESET = '.changeset/brave-owls.md';
const NO_CHANGESET =
  'the API report changed without a changeset: packages/core/etc/core.api.md. Add a new .changeset/<name>.md that describes the change (Q93.1, DL-173)';
const NOTICE = 'no API report on the base yet: nothing to compare';
const NINE = ['cache', 'cli', 'core', 'lint', 'schedule', 'schema', 'sync', 'test', 'wire'].map(
  (name) => `packages/${name}/etc/${name}.api.md`,
);

const tempDirs: string[] = [];

function git(root: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
}

function write(root: string, relative: string, content: string): void {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function commit(root: string, message: string): void {
  git(root, 'add', '--all');
  git(root, 'commit', '-q', '-m', message);
}

function repository(): { readonly root: string; readonly base: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'api-changeset-'));
  tempDirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 't');
  git(root, 'config', 'user.email', 't@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  write(root, CORE_REPORT, 'export const a: string;\n');
  write(root, OLD_CHANGESET, "---\n'@better-effect/core': patch\n---\n\nOld cats.\n");
  commit(root, 'base');
  return { root, base: git(root, 'rev-parse', 'HEAD') };
}

function editReport(root: string): void {
  write(root, CORE_REPORT, 'export const b: string;\n');
}

function run(
  root: string,
  base: string,
): { readonly status: number | null; readonly output: string } {
  const result = spawnSync(execPath, ['--import', SLOW_START, SCRIPT], {
    cwd: root,
    env: { PATH: env['PATH'] ?? '', API_CHANGESET_BASE: base },
    encoding: 'utf8',
    timeout: COMMAND_TIMEOUT_MS,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

beforeEach(() => {
  for (const name of Object.keys(env).filter((key) => key.startsWith('GIT_'))) {
    rs.stubEnv(name, undefined);
  }
  rs.stubEnv('GIT_CONFIG_GLOBAL', devNull);
  rs.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});

afterEach(() => {
  rs.unstubAllEnvs();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('api-changeset: the verdict', () => {
  it('[CS-01] a changed report with a new changeset passes (valid)', () => {
    const verdict = changesetVerdict({
      reportsOnBase: [CORE_REPORT],
      changed: [CORE_REPORT, NEW_CHANGESET],
      added: [NEW_CHANGESET],
    });
    expect(verdict.ok).toBe(true);
  });

  it('[CS-02] a changed report without a changeset fails (invalid)', () => {
    const verdict = changesetVerdict({
      reportsOnBase: [CORE_REPORT],
      changed: [CORE_REPORT],
      added: [],
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toBe(NO_CHANGESET);
  });

  it.each([
    ['a new README', '.changeset/README.md', true],
    ['a new config', '.changeset/config.json', true],
    ['a new prerelease state', '.changeset/pre.json', true],
    ['a consumed changeset', '.changeset/pre/brave-owls.md', true],
    ['a changeset that is not new', OLD_CHANGESET, false],
  ])('[CS-03] only a new changeset file counts: %s (invalid)', (_what, file, isNew) => {
    const verdict = changesetVerdict({
      reportsOnBase: [CORE_REPORT],
      changed: [CORE_REPORT, file],
      added: isNew ? [file] : [],
    });
    expect(verdict.ok).toBe(false);
  });

  it.each([
    ['no changed report and no changeset', ['packages/core/src/index.ts'], [], true],
    ['a changed note beside the report', ['packages/core/etc/notes.md'], [], true],
    ['a report added for a new package', [TWO_REPORT], [TWO_REPORT], false],
    ['a deleted report', [CORE_REPORT], [], false],
  ])('[CS-04] what counts as a report change: %s', (_what, changed, added, ok) => {
    expect(changesetVerdict({ reportsOnBase: [CORE_REPORT], changed, added }).ok).toBe(ok);
  });

  it('[CS-05] a base without any report passes (valid)', () => {
    const verdict = changesetVerdict({ reportsOnBase: [], changed: NINE, added: NINE });
    expect(verdict.ok).toBe(true);
    expect(verdict.notice).toBe(NOTICE);
  });
});

describe('api-changeset: the command', () => {
  const changes: readonly (readonly [string, (root: string) => void, number, string])[] = [
    [
      'the report edited',
      (root) => {
        editReport(root);
        commit(root, 'report');
        write(root, 'slow-start', '');
      },
      1,
      NO_CHANGESET,
    ],
    [
      'an old changeset edited too',
      (root) => {
        editReport(root);
        write(root, OLD_CHANGESET, 'edited\n');
        commit(root, 'edit');
      },
      1,
      NO_CHANGESET,
    ],
    [
      'an old changeset deleted too',
      (root) => {
        editReport(root);
        rmSync(path.join(root, OLD_CHANGESET));
        commit(root, 'delete');
      },
      1,
      NO_CHANGESET,
    ],
    [
      'an old changeset renamed too',
      (root) => {
        editReport(root);
        git(root, 'mv', OLD_CHANGESET, NEW_CHANGESET);
        commit(root, 'rename');
      },
      1,
      NO_CHANGESET,
    ],
    [
      'a new changeset committed',
      (root) => {
        editReport(root);
        write(root, NEW_CHANGESET, 'Brave owls.\n');
        commit(root, 'with changeset');
      },
      0,
      '',
    ],
    [
      'a new changeset left untracked',
      (root) => {
        editReport(root);
        commit(root, 'report');
        write(root, NEW_CHANGESET, 'Brave owls.\n');
      },
      0,
      '',
    ],
    [
      'an untracked report of another package',
      (root) => {
        write(root, TWO_REPORT, 'export const two: 2;\n');
      },
      1,
      TWO_REPORT,
    ],
  ];

  it.each(changes)('[CS-06] the command reads git: %s', (_what, change, status, message) => {
    const { root, base } = repository();
    change(root);
    const result = run(root, base);
    expect(result.output).toContain(message);
    expect(result.status).toBe(status);
  });

  it('[CS-06] the command reads git: a base that is no commit (exceptional)', () => {
    const result = run(repository().root, 'nope');
    expect(result.output).toContain(
      'base nope is not a commit here: fetch it, or set API_CHANGESET_BASE',
    );
    expect(result.status).toBe(2);
  });
});
