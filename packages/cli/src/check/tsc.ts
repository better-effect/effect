import { causeOf, op, panic } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { errorMessage, isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { devNull } from 'node:os';
import { dirname, join, resolve, win32 } from 'node:path';
import { parseConfigFileTextToJson } from 'typescript';
import { parseTscOutput, relativeFile, tscCommand } from '../repair.ts';
import type { ExecResult, Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';
import { DEFAULT_LANE_TIMEOUT, EMPTY_LANE } from './lanes.ts';
import type { CheckLane, LaneOutcome } from './lanes.ts';

export const TSC_RULE_PREFIX = 'tsc/';

export const TSC_FAILED_RULE = 'tsc/failed';

export const TSC_FLAGS: readonly string[] = Object.freeze([
  '--noEmit',
  '--pretty',
  'false',
  '--incremental',
  '--tsBuildInfoFile',
  devNull,
]);

export const TSC_OUTPUT_LIMIT = 64 * 1024 * 1024;

export const TSC_OUTPUT_MESSAGE = 'exec.run gave no text for the output of tsc';

export interface TscRun {
  readonly config: string;
  readonly result: ExecResult;
}

export const tscLane: CheckLane = Object.freeze({
  id: 'tsc',
  run: ({ project, ports }) =>
    op('tscLane')(async (ctx): Promise<LaneOutcome> => {
      const cwd: unknown = project.cwd;
      const tsconfig: unknown = project.tsconfig;
      const exec = ports.exec;
      const fs = ports.fs;
      if (!isString(cwd)) return panic(new TypeError('project.cwd must be a string'));
      if (!isString(tsconfig)) return panic(new TypeError('project.tsconfig must be a string'));
      const configPath = resolve(cwd, tsconfig);
      const existsValue: unknown = await fs.exists(configPath);
      if (typeof existsValue !== 'boolean')
        return panic(new TypeError(`fs.exists gave no boolean for ${configPath}`));
      if (!existsValue) return EMPTY_LANE;
      const configs = await ctx.use(readConfigs(cwd, tsconfig, fs));
      const runs: TscRun[] = [];
      const stopped: CheckFinding[] = [];
      const command = await tscCommand(cwd);
      for (const config of configs.configs) {
        const result = await attempt(() =>
          exec.run(command.command, [...command.args, ...TSC_FLAGS, '-p', config], cwd, {
            signal: ctx.signal,
            timeout: DEFAULT_LANE_TIMEOUT,
            maxBuffer: TSC_OUTPUT_LIMIT,
          }),
        );
        if (result.kind === 'ok') {
          runs.push({ config, result: result.value });
        } else if (ctx.signal.aborted) {
          stopped.push(failed(config, 'the check was stopped'));
          break;
        } else {
          return panic(causeOf(result));
        }
      }
      return {
        findings: [...tscFindings(cwd, runs), ...stopped, ...configs.failures],
        warnings: [],
        files: 0,
      };
    }),
});

interface ConfigList {
  readonly configs: readonly string[];
  readonly failures: readonly CheckFinding[];
}

const failed = (config: string, reason: string, firstLine?: string): CheckFinding => ({
  rule: TSC_FAILED_RULE,
  file: config,
  message: `The project was not type-checked: ${reason}.${
    firstLine === undefined ? '' : ` First output line: ${firstLine}.`
  } Run tsc --noEmit -p ${config} to see the cause.`,
});

const referencesOf = (
  config: unknown,
): { readonly paths: readonly string[]; readonly invalid: boolean } => {
  if (!isRecord(config)) return { paths: [], invalid: true };
  const references: unknown = config.references;
  if (references === undefined || references === null) return { paths: [], invalid: false };
  if (!isArray(references)) return { paths: [], invalid: true };
  const paths: string[] = [];
  for (const entry of references) {
    if (!isRecord(entry) || !isString(entry.path)) return { paths: [], invalid: true };
    paths.push(entry.path);
  }
  return { paths, invalid: false };
};

const readConfigs = (cwd: string, tsconfig: string, fs: Ports['fs']) =>
  op('readConfigs')(async (): Promise<ConfigList> => {
    const root = resolve(cwd, tsconfig);
    const names = new Map<string, string>([[root, tsconfig]]);
    const configs: string[] = [];
    const failures: CheckFinding[] = [];
    const visited = new Set<string>();
    while (true) {
      const next = [...names].find(([path]) => !visited.has(path));
      if (next === undefined) break;
      const [path, printed] = next;
      visited.add(path);
      const text = await attempt(() => fs.readText(path));
      const value: unknown = text.kind === 'ok' ? text.value : undefined;
      if (text.kind !== 'ok' || !isString(value)) {
        const cause = text.kind === 'ok' ? 'readText gave no text' : errorMessage(causeOf(text));
        failures.push(failed(printed, `the config could not be read (${cause})`));
        continue;
      }
      configs.push(printed);
      const parsed = parseConfigFileTextToJson(path, value);
      const refs =
        parsed.error === undefined ? referencesOf(parsed.config) : { paths: [], invalid: true };
      if (refs.invalid) {
        failures.push(failed(printed, 'the references of the config could not be read'));
        continue;
      }
      for (const reference of refs.paths) {
        const target = reference.endsWith('.json')
          ? join(dirname(path), reference)
          : join(dirname(path), reference, 'tsconfig.json');
        const resolved = resolve(target);
        if (!names.has(resolved)) {
          names.set(resolved, relativeFile({ cwd }, resolved));
        }
      }
    }
    return { configs, failures };
  });

const projectFile = (cwd: string, file: string): string => {
  if (!/^[A-Za-z]:[\\/]/u.test(cwd)) return relativeFile({ cwd }, file);
  const resolved = win32.resolve(cwd, file);
  const relative = win32.relative(cwd, resolved);
  if (relative === '' || /^[A-Za-z]:/u.test(relative)) return file;
  return relative.replaceAll('\\', '/');
};

export const tscFindings = (cwd: string, runs: readonly TscRun[]): readonly CheckFinding[] => {
  const diagnostics: {
    readonly file: string;
    readonly line: number;
    readonly column: number;
    readonly code: number;
    readonly message: string;
  }[] = [];
  const failures: CheckFinding[] = [];
  for (const { config, result } of runs) {
    const stdout: unknown = result.stdout;
    const stderr: unknown = result.stderr;
    if (!isString(stdout) || !isString(stderr)) return panic(new TypeError(TSC_OUTPUT_MESSAGE));
    const text = `${stdout}\n${stderr}`.replace(
      /^error TS(\d+): (.*)$/gmu,
      (_line, code: string, message: string) => `${config}(0,0): error TS${code}: ${message}`,
    );
    const found = parseTscOutput(text);
    for (const diagnostic of found) {
      diagnostics.push({
        ...diagnostic,
        file: diagnostic.line === 0 ? config : projectFile(cwd, diagnostic.file),
        message: diagnostic.message.replace(/\s*\n\s*/gu, ' '),
      });
    }
    if (result.stopped === 'timeout') {
      failures.push(failed(config, `tsc timed out after ${String(DEFAULT_LANE_TIMEOUT)} ms`));
    } else if (result.code !== 0 && found.length === 0) {
      const first = `${stdout}\n${stderr}`.split(/\r?\n/u).find((line) => line.length > 0);
      failures.push(failed(config, `tsc exited with code ${String(result.code)}`, first));
    }
  }
  diagnostics.sort((left, right) => {
    if (left.file < right.file) return -1;
    if (left.file > right.file) return 1;
    return left.line - right.line || left.column - right.column || left.code - right.code;
  });
  const unique = diagnostics.filter((diagnostic, index) => {
    const prior = diagnostics[index - 1];
    return (
      prior === undefined ||
      prior.file !== diagnostic.file ||
      prior.line !== diagnostic.line ||
      prior.column !== diagnostic.column ||
      prior.code !== diagnostic.code ||
      prior.message !== diagnostic.message
    );
  });
  const typed = unique.map((diagnostic): CheckFinding => {
    const typeErrorNext =
      diagnostic.code === 6305
        ? 'Build the referenced projects with tsc --build, then run the check again.'
        : 'Fix the type error; the compiler is the source of truth.';
    const noFileNext =
      diagnostic.code === 6305
        ? 'Build the referenced projects with tsc --build, then run the check again.'
        : 'Fix the tsconfig, then run the check again.';
    return {
      rule: `${TSC_RULE_PREFIX}TS${String(diagnostic.code)}`,
      file: diagnostic.file,
      ...(diagnostic.line === 0 ? {} : { line: diagnostic.line }),
      message:
        diagnostic.line === 0
          ? `${diagnostic.message} ${noFileNext}`
          : `${diagnostic.message} (column ${String(diagnostic.column)}). ${typeErrorNext}`,
    };
  });
  return [...typed, ...failures];
};
