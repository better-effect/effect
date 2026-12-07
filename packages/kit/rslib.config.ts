import { defineConfig } from '@rslib/core';
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: {
    entry: {
      cache: ['./src/cache.ts'],
      core: ['./src/core.ts'],
      schedule: ['./src/schedule.ts'],
      schema: ['./src/schema.ts'],
      sync: ['./src/sync.ts'],
      test: ['./src/test.ts'],
      wire: ['./src/wire.ts'],
    },
    tsconfigPath: './tsconfig.lib.json',
    define: loweredUsing,
  },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
