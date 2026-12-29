import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

it('[PROBE] lists the new clones', () => {
  const run = spawnSync(
    path.join(ROOT, 'node_modules/.bin/jscpd'),
    ['--config', '.jscpd.json', '--no-colors'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const lines = `${run.stdout}\n${run.stderr}`.split('\n');
  const found = lines.flatMap((line, at) =>
    line.includes('[NEW]') ? lines.slice(at, at + 3) : [],
  );
  expect({ status: run.status, found }).toStrictEqual({ status: 0, found: [] });
}, 120_000);
