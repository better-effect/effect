import { createRequire } from 'node:module';
import { propertyOf } from '@better-effect/kernel/guards';
import type { WorkspaceLayout } from './package-options.ts';

const MAX_WIDTH = 100;

function arrayPattern(): RegExp {
  const item = String.raw`(?:"[^"\n]*"|\{ "path": "[^"\n]*" \})`;
  return new RegExp(
    String.raw`^([ ]*(?:"[^"\n]*": )?)\[\n\s+((?:${item},?\n\s+)*${item})\n\s+\](,?)$`,
    'gm',
  );
}

export function toJSON(value: unknown, compact = true): string {
  const raw = JSON.stringify(value, null, 2);
  if (!compact) {
    return `${raw}\n`;
  }
  const text = raw
    .replaceAll(/\{\n\s+("path": "[^"\n]*")\n\s+\}/g, '{ $1 }')
    .replace(arrayPattern(), (match, prefix: string, items: string, comma: string) => {
      const line = `${prefix}[${items.replaceAll(/,\n\s+/g, ', ')}]${comma}`;
      return line.length <= MAX_WIDTH ? line : match;
    });
  return `${text}\n`;
}

export function rootPrefix(layout: WorkspaceLayout): string {
  const segments = layout.packagesFolder.split('/');
  const folders = segments.filter((segment) => segment !== '' && segment !== '.');
  return '../'.repeat(folders.length + 1);
}

export function tsconfig(): string {
  return toJSON({
    compilerOptions: { composite: true },
    files: [],
    include: [],
    references: [{ path: './tsconfig.lib.json' }, { path: './tsconfig.spec.json' }],
  });
}

export function tsconfigDts(): string {
  return toJSON({
    extends: './tsconfig.lib.json',
    compilerOptions: { composite: false, tsBuildInfoFile: null, customConditions: [] },
  });
}

export function tsconfigSpec(layout: WorkspaceLayout): string {
  return toJSON({
    extends: `${rootPrefix(layout)}tsconfig.base.json`,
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
}

export function rslibConfig(layout: WorkspaceLayout): string {
  return `import { defineConfig } from '@rslib/core';
// workaround: #917
import loweredUsing from '${rootPrefix(layout)}${layout.loweredUsingFile}' with { type: 'json' };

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
}

export const RSTEST_CONFIG = `import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
`;

export function kitRslibConfig(peers: readonly string[], layout: WorkspaceLayout): string {
  const entries = [...peers]
    .toSorted()
    .map((peer) => `      ${peer}: ['./src/${peer}.ts'],`)
    .join('\n');
  return `import { defineConfig } from '@rslib/core';
// workaround: #917
import loweredUsing from '${rootPrefix(layout)}${layout.loweredUsingFile}' with { type: 'json' };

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
const SCHEMA_MANIFEST = '@better-effect/schema/package.json';
const OPTIONAL_PEER = 'zod';
const PEER_SECTIONS: readonly string[] = Object.freeze([
  'peerDependencies',
  'peerDependenciesMeta',
]);

function isPresent(value: unknown): value is unknown {
  return value !== undefined;
}

export function schemaOptionalPeer(): Readonly<Record<string, unknown>> {
  const manifest: unknown = createRequire(import.meta.url)(SCHEMA_MANIFEST);
  const sections = new Map(
    typeof manifest === 'object' && manifest !== null ? Object.entries(manifest) : [],
  );
  return Object.fromEntries(
    PEER_SECTIONS.map((section) => {
      const entry: unknown = propertyOf(sections.get(section), OPTIONAL_PEER, isPresent);
      return [section, { [OPTIONAL_PEER]: entry }];
    }),
  );
}
