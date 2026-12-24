import { describe, expect, it } from '@rstest/core';
import { MIGRATION_QUERY, noData, storeVersionOf, withStoreVersion } from '../src/index.ts';
import { recordedRows } from './recorded.ts';

const REASON = 'Error: in prepare, no such column: r.requested_at\n  select t.prompt';
const VERSION = 'T3 store migration 135 (ScheduledTaskGateScript)';

describe('[worker-report-t3-version] the T3 version in the no-data line', () => {
  it('[WRT-11] names the newest migration of the T3 store, or says that the version is unknown', () => {
    expect(MIGRATION_QUERY).toContain('effect_sql_migrations');
    expect(storeVersionOf([{ name: 'ScheduledTaskGateScript', migration_id: 135 }])).toBe(VERSION);
    expect(storeVersionOf([{ name: 'Old', migration_id: '7' }])).toBe('T3 store migration 7 (Old)');
    expect(storeVersionOf([])).toBe('T3 store version unknown');
    expect(storeVersionOf([{ name: 'NoNumber' }])).toBe('T3 store version unknown');
    expect(storeVersionOf('not rows')).toBe('T3 store version unknown');
  });

  it('[WRT-12] a T3 store of another shape gives no-data with its version and the reason, on one line', () => {
    expect(noData(withStoreVersion(REASON, VERSION))).toBe(
      'no-data (T3 store migration 135 (ScheduledTaskGateScript): Error: in prepare, no such column: r.requested_at)',
    );
    expect(noData(withStoreVersion(REASON, 'T3 store version unknown'))).toBe(
      'no-data (T3 store version unknown: Error: in prepare, no such column: r.requested_at)',
    );
  });

  it('[WRT-13] names the newest migration from the recorded rows of the T3 store', () => {
    expect(storeVersionOf(recordedRows('t3-migrations.json'))).toBe(VERSION);
  });
});
