import { defineConfig } from '@rslib/core';

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2023', dts: { bundle: false } }],
  source: { entry: { index: ['./src/**/*.ts'] }, tsconfigPath: './tsconfig.lib.json' },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
