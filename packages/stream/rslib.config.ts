import { defineConfig } from '@rslib/core';
import library from '../../tools/rslib/library.json' with { type: 'json' };
// workaround: #917
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };

export default defineConfig({
  lib: [{ format: 'esm', syntax: 'es2022', ...library.lib }],
  source: { ...library.source, define: loweredUsing },
  output: { target: 'node', ...library.output },
});
