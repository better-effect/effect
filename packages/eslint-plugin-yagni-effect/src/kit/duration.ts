import type { Node, SourceCode } from '@oxlint/plugins';
import type { EffectBinding } from './effect-bindings.ts';
import { notImplemented } from './not-implemented.ts';

/**
 * Converts a duration expression to milliseconds source text, or undefined when the form is not supported.
 * Accepts `Duration.millis|seconds|minutes|hours|zero`, numeric literals and `'<int> millis|seconds|minutes'` strings.
 */
export function durationToMs(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
  sourceCode: SourceCode,
): string | undefined {
  return notImplemented(node, bindings, sourceCode);
}
