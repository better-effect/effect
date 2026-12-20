import { describe, expect, it } from '@rstest/core';
import { noData, withStoreVersion } from '../src/index.ts';

const VERSION = 'T3 store migration 8 (Older)';
const COMMAND =
  'Command failed: sqlite3 -readonly -json /tmp/t3-other-shape.sqlite select t.prompt as prompt,';
const QUERY_TAIL = '  r.requested_at from orchestration_v2_projection_runs r';
const REASON = 'Error: in prepare, no such table: orchestration_v2_projection_runs';

describe('[worker-report-sqlite-reason] the SQLite reason in the no-data line', () => {
  it('[SQR-01] gives the SQLite reason after the store version', () => {
    const message = [COMMAND, QUERY_TAIL, REASON, '  ^--- error here'].join('\n');
    expect(noData(withStoreVersion(message, VERSION))).toBe(`no-data (${VERSION}: ${REASON})`);
  });

  it('[SQR-02] [regression] gives the first line when the message has no SQLite line', () => {
    expect(noData(withStoreVersion('spawnSync sqlite3 ENOENT', VERSION))).toBe(
      `no-data (${VERSION}: spawnSync sqlite3 ENOENT)`,
    );
    expect(noData('no T3 data at /tmp/none.sqlite')).toBe(
      'no-data (no T3 data at /tmp/none.sqlite)',
    );
    expect(noData('')).toBe('no-data');
  });

  it('[SQR-03] never holds the query text', () => {
    const message = [COMMAND, QUERY_TAIL, REASON].join('\n');
    const line = noData(withStoreVersion(message, VERSION));
    expect(line).not.toContain('sqlite3 -readonly');
    expect(line).not.toContain('select t.prompt');
    expect(line).not.toContain('r.requested_at');
  });
});
