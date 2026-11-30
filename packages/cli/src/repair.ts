import { createRequire } from 'node:module';
import { isAbsolute, join, relative, sep } from 'node:path';
import { writeAtomic } from './atomic-write.ts';
import type { Ports } from './ports.ts';
import { fixSpecs, fixUnknownFailure } from './repair-fixes.ts';
import type { FixContext } from './repair-fixes.ts';
import type { ProjectInfo, TsDiagnostic } from './types.ts';

/** Upper bound of repair rounds. */
export const MAX_REPAIR_ROUNDS = 5;

/** Outcome of the repair loop. */
export interface RepairResult {
  /** Rounds in which at least one fix was written. */
  readonly rounds: number;
  /** Files rewritten by the loop, relative to the project root. */
  readonly changedFiles: readonly string[];
  /** Diagnostics still present after the last round; empty means the project type-checks. */
  readonly remaining: readonly TsDiagnostic[];
  /** Sites rewritten with the catch-all `UnknownFailure` classifier after the rounds ran out. */
  readonly unknownFailureSites: readonly { readonly file: string; readonly line: number }[];
  /** 0 when clean, 3 (TYPE_ERRORS) when diagnostics remain. */
  readonly exitCode: 0 | 3;
}

const DIAGNOSTIC = /^(.+)\((\d+),(\d+)\): error TS(\d+): (.*)$/;

/** Parses `tsc --noEmit` output (`file(line,col): error TSnnnn: text`, continuation lines included). */
export function parseTscOutput(text: string): readonly TsDiagnostic[] {
  const found: TsDiagnostic[] = [];
  let open = false;
  for (const line of text.split(/\r?\n/)) {
    const match = DIAGNOSTIC.exec(line);
    if (match !== null) {
      found.push({
        file: match[1] ?? '',
        line: Number(match[2]),
        column: Number(match[3]),
        code: Number(match[4]),
        message: match[5] ?? '',
      });
      open = true;
    } else if (open && /^\s+\S/.test(line)) {
      const last = found[found.length - 1];
      if (last !== undefined)
        found[found.length - 1] = { ...last, message: `${last.message}\n${line.trim()}` };
    } else {
      open = false;
    }
  }
  return found;
}

/** The project's own `tsc` entry when it resolves, else the compiler this CLI runs with. */
export function tscCommand(project: ProjectInfo): { command: string; args: readonly string[] } {
  const roots = [join(project.cwd, 'package.json'), import.meta.url];
  for (const root of roots) {
    try {
      const entry = createRequire(root).resolve('typescript/bin/tsc');
      return { command: process.execPath, args: [entry] };
    } catch {
      continue;
    }
  }
  return { command: 'tsc', args: [] };
}

async function typeCheck(project: ProjectInfo, ports: Ports): Promise<readonly TsDiagnostic[]> {
  const { command, args } = tscCommand(project);
  const result = await ports.exec.run(
    command,
    [...args, '--noEmit', '--pretty', 'false', '-p', project.tsconfig],
    project.cwd,
  );
  const diagnostics = parseTscOutput(`${result.stdout}\n${result.stderr}`);
  if (result.code !== 0 && diagnostics.length === 0) {
    throw new Error(
      `tsc failed with exit code ${String(result.code)}: ${`${result.stdout}${result.stderr}`.trim()}`,
    );
  }
  return diagnostics;
}

/** Project-relative path with `/` separators of a diagnostic's file. */
function relativeFile(project: ProjectInfo, file: string): string {
  return (isAbsolute(file) && !/^[A-Za-z]:\\/.test(file) ? relative(project.cwd, file) : file)
    .split(sep)
    .join('/');
}

function groupByFile(
  project: ProjectInfo,
  diagnostics: readonly TsDiagnostic[],
): ReadonlyMap<string, readonly TsDiagnostic[]> {
  const groups = new Map<string, TsDiagnostic[]>();
  for (const diagnostic of diagnostics) {
    const file = relativeFile(project, diagnostic.file);
    groups.set(file, [...(groups.get(file) ?? []), diagnostic]);
  }
  return groups;
}

/** Type-checks, widens declared failures and deps from the diagnostics, repeats up to `maxRounds`. */
export async function repairLoop(
  project: ProjectInfo,
  ports: Ports,
  options?: { readonly maxRounds?: number },
): Promise<RepairResult> {
  const maxRounds = options?.maxRounds ?? MAX_REPAIR_ROUNDS;
  const changed = new Set<string>();
  const context = (file: string): FixContext => ({
    file,
    importStyle: project.importStyle,
    extension: project.extension,
  });
  const rewrite = async (
    file: string,
    fix: (source: string) => string | undefined,
  ): Promise<boolean> => {
    const path = join(project.cwd, file);
    const next = fix(await ports.fs.readText(path));
    if (next === undefined) return false;
    await writeAtomic(ports, path, next);
    changed.add(file);
    return true;
  };

  let rounds = 0;
  let diagnostics = await typeCheck(project, ports);
  while (diagnostics.length > 0 && rounds < maxRounds) {
    let wrote = false;
    for (const [file, group] of groupByFile(project, diagnostics)) {
      if (await rewrite(file, (source) => fixSpecs(source, group, context(file)))) wrote = true;
    }
    if (!wrote) break;
    rounds += 1;
    diagnostics = await typeCheck(project, ports);
  }

  const unknownFailureSites: { file: string; line: number }[] = [];
  if (diagnostics.length > 0) {
    for (const [file, group] of groupByFile(project, diagnostics)) {
      await rewrite(file, (source) => {
        const fixed = fixUnknownFailure(source, group, context(file));
        for (const line of fixed.unknownLines) unknownFailureSites.push({ file, line });
        return fixed.text;
      });
    }
    if (unknownFailureSites.length > 0) diagnostics = await typeCheck(project, ports);
  }

  return {
    rounds,
    changedFiles: [...changed].sort(),
    remaining: diagnostics,
    unknownFailureSites,
    exitCode: diagnostics.length === 0 ? 0 : 3,
  };
}
