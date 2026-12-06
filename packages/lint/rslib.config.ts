import { readFileSync } from 'node:fs';
import { defineConfig } from '@rslib/core';

// workaround: https://github.com/better-effect/effect/issues/917
const loweredUsing = new URL('../../tools/rslib/lowered-using.json', import.meta.url);
const define = JSON.parse(readFileSync(loweredUsing, 'utf8')) as Record<string, string>;

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: { entry: { index: ['./src/**/*.ts'] }, tsconfigPath: './tsconfig.lib.json', define },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
