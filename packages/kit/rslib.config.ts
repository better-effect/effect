import { defineConfig } from '@rslib/core';
// workaround: #917
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };

export default defineConfig({
  lib: [{ format: 'esm', bundle: false, syntax: 'es2022', dts: { bundle: false } }],
  source: {
    entry: {
      cache: ['./src/cache.ts'],
      config: ['./src/config.ts'],
      core: ['./src/core.ts'],
      schedule: ['./src/schedule.ts'],
      schema: ['./src/schema.ts'],
      'sql-pg': ['./src/sql-pg.ts'],
      sync: ['./src/sync.ts'],
      test: ['./src/test.ts'],
      'tracing-channel': ['./src/tracing-channel.ts'],
      wire: ['./src/wire.ts'],
    },
    tsconfigPath: './tsconfig.dts.json',
    define: loweredUsing,
  },
  output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
});
