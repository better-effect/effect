import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from '@rstest/core';

const git = (args: readonly string[]): string =>
  execFileSync('git', [...args], { encoding: 'utf8', maxBuffer: 10_000_000 });

it('[PROBE] ALL_ROWS equals the rows of origin/main, field by field and in order', () => {
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const folder = path.join(root, 'packages/lint/src/catalogue');
  const copy = path.join(folder, 'rows-main.ts');
  writeFileSync(copy, git(['show', 'origin/main:packages/lint/src/catalogue/rows.ts']));
  const script = `
    import { deepStrictEqual } from 'node:assert/strict';
    const mine = await import('./rows.ts');
    const main = await import('./rows-main.ts');
    deepStrictEqual(mine.ALL_ROWS, main.ALL_ROWS);
    console.log(mine.ALL_ROWS.length);
  `;
  const args = ['--conditions=@better-effect/source', '--input-type=module', '-e', script];
  const output = execFileSync(process.execPath, args, { cwd: folder, encoding: 'utf8' });
  rmSync(copy);
  expect(Number(output)).toBeGreaterThan(100);
});
