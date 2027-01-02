export interface ByoRow {
  readonly area: string;
  readonly packages: readonly string[];
}

export const BYO_PACKAGES: readonly ByoRow[] = Object.freeze([
  Object.freeze({
    area: 'validator',
    packages: Object.freeze(['zod', 'valibot', '@valibot/to-json-schema']),
  }),
  Object.freeze({
    area: 'sql',
    packages: Object.freeze([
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
    ]),
  }),
  Object.freeze({ area: 'http.server', packages: Object.freeze(['hono', '@hono/node-server']) }),
  Object.freeze({
    area: 'rpc',
    packages: Object.freeze(['@orpc/contract', '@orpc/server', '@orpc/client', '@orpc/openapi']),
  }),
  Object.freeze({
    area: 'ai',
    packages: Object.freeze([
      'ai',
      '@ai-sdk/openai',
      '@ai-sdk/anthropic',
      '@ai-sdk/google',
      '@ai-sdk/amazon-bedrock',
      '@ai-sdk/openai-compatible',
      '@openrouter/ai-sdk-provider',
    ]),
  }),
  Object.freeze({
    area: 'mcp',
    packages: Object.freeze(['@modelcontextprotocol/server', '@modelcontextprotocol/client']),
  }),
  Object.freeze({ area: 'otel', packages: Object.freeze(['@opentelemetry/api']) }),
  Object.freeze({ area: 'cron', packages: Object.freeze(['croner']) }),
  Object.freeze({ area: 'cli', packages: Object.freeze(['citty']) }),
  Object.freeze({ area: 'graphql-client', packages: Object.freeze(['@urql/core', 'graphql']) }),
  Object.freeze({ area: 'property-testing', packages: Object.freeze(['fast-check']) }),
  Object.freeze({ area: 'protobuf', packages: Object.freeze(['@bufbuild/protobuf']) }),
  Object.freeze({ area: 'jwt', packages: Object.freeze(['jose']) }),
  Object.freeze({ area: 'csv', packages: Object.freeze(['csv-parse', 'csv-stringify']) }),
  Object.freeze({ area: 'msgpack', packages: Object.freeze(['@msgpack/msgpack']) }),
  Object.freeze({ area: 'semver', packages: Object.freeze(['semver']) }),
  Object.freeze({ area: 'text-diff', packages: Object.freeze(['diff']) }),
  Object.freeze({ area: 'glob', packages: Object.freeze(['picomatch']) }),
  Object.freeze({ area: 'ignore-file', packages: Object.freeze(['ignore']) }),
  Object.freeze({ area: 'trie', packages: Object.freeze(['mnemonist']) }),
  Object.freeze({ area: 'kv', packages: Object.freeze(['keyv']) }),
  Object.freeze({ area: 'queue', packages: Object.freeze(['pg-boss']) }),
  Object.freeze({ area: 'ui.server-state', packages: Object.freeze(['@tanstack/query-core']) }),
  Object.freeze({ area: 'ui.client-state', packages: Object.freeze(['nanostores']) }),
  Object.freeze({ area: 'workflow', packages: Object.freeze(['@dbos-inc/dbos-sdk']) }),
  Object.freeze({
    area: 'chat',
    packages: Object.freeze(['@slack/bolt', 'discord.js', 'grammy', '@microsoft/teams.apps']),
  }),
]);

const AREAS: ReadonlyMap<string, string> = new Map(
  BYO_PACKAGES.flatMap((row) => row.packages.map((name) => [name, row.area] as const)),
);

export const byoAreaOf = (name: string): string | undefined => AREAS.get(name);
