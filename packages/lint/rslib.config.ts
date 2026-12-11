import { defineConfig } from '@rslib/core';
// workaround: https://github.com/better-effect/effect/issues/917
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: {
    entry: { index: ['./src/**/*.ts'] },
    tsconfigPath: './tsconfig.lib.json',
    define: loweredUsing,
  },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
