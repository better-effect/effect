import type { ModuleFate } from './entry-types.ts';

function row(
  module: string,
  disposition: ModuleFate['disposition'],
  target: string,
  source: string,
): ModuleFate {
  return { module, disposition, target, anchor: 'not-yet-covered', source };
}

export const SUBPATH_FATES: readonly ModuleFate[] = Object.freeze([
  Object.freeze(row('effect/protobuf', 'out-of-scope', '@bufbuild/protobuf 2.x', 'C30:778')),
  Object.freeze(row('effect/socket', 'platform', 'WebSocket, node:net, node:dgram', 'C30:1211')),
  Object.freeze(
    row(
      'effect/net',
      'out-of-scope',
      'node:net, node:dns/promises, ipaddr.js for address arithmetic',
      'C23:1830',
    ),
  ),
  Object.freeze(row('effect/jose', 'out-of-scope', 'jose', 'C23:1020')),
  Object.freeze(
    row(
      'effect/crypto',
      'platform',
      'crypto.subtle, node:crypto, an Argon2 library for password hashes',
      'C17:929',
    ),
  ),
  Object.freeze(
    row(
      '@effect/platform-node',
      'not-needed',
      'fetch, WebSocket, node:net, node:fs/promises',
      'C35:1222',
    ),
  ),
  Object.freeze(
    row('@effect/platform-node-shared', 'not-needed', 'node:net, node:fs/promises', 'C34:1496'),
  ),
  Object.freeze(
    row('@effect/platform-bun', 'not-needed', 'fetch, node:fs/promises, Bun globals', 'C33:465'),
  ),
  Object.freeze(
    row(
      '@effect/platform-deno',
      'not-needed',
      'fetch, node:fs/promises, Deno functions',
      'C34:730',
    ),
  ),
  Object.freeze(
    row('@effect/platform-browser', 'not-needed', 'fetch, WebSocket, IndexedDB', 'C32:1123'),
  ),
  Object.freeze(
    row(
      '@effect/platform-cloudflare',
      'out-of-scope',
      'KV and Durable Object bindings, Workflows, Queues',
      'C33:897',
    ),
  ),
  Object.freeze(
    row('effect/encoding', 'out-of-scope', 'Uint8Array, TextEncoder, a parser library', 'C18:1006'),
  ),
  Object.freeze(
    row('effect/encoding/Base64', 'platform', 'toBase64, Uint8Array.fromBase64, Buffer', 'C18:11'),
  ),
  Object.freeze(
    row(
      'effect/encoding/Base64Url',
      'platform',
      'base64url, Uint8Array.fromBase64, Buffer',
      'C18:59',
    ),
  ),
  Object.freeze(row('effect/encoding/Csv', 'out-of-scope', 'csv-parse, csv-stringify', 'C18:103')),
  Object.freeze(row('effect/encoding/EncodingError', 'core', 'NamedError', 'C18:179')),
  Object.freeze(
    row('effect/encoding/Hex', 'platform', 'toHex, Uint8Array.fromHex, Buffer', 'C18:227'),
  ),
  Object.freeze(row('effect/encoding/Ini', 'out-of-scope', 'ini', 'C18:271')),
  Object.freeze(row('effect/encoding/Json5', 'out-of-scope', 'json5', 'C18:308')),
  Object.freeze(
    row(
      'effect/encoding/JsonArray',
      'out-of-scope',
      'JSON.parse, @streamparser/json-whatwg',
      'C18:346',
    ),
  ),
  Object.freeze(row('effect/encoding/Jsonc', 'out-of-scope', 'jsonc-parser', 'C18:411')),
  Object.freeze(
    row(
      'effect/encoding/Ndjson',
      'package',
      'splitLines of @better-effect/stream, JSON.parse',
      'C18:449',
    ),
  ),
  Object.freeze(row('effect/encoding/SchemaBinary', 'out-of-scope', '@msgpack/msgpack', 'C18:522')),
  Object.freeze(row('effect/encoding/Sse', 'out-of-scope', 'eventsource-parser', 'C18:611')),
  Object.freeze(row('effect/encoding/Tar', 'out-of-scope', 'tar-stream', 'C18:704')),
  Object.freeze(row('effect/encoding/Toml', 'out-of-scope', 'smol-toml', 'C18:771')),
  Object.freeze(row('effect/encoding/Xml', 'out-of-scope', 'fast-xml-parser', 'C18:808')),
  Object.freeze(row('effect/encoding/Yaml', 'out-of-scope', 'yaml', 'C18:890')),
  Object.freeze(row('effect/encoding/Zip', 'out-of-scope', 'fflate', 'C18:935')),
]);

const byModule: ReadonlyMap<string, ModuleFate> = new Map(
  SUBPATH_FATES.map((fate) => [fate.module, fate]),
);
const areaByModule: ReadonlyMap<string, ModuleFate> = new Map(
  SUBPATH_FATES.filter((fate) => !fate.module.startsWith('effect/encoding')).map((fate) => [
    fate.module,
    fate,
  ]),
);

export function subpathFateOf(module: string): ModuleFate | undefined {
  const normalized = module.replace(/^effect\/unstable\//, 'effect/');
  const exact = byModule.get(normalized);
  if (exact !== undefined) return exact;
  const area = normalized.split('/').slice(0, 2).join('/');
  return areaByModule.get(area);
}
