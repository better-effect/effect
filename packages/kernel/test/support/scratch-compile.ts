import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './files.ts';
import { runNode } from './node-child.ts';
import type { NodeChild } from './node-child.ts';

export const COMPILE_TIMEOUT_MS = 120000;

export interface ScratchProject {
  readonly scratchRoot: string;
  readonly typetestConfigPath: string;
  readonly baseConfigPath: string;
  readonly tscPath: string;
}

export interface ScratchCompile {
  readonly status: number | null;
  readonly codes: string[];
}

export interface ScratchFixture {
  readonly fileName: string;
  readonly source: string;
  readonly extraFiles?: Readonly<Record<string, string>>;
}

export type FixtureCompile = ScratchCompile & NodeChild;

export function compileFixture(project: ScratchProject, fixture: ScratchFixture): FixtureCompile {
  mkdirSync(project.scratchRoot, { recursive: true });
  const dir = mkdtempSync(join(project.scratchRoot, '.work-'));
  try {
    const files = { ...fixture.extraFiles, [fixture.fileName]: fixture.source };
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        extends: project.baseConfigPath,
        compilerOptions: readJson(project.typetestConfigPath)['compilerOptions'],
        include: [fixture.fileName],
      }),
    );
    const child = runNode(
      [project.tscPath, '-p', join(dir, 'tsconfig.json'), '--pretty', 'false'],
      { timeoutMs: COMPILE_TIMEOUT_MS },
    );
    const codes = [...child.stdout.matchAll(/error (TS\d+):/g)].map((found) => found[1] ?? '');
    return { ...child, codes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function compileScratch(project: ScratchProject, source: string): ScratchCompile {
  const { status, codes } = compileFixture(project, { fileName: 'consumer.ts', source });
  return { status, codes };
}
