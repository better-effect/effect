import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { causeOf, NamedError, op, panic, run } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import { writeAtomic } from './atomic-write.ts';
import type { ExecResult, Ports } from './ports.ts';
import { undeclaredUsesByFile } from './repair-analysis.ts';
import type { FileUses } from './repair-analysis.ts';
import { fixUnknownFailure } from './repair-fixes.ts';
import type { FixContext, UnknownFixContext } from './repair-fixes.ts';
import { widenSpecsForUses } from './repair-use-fixes.ts';
import type { ProjectInfo, TsDiagnostic } from './types.ts';

/** Maximum number of repair rounds attempted for one project.
 * @see https://better-effect.dev/api/cli/MAX_REPAIR_ROUNDS
 */
export const MAX_REPAIR_ROUNDS = 5;

/** Summary of the repair passes and remaining TypeScript diagnostics.
 * @see https://better-effect.dev/api/cli/RepairResult
 */
export interface RepairResult {
  readonly rounds: number;
  readonly changedFiles: readonly string[];
  readonly remaining: readonly TsDiagnostic[];
  readonly unknownFailureSites: readonly { readonly file: string; readonly line: number }[];
  readonly exitCode: 0 | 3;
}

const DIAGNOSTIC: RegExp = Object.freeze(/^(.+)\((\d+),(\d+)\): error TS(\d+): (.*)$/);
const BYTE_ORDER_MARK = '\uFEFF';

class TscFailedError extends NamedError('TscFailedError')<{ readonly message: string }> {}

/** Parses TypeScript diagnostics from compiler output.
 * @see https://better-effect.dev/api/cli/parseTscOutput
 */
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
      const last = found.at(-1);
      if (last !== undefined)
        found[found.length - 1] = { ...last, message: `${last.message}\n${line.trim()}` };
    } else {
      open = false;
    }
  }
  return found;
}

export const tscCommand = async (
  cwd: string,
): Promise<{ readonly command: string; readonly args: readonly string[] }> => {
  const execPath = process.execPath;
  const resolved = await run(
    op('tscCommand')(
      async (): Promise<{ readonly command: string; readonly args: readonly string[] }> => {
        for (const root of [join(cwd, 'package.json'), import.meta.url]) {
          const entry = await attempt(() =>
            join(dirname(createRequire(root).resolve('typescript/package.json')), 'bin', 'tsc'),
          );
          if (entry.kind === 'ok') return { command: execPath, args: [entry.value] };
        }
        return { command: 'tsc', args: [] };
      },
    ),
  );
  return resolved.kind === 'ok' ? resolved.value : panic(causeOf(resolved));
};

export async function runTsc(
  project: Pick<ProjectInfo, 'cwd' | 'tsconfig'>,
  ports: Pick<Ports, 'exec'>,
): Promise<{ readonly result: ExecResult; readonly diagnostics: readonly TsDiagnostic[] }> {
  const { command, args } = await tscCommand(project.cwd);
  const result = await ports.exec.run(
    command,
    [...args, '--noEmit', '--pretty', 'false', '-p', project.tsconfig],
    project.cwd,
  );
  return { result, diagnostics: parseTscOutput(`${result.stdout}\n${result.stderr}`) };
}

async function typeCheck(project: ProjectInfo, ports: Ports): Promise<readonly TsDiagnostic[]> {
  const { result, diagnostics } = await runTsc(project, ports);
  if (result.code !== 0 && diagnostics.length === 0) {
    const output = `${result.stdout}${result.stderr}`.trim();
    return panic(
      new TscFailedError({
        message: `tsc failed with exit code ${String(result.code)}: ${output}`,
      }),
    );
  }
  return diagnostics;
}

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

type Rewriter = (file: string, fix: (source: string) => string | undefined) => Op<boolean>;

function rewriter(project: ProjectInfo, ports: Ports, changed: Set<string>): Rewriter {
  return (file, fix) =>
    op('rewrite')(async (ctx): Promise<boolean> => {
      const path = join(project.cwd, file);
      const next = fix(await ports.fs.readText(path));
      if (next === undefined) return false;
      await ctx.use(writeAtomic(ports, path, next));
      changed.add(file);
      return true;
    });
}

function fixContextOf(project: ProjectInfo, file: string): UnknownFixContext {
  return notImplemented();
}

function widening(found: FileUses, context: FixContext): (source: string) => string | undefined {
  return (source) => {
    const marked = source.startsWith(BYTE_ORDER_MARK);
    const unmarked = marked ? source.slice(BYTE_ORDER_MARK.length) : source;
    if (unmarked !== found.source.text) return undefined;
    const next = widenSpecsForUses(found.source, found.uses, context);
    return next === undefined || !marked ? next : `${BYTE_ORDER_MARK}${next}`;
  };
}

const widenRounds = (project: ProjectInfo, ports: Ports, rewrite: Rewriter, maxRounds: number) =>
  op('widenRounds')(
    async (
      ctx,
    ): Promise<{ readonly rounds: number; readonly diagnostics: readonly TsDiagnostic[] }> => {
      let rounds = 0;
      let diagnostics = await typeCheck(project, ports);
      while (diagnostics.length > 0 && rounds < maxRounds) {
        let wrote = false;
        const files = [...groupByFile(project, diagnostics).keys()];
        for (const [file, found] of undeclaredUsesByFile(project, files)) {
          if (await ctx.use(rewrite(file, widening(found, fixContextOf(project, file))))) {
            wrote = true;
          }
        }
        if (!wrote) break;
        rounds += 1;
        diagnostics = await typeCheck(project, ports);
      }
      return { rounds, diagnostics };
    },
  );

const rewriteUnknownFailures = (
  project: ProjectInfo,
  ports: Ports,
  rewrite: Rewriter,
  diagnostics: readonly TsDiagnostic[],
) =>
  op('rewriteUnknownFailures')(
    async (
      ctx,
    ): Promise<{
      readonly sites: readonly { readonly file: string; readonly line: number }[];
      readonly diagnostics: readonly TsDiagnostic[];
    }> => {
      const sites: { file: string; line: number }[] = [];
      if (diagnostics.length === 0) return { sites, diagnostics };
      for (const [file, group] of groupByFile(project, diagnostics)) {
        await ctx.use(
          rewrite(file, (source) => {
            const fixed = fixUnknownFailure(source, group, fixContextOf(project, file));
            for (const line of fixed.unknownLines) sites.push({ file, line });
            return fixed.text;
          }),
        );
      }
      return {
        sites,
        diagnostics: sites.length > 0 ? await typeCheck(project, ports) : diagnostics,
      };
    },
  );

/** Runs bounded repair passes on a project and reports remaining diagnostics.
 * @see https://better-effect.dev/api/cli/repairLoop
 */
export const repairLoop = (
  project: ProjectInfo,
  ports: Ports,
  options?: { readonly maxRounds?: number },
): Op<RepairResult> =>
  op('repairLoop')(async (ctx): Promise<RepairResult> => {
    const changed = new Set<string>();
    const rewrite = rewriter(project, ports, changed);
    const widened = await ctx.use(
      widenRounds(project, ports, rewrite, options?.maxRounds ?? MAX_REPAIR_ROUNDS),
    );
    const unknown = await ctx.use(
      rewriteUnknownFailures(project, ports, rewrite, widened.diagnostics),
    );
    return {
      rounds: widened.rounds,
      changedFiles: [...changed].toSorted(),
      remaining: unknown.diagnostics,
      unknownFailureSites: unknown.sites,
      exitCode: unknown.diagnostics.length === 0 ? 0 : 3,
    };
  });
