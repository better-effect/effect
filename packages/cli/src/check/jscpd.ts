import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

/** Folders the duplicate scan reads, relative to the project root. */
export const JSCPD_DIRS: readonly string[] = ['src', 'airlocks', 'policies'];

/** Folder (below the project root) that holds the detector's report during one run. */
export const JSCPD_OUTPUT_DIR = '.be-jscpd';

const REPORT_FILE = 'jscpd-report.json';
const IGNORE = '**/*.spec.ts,**/*.test.ts,**/test/**,**/tests/**,**/*.d.ts,**/node_modules/**';
const TEST_FILE = /(?:\.(?:spec|test)\.[cm]?[jt]sx?$)|(?:(?:^|\/)tests?\/)|\.d\.ts$/;

/** Duplicates found by the detector and the findings made of them. */
export interface JscpdOutcome {
  readonly duplicates: readonly CheckFinding[];
  /** One `jscpd/unavailable` entry when the detector could not give a result. */
  readonly unavailable: readonly CheckFinding[];
}

interface Side {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The detector's own entry when it resolves from the project or from this CLI, else the `jscpd` command. */
function jscpdCommand(cwd: string): { command: string; args: readonly string[] } {
  for (const root of [join(cwd, 'package.json'), import.meta.url]) {
    try {
      const manifest = createRequire(root).resolve('jscpd/package.json');
      return { command: process.execPath, args: [join(dirname(manifest), 'run-jscpd.js')] };
    } catch {
      continue;
    }
  }
  return { command: 'jscpd', args: [] };
}

/** Project-relative path with `/` separators; handles a root that the detector saw through a symlink. */
function projectPath(cwd: string, name: string): string {
  const flat = (path: string): string => path.split(sep).join('/');
  if (!isAbsolute(name)) return flat(name);
  const inside = relative(cwd, name);
  if (!inside.startsWith('..') && !isAbsolute(inside)) return flat(inside);
  const parts = flat(name).split('/');
  for (let index = parts.length - 2; index >= 0; index -= 1) {
    if (parts[index] === basename(cwd) && JSCPD_DIRS.includes(parts[index + 1] ?? '')) {
      return parts.slice(index + 1).join('/');
    }
  }
  return flat(name);
}

function sideOf(cwd: string, value: unknown): Side | undefined {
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
  return { file: projectPath(cwd, value['name']), start, end };
}

const place = (side: Side): string => `${side.file}:${String(side.start)}-${String(side.end)}`;

function duplicatesOf(cwd: string, report: unknown): readonly CheckFinding[] | undefined {
  if (!isRecord(report) || !Array.isArray(report['duplicates'])) return undefined;
  const found: CheckFinding[] = [];
  for (const clone of report['duplicates'] as readonly unknown[]) {
    if (!isRecord(clone)) continue;
    const first = sideOf(cwd, clone['firstFile']);
    const second = sideOf(cwd, clone['secondFile']);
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

/** Step 5a: runs jscpd on `src`, `airlocks` and `policies` (those that exist) and turns each clone into a `jscpd/duplicate` entry. */
export async function checkDuplicates(project: ProjectInfo, ports: Ports): Promise<JscpdOutcome> {
  const dirs: string[] = [];
  for (const dir of JSCPD_DIRS) {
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
    );
    if (result.code === 127) return unavailable('jscpd not found');
    let text: string;
    try {
      text = await ports.fs.readText(reportPath);
    } catch {
      return unavailable(`jscpd exited with code ${String(result.code)} and wrote no report`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return unavailable('the jscpd report is not valid JSON');
    }
    const duplicates = duplicatesOf(project.cwd, parsed);
    return duplicates === undefined
      ? unavailable('the jscpd report has an unknown shape')
      : { duplicates, unavailable: [] };
  } finally {
    await ports.fs.remove(output).catch(() => undefined);
  }
}
