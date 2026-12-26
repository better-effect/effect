import { describe, expect, it } from '@rstest/core';
import { SUBPATH_FATES } from '../../src/mapping/subpath-fates.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';

const RULE = 'migrate-imports';
const lines = (...rows: string[]): string => rows.join('\n');

const ROW_TOKENS: readonly (readonly [string, readonly string[]])[] = [
  ['effect/protobuf', ['@bufbuild/protobuf']],
  ['effect/socket', ['WebSocket', 'node:net', 'node:dgram']],
  ['effect/net', ['node:net', 'node:dns/promises', 'ipaddr.js']],
  ['effect/jose', ['jose']],
  ['effect/crypto', ['crypto.subtle', 'node:crypto', 'Argon2']],
  ['@effect/platform-node', ['fetch', 'WebSocket', 'node:net', 'node:fs/promises']],
  ['@effect/platform-node-shared', ['node:net', 'node:fs/promises']],
  ['@effect/platform-bun', ['fetch', 'node:fs/promises', 'Bun']],
  ['@effect/platform-deno', ['fetch', 'node:fs/promises', 'Deno']],
  ['@effect/platform-browser', ['fetch', 'WebSocket', 'IndexedDB']],
  ['@effect/platform-cloudflare', ['KV', 'Durable Object', 'Workflows', 'Queues']],
  ['effect/encoding', ['Uint8Array', 'TextEncoder', 'parser']],
  ['effect/encoding/Base64', ['toBase64', 'Uint8Array.fromBase64', 'Buffer']],
  ['effect/encoding/Base64Url', ['base64url', 'Uint8Array.fromBase64', 'Buffer']],
  ['effect/encoding/Csv', ['csv-parse', 'csv-stringify']],
  ['effect/encoding/EncodingError', ['NamedError']],
  ['effect/encoding/Hex', ['toHex', 'Uint8Array.fromHex', 'Buffer']],
  ['effect/encoding/Ini', ['ini']],
  ['effect/encoding/Json5', ['json5']],
  ['effect/encoding/JsonArray', ['JSON.parse', '@streamparser/json-whatwg']],
  ['effect/encoding/Jsonc', ['jsonc-parser']],
  ['effect/encoding/Ndjson', ['splitLines', '@better-effect/stream', 'JSON.parse']],
  ['effect/encoding/SchemaBinary', ['@msgpack/msgpack']],
  ['effect/encoding/Sse', ['eventsource-parser']],
  ['effect/encoding/Tar', ['tar-stream']],
  ['effect/encoding/Toml', ['smol-toml']],
  ['effect/encoding/Xml', ['fast-xml-parser']],
  ['effect/encoding/Yaml', ['yaml']],
  ['effect/encoding/Zip', ['fflate']],
];

const fateText = (row: string): string => {
  const fate = SUBPATH_FATES.find((entry) => entry.module === row);
  return fate === undefined ? 'unmapped' : `${fate.disposition}: ${fate.target}`;
};

const missingTokens = (module: string, tokens: readonly string[]): readonly string[] => {
  const target = SUBPATH_FATES.find((entry) => entry.module === module)?.target ?? '';
  return tokens.filter((token) => !target.includes(token));
};

const atColumn = (column: number, module: string, row: string): ExpectedReport =>
  reportAt('fallbackModule', 1, column, { module, fate: fateText(row) });

const reported = (name: string, code: string, ...errors: ExpectedReport[]): InvalidCase => ({
  name,
  code,
  errors,
  output: null,
});

const removed = (name: string, source: string): InvalidCase => ({
  name,
  code: lines(`import { succeed } from '${source}';`, 'export const n = 1;'),
  errors: [report('autoRemoveSpecifier', { name: 'succeed' })],
  output: 'export const n = 1;',
});

const rowCases: readonly InvalidCase[] = ROW_TOKENS.map(([module]) =>
  reported(
    `[SMF-05] ${module} is reported with the fate of its row`,
    `import * as row from '${module}';`,
    atColumn(module.startsWith('effect/encoding/') ? 1 : 8, module, module),
  ),
);

const areaCases: readonly InvalidCase[] = [
  reported(
    '[SMF-01] a named import from an area root is reported at the specifier',
    "import { Jwt } from 'effect/jose';",
    atColumn(10, 'effect/jose/Jwt', 'effect/jose'),
  ),
  reported(
    '[SMF-02] a namespace import of a module path is reported at the declaration',
    "import * as Base64 from 'effect/encoding/Base64';",
    atColumn(1, 'effect/encoding/Base64', 'effect/encoding/Base64'),
  ),
  reported(
    '[SMF-03] a named import from a platform package is reported',
    "import { NodeFileSystem } from '@effect/platform-node';",
    atColumn(10, '@effect/platform-node/NodeFileSystem', '@effect/platform-node'),
  ),
  reported(
    '[SMF-03] an import from a path of a platform package is reported',
    "import * as files from '@effect/platform-node/NodeFileSystem';",
    atColumn(1, '@effect/platform-node/NodeFileSystem', '@effect/platform-node'),
  ),
  reported(
    '[SMF-04] an unknown encoding module is reported as unmapped',
    "import * as codec from 'effect/encoding/NoSuchCodec';",
    reportAt('fallbackModule', 1, 1, {
      module: 'effect/encoding/NoSuchCodec',
      fate: 'unmapped',
    }),
  ),
  reported(
    '[SMF-04] an unknown platform package is reported as unmapped',
    "import * as nowhere from '@effect/platform-nowhere';",
    reportAt('fallbackModule', 1, 8, { module: '@effect/platform-nowhere', fate: 'unmapped' }),
  ),
  reported(
    '[SMF-06] a used namespace import gives one report and none for its uses',
    lines(
      "import * as Base64 from 'effect/encoding/Base64';",
      'export const text = Base64.encode(bytes);',
    ),
    atColumn(1, 'effect/encoding/Base64', 'effect/encoding/Base64'),
  ),
  reported(
    '[SMF-06] a used named import gives one report and none for its uses',
    lines("import { Jwt } from 'effect/jose';", 'export const claims = Jwt.verify(token);'),
    atColumn(10, 'effect/jose/Jwt', 'effect/jose'),
  ),
  reported(
    '[SMF-07] a type-only import gives one report',
    "import type { JwtHeader } from 'effect/jose/Jwt';",
    atColumn(1, 'effect/jose/Jwt', 'effect/jose'),
  ),
  reported(
    '[SMF-07] a default import from an area root gives one report',
    "import jose from 'effect/jose';",
    atColumn(8, 'effect/jose', 'effect/jose'),
  ),
  reported(
    '[SMF-07] a side-effect import gives one report',
    "import 'effect/socket';",
    atColumn(1, 'effect/socket', 'effect/socket'),
  ),
  reported(
    '[SMF-08] two names from an area root give two reports with their own fates',
    "import { Base64, Csv } from 'effect/encoding';",
    atColumn(10, 'effect/encoding/Base64', 'effect/encoding/Base64'),
    atColumn(18, 'effect/encoding/Csv', 'effect/encoding/Csv'),
  ),
  reported(
    '[SMF-08] two names from a module path give one report',
    "import { encode, decode } from 'effect/encoding/Base64';",
    atColumn(1, 'effect/encoding/Base64', 'effect/encoding/Base64'),
  ),
  reported(
    '[SMF-09] an unstable area gets the fate of the area',
    "import * as protobuf from 'effect/unstable/protobuf';",
    atColumn(8, 'effect/unstable/protobuf', 'effect/protobuf'),
  ),
  reported(
    '[SMF-09] [regression] a named import from an unstable area keeps its import path',
    "import { X } from 'effect/unstable/protobuf';",
    atColumn(10, 'effect/unstable/protobuf/X', 'effect/protobuf'),
  ),
];

const otherImports: readonly InvalidCase[] = [
  removed('[SMF-10] [regression] an unused Layer import keeps its removal fix', 'effect/Layer'),
  removed('[SMF-10] [regression] an unused Effect import keeps its removal fix', 'effect/Effect'),
  removed('[SMF-10] [regression] a source that only starts like an area', 'effect/encodings'),
  reported(
    '[SMF-10] [regression] a re-export from an area keeps its report',
    "export { Jwt } from 'effect/jose';",
    reportAt('fallbackReExport', 1, 1),
  ),
];

const silentImports: readonly ValidCase[] = [
  {
    name: '[SMF-10] [regression] the bare platform package is not reported',
    code: "import { FileSystem } from '@effect/platform';",
  },
  {
    name: '[SMF-10] [regression] another effect scope package is not reported',
    code: "import { SqlClient } from '@effect/sql';",
  },
  {
    name: '[SMF-10] [regression] a re-export from a platform package is not reported',
    code: "export { NodeFileSystem } from '@effect/platform-node';",
  },
];

runRuleCases(
  RULE,
  migrateImportsRule,
  { valid: silentImports, invalid: [...areaCases, ...rowCases, ...otherImports] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('subpath fate rows', () => {
  for (const [module, tokens] of ROW_TOKENS) {
    it(`[SMF-05] the row of ${module} names its replacement`, () => {
      expect(missingTokens(module, tokens)).toStrictEqual([]);
    });
  }
});
