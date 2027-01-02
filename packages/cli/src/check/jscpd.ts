import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { op, panic, settle, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { airlockPlacementOf } from '../init/placement.ts';
import { removePath } from '../path-removal.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';

export const JSCPD_DIRS: readonly string[] = Object.freeze(['src', 'airlocks', 'policies']);

export const JSCPD_OUTPUT_DIR = '.be-jscpd';

const REPORT_FILE = 'jscpd-report.json';
const IGNORE = '**/*.spec.ts,**/*.test.ts,**/test/**,**/tests/**,**/*.d.ts,**/node_modules/**';
const TEST_FILE = Object.freeze(/(?:\.(?:spec|test)\.[cm]?[jt]sx?$)|(?:(?:^|\/)tests?\/)|\.d\.ts$/);

export interface JscpdOutcome {
  readonly duplicates: readonly CheckFinding[];
  readonly unavailable: readonly CheckFinding[];
}

interface Side {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

function jscpdCommand(cwd: string): { command: string; args: readonly string[] } {
  for (const root of [join(cwd, 'package.json'), import.meta.url]) {
    const resolved = settleSync(() => createRequire(root).resolve('jscpd/package.json'));
    if (resolved.kind === 'ok') {
      return { command: process.execPath, args: [join(dirname(resolved.value), 'run-jscpd.js')] };
    }
  }
  return { command: 'jscpd', args: [] };
}

function projectPath(roots: readonly string[], name: string): string {
  const flat = (path: string): string => path.split(sep).join('/');
  if (!isAbsolute(name)) return flat(name);
  for (const root of roots) {
    const inside = relative(root, name);
    if (!inside.startsWith('..') && !isAbsolute(inside)) return flat(inside);
  }
  return flat(name);
}

function sideOf(roots: readonly string[], value: unknown): Side | undefined {
  if (!isRecord(value) || typeof value['name'] !== 'string') return undefined;
  const startLoc = value['startLoc'];
  const endLoc = value['endLoc'];
  const lineOf = (loc: unknown, fallback: unknown): number | undefined => {
    if (isRecord(loc) && typeof loc['line'] === 'number') return loc['line'];
    return typeof fallback === 'number' ? fallback : undefined;
  };
  const start = lineOf(startLoc, value['start']);
  const end = lineOf(endLoc, value['end']);
  if (start === undefined || end === undefined) return undefined;
  return { file: projectPath(roots, value['name']), start, end };
}

const place = (side: Side): string => `${side.file}:${String(side.start)}-${String(side.end)}`;

function duplicatesOf(
  roots: readonly string[],
  report: unknown,
): readonly CheckFinding[] | undefined {
  if (!isRecord(report) || !isArray(report['duplicates'])) return undefined;
  const found: CheckFinding[] = [];
  for (const clone of report['duplicates']) {
    if (!isRecord(clone)) continue;
    const first = sideOf(roots, clone['firstFile']);
    const second = sideOf(roots, clone['secondFile']);
    if (first === undefined || second === undefined) continue;
    if (TEST_FILE.test(first.file) || TEST_FILE.test(second.file)) continue;
    const lines =
      typeof clone['lines'] === 'number' ? `${String(clone['lines'])} lines` : 'a block';
    found.push({
      rule: 'jscpd/duplicate',
      file: first.file,
      line: first.start,
      message: `Duplicated code (${lines}): ${place(first)} repeats ${place(second)}. Move the block into one shared function and call it from both places.`,
    });
  }
  return found;
}

const unavailable = (reason: string): JscpdOutcome => ({
  duplicates: [],
  unavailable: [
    {
      rule: 'jscpd/unavailable',
      file: 'package.json',
      message: `The duplicate-code scan did not run (${reason}). Install jscpd in the project (pnpm add -D jscpd) to enable it.`,
    },
  ],
});

const rootsOf = (cwd: string, ports: Ports): Op<readonly string[]> =>
  op('rootsOf')(async (ctx): Promise<readonly string[]> => {
    const real = await ctx.use(settle(op('realPathOfRoot')(async () => ports.fs.realpath?.(cwd))));
    if (real.kind === 'aborted') return panic(real.reason);
    return real.kind === 'ok' && real.value !== undefined ? [cwd, real.value] : [cwd];
  });

export const checkDuplicates = (project: ProjectInfo, ports: Ports): Op<JscpdOutcome> =>
  op('checkDuplicates')(async (ctx): Promise<JscpdOutcome> => {
    const placement = await ctx.use(airlockPlacementOf(project, ports));
    const dirs: string[] = [];
    for (const dir of new Set([
      ...JSCPD_DIRS,
      ...(placement.kind === 'library' ? [placement.folder] : []),
    ])) {
      if (await ports.fs.exists(join(project.cwd, dir))) dirs.push(dir);
    }
    if (dirs.length === 0) return { duplicates: [], unavailable: [] };
    const output = join(project.cwd, JSCPD_OUTPUT_DIR);
    const reportPath = join(output, REPORT_FILE);
    const { command, args } = jscpdCommand(project.cwd);
    try {
      const result = await ports.exec.run(
        command,
        [
          ...args,
          ...dirs,
          '--min-tokens',
          String(CHECK_DEFAULTS.duplicateMinTokens),
          '--min-lines',
          String(CHECK_DEFAULTS.duplicateMinLines),
          '--format',
          'typescript',
          '--ignore',
          IGNORE,
          '--absolute',
          '--silent',
          '--reporters',
          'json',
          '--output',
          output,
        ],
        project.cwd,
        { signal: ctx.signal },
      );
      if (result.code === 127) return unavailable('jscpd not found');
      const report = await ctx.use(
        settle(op('readCloneReport')(async () => ports.fs.readText(reportPath))),
      );
      if (report.kind === 'aborted') return panic(report.reason);
      if (report.kind !== 'ok') {
        return unavailable(`jscpd exited with code ${String(result.code)} and wrote no report`);
      }
      const parsed = settleSync((): unknown => JSON.parse(report.value));
      if (parsed.kind !== 'ok') return unavailable('the jscpd report is not valid JSON');
      const roots = await ctx.use(rootsOf(project.cwd, ports));
      const duplicates = duplicatesOf(roots, parsed.value);
      return duplicates === undefined
        ? unavailable('the jscpd report has an unknown shape')
        : { duplicates, unavailable: [] };
    } finally {
      await removePath(ports, output);
    }
  });
