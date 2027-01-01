import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { NamedError, panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { main } from '../src/main.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  AGENT_ARGS,
  AGENT_TEST_TIMEOUT_MS,
  BOTH_PRESETS,
  FIXED_SOURCE,
  LATE_SOURCE,
  STRICT_ONLY,
  agentHooks,
  dogfoodLine,
  drive,
  expectNoCheckout,
  fixBatch,
  gitProject,
  head,
  interceptingPorts,
  lateFiles,
  lateName,
  pathWith,
  quickPorts,
  runAgent,
  scriptedHarness,
  status,
} from './support/fix-agent-fixtures.ts';
import { FIXTURE_TSCONFIG, cleanupProjects, writeTree } from './support/project.ts';

afterAll(cleanupProjects);

class WorkspaceProbeError extends NamedError('WorkspaceProbeError')<{
  readonly message: string;
}> {}

const WORKSPACE = 'pnpm-workspace.yaml';

const MANIFEST = "packages:\n  - 'packages/*'\n";

const MARKER: Readonly<Record<string, string>> = Object.freeze({
  'node_modules/example/index.js': 'export {};\n',
});

const MEMBER: Readonly<Record<string, string>> = Object.freeze({
  'packages/app/package.json': '{"name":"app","dependencies":{"@better-effect/core":"1.0.0"}}',
  'packages/app/tsconfig.json': FIXTURE_TSCONFIG,
  'packages/app/src/f01.ts': LATE_SOURCE,
});

const NOTICE =
  'check --fix: the agent cannot reliably run scoped lint and tests with pnpm in this checkout. ' +
  'Dependencies are linked when present and the sandbox may block direct commands. ' +
  'Stay in scope. Do not install dependencies or change project settings to run checks.';

const PROBE_FAILED = 'workspace probe failed';

const WARNING_FAILED = 'warning failed';

function withDrop(
  counts: readonly [number, number, number, number],
  presets: typeof STRICT_ONLY | typeof BOTH_PRESETS,
  reason: string,
): string {
  return dogfoodLine(counts, presets).replace(' presets=', ` dropped="${reason}" presets=`);
}

function noticeLines(text: string): readonly string[] {
  return text.split('\n').filter((line) => line === NOTICE);
}

describe('check --fix in a pnpm workspace', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  it('[AGPN-01] warns before the harness and the batch when dependencies are linked', async () => {
    const events: string[] = [];
    const { outcome, requests } = await drive({
      files: { ...lateFiles(1), [WORKSPACE]: MANIFEST },
      scope: [lateName(1)],
      prepare: async (dir) => writeTree(dir, MARKER),
      hooks: () => ({ warn: (line: string) => void events.push(line) }),
      act: async (request) => {
        events.push('agent');
        const entry = await lstat(join(request.repo, 'node_modules'));
        events.push(entry.isSymbolicLink() ? 'linked' : 'directory');
        await fixBatch(request);
      },
    });
    expect(events).toStrictEqual([NOTICE, 'agent', 'linked']);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.batch?.split('\n')[0]).toBe(NOTICE);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 0, 1, 0], STRICT_ONLY));
  });

  it('[AGPN-02] reports the scope drop on the last line and keeps the original tree', async () => {
    const reason = 'outside the scope: tools/project.json';
    const { base, dir, requests, outcome } = await drive({
      files: { ...lateFiles(1), [WORKSPACE]: MANIFEST, 'tools/project.json': '{}\n' },
      scope: [lateName(1)],
      act: async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, { 'tools/project.json': '{"changed":true}\n' });
      },
    });
    const stopped = outcome.lines.find((line) => line.startsWith('check --fix: batch 1 stopped:'));
    expect(stopped).toBe(`check --fix: batch 1 stopped: ${reason}`);
    expect([outcome.exitCode, head(dir), status(dir)]).toStrictEqual([1, base, '']);
    expectNoCheckout(dir, requests);
    expect(outcome.lines.at(-1)).toBe(withDrop([1, 0, 0, 1], BOTH_PRESETS, `batch 1: ${reason}`));
  });

  it('[AGPN-03] finds a workspace marker above a member with nothing installed', async () => {
    const dir = await gitProject({ [WORKSPACE]: MANIFEST, ...MEMBER });
    const { harness, requests } = scriptedHarness();
    const outcome = await runAgent(
      join(dir, 'packages/app'),
      [...AGENT_ARGS, lateName(1)],
      await agentHooks(harness),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.batch?.split('\n')[0]).toBe(NOTICE);
    expect(outcome.lines.filter((line) => line === NOTICE)).toStrictEqual([NOTICE]);
    expect(outcome.exitCode).toBe(0);
  });

  it('[AGPN-04] [regression] linking alone does not give a pnpm warning', async () => {
    const warnings: string[] = [];
    const { requests, outcome } = await drive({
      files: { ...lateFiles(1), [`${WORKSPACE}.bak`]: MANIFEST },
      prepare: async (dir) => writeTree(dir, MARKER),
      hooks: () => ({ warn: (line: string) => void warnings.push(line) }),
    });
    expect(warnings).toStrictEqual([]);
    expect(requests).toHaveLength(1);
    expect(noticeLines(requests[0]?.batch ?? '')).toStrictEqual([]);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 0, 1, 0], STRICT_ONLY));
  });

  it('[AGPN-05] [regression] no work means no warning', async () => {
    const warnings: string[] = [];
    const { requests, text } = await drive({
      files: { [lateName(1)]: FIXED_SOURCE, [WORKSPACE]: MANIFEST },
      hooks: () => ({ warn: (line: string) => void warnings.push(line) }),
    });
    expect([requests, warnings]).toStrictEqual([[], []]);
    expect(noticeLines(text)).toStrictEqual([]);
  });

  it('[AGPN-06] an unreadable workspace marker stops the agent with the cause', async () => {
    const { outcome, requests } = await drive({
      ports: () => ({
        ...quickPorts,
        fs: {
          ...quickPorts.fs,
          exists: async (path) =>
            path.endsWith(WORKSPACE)
              ? Promise.reject(new WorkspaceProbeError({ message: PROBE_FAILED }))
              : quickPorts.fs.exists(path),
        },
      }),
    });
    expect(outcome.lines).toStrictEqual([`better-effect check: internal error: ${PROBE_FAILED}`]);
    expect([outcome.exitCode, requests]).toStrictEqual([7, []]);
  });

  it('[AGPN-07] the command writes to stderr before invoking the agent program', async () => {
    const dir = await gitProject({ ...lateFiles(1), [WORKSPACE]: MANIFEST });
    const events: string[] = [];
    const finding = { file: lateName(1), line: 1, rule: 'CK-01', message: 'left' };
    const stdout = JSON.stringify({
      presets: BOTH_PRESETS.split('+'),
      findings: [finding],
    });
    const ports = interceptingPorts(async (call) => {
      if (call.args.includes('--format=json')) {
        return Promise.resolve({ code: 1, stdout, stderr: '' });
      }
      if (call.command !== 'codex') return Promise.resolve(undefined);
      events.push('codex');
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    });
    const code = await valueOfOp(
      main(['check', '--fix', '--yes', '--agent=codex', lateName(1)], {
        ...ports,
        cwd: dir,
        env: await pathWith(['codex']),
        err: (line) => void events.push(line),
        out: () => void events.push('report'),
      }),
    );
    expect(events).toStrictEqual([`${NOTICE}\n`, 'codex', 'report']);
    expect(code).toBe(1);
  });

  it('[AGPN-08] [regression] a harness error that names scope adds no drop', async () => {
    const phrase = 'outside the scope: tools/project.json';
    const { outcome } = await drive({
      act: async () => Promise.reject(new WorkspaceProbeError({ message: phrase })),
    });
    const stopped = outcome.lines.find((line) => line.startsWith('check --fix: batch 1 stopped:'));
    expect(stopped).toBe(`check --fix: batch 1 stopped: agent failed: ${phrase}`);
    expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 0, 0, 1], BOTH_PRESETS));
  });

  it('[AGPN-09] a failed warning stops the run before the first batch', async () => {
    const { outcome, requests, dir, base } = await drive({
      files: { ...lateFiles(1), [WORKSPACE]: MANIFEST },
      hooks: () => ({
        warn: () => panic(new WorkspaceProbeError({ message: WARNING_FAILED })),
      }),
    });
    expect(outcome.lines).toStrictEqual([`better-effect check: internal error: ${WARNING_FAILED}`]);
    expect([outcome.exitCode, requests, head(dir)]).toStrictEqual([7, [], base]);
    expectNoCheckout(dir);
  });

  it('[AGPN-10] a path outside the member is quoted on the summary line', async () => {
    const dir = await gitProject({
      ...MEMBER,
      'packages/other app/settings.json': '{}\n',
    });
    const base = head(dir);
    const { harness } = scriptedHarness(async (request) =>
      writeTree(request.repo, { '../other app/settings.json': '{"changed":true}\n' }),
    );
    const outcome = await runAgent(
      join(dir, 'packages/app'),
      AGENT_ARGS,
      await agentHooks(harness),
    );
    const reason = 'batch 1: outside the scope: ../other app/settings.json';
    expect(outcome.lines.at(-1)).toBe(withDrop([1, 0, 0, 1], BOTH_PRESETS, reason));
    expect([outcome.exitCode, head(dir), status(dir)]).toStrictEqual([1, base, '']);
  });
});
