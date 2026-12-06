import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { isRecord } from '../api-map-model.ts';
import { main } from '../rslint-report.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const VIOLATIONS = 'tools/lint-fixtures/violations';
const VIOLATIONS_LINE = `run-rslint: "rslint --max-warnings 0 ${VIOLATIONS}" exited with status 1`;
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const PACKAGE_COMMAND =
  'node --conditions=@better-effect/source tools/scripts/run-rslint.ts --max-warnings 0 {projectRoot}';
const TOOLS_COMMAND =
  'node --conditions=@better-effect/source tools/scripts/run-rslint.ts --max-warnings 0 tools/scripts tools/lint-local tools/lint-fixtures/test tools/lint-fixtures/clean tools/rstest.config.ts';
const NOT_STARTED = 'run-rslint: "rslint p" could not be started (';

let folder = '';
let reported: (readonly unknown[])[] = [];

function launcher(source: string): string {
  const file = path.join(folder, 'launcher.mjs');
  writeFileSync(file, source);
  return file;
}

function argumentsFile(): string {
  return path.join(folder, 'arguments.json');
}

function recordingLauncher(): string {
  return launcher(
    [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(argumentsFile())}, JSON.stringify(process.argv.slice(2)));`,
    ].join('\n'),
  );
}

function reportedLine(): string {
  expect(reported).toHaveLength(1);
  const parts = reported[0] ?? [];
  expect(parts).toHaveLength(1);
  const line: unknown = parts[0];
  expect(typeof line).toBe('string');
  expect(String(line)).not.toContain('\n');
  return String(line);
}

function entry(value: unknown, key: string): unknown {
  if (!isRecord(value)) return unreachable(`expected an object before "${key}"`);
  return value[key];
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
}

function lintCommands(file: string): readonly string[] {
  const commands = entry(
    entry(entry(entry(readJson(file), 'targets'), 'lint'), 'options'),
    'commands',
  );
  if (!Array.isArray(commands)) return unreachable(`${file}: the lint target has no commands`);
  return commands.map(String);
}

function projectFiles(): readonly string[] {
  const packages = readdirSync(path.join(ROOT, 'packages'))
    .map((name) => `packages/${name}/project.json`)
    .filter((file) => existsSync(path.join(ROOT, file)));
  return ['tools/project.json', ...packages];
}

function expectCommandReports(script: string): void {
  const result = spawnSync(
    process.execPath,
    [SOURCE_CONDITION, script, '--max-warnings', '0', VIOLATIONS],
    {
      cwd: ROOT,
      encoding: 'utf8',
    },
  );
  expect(result.stderr).toContain(VIOLATIONS_LINE);
  expect(result.stdout).toContain('Lint failed');
  expect(result.status).toBe(1);
}

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'run-rslint-'));
  reported = [];
  rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]): void => {
    reported.push(parts);
  });
});

afterEach(() => {
  rs.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

describe('run-rslint', () => {
  it('[RR-01] [regression] a passing launcher gets the arguments unchanged and nothing is reported', async () => {
    await expect(main(['--max-warnings', '0', 'a b', '--x=1'], recordingLauncher())).resolves.toBe(
      0,
    );
    expect(JSON.parse(readFileSync(argumentsFile(), 'utf8'))).toEqual([
      '--max-warnings',
      '0',
      'a b',
      '--x=1',
    ]);
    expect(reported).toHaveLength(0);
  });

  it('[RR-02] a non-zero status is passed on and reported on one line', async () => {
    await expect(main(['p', 'a\nb'], launcher('process.exit(3);'))).resolves.toBe(3);
    const line = reportedLine();
    expect(line.startsWith('run-rslint:')).toBe(true);
    expect(line).toContain('"rslint p a b"');
    expect(line).toContain('exited with status 3');
    expect(line).not.toContain('128 +');
  });

  it('[RR-03] only the statuses the launcher encodes for a signal get a hint', async () => {
    const lineFor = async (status: number): Promise<string> => {
      reported = [];
      await expect(main(['p'], launcher(`process.exit(${String(status)});`))).resolves.toBe(status);
      return reportedLine();
    };
    const hinted = [
      { status: 129, signal: 'SIGHUP' },
      { status: 137, signal: 'SIGKILL' },
      { status: 143, signal: 'SIGTERM' },
    ];
    const unhinted = [128, 134];
    for (const { status, signal } of hinted) {
      const line = await lineFor(status);
      expect(line).toContain(`exited with status ${String(status)}`);
      const hint = `(128 + ${signal}: rslint or its engine was probably ended by that signal)`;
      expect(line.endsWith(hint)).toBe(true);
    }
    for (const status of unhinted) {
      const line = await lineFor(status);
      expect(line).toContain(`exited with status ${String(status)}`);
      expect(line).not.toContain('128 +');
    }
  });

  it('[RR-04] a launcher that is itself ended by a signal is reported with that signal', async () => {
    const fake = launcher("process.kill(process.pid, 'SIGKILL');\nsetInterval(() => {}, 1000);");
    await expect(main(['p'], fake)).resolves.toBe(137);
    expect(reportedLine().endsWith('was ended by SIGKILL (exit status 137)')).toBe(true);
  });

  it('[RR-05] a launcher module that does not exist is reported as not started', async () => {
    await expect(main(['p'], path.join(folder, 'missing.mjs'))).resolves.toBe(1);
    expect(reportedLine().startsWith(NOT_STARTED)).toBe(true);
  });

  it('[RR-06] a missing Node executable is reported as not started', async () => {
    const fake = recordingLauncher();
    await expect(main(['p'], fake, path.join(folder, 'no-node'))).resolves.toBe(1);
    const line = reportedLine();
    expect(line.startsWith(NOT_STARTED)).toBe(true);
    expect(line).toContain('ENOENT');
    expect(existsSync(argumentsFile())).toBe(false);
  });

  it('[RR-07] a launcher that fails while loading is a non-zero status', async () => {
    await expect(main(['p'], launcher("throw new Error('broken launcher');"))).resolves.toBe(1);
    expect(reportedLine().endsWith('exited with status 1')).toBe(true);
  });

  it('[RR-08] [regression] the command on a folder with violations shows the diagnostics and the report line', () => {
    expectCommandReports('tools/scripts/run-rslint.ts');
  });

  it('[RR-09] every lint target of the workspace runs rslint through the report script', () => {
    const files = projectFiles();
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const file of files) {
      const calls = lintCommands(file).filter((command) => command.includes('rslint'));
      const expected = file === 'tools/project.json' ? TOOLS_COMMAND : PACKAGE_COMMAND;
      expect({ file, calls }).toEqual({ file, calls: [expected] });
    }
  });

  it('[RR-10] a change to the report script invalidates cached lint results', () => {
    const inputs = entry(entry(readJson('nx.json'), 'namedInputs'), 'lintConfig');
    expect(inputs).toContain('{workspaceRoot}/tools/scripts/run-rslint.ts');
    expect(inputs).toContain('{workspaceRoot}/tools/scripts/rslint-report.ts');
  });

  it('[RR-12] a spawn that throws at once is reported as not started', async () => {
    const fake = recordingLauncher();
    await expect(main(['p'], fake, '')).resolves.toBe(1);
    const line = reportedLine();
    expect(line.startsWith(NOT_STARTED)).toBe(true);
    expect(line).toContain('cannot be empty');
    expect(existsSync(argumentsFile())).toBe(false);
  });

  it('[RR-13] [regression] the command behaves the same when its path goes through a link', () => {
    const link = path.join(folder, 'scripts');
    symlinkSync(path.join(ROOT, 'tools/scripts'), link);
    expectCommandReports(path.join(link, 'run-rslint.ts'));
  });

  it('[RR-14] [regression] importing the report module runs nothing', () => {
    const module = pathToFileURL(path.join(ROOT, 'tools/scripts/rslint-report.ts')).href;
    const code = `const loaded = await import(${JSON.stringify(module)}); console.log(typeof loaded.main);`;
    const result = spawnSync(
      process.execPath,
      [SOURCE_CONDITION, '--input-type=module', '-e', code, path.join(folder, 'missing')],
      { encoding: 'utf8' },
    );
    expect(result.stderr).not.toContain('run-rslint:');
    expect(result.stderr).not.toContain('ENOENT');
    expect(result.stdout.trim()).toBe('function');
    expect(result.status).toBe(0);
  });
});
