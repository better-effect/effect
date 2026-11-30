import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_EDGE_DIRS } from '../kit/edges.ts';

/** Options of `unwrap-at-edges`. */
export interface UnwrapAtEdgesOptions {
  /** Directory names whose files are edge modules. */
  readonly edgeDirs: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-937). */
export const DEFAULT_UNWRAP_AT_EDGES_OPTIONS: UnwrapAtEdgesOptions = {
  edgeDirs: DEFAULT_EDGE_DIRS,
};

/** Reports `unwrap` inside an op body or airlock callback outside an edge module. */
export const unwrapAtEdgesRule: YagniRule = defineYagniRule({
  name: 'unwrap-at-edges',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          edgeDirs: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report unwrap inside an op body instead of at an edge.' },
    messages: {
      unwrapInOp:
        '`unwrap` throws the failure as an error, and inside an op that throw becomes a defect instead of a typed failure. Fix: keep `unwrap` for edges such as handlers, scripts and the `airlocks` directory, and let an op pass the failure on with `use`.',
    },
  },
  defaultOptions: [DEFAULT_UNWRAP_AT_EDGES_OPTIONS],
  createOnce: () => ({}),
});
