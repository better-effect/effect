import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { layoutArgs } from '@better-effect/tools-new-package';
import { nxRunArgs, REPOSITORY_ROOT } from '../src/index.ts';

const NEW_PACKAGE = 'packages/tools/new-package';
const ENTRY = `${NEW_PACKAGE}/src/main.ts`;
const MAX_LINES = 400;

const inRepository = (file: string): string => path.join(REPOSITORY_ROOT, file);

function lineCount(file: string): number {
  return readFileSync(file, 'utf8').trimEnd().split('\n').length;
}

describe('[new-package-target] the generator of new packages in this repository', () => {
  it('[NPL-01] every repository file that the run target of new-package names exists', () => {
    expect(readFileSync(inRepository(`${NEW_PACKAGE}/project.json`), 'utf8')).toContain(
      `"command": "node ${ENTRY} `,
    );
    const parsed =
      layoutArgs(nxRunArgs(NEW_PACKAGE)) ??
      unreachable('the run target of new-package names no layout');
    expect(parsed.rest).toStrictEqual([]);
    const named = [ENTRY, ...Object.values({ ...parsed.layout })];
    expect(named).toHaveLength(6);
    expect(named.filter((file) => !existsSync(inRepository(file)))).toStrictEqual([]);
  });

  it('[NPL-02] [regression] every module of the generator has at most 400 lines', () => {
    const source = inRepository(`${NEW_PACKAGE}/src`);
    const modules = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(modules).toContain('new-package.ts');
    const long = modules.filter((file) => lineCount(path.join(source, file)) > MAX_LINES);
    expect(long).toStrictEqual([]);
  });
});
