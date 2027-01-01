import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ThreadState } from '@better-effect/zf-ports';
import type { TrackerError } from '@better-effect/zf-model';
import type { GhContext } from './gh-tools.ts';
import { repositoryOf, errorPathsOf } from './graph-ids.ts';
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
function decoded(output: string, numbers: readonly number[]): readonly ThreadState[] | undefined {
  const root = repositoryOf(output);
  if (!root || errorPathsOf(output).length > 0) return undefined;
  const found: ThreadState[] = [];
  for (const n of numbers) {
    const row = decode(root, n);
    if (row === undefined) return undefined;
    found.push(row);
  }
  return found;
}
export function threadStates(
  context: GhContext,
  numbers: readonly number[],
): Op<readonly ThreadState[], TrackerError> {
  return op<{ errors: TrackerError }>('thread-states')(async (ctx) => {
    const [owner = '', repo = ''] = context.repository.split('/');
    const unique = [...new Set(numbers)];
    if (unique.some((n) => !Number.isSafeInteger(n) || n <= 0))
      return ctx.fail(unreadable('thread number', false));
    if (unique.length === 0) return [];
    const fields = unique.map(
      (n) =>
        `n${String(n)}:issueOrPullRequest(number:${String(n)}){__typename ... on Issue{number status:state updatedAt} ... on PullRequest{number pullStatus:state updatedAt}}`,
    );
    const query = `query($o:String!,$r:String!){repository(owner:$o,name:$r){${fields.join(' ')}}}`;
    const output = await ctx.use(
      context.run(
        ['api', 'graphql', '-f', `query=${query}`, '-f', `o=${owner}`, '-f', `r=${repo}`],
        { write: false },
      ),
    );
    return decoded(output, unique) ?? ctx.fail(unreadable('thread states', false));
  });
}
