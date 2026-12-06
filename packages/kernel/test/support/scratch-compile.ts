import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './files.ts';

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

export function compileScratch(project: ScratchProject, source: string): ScratchCompile {
  mkdirSync(project.scratchRoot, { recursive: true });
  const dir = mkdtempSync(join(project.scratchRoot, '.work-'));
  try {
    writeFileSync(join(dir, 'consumer.ts'), source);
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        extends: project.baseConfigPath,
        compilerOptions: readJson(project.typetestConfigPath)['compilerOptions'],
        files: ['consumer.ts'],
      }),
    );
    const child = spawnSync(
      process.execPath,
      [project.tscPath, '-p', join(dir, 'tsconfig.json'), '--pretty', 'false'],
      { encoding: 'utf8', timeout: COMPILE_TIMEOUT_MS },
    );
    const codes = [...child.stdout.matchAll(/error (TS\d+):/g)].map((found) => found[1] ?? '');
    return { status: child.status, codes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
