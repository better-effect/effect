import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

interface Clone {
  readonly first: string;
  readonly firstLines: readonly [number, number];
  readonly second: string;
  readonly secondLines: readonly [number, number];
}

interface Call {
  readonly command: string;
  readonly args: readonly string[];
}

interface Detector {
  readonly ports: Ports;
  readonly jscpdCalls: Call[];
  readonly outputs: string[];
}

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };
const A_TO_B: Clone = {
  first: 'src/a.ts',
  firstLines: [3, 12],
  second: 'src/b.ts',
  secondLines: [20, 29],
};

function argAfter(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index < 0 ? undefined : args[index + 1];
}

function reportOf(dir: string, clones: readonly Clone[]): string {
  const side = (file: string, lines: readonly [number, number]): unknown => ({
    name: join(dir, file),
    start: lines[0],
    end: lines[1],
    startLoc: { line: lines[0], column: 0 },
    endLoc: { line: lines[1], column: 1 },
  });
  return JSON.stringify({
    duplicates: clones.map((clone) => ({
      format: 'typescript',
      lines: clone.firstLines[1] - clone.firstLines[0] + 1,
      tokens: 80,
      firstFile: side(clone.first, clone.firstLines),
      secondFile: side(clone.second, clone.secondLines),
    })),
    statistics: {},
  });
}

type Behaviour =
  | { readonly kind: 'report'; readonly clones: readonly Clone[] }
  | { readonly kind: 'raw'; readonly code: number; readonly text: string | undefined };

function detector(dir: string, behaviour: Behaviour): Detector {
  const jscpdCalls: Call[] = [];
  const outputs: string[] = [];
  const ports: Ports = {
    ...realPorts,
    exec: {
      run: async (command, args, cwd) => {
        if (!args.includes('--min-tokens')) return realPorts.exec.run(command, args, cwd);
        jscpdCalls.push({ command, args });
        const output = argAfter(args, '--output') ?? '';
        outputs.push(output);
        const text = behaviour.kind === 'report' ? reportOf(dir, behaviour.clones) : behaviour.text;
        if (text !== undefined) {
          await mkdir(output, { recursive: true });
          await writeFile(join(output, 'jscpd-report.json'), text);
        }
        return behaviour.kind === 'raw'
          ? { code: behaviour.code, stdout: '', stderr: behaviour.code === 127 ? 'not found' : '' }
          : OK;
      },
    },
  };
  return { ports, jscpdCalls, outputs };
}

const SOURCE = 'export const value = 1;\n';
const SRC_ONLY: Readonly<Record<string, string>> = { 'src/a.ts': SOURCE, 'src/b.ts': SOURCE };

async function run(
  files: Readonly<Record<string, string>>,
  behaviour: Behaviour,
  strict = false,
): Promise<{ result: CheckResult; world: Detector; dir: string }> {
  const dir = await makeProject(files);
  const world = detector(dir, behaviour);
  const result = await promiseOfOp(
    check(await projectInfo(dir), { strict, json: false }, world.ports),
  );
  return { result, world, dir };
}

const one: Behaviour = { kind: 'report', clones: [A_TO_B] };
const jscpdEntries = (result: CheckResult): readonly string[] =>
  [...result.findings, ...result.warnings]
    .filter((entry) => entry.rule.startsWith('jscpd/'))
    .map((entry) => entry.rule);

describe('check jscpd step', () => {
  it(
    '[DL-42 EA-03] the thresholds are named constants',
    async () => {
      const defaults: Readonly<Record<string, unknown>> = { ...CHECK_DEFAULTS };
      expect(defaults['duplicateMinTokens']).toBe(50);
      expect(defaults['duplicateMinLines']).toBe(5);
      const { world } = await run(SRC_ONLY, { kind: 'report', clones: [] });
      const args = world.jscpdCalls[0]?.args ?? [];
      expect(argAfter(args, '--min-tokens')).toBe('50');
      expect(argAfter(args, '--min-lines')).toBe('5');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] a duplicated block gives one finding that names both places',
    async () => {
      const { result } = await run(SRC_ONLY, one);
      const entries = [...result.findings, ...result.warnings].filter(
        (entry) => entry.rule === 'jscpd/duplicate',
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]?.file).toBe('src/a.ts');
      expect(entries[0]?.line).toBe(3);
      expect(entries[0]?.message).toBe(
        'Duplicated code (10 lines): src/a.ts:3-12 repeats src/b.ts:20-29. Move the block into one shared function and call it from both places.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42 Q-LT-21] the duplicate is a warning in the default mode',
    async () => {
      const { result } = await run(SRC_ONLY, one);
      expect(result.findings).toStrictEqual([]);
      expect(result.warnings.map((entry) => entry.rule)).toStrictEqual(['jscpd/duplicate']);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42 Q-LT-21] strict turns the duplicate into an error',
    async () => {
      const { result } = await run(SRC_ONLY, one, true);
      expect(result.findings.map((entry) => entry.rule)).toStrictEqual(['jscpd/duplicate']);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] two duplicated blocks give two entries',
    async () => {
      const second: Clone = {
        first: 'src/c.ts',
        firstLines: [1, 8],
        second: 'src/d.ts',
        secondLines: [4, 11],
      };
      const { result } = await run(SRC_ONLY, { kind: 'report', clones: [A_TO_B, second] });
      expect(jscpdEntries(result)).toStrictEqual(['jscpd/duplicate', 'jscpd/duplicate']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] a project without repeated code is silent',
    async () => {
      const { result, world } = await run(SRC_ONLY, { kind: 'report', clones: [] });
      expect(jscpdEntries(result)).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
      expect(world.jscpdCalls).toHaveLength(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] airlocks and policies are scanned next to src',
    async () => {
      const { world } = await run(
        { ...SRC_ONLY, 'airlocks/x.d.ts': 'export {};\n', 'policies/p.ts': SOURCE },
        { kind: 'report', clones: [] },
      );
      const args = world.jscpdCalls[0]?.args ?? [];
      for (const folder of ['src', 'airlocks', 'policies']) {
        expect(args.some((arg) => arg === folder || arg.endsWith(`/${folder}`))).toBe(true);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] a folder that does not exist is not scanned',
    async () => {
      const { world } = await run(SRC_ONLY, { kind: 'report', clones: [] });
      const args = world.jscpdCalls[0]?.args ?? [];
      expect(args.some((arg) => arg === 'src' || arg.endsWith('/src'))).toBe(true);
      expect(args.some((arg) => /(^|\/)(airlocks|policies)$/.test(arg))).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] with none of the folders the detector is not started',
    async () => {
      const { result, world } = await run({ 'index.ts': SOURCE }, one);
      expect(world.jscpdCalls).toHaveLength(0);
      expect(jscpdEntries(result)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] tests are ignored',
    async () => {
      const withTest: Clone = { ...A_TO_B, second: 'src/a.spec.ts' };
      const { result, world } = await run(
        { ...SRC_ONLY, 'src/a.spec.ts': SOURCE },
        { kind: 'report', clones: [withTest] },
      );
      const ignore = argAfter(world.jscpdCalls[0]?.args ?? [], '--ignore') ?? '';
      expect(ignore).toContain('spec');
      expect(ignore).toContain('test');
      expect(jscpdEntries(result)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42 EA-03] a missing detector is one warning and never an error',
    async () => {
      const { result } = await run(SRC_ONLY, { kind: 'raw', code: 127, text: undefined }, true);
      expect(result.findings).toStrictEqual([]);
      expect(result.warnings.filter((entry) => entry.rule === 'jscpd/unavailable')).toHaveLength(1);
      expect(jscpdEntries(result)).toStrictEqual(['jscpd/unavailable']);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] a detector that fails without a report is one warning',
    async () => {
      const { result } = await run(SRC_ONLY, { kind: 'raw', code: 2, text: undefined });
      expect(result.warnings.map((entry) => entry.rule)).toStrictEqual(['jscpd/unavailable']);
      expect(result.warnings[0]?.message).toBe(
        'The duplicate-code scan did not run (jscpd exited with code 2 and wrote no report). Install jscpd in the project (pnpm add -D jscpd) to enable it.',
      );
      expect(result.findings).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] an unreadable report is one warning',
    async () => {
      const { result } = await run(SRC_ONLY, { kind: 'raw', code: 0, text: 'not json {' });
      expect(result.warnings.map((entry) => entry.rule)).toStrictEqual(['jscpd/unavailable']);
      expect(result.findings).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] the report is removed after the run',
    async () => {
      const { world } = await run(SRC_ONLY, one);
      const output = world.outputs[0] ?? '';
      expect(output).not.toBe('');
      await expect(readFile(join(output, 'jscpd-report.json'), 'utf8')).rejects.toThrow();
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-42] the command prints the duplicate as a warning line',
    async () => {
      const dir = await makeProject(SRC_ONLY);
      const world = detector(dir, one);
      const outcome = await promiseOfOp(runCheckCommand([], await projectInfo(dir), world.ports));
      expect(outcome.exitCode).toBe(0);
      expect(
        outcome.lines.some((line) => line.startsWith('warning: src/a.ts:3: jscpd/duplicate')),
      ).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
