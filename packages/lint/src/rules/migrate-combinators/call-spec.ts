import type { NodeRecord } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import { COMBINATORS, RECOVERING } from './combinator-keys.ts';
import type { CallSpec, CallSpecParts, Query, TextOf } from './query-parts.ts';
import { innerQuery, readQuery, recoveredParts } from './query.ts';
import { nodesOf } from '../../kit/ast.ts';

function queryText(query: Query | undefined): string | undefined {
  return query === undefined ? undefined : query.text;
}

export function queryOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
): string | undefined {
  return scopedAt(queryText(readQuery(node, coreOf, text)), site);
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

function flatSpec(
  raw: Query | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): CallSpec | undefined {
  const query = scopedAt(queryText(raw), site, hoisted);
  return query === undefined || raw === undefined
    ? undefined
    : { error: raw.error, deps: raw.deps };
}

function fallbackDeps(
  query: Query | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): string | undefined {
  const text = scopedAt(queryText(query), site, hoisted);
  return text === undefined || query === undefined ? undefined : query.deps;
}

/**
 * Reads the errors and deps that a migrated op spec declares for a call.
 * @see https://better-effect.dev/api/lint/callSpecOf
 */
export function callSpecOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
  hoisted?: ReadonlySet<string>,
): CallSpec | undefined {
  const core = coreOf(node['callee']);
  const args = nodesOf(node['arguments']);
  const recovering = core !== undefined && RECOVERING.has(core);
  const recovered = recovering
    ? scopedParts(recoveredParts(core, args, coreOf, text), site, hoisted)
    : undefined;
  if (recovered !== undefined) return recovered;
  const raw = readQuery(node, coreOf, text);
  const flat = flatSpec(raw, site, hoisted);
  if (flat !== undefined) return flat;
  if (raw === undefined && (core === undefined || !COMBINATORS.has(core))) return undefined;
  const inner = recovering
    ? fallbackDeps(innerQuery(args, coreOf, text), site, hoisted)
    : undefined;
  return { error: '', deps: inner };
}
