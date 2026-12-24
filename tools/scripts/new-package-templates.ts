import { createRequire } from 'node:module';

const MAX_WIDTH = 100;
const ITEM = String.raw`(?:"[^"\n]*"|\{ "path": "[^"\n]*" \})`;
const ARRAY_PATTERN = new RegExp(
  String.raw`^([ ]*(?:"[^"\n]*": )?)\[\n\s+((?:${ITEM},?\n\s+)*${ITEM})\n\s+\](,?)$`,
  'gm',
);

export function toJSON(value: unknown, compact = true): string {
  const raw = JSON.stringify(value, null, 2);
  if (!compact) {
    return `${raw}\n`;
  }
  const text = raw
    .replaceAll(/\{\n\s+("path": "[^"\n]*")\n\s+\}/g, '{ $1 }')
    .replace(ARRAY_PATTERN, (match, prefix: string, items: string, comma: string) => {
      const line = `${prefix}[${items.replaceAll(/,\n\s+/g, ', ')}]${comma}`;
      return line.length <= MAX_WIDTH ? line : match;
    });
  return `${text}\n`;
}

export const TSCONFIG = toJSON({
  files: [],
  include: [],
  references: [{ path: './tsconfig.lib.json' }, { path: './tsconfig.spec.json' }],
});

export const TSCONFIG_DTS = toJSON({
  extends: './tsconfig.lib.json',
  compilerOptions: { composite: false, tsBuildInfoFile: null, customConditions: [] },
});

export const TSCONFIG_SPEC = toJSON({
  extends: '../../tsconfig.base.json',
  compilerOptions: {
    rootDir: '.',
    outDir: 'out-tsc/spec',
    tsBuildInfoFile: 'out-tsc/spec/tsconfig.spec.tsbuildinfo',
    types: ['node'],
    isolatedDeclarations: false,
    rewriteRelativeImportExtensions: false,
  },
  include: ['test/**/*.ts', 'rslib.config.ts', 'rstest.config.ts'],
  references: [{ path: './tsconfig.lib.json' }],
});

export const RSLIB_CONFIG = `import { defineConfig } from '@rslib/core';
// workaround: #917
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: {
    entry: { index: ['./src/**/*.ts'] },
    tsconfigPath: './tsconfig.dts.json',
    define: loweredUsing,
  },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
`;

export const RSTEST_CONFIG = `import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
`;

export function kitRslibConfig(peers: readonly string[]): string {
  const entries = [...peers]
    .toSorted()
    .map((peer) => `      ${peer}: ['./src/${peer}.ts'],`)
    .join('\n');
  return `import { defineConfig } from '@rslib/core';
// workaround: #917
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: {
    entry: {
${entries}
    },
    tsconfigPath: './tsconfig.dts.json',
    define: loweredUsing,
  },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
`;
}

export const SCHEMA_PEER = 'schema';
const SCHEMA_MANIFEST = '../../packages/schema/package.json';
const OPTIONAL_PEER = 'zod';
const PEER_SECTIONS: readonly string[] = Object.freeze([
  'peerDependencies',
  'peerDependenciesMeta',
]);

export function schemaOptionalPeer(): Readonly<Record<string, unknown>> {
  const manifest: unknown = createRequire(import.meta.url)(SCHEMA_MANIFEST);
  const sections = new Map(
    typeof manifest === 'object' && manifest !== null ? Object.entries(manifest) : [],
  );
  return Object.fromEntries(
    PEER_SECTIONS.map((section) => {
      const table: unknown = sections.get(section);
      const entry: unknown =
        typeof table === 'object' && table !== null ? Reflect.get(table, OPTIONAL_PEER) : undefined;
      return [section, { [OPTIONAL_PEER]: entry }];
    }),
  );
}
