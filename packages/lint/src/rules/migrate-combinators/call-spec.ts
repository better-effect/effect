import type { NodeRecord } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import { COMBINATORS, RECOVERING } from './combinator-keys.ts';
import type { CallSpec, CallSpecParts, TextOf } from './query-parts.ts';
import { isBareOpCall } from './query-parts.ts';
import { innerQuery, readQuery, recoveredParts } from './query.ts';
import { nodesOf } from '../../kit/ast.ts';

export function queryOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
): string | undefined {
  return scopedAt(readQuery(node, coreOf, text), site);
}

function scopedAt(
  type: string | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): string | undefined {
  return site === undefined ? type : inScopeAt(type, site, hoisted);
}

function scopedParts(
  parts: CallSpecParts | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): CallSpecParts | undefined {
  const both = parts === undefined ? undefined : `${parts.error} & ${parts.deps}`;
  return scopedAt(both, site, hoisted) === undefined ? undefined : parts;
}

function statedSpec(parts: CallSpecParts | undefined): CallSpec | undefined {
  return parts?.error === 'never' ? { error: '', deps: parts.deps } : parts;
}

function depsOnlySpec(inner: string | undefined): CallSpec {
  return { error: '', deps: inner === undefined ? undefined : `Deps<${inner}>` };
}

export function callSpecOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
  hoisted?: ReadonlySet<string>,
): CallSpec | undefined {
  if (isBareOpCall(node)) return { error: '', deps: undefined };
  const core = coreOf(node['callee']);
  const args = nodesOf(node['arguments']);
  const recovering = core !== undefined && RECOVERING.has(core);
  const recovered = recovering
    ? statedSpec(scopedParts(recoveredParts(core, args, coreOf, text), site, hoisted))
    : undefined;
  if (recovered !== undefined) return recovered;
  const raw = readQuery(node, coreOf, text);
  const query = scopedAt(raw, site, hoisted);
  if (query !== undefined) return { error: `ErrorOf<${query}>`, deps: `Deps<${query}>` };
  if (raw === undefined && (core === undefined || !COMBINATORS.has(core))) return undefined;
  return depsOnlySpec(
    recovering ? scopedAt(innerQuery(args, coreOf, text), site, hoisted) : undefined,
  );
}
