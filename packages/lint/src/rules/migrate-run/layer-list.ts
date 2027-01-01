import { notImplemented } from '@better-effect/kernel';
import type { Context } from '@oxlint/plugins';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Bindings } from './run-env.ts';

export const isLayerListProvide: (
  context: Context,
  call: NodeRecord,
  bindings: Bindings,
) => boolean = notImplemented;

export const containsLayerListProvide: (
  context: Context,
  node: NodeRecord,
  bindings: Bindings,
) => boolean = notImplemented;
