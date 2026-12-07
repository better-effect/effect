import { ok as assert } from 'node:assert/strict';
import { BASE_CASES, COMMIT_BASES, COMMIT_UNCHANGED, caseOf } from './templates-sql-cases.ts';
import type { Case, Fields } from './templates-sql-cases.ts';

const baseCase = (id: string): Case => {
  const found = BASE_CASES.find((candidate) => candidate.row.id === id);
  assert(found !== undefined, `no base case ${id}`);
  return found;
};

export const commitId = (id: string): string => `${id}+commit`;

const COMMIT_CASES: readonly Case[] = [...COMMIT_BASES, ...COMMIT_UNCHANGED].map((id) => {
  const base = baseCase(id);
  const unchanged = COMMIT_UNCHANGED.includes(id);
  return {
    row: { ...base.row, id: commitId(id), commitSent: true },
    expected: unchanged
      ? base.expected
      : {
          name: 'CommitOutcomeUnknown',
          ...(base.expected.code === undefined ? {} : { code: base.expected.code }),
          ...(base.expected.noCode === true ? { noCode: true as const } : {}),
        },
  };
});

export const falseId = (id: string): string => `${id}+false`;

const FALSE_CASES: readonly Case[] = BASE_CASES.map((base) => ({
  row: { ...base.row, id: falseId(base.row.id), commitSent: false },
  expected: base.expected,
}));

const DRIZZLE_INNER: Fields = {
  code: '23505',
  message: 'duplicate key value',
  constraint: 'users_email_key',
};

export const FIELD_CASES: readonly Case[] = [
  caseOf(
    'fields:empty-message',
    { code: '42601', message: '' },
    { name: 'DatabaseError', code: '42601' },
  ),
  caseOf(
    'fields:number-message',
    { code: '42601', message: 42 },
    { name: 'DatabaseError', code: '42601' },
  ),
  caseOf(
    'fields:drizzle',
    { name: 'DrizzleQueryError', query: 'insert', params: [], cause: DRIZZLE_INNER },
    { name: 'UniqueViolation', code: '23505', constraint: 'users_email_key' },
  ),
  caseOf(
    'fields:wire',
    { code: '23503', message: 'fk', constraint: 'orders_user_fk' },
    {
      name: 'ConstraintViolation',
      kind: 'foreign-key',
      code: '23503',
      constraint: 'orders_user_fk',
    },
  ),
];

export const ALL_CASES: readonly Case[] = [
  ...BASE_CASES,
  ...COMMIT_CASES,
  ...FALSE_CASES,
  ...FIELD_CASES,
];

export const CLASS_ROWS: Readonly<Record<string, string>> = {
  UniqueViolation: 'pg:23505',
  ConstraintViolation: 'fields:wire',
  Deadlock: 'pg:40P01',
  SerializationFailure: 'pg:40001',
  DatabaseTimeout: 'pg:57014',
  ConnectionFailed: 'pg:08006',
  CommitOutcomeUnknown: commitId('pg:08006'),
  DatabaseError: 'pg:42601',
};

export const caseById = (id: string): Case => {
  const found = ALL_CASES.find((candidate) => candidate.row.id === id);
  assert(found !== undefined, `no case ${id}`);
  return found;
};

export function wireOf(entry: Case): Readonly<Record<string, string>> {
  const message = entry.row.fields['message'];
  return {
    name: entry.expected.name,
    message: typeof message === 'string' && message !== '' ? message : entry.expected.name,
    ...(entry.expected.code === undefined ? {} : { code: entry.expected.code }),
    ...(entry.expected.constraint === undefined ? {} : { constraint: entry.expected.constraint }),
  };
}

export const FLAGGED_CLASSES: readonly string[] = ['ConnectionFailed', 'DatabaseTimeout'];
export const PLAIN_AIRLOCK_RETRY_CALLS = 4;
