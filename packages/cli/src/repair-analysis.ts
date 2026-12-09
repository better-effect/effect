import { resolve } from 'node:path';
import { findUndeclaredUses } from '@better-effect/lint/internal';
import type { UndeclaredUse } from '@better-effect/lint/internal';
import type { Program, SourceFile } from 'typescript';
import { createProgram, getParsedCommandLineOfConfigFile, sys } from './airlocks/typescript.ts';
import type { ProjectInfo } from './types.ts';

export interface FileUses {
  readonly source: SourceFile;
  readonly uses: readonly UndeclaredUse[];
}

function programOf(project: Pick<ProjectInfo, 'cwd' | 'tsconfig'>): Program | undefined {
  const parsed = getParsedCommandLineOfConfigFile(
    resolve(project.cwd, project.tsconfig),
    undefined,
    { ...sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  );
  if (parsed === undefined) return undefined;
  const { fileNames: rootNames, options, projectReferences } = parsed;
  return createProgram({
    rootNames,
    options,
    ...(projectReferences === undefined ? {} : { projectReferences }),
  });
}

function usesIn(program: Program, path: string): FileUses | undefined {
  const source = program.getSourceFile(path);
  if (source === undefined || source.isDeclarationFile) return undefined;
  if (program.getSyntacticDiagnostics(source).length > 0) return undefined;
  const uses = findUndeclaredUses(program, source);
  return uses.length === 0 ? undefined : { source, uses };
}

export function undeclaredUsesByFile(
  project: Pick<ProjectInfo, 'cwd' | 'tsconfig'>,
  files: readonly string[],
): ReadonlyMap<string, FileUses> {
  const program = programOf(project);
  const byFile = new Map<string, FileUses>();
  if (program === undefined) return byFile;
  for (const file of files) {
    const found = usesIn(program, resolve(project.cwd, file));
    if (found !== undefined) byFile.set(file, found);
  }
  return byFile;
}
