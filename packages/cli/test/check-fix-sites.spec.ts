import { execFileSync } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import { LEFT_NOT_ALLOW_LISTED } from '../src/check/fix-sites.ts';
import { nodeExec } from '../src/airlocks/node.ts';
import type { PolishHarness, PolishRequest } from '../src/polish.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import {
  usePipelineTimeout,
  awaitSource,
  cleanupProjects,
  fixtureProject,
  rewrite,
} from './support/check-fix-sites.ts';
import { makeProject, projectInfo, readFileText, realPorts } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

usePipelineTimeout();

afterAll(cleanupProjects);

const FILE = 'test/a.spec.ts';
const NO_FIXES = 'check --fix: no mechanical fixes';

function siteAt(line: number, outcome: string): string {
  return `check --fix: ${FILE}:${String(line)} @typescript-eslint/require-await: ${outcome}`;
}

const MECHANICAL = 'mechanical (allow-list)';
const NOT_LISTED = `left for the agent: ${LEFT_NOT_ALLOW_LISTED}`;

async function checkReport(dir: string): Promise<readonly string[]> {
  const outcome = await promiseOfOp(runCheckCommand([], await projectInfo(dir), realPorts));
  return outcome.lines;
}

const TWO_AND_TWO = awaitSource('async () => 1').replace(
  'export { imported, counter };',
  [
    'export const b = op(`b`)(async () => value);',
    'export const c = op(`c`)(async () => make());',
    'export const d = op(`d`)(async () => counter);',
    'export { imported, counter };',
  ].join('\n'),
);

const AGENT_TEST_TIMEOUT_MS = 300_000;

const FIXTURE_GIT_CONFIG =
  '[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[commit]\n\tgpgsign = false\n';

const NO_DUPLICATE_SCAN: ExecResult = { code: 127, stdout: '', stderr: '' };

const quickPorts: Ports = {
  ...realPorts,
  exec: {
    run: async (command, args, cwd) =>
      args[0]?.endsWith('run-jscpd.js') === true
        ? NO_DUPLICATE_SCAN
        : nodeExec.run(command, args, cwd),
  },
};

const MECHANICAL_AND_LEFT = awaitSource('async () => 1').replace(
  'export { imported, counter };',
  ['export const b = op(`b`)(async () => make());', 'export { imported, counter };'].join('\n'),
);

function git(dir: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
}

async function agentProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await fixtureProject({ '.gitignore': 'node_modules/\nbe-check.jsonl\n', ...files });
  git(dir, 'init', '-q', '-b', 'main');
  await appendFile(join(dir, '.git', 'config'), FIXTURE_GIT_CONFIG);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  return dir;
}

function recordingHarness(): { readonly harness: PolishHarness; readonly batches: string[] } {
  const batches: string[] = [];
  const harness: PolishHarness = {
    name: 'claude-code',
    promptFile: 'built-in:scripted',
    promptHash: 'scripted',
    version: async () => Promise.resolve('1.0.0'),
    fix: async (request: PolishRequest) => {
      batches.push(request.batch);
      return Promise.resolve();
    },
  };
  return { harness, batches };
}

const USER_EDIT = '// user edit\n';

describe('check --fix: site lines and agent step', () => {
  it('[CFP-01] prints fixed lines first, then one line per site in file and line order', async () => {
    const dir = await fixtureProject({ [FILE]: TWO_AND_TWO });
    const { lines } = await rewrite(dir, FILE);
    expect(lines).toStrictEqual([
      `fixed: ${FILE} (require-await)`,
      siteAt(13, MECHANICAL),
      siteAt(14, MECHANICAL),
      siteAt(15, NOT_LISTED),
      siteAt(16, NOT_LISTED),
      ...(await checkReport(dir)),
    ]);
  });

  it('[CFP-02] prints no mechanical fixes first when every site is left', async () => {
    const original = awaitSource('async () => make()');
    const dir = await fixtureProject({ [FILE]: original });
    const { lines, text } = await rewrite(dir, FILE);
    expect(text).toBe(original);
    expect(lines).toStrictEqual([NO_FIXES, siteAt(13, NOT_LISTED), ...(await checkReport(dir))]);
  });

  it('[CFP-03] asks with the producer require-await and writes nothing on another answer', async () => {
    const original = awaitSource('async () => 1');
    const dir = await fixtureProject({ [FILE]: original });
    const questions: string[] = [];
    const outcome = await promiseOfOp(
      runCheckCommand(['--fix'], await projectInfo(dir), realPorts, {
        interaction: {
          interactive: true,
          ask: async (question) => {
            questions.push(question);
            return Promise.resolve('n');
          },
        },
      }),
    );
    expect(questions.join('\n')).toContain('require-await');
    expect(outcome.lines.join('\n')).not.toContain('fixed:');
    expect(await readFileText(dir, FILE)).toBe(original);
  });

  it('[CFP-04] offers only the named test file and leaves the others untouched', async () => {
    const other = awaitSource('async () => 2');
    const dir = await fixtureProject({
      [FILE]: awaitSource('async () => 1'),
      'test/other.spec.ts': other,
    });
    const reads: string[] = [];
    const ports: Ports = {
      ...realPorts,
      fs: {
        ...realPorts.fs,
        readText: async (path) => {
          reads.push(path);
          return realPorts.fs.readText(path);
        },
      },
    };
    const readBeforeAnswer: string[] = [];
    const outcome = await promiseOfOp(
      runCheckCommand(['--fix', FILE], await projectInfo(dir), ports, {
        interaction: {
          interactive: true,
          ask: async () => {
            readBeforeAnswer.push(...reads);
            return Promise.resolve('y');
          },
        },
      }),
    );
    expect(await readFileText(dir, FILE)).toContain('Promise.resolve(1)');
    expect(readBeforeAnswer.some((path) => path.endsWith('a.spec.ts'))).toBe(true);
    expect(readBeforeAnswer.filter((path) => path.endsWith('other.spec.ts'))).toHaveLength(1);
    expect(outcome.lines).toStrictEqual([
      `fixed: ${FILE} (require-await)`,
      siteAt(13, MECHANICAL),
      ...(await checkReport(dir)),
    ]);
    expect(await readFileText(dir, 'test/other.spec.ts')).toBe(other);
  });

  it(
    '[CFP-05] the batch names the left site and the final counts include every site found',
    async () => {
      const dir = await agentProject({ [FILE]: MECHANICAL_AND_LEFT });
      const { harness, batches } = recordingHarness();
      const bin = await makeProject({ claude: '', codex: '' });
      const outcome = await promiseOfOp(
        runCheckCommand(['--fix', '--yes', '--agent=claude'], await projectInfo(dir), quickPorts, {
          harness,
          env: { PATH: bin },
        }),
      );
      expect(batches.join('\n')).toMatch(/test\/a\.spec\.ts:14: /);
      const counts =
        /DOGFOOD findings=(\d+) fixed-by-tool=(\d+) fixed-by-agent-step=(\d+) left=(\d+) presets=\S+$/.exec(
          outcome.lines.at(-1) ?? '',
        );
      const [findings, byTool, byAgent, left] = (counts?.slice(1) ?? []).map(Number);
      expect(findings).toBe((byTool ?? 0) + (byAgent ?? 0) + (left ?? 0));
      expect(byTool).toBeGreaterThanOrEqual(1);
      expect(left).toBeGreaterThanOrEqual(1);
      expect(findings).toBeGreaterThanOrEqual(2);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it('[CFP-06] [regression] check alone does not report sites', async () => {
    const dir = await fixtureProject({ [FILE]: awaitSource('async () => 1') });
    const outcome = await promiseOfOp(runCheckCommand([], await projectInfo(dir), realPorts));
    expect(outcome.lines.join('\n')).not.toContain('require-await');
  });

  it('[CFP-07] [regression] a project with no test file prints no site line', async () => {
    const dir = await fixtureProject({ 'src/a.ts': 'export const a = 1;\n' });
    const { lines } = await rewrite(dir, 'src/a.ts');
    expect(lines[0]).toBe(NO_FIXES);
    expect(lines.filter((line) => line.startsWith('check --fix:'))).toStrictEqual([NO_FIXES]);
  });

  it('[CFP-08] a file changed after the fixes were computed is not written', async () => {
    const original = awaitSource('async () => 1');
    const dir = await fixtureProject({ [FILE]: original });
    const outcome = await promiseOfOp(
      runCheckCommand(['--fix'], await projectInfo(dir), realPorts, {
        interaction: {
          interactive: true,
          ask: async () => {
            await appendFile(join(dir, FILE), USER_EDIT);
            return 'y';
          },
        },
      }),
    );
    expect(await readFileText(dir, FILE)).toBe(`${original}${USER_EDIT}`);
    expect(outcome.lines[0]).toBe(
      `check --fix: ${FILE} changed after the fixes were computed; no files changed. Run better-effect check --fix again.`,
    );
  });
});
