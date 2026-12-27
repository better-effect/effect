import { it, expect, afterAll, describe } from '@rstest/core';
import { cleanupProjects } from './support/project.ts';
import {
  PG_CASES,
  POOL_CASES,
  MYSQL_CASES,
  SQLITE_CASES,
  CONSTRAINT_NAME_CASES,
  FIXTURE_TIMEOUT_MS,
  UNIQUE_SQLITE_NAME,
  SOCKET_CASES,
  MESSAGE_CASES,
} from './support/templates-sql-cases.ts';
import { ALL_CASES, CLASS_ROWS, wireOf, caseById } from './support/templates-sql-derived-cases.ts';
import {
  eachCase,
  described,
  fixture,
  expectKeptFields,
  rowOf,
  expectDescribed,
} from './support/templates-sql-fixture.ts';

afterAll(cleanupProjects);

describe('cli/templates-sql', () => {
  eachCase('SQ-05', '[regression] S-sql-25 pg', PG_CASES);
  eachCase('SQ-05', '[regression] S-sql-25 pg-pool', POOL_CASES);
  eachCase('SQ-06', '[regression] S-sql-26 mysql', MYSQL_CASES);
  eachCase(
    'SQ-07',
    '[regression] [B-toDbFailure-misc02-04] [B-toDbFailure-misc02-07] S-sql-21 S-sql-24 sqlite',
    SQLITE_CASES,
  );
  eachCase(
    'SQ-08',
    '[regression] [B-toDbFailure-misc02-05] S-sql-22 sqlite constraint name',
    CONSTRAINT_NAME_CASES,
  );

  it(
    '[SQ-08] [regression] [B-toDbFailure-misc02-06] S-sql-23 a unique violation without a constraint field or a named message has no constraint name (exceptional)',
    async () => {
      const found = await described('sqlite:1555');
      expect(found.name).toBe('UniqueViolation');
      expect(found.constraint).toBeUndefined();
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-09] a real node:sqlite unique violation is a UniqueViolation named users.email with code 2067 (valid)',
    async () => {
      const { nodeSqlite } = (await fixture()).probe;
      expect(nodeSqlite.name).toBe('UniqueViolation');
      expect(nodeSqlite.constraint).toBe(UNIQUE_SQLITE_NAME);
      expect(nodeSqlite.code).toBe('2067');
    },
    FIXTURE_TIMEOUT_MS,
  );

  eachCase('SQ-10', 'socket', SOCKET_CASES);
  eachCase('SQ-10', 'message', MESSAGE_CASES);

  it(
    '[SQ-12] [regression] [B-toDbFailure-misc02-02] S-sql-19 every classified error keeps the same cause, the deciding code as text (absent for a message match) and the driver message, or the class name when there is none (valid)',
    async () => {
      const { rows } = (await fixture()).probe;
      for (const entry of ALL_CASES) {
        if (entry.row.id === 'fields:drizzle') continue;
        expectKeptFields(rowOf(rows, entry.row.id), entry);
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-12] an empty or non-text message gives the class name as the message (exceptional)',
    async () => {
      expect((await described('fields:empty-message')).message).toBe('DatabaseError');
      expect((await described('fields:number-message')).message).toBe('DatabaseError');
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-12] [regression] S-sql-19 a DrizzleQueryError is unwrapped once and the cause is the pg error (valid)',
    async () => {
      const found = await described('fields:drizzle');
      expectDescribed(found, {
        name: 'UniqueViolation',
        code: '23505',
        constraint: 'users_email_key',
      });
      expect(found.causeInner).toBe(true);
      expect(found.causeSame).toBe(false);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-13] [regression] S-sql-29 null, undefined, text, a number, a throwing getter, a hostile Proxy and a frozen pg error never throw (invalid)',
    async () => {
      const { specials, getterRuns } = (await fixture()).probe;
      const byId = new Map(specials.map((entry) => [entry.id, entry]));
      for (const id of [
        'null',
        'undefined',
        'string',
        'number',
        'throwing-getter',
        'hostile-proxy',
      ]) {
        expect(byId.get(id)?.name, id).toBe('DatabaseError');
        expect(byId.get(id)?.causeSame, id).toBe(true);
      }
      expect(byId.get('frozen-pg')?.name).toBe('UniqueViolation');
      expect(byId.get('frozen-pg')?.causeSame).toBe(true);
      expect(getterRuns).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-14] [regression] [B-toDbFailure-misc02-08] S-sql-28 each of the eight classes is an Error named for its class and serialises to exactly its name, message and populated code and constraint (valid)',
    async () => {
      for (const [name, id] of Object.entries(CLASS_ROWS)) {
        const found = await described(id);
        expect(found.name, id).toBe(name);
        expect(found.isError, id).toBe(true);
        expect(found.json, id).toStrictEqual(wireOf(caseById(id)));
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-14] every classified row serialises to exactly its name, message and populated code and constraint, never kind, cause or transient (valid)',
    async () => {
      const { rows } = (await fixture()).probe;
      for (const entry of ALL_CASES) {
        if (entry.row.id === 'fields:drizzle' || entry.expected.codeIn !== undefined) continue;
        expect(rowOf(rows, entry.row.id).json, entry.row.id).toStrictEqual(wireOf(entry));
      }
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[SQ-14] a pg 23503 failure serialises to exactly name, message, code and constraint and keeps kind on the instance (valid)',
    async () => {
      const found = await described('fields:wire');
      expect(Object.keys(found.json).toSorted()).toStrictEqual([
        'code',
        'constraint',
        'message',
        'name',
      ]);
      expect(found.json).toStrictEqual({
        name: 'ConstraintViolation',
        message: 'fk',
        code: '23503',
        constraint: 'orders_user_fk',
      });
      expect(found.kind).toBe('foreign-key');
    },
    FIXTURE_TIMEOUT_MS,
  );
});
