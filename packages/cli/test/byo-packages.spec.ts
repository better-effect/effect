import { describe, expect, it } from '@rstest/core';
import { BYO_PACKAGES, byoAreaOf } from '../src/byo-packages.ts';
import { THIRD_PARTY_ADDITIONS } from '../src/deps.ts';

const APPROVED = [
  { area: 'validator', packages: ['zod', 'valibot', '@valibot/to-json-schema'] },
  {
    area: 'sql',
    packages: [
      'kysely',
      'pg',
      'mysql2',
      'better-sqlite3',
      '@libsql/client',
      '@electric-sql/pglite',
      'tedious',
      'tarn',
      'drizzle-orm',
      '@sqlite.org/sqlite-wasm',
      '@clickhouse/client',
    ],
  },
  { area: 'http.server', packages: ['hono', '@hono/node-server'] },
  { area: 'rpc', packages: ['@orpc/contract', '@orpc/server', '@orpc/client', '@orpc/openapi'] },
  {
    area: 'ai',
    packages: [
      'ai',
      '@ai-sdk/openai',
      '@ai-sdk/anthropic',
      '@ai-sdk/google',
      '@ai-sdk/amazon-bedrock',
      '@ai-sdk/openai-compatible',
      '@openrouter/ai-sdk-provider',
    ],
  },
  { area: 'mcp', packages: ['@modelcontextprotocol/server', '@modelcontextprotocol/client'] },
  { area: 'otel', packages: ['@opentelemetry/api'] },
  { area: 'cron', packages: ['croner'] },
  { area: 'cli', packages: ['citty'] },
  { area: 'graphql-client', packages: ['@urql/core', 'graphql'] },
  { area: 'property-testing', packages: ['fast-check'] },
  { area: 'protobuf', packages: ['@bufbuild/protobuf'] },
  { area: 'jwt', packages: ['jose'] },
  { area: 'csv', packages: ['csv-parse', 'csv-stringify'] },
  { area: 'msgpack', packages: ['@msgpack/msgpack'] },
  { area: 'semver', packages: ['semver'] },
  { area: 'text-diff', packages: ['diff'] },
  { area: 'glob', packages: ['picomatch'] },
  { area: 'ignore-file', packages: ['ignore'] },
  { area: 'trie', packages: ['mnemonist'] },
  { area: 'kv', packages: ['keyv'] },
  { area: 'queue', packages: ['pg-boss'] },
  { area: 'ui.server-state', packages: ['@tanstack/query-core'] },
  { area: 'ui.client-state', packages: ['nanostores'] },
  { area: 'workflow', packages: ['@dbos-inc/dbos-sdk'] },
  { area: 'chat', packages: ['@slack/bolt', 'discord.js', 'grammy', '@microsoft/teams.apps'] },
];

const NPM_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

const listedNames = (): readonly string[] => BYO_PACKAGES.flatMap((row) => row.packages);

describe('the bring-your-own package table', () => {
  it('[BPK-01] holds the approved areas and names in order, 26 areas and 54 names @DL-509', () => {
    expect(BYO_PACKAGES).toStrictEqual(APPROVED);
    expect(BYO_PACKAGES).toHaveLength(26);
    expect(BYO_PACKAGES.reduce((total, row) => total + row.packages.length, 0)).toBe(54);
  });

  it('[BPK-02] lists each name once across all areas @DL-509', () => {
    const names = listedNames();
    expect(names).toHaveLength(54);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toStrictEqual([]);
  });

  it('[BPK-03] lists no Effect package and no better-effect package @DL-509', () => {
    const names = listedNames();
    expect(names).toHaveLength(54);
    expect(
      names.filter(
        (name) =>
          name === 'effect' || name.startsWith('@effect/') || name.startsWith('@better-effect/'),
      ),
    ).toStrictEqual([]);
  });

  it('[BPK-04] has filled rows of valid npm names and a row for each third-party default @DL-509', () => {
    expect(BYO_PACKAGES).toHaveLength(26);
    expect(
      BYO_PACKAGES.filter((row) => row.area === '' || row.packages.length === 0),
    ).toStrictEqual([]);
    expect(listedNames().filter((name) => !NPM_NAME.test(name))).toStrictEqual([]);
    expect(
      Object.keys(THIRD_PARTY_ADDITIONS).map((name) => [
        name,
        BYO_PACKAGES.find((row) => row.packages.includes(name))?.area,
      ]),
    ).toStrictEqual([
      ['zod', 'validator'],
      ['@opentelemetry/api', 'otel'],
    ]);
  });

  it('[BPK-05] gives the area of each listed name and undefined for any other text @DL-509', () => {
    const listed = APPROVED.flatMap((row) => row.packages.map((name) => [name, row.area]));
    expect(listed.map(([name = '']) => [name, byoAreaOf(name)])).toStrictEqual(listed);
    const unknown = ['left-pad', 'zod/mini', '@acme/zod', 'Zod', '', 'constructor', '__proto__'];
    expect(unknown.map((name) => [name, byoAreaOf(name)])).toStrictEqual(
      unknown.map((name) => [name, undefined]),
    );
  });
});
