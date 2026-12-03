import { readFileSync } from 'node:fs';
import { defineConfig } from '@rslib/core';

// The build lowers `using` into a helper that names `_SuppressedError` without declaring it; this
// definition supplies the name, with a fallback for a runtime that has no `SuppressedError`.
const loweredUsing = new URL('../../tools/rslib/lowered-using.json', import.meta.url);
const define = JSON.parse(readFileSync(loweredUsing, 'utf8')) as Record<string, string>;

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: { entry: { index: ['./src/**/*.ts'] }, tsconfigPath: './tsconfig.lib.json', define },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
