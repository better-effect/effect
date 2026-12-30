import { defineConfig } from '@rslib/core';
import type { RslibConfig } from '@rslib/core';

export function libraryConfig(loweredUsing: Record<string, string>): RslibConfig {
  return defineConfig({
    lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
    source: {
      entry: { index: ['./src/**/*.ts'] },
      tsconfigPath: './tsconfig.dts.json',
      define: loweredUsing,
    },
    output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
  });
}
