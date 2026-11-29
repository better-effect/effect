import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites `recv.pipe(a, b)` and `pipe(recv, a, b)` into nested data-first calls. */
export const migratePipeRule: YagniRule = defineYagniRule({
  name: 'migrate-pipe',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect pipelines with nested data-first calls.',
      url: guideUrl('pipe'),
    },
    messages: {
      autoPipe: 'Write this pipeline as nested data-first calls; see `#pipe`.',
      manualPipeArg:
        'This pipeline argument is not an Effect member and cannot be nested; see `#pipe`.',
      manualPipeShape:
        'This pipeline shape (spread or optional call) cannot be rewritten; see `#pipe`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
