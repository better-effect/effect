const MAX_WIDTH = 100;
const ITEM = String.raw`(?:"[^"\n]*"|\{ "path": "[^"\n]*" \})`;
const ARRAY_PATTERN = new RegExp(
  String.raw`^([ ]*(?:"[^"\n]*": )?)\[\n\s+((?:${ITEM},?\n\s+)*${ITEM})\n\s+\](,?)$`,
  'gm',
);

export function toJson(value: unknown, compact = true): string {
  const raw = JSON.stringify(value, null, 2);
  if (!compact) {
    return `${raw}\n`;
  }
  const text = raw
    .replace(/\{\n\s+("path": "[^"\n]*")\n\s+\}/g, '{ $1 }')
    .replace(ARRAY_PATTERN, (match, prefix: string, items: string, comma: string) => {
      const line = `${prefix}[${items.replace(/,\n\s+/g, ', ')}]${comma}`;
      return line.length <= MAX_WIDTH ? line : match;
    });
  return `${text}\n`;
}

export const TSCONFIG = toJson({
  files: [],
  include: [],
  references: [{ path: './tsconfig.lib.json' }, { path: './tsconfig.spec.json' }],
});

export const TSCONFIG_SPEC = toJson({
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

export const RSLIB_CONFIG = `import { readFileSync } from 'node:fs';
import { defineConfig } from '@rslib/core';

// The build lowers \`using\` into a helper that names \`_SuppressedError\` without declaring it; this
// definition supplies the name, with a fallback for a runtime that has no \`SuppressedError\`.
const loweredUsing = new URL('../../tools/rslib/lowered-using.json', import.meta.url);
const define = JSON.parse(readFileSync(loweredUsing, 'utf8')) as Record<string, string>;

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: { entry: { index: ['./src/**/*.ts'] }, tsconfigPath: './tsconfig.lib.json', define },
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
    .sort()
    .map((peer) => `      ${peer}: ['./src/${peer}.ts'],`)
    .join('\n');
  return `import { readFileSync } from 'node:fs';
import { defineConfig } from '@rslib/core';

// workaround: #917
const loweredUsing = new URL('../../tools/rslib/lowered-using.json', import.meta.url);
const define = JSON.parse(readFileSync(loweredUsing, 'utf8')) as Record<string, string>;

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: {
    entry: {
${entries}
    },
    tsconfigPath: './tsconfig.lib.json',
    define,
  },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
`;
}
