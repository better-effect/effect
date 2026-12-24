import { notImplemented } from '@better-effect/kernel';
import type { SourceCode } from '@oxlint/plugins';
import type { NodeRecord } from '../../kit/ast.ts';

export const TELEMETRY_REPLACEMENTS: ReadonlyMap<string, string> = Object.freeze(notImplemented());
export const isTelemetrySource: (source: string) => boolean = notImplemented;
export const telemetryReplacement: (module: string, member: string) => string | undefined =
  notImplemented;
export const telemetryReferences: (
  sourceCode: SourceCode,
  statement: NodeRecord,
  into: { readonly identifier: NodeRecord }[],
) => void = notImplemented;
