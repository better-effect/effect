import { describe, expect, it } from '@rstest/core';
import { sqlTemplate } from '../src/templates/sql.ts';

describe('sql-failures package source', () => {
  it('[SQF-01] generated text carries each public failure declaration once and no source import', () => {
    const text = sqlTemplate('sql-failures').text({ importStyle: 'packages', extension: '.ts' });
    expect(text.split('class UniqueViolation').length - 1).toBe(1);
    expect(text).toContain('class DatabaseError');
    expect(text).not.toContain('@better-effect/sql-pg');
    expect(text).not.toContain("from './failures.ts'");
  });
});
