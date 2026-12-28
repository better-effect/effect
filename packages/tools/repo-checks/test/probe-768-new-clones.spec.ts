import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

it('[PROBE-768] lists the new clones', () => {
  const output = mkdtempSync(path.join(tmpdir(), 'probe-768-'));
  const run = spawnSync(
    path.join(ROOT, 'node_modules/.bin/jscpd'),
    ['--config', '.jscpd.json', '--reporters', 'json', '--output', output],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 ** 28 },
  );
  const report = JSON.parse(readFileSync(path.join(output, 'jscpd-report.json'), 'utf8'));
  const isNew = (entry: object): boolean =>
    Object.entries(entry).some(([key, value]) => /new/i.test(key) && Boolean(value));
  const flagged = report.duplicates
    .filter(isNew)
    .map(({ fragment: _fragment, ...rest }: { fragment: string }) => JSON.stringify(rest));
  const sources = Object.entries(report.statistics.formats.typescript.sources)
    .filter(([, stats]) => isNew(stats as object))
    .map(([file, stats]) => `${file} ${JSON.stringify(stats)}`);
  throw new Error(
    [
      `exit ${run.status}`,
      run.stderr,
      `keys ${Object.keys(report.duplicates[0] ?? {}).join(',')}`,
      `total ${JSON.stringify(report.statistics.total)}`,
      ...sources,
      ...flagged,
    ].join('\n'),
  );
});
