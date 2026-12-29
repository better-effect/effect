import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

it('[jscpd-probe] prints the new clones of the worktree', () => {
  const result = spawnSync(
    path.join(REPO_ROOT, 'node_modules/.bin/jscpd'),
    ['--config', '.jscpd.json', '--no-colors'],
    { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const lines = `${result.stdout}\n${result.stderr}`.split('\n');
  const found = lines.flatMap((line, index) =>
    line.includes('[NEW]') ? lines.slice(Math.max(0, index - 1), index + 3) : [],
  );
  const summary = lines.filter((line) => /^Found |new clones/.test(line));
  expect([...found, ...summary].join('\n')).toBe('');
});
