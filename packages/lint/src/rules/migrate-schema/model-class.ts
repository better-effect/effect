import { notImplemented } from '@better-effect/kernel';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Bindings } from './model.ts';

export const isModelClass: (member: NodeRecord, bindings: Bindings) => boolean = notImplemented;

export const isInsideModelClass: (node: NodeRecord, bindings: Bindings) => boolean = notImplemented;
