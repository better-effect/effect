import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ThreadState } from '@better-effect/zf-ports';
import type { TrackerError } from '@better-effect/zf-model';
import type { GhContext } from './gh-tools.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import { repositoryOf } from './graph-ids.ts';
import { recordField, textField } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { unreadable } from './tracker-decode.ts';

function knownState(kind: unknown, state: unknown): state is 'OPEN' | 'CLOSED' | 'MERGED' {
  return state === 'OPEN' || state === 'CLOSED' || (kind === 'PullRequest' && state === 'MERGED');
}
function decode(data: Row, n: number): ThreadState | undefined {
  const key = `n${String(n)}`;
  if (data[key] === null) return { number: n, kind: 'missing', state: 'missing', updatedAt: '' };
  const row = recordField(data, key);
  if (row?.['number'] !== n) return undefined;
  const kind = row['__typename'];
  const state = kind === 'Issue' ? row['status'] : row['pullStatus'];
  const updatedAt = textField(row, 'updatedAt');
  if (
    (kind !== 'Issue' && kind !== 'PullRequest') ||
    updatedAt === undefined ||
    !Number.isFinite(Date.parse(updatedAt))
  )
    return undefined;
  if (!knownState(kind, state)) return undefined;
  return { number: n, kind, state, updatedAt };
}
function missingAlias(error: unknown, root: Row, numbers: readonly number[]): boolean {
  if (!isRecord(error) || error['type'] !== 'NOT_FOUND') return false;
  const path = error['path'];
  if (!Array.isArray(path) || path.length !== 2 || path[0] !== 'repository') return false;
  return numbers.some((n) => path[1] === `n${String(n)}` && root[`n${String(n)}`] === null);
}
function decoded(output: string, numbers: readonly number[]): readonly ThreadState[] | undefined {
  const root = repositoryOf(output);
  if (!root) return undefined;
  const errors = recordOfJSON(output)?.['errors'];
  if (
    errors !== undefined &&
    (!Array.isArray(errors) || !errors.every((e: unknown) => missingAlias(e, root, numbers)))
  )
    return undefined;
  const found: ThreadState[] = [];
  for (const n of numbers) {
    const row = decode(root, n);
    if (row === undefined) return undefined;
    found.push(row);
  }
  return found;
}
const MAX_GRAPHQL_INT = 2147483647;
export function threadStates(
  context: GhContext,
  numbers: readonly number[],
): Op<readonly ThreadState[], TrackerError> {
  return op<{ errors: TrackerError }>('thread-states')(async (ctx) => {
    const [owner = '', repo = ''] = context.repository.split('/');
    const requested = [...new Set(numbers)];
    const unique = requested.filter((n) => n <= MAX_GRAPHQL_INT);
    const missing: ThreadState[] = requested
      .filter((n) => n > MAX_GRAPHQL_INT)
      .map((number) => ({ number, kind: 'missing', state: 'missing', updatedAt: '' }));
    if (requested.some((n) => !Number.isSafeInteger(n) || n <= 0))
      return ctx.fail(unreadable('thread number', false));
    if (unique.length === 0) return missing;
    const fields = unique.map(
      (n) =>
        `n${String(n)}:issueOrPullRequest(number:${String(n)}){__typename ... on Issue{number status:state updatedAt} ... on PullRequest{number pullStatus:state updatedAt}}`,
    );
    const query = `query($o:String!,$r:String!){repository(owner:$o,name:$r){${fields.join(' ')}}}`;
    const output = await ctx.use(
      context.run(
        ['api', 'graphql', '-f', `query=${query}`, '-f', `o=${owner}`, '-f', `r=${repo}`],
        { write: false, partial: true },
      ),
    );
    const rows = decoded(output, unique) ?? ctx.fail(unreadable('thread states', false));
    return [...rows, ...missing].toSorted(
      (a, b) => requested.indexOf(a.number) - requested.indexOf(b.number),
    );
  });
}
