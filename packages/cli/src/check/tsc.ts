import { causeOf, op, panic, run, settle } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { errorMessage, isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { dirname, join, resolve, win32 } from 'node:path';
import { parseConfigFileTextToJson } from 'typescript';
import { checkCompilerFlags, parseTscOutput, relativeFile, tscCommand } from '../repair.ts';
import type { ExecResult, Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';
import { DEFAULT_LANE_TIMEOUT, EMPTY_LANE } from './lanes.ts';
import type { CheckLane, LaneContext, LaneOutcome } from './lanes.ts';

export const TSC_RULE_PREFIX = 'tsc/';

export const TSC_FAILED_RULE = 'tsc/failed';

export const TSC_OUTPUT_LIMIT = 64 * 1024 * 1024;

export const TSC_OUTPUT_MESSAGE = 'exec.run gave no text for the output of tsc';

export interface TscRun {
  readonly config: string;
  readonly result: ExecResult;
}

async function compiled(
  exec: Ports['exec'],
  [command, args, cwd]: readonly [string, readonly string[], string],
  signal: AbortSignal,
): Promise<Result<ExecResult, never>> {
  return run(
    op('compileConfig')(async () =>
      exec.run(command, args, cwd, {
        signal,
        timeout: DEFAULT_LANE_TIMEOUT,
        maxBuffer: TSC_OUTPUT_LIMIT,
      }),
    ),
  );
}

export const tscLane: CheckLane = Object.freeze({
  id: 'tsc',
  run: (context: LaneContext) =>
    op('tscLane')(async (ctx): Promise<LaneOutcome> => {
      const { project, ports } = context;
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
      const flags = await checkCompilerFlags(command.args[0]);
      for (const config of configs.configs) {
        const result = await compiled(
          exec,
          [command.command, [...command.args, ...flags, '-p', config], cwd],
          ctx.signal,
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

interface ConfigRead {
  readonly compile: boolean;
  readonly references: readonly string[];
  readonly failure: CheckFinding | undefined;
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
  const references: unknown = config['references'];
  if (references === undefined || references === null) return { paths: [], invalid: false };
  if (!isArray(references)) return { paths: [], invalid: true };
  const paths: string[] = [];
  for (const entry of references) {
    if (!isRecord(entry) || !isString(entry['path'])) return { paths: [], invalid: true };
    paths.push(entry['path']);
  }
  return { paths, invalid: false };
};

const configRead = (path: string, printed: string, fs: Ports['fs']) =>
  op('configRead')(async (ctx): Promise<ConfigRead> => {
    const text = await ctx.use(settle(op('readConfigText')(async () => fs.readText(path))));
    if (text.kind === 'aborted') return panic(text.reason);
    const value: unknown = text.kind === 'ok' ? text.value : undefined;
    if (text.kind !== 'ok' || !isString(value)) {
      const cause = text.kind === 'ok' ? 'readText gave no text' : errorMessage(causeOf(text));
      return {
        compile: false,
        references: [],
        failure: failed(printed, `the config could not be read (${cause})`),
      };
    }
    const parsed = parseConfigFileTextToJson(path, value);
    if (parsed.error !== undefined) {
      return {
        compile: true,
        references: [],
        failure: failed(printed, 'the references of the config could not be read'),
      };
    }
    const refs = referencesOf(parsed.config);
    if (refs.invalid) {
      return {
        compile: true,
        references: [],
        failure: failed(printed, 'the references of the config could not be read'),
      };
    }
    return { compile: true, references: refs.paths, failure: undefined };
  });

const readConfigs = (cwd: string, tsconfig: string, fs: Ports['fs']) =>
  op('readConfigs')(async (ctx): Promise<ConfigList> => {
    const root = resolve(cwd, tsconfig);
    const names = new Map<string, string>([[root, tsconfig]]);
    const configs: string[] = [];
    const failures: CheckFinding[] = [];
    for (const [path, printed] of names) {
      const read = await ctx.use(configRead(path, printed, fs));
      if (read.compile) configs.push(printed);
      if (read.failure !== undefined) failures.push(read.failure);
      for (const reference of read.references) {
        const normalized = reference.replaceAll('\\', '/');
        const target = normalized.endsWith('.json')
          ? normalized
          : join(normalized, 'tsconfig.json');
        const resolved = resolve(dirname(path), target);
        if (!names.has(resolved)) {
          names.set(resolved, projectFile(cwd, resolved));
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
    const { code, stdout, stderr, stopped } = result;
    if (!isString(stdout) || !isString(stderr)) return panic(new TypeError(TSC_OUTPUT_MESSAGE));
    const text = `${stdout}\n${stderr}`.replaceAll(
      /^error TS(\d+): (.*)$/gmu,
      (_line, diagnosticCode: string, message: string) =>
        `${config}(0,0): error TS${diagnosticCode}: ${message}`,
    );
    const found = parseTscOutput(text);
    for (const diagnostic of found) {
      diagnostics.push({
        ...diagnostic,
        file: diagnostic.line === 0 ? config : projectFile(cwd, diagnostic.file),
        message: diagnostic.message.replaceAll(/\s*\n\s*/gu, ' '),
      });
    }
    if (stopped !== undefined) {
      failures.push(failed(config, `tsc timed out after ${String(DEFAULT_LANE_TIMEOUT)} ms`));
    } else if (code !== 0 && found.length === 0) {
      const first = `${stdout}\n${stderr}`.split(/\r?\n/u).find((line) => line.length > 0);
      failures.push(failed(config, `tsc exited with code ${String(code)}`, first));
    }
  }
  const sorted = diagnostics.toSorted((left, right) => {
    if (left.file < right.file) return -1;
    if (left.file > right.file) return 1;
    const byLine = left.line - right.line;
    if (byLine !== 0) return byLine;
    const byColumn = left.column - right.column;
    return byColumn !== 0 ? byColumn : left.code - right.code;
  });
  const seen = new Set<string>();
  const unique = sorted.filter((diagnostic) => {
    const key = JSON.stringify([
      diagnostic.file,
      diagnostic.line,
      diagnostic.column,
      diagnostic.code,
      diagnostic.message,
    ]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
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
