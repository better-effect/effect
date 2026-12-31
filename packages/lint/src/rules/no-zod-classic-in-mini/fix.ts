import { notImplemented } from '@better-effect/kernel';
import type { Context } from '@oxlint/plugins';
import type { NodeRecord } from '../../kit/ast.ts';
import type { SchemaKind } from '../../kit/zod-schema-calls.ts';

export interface MiniMethodCall {
  readonly bindings: ReadonlyMap<string, string>;
  readonly call: NodeRecord;
  readonly method: string;
  readonly kind: SchemaKind;
}

export const miniReplacement: (context: Context, site: MiniMethodCall) => string | undefined =
  notImplemented;
