import type { NodeRecord } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { inScopeAt } from '../../kit/spec-scope.ts';
import { COMBINATORS, RECOVERING } from './combinator-keys.ts';
import type { Args, CallSpec, CallSpecParts, TextOf } from './query-parts.ts';
import { innerQuery, readQuery, recoveredParts } from './query.ts';

/**
 * `typeof f` for a path, `ReturnType<typeof f>` for a call of a path; undefined for anything else.
 * `ReturnType<typeof map>` of a GENERIC function drops its type arguments (`Op<unknown, unknown, {}>`), so a call of a
 * generic core combinator (one bound to `@better-effect/core`, see `coreCalleeOf`) is read from its op arguments:
 * `map(inner, f)` is the query of `inner`, `settle`/`timeout`/`provide`/`all`/`race`/`any` an op type built from the
 * queries of their ops, `recover` by handlers it can name the op type of core's `Recovered`, and a combinator whose
 * result the syntax cannot state (`mapError`, `orElse`, a recover by a handler over a local, ...) has no query: the
 * caller falls back instead of writing a wrong spec. A call of any other function,
 * including an own function named `map`, keeps `ReturnType<typeof f>`. A `coreOf` composed with `effectFormOf` also
 * reads the Effect forms of those combinators (T-1370) and gives no query for a call of any other `effect` member.
 *
 * Every name the query reads with `typeof` must be in scope at the op spec (T-1395): `site` is the outermost node
 * between `node` and the spec (the generator body, a callback around `node`, `node` itself), and a query that names
 * something declared inside it (a callback parameter, a body local, a shadowing block local) is undefined. Without a
 * `site` nothing is checked: the repair stage reads a view without parameters and checks the scope itself.
 */
export function queryOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
): string | undefined {
  return scopedAt(readQuery(node, coreOf, text), site);
}

/**
 * `type` when there is no `site` or nothing it reads with `typeof` is declared inside `site`, `hoisted` names apart
 * (see `queryOf`, `inScopeAt`).
 */
function scopedAt(
  type: string | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): string | undefined {
  return site === undefined ? type : inScopeAt(type, site, hoisted);
}

/** Recovered entries (see `recoveredParts`) when neither names anything declared inside `site`. */
function scopedParts(
  parts: CallSpecParts | undefined,
  site: NodeRecord | undefined,
  hoisted?: ReadonlySet<string>,
): CallSpecParts | undefined {
  const both = parts === undefined ? undefined : `${parts.error} & ${parts.deps}`;
  return scopedAt(both, site, hoisted) === undefined ? undefined : parts;
}

/**
 * Spec entries for a called operand. A call of a function, or of a combinator whose result the syntax can state, reads
 * its query (`ErrorOf<q>`, `Deps<q>`). `recover(op, handlers)` (and `Effect.catchTags`/`Effect.catchTag` under a
 * `coreOf` with `effectFormOf`) whose handlers can all be named gets the entries of core's `Recovered` (T-1383; an
 * inline arrow over module names stands for its body's query, T-1389); with a handler it cannot name at the op spec
 * it keeps the deps of `op` and no errors entry, so the repair stage adds what tsc reports. Any other core combinator
 * call states nothing: `ReturnType<typeof all>` of a generic function erases its type arguments, so naming it would
 * declare the wrong deps. With a `site` (see `queryOf`), an entry that names something declared inside it is dropped
 * the same way (T-1395): a recover keeps the deps of `op` when those are in scope, any other call keeps no entry, so
 * an out-of-scope name is never written and repair adds what tsc reports. `hoisted` names a local of `site` that a later
 * rewrite moves to module level (migrate-cache's memo hoist), which may be written. Undefined when the callee is not a
 * path.
 */
export function callSpecOf(
  node: NodeRecord,
  coreOf: CoreCallee,
  text?: TextOf,
  site?: NodeRecord,
  hoisted?: ReadonlySet<string>,
): CallSpec | undefined {
  const core = coreOf(node['callee']);
  const args = node['arguments'] as Args;
  const recovering = core !== undefined && RECOVERING.has(core);
  const recovered = recovering
    ? scopedParts(recoveredParts(core, args, coreOf, text), site, hoisted)
    : undefined;
  if (recovered !== undefined) return recovered;
  const raw = readQuery(node, coreOf, text);
  const query = scopedAt(raw, site, hoisted);
  if (query !== undefined) return { error: `ErrorOf<${query}>`, deps: `Deps<${query}>` };
  if (raw === undefined && (core === undefined || !COMBINATORS.has(core))) return undefined;
  const inner = recovering ? scopedAt(innerQuery(args, coreOf, text), site, hoisted) : undefined;
  return { error: '', deps: inner === undefined ? undefined : `Deps<${inner}>` };
}
