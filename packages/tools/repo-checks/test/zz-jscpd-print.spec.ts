import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

it('prints the new clones', () => {
  const result = spawnSync(
    path.join(ROOT, 'node_modules/.bin/jscpd'),
    ['--config', '.jscpd.json', '--no-colors'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const output = `${result.stdout}\n${result.stderr}`;
  const blocks = output.split('Clone found').filter((block) => block.includes('[NEW]'));
  console.log(blocks.map((block) => block.slice(0, 300)).join('---'));
  expect(result.status).toBe(0);
});
