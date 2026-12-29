import { defineConfig } from '@rslib/core';
// workaround: #917
import loweredUsing from '../../tools/rslib/lowered-using.json' with { type: 'json' };
import kernelConfig from '../kernel/rslib.config.ts';

export default defineConfig({
  ...kernelConfig,
  source: { ...kernelConfig.source, define: loweredUsing },
});
