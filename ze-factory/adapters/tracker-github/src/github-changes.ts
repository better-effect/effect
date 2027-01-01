import { threadStates } from './thread-states.ts';
import { op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { TrackerError } from '@better-effect/zf-model';
import type { ChangeFeedPort, EdgeEvent, ItemChange, ItemChanges } from '@better-effect/zf-ports';
import { EVENT_ROWS } from './gh-project.ts';
import { ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { errorPathsOf, repositoryOf } from './graph-ids.ts';
import { numberField, recordField, textField } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { decodeAll, unreadable } from './tracker-decode.ts';

export const CHANGED_ISSUES = 100;
export const CHANGED_PULLS = 50;
const EVENT_PAGE = 50;
const STAMP: Readonly<RegExp> = Object.freeze(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u);
const EDGE_EVENT: Readonly<RegExp> = Object.freeze(/^block(?:ed_by|ing)_(?:added|removed)$/u);
const NEWEST = 'orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number updatedAt}}';
export const CHANGE_QUERY = `query($o:String!,$r:String!){repository(owner:$o,name:$r){issues(first:${String(CHANGED_ISSUES)},${NEWEST} pullRequests(first:${String(CHANGED_PULLS)},${NEWEST}}}`;

interface EventRow {
  readonly id: number;
  readonly edge: EdgeEvent | undefined;
}

function toChange(row: unknown): ItemChange | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const updatedAt = textField(row, 'updatedAt');
  if (number === undefined || updatedAt === undefined || !STAMP.test(updatedAt)) return undefined;
  return { number, updatedAt };
}

function changesOf(repository: Row, key: string): readonly ItemChange[] | undefined {
  const nodes = recordField(repository, key)?.['nodes'];
  return isArray(nodes) ? decodeAll(nodes, toChange) : undefined;
}

function reaches(rows: readonly ItemChange[], limit: number, since: string | undefined): boolean {
  if (rows.length < limit) return true;
  return since !== undefined && rows.some((row) => row.updatedAt < since);
}

function changesIn(output: string, since: string | undefined): ItemChanges | undefined {
  const repository = errorPathsOf(output).length === 0 ? repositoryOf(output) : undefined;
  if (repository === undefined) return undefined;
  const issues = changesOf(repository, 'issues');
  const pulls = changesOf(repository, 'pullRequests');
  if (issues === undefined || pulls === undefined) return undefined;
  const whole = reaches(issues, CHANGED_ISSUES, since) && reaches(pulls, CHANGED_PULLS, since);
  return { rows: [...issues, ...pulls], whole };
}

function toEvent(row: unknown): EventRow | undefined {
  if (!isRecord(row)) return undefined;
  const id = numberField(row, 'id');
  const event = textField(row, 'event');
  if (id === undefined || event === undefined) return undefined;
  if (!EDGE_EVENT.test(event) || row['number'] === null) return { id, edge: undefined };
  const number = numberField(row, 'number');
  return number === undefined ? undefined : { id, edge: { id, number } };
}

export function githubChanges(context: GhContext): ChangeFeedPort {
  const { api, owner, name, read, rows } = ghTools(context);
  const args = ['api', 'graphql', '-f', `query=${CHANGE_QUERY}`, '-f', `o=${owner}`];
  return {
    threadStates: (numbers) => threadStates(context, numbers),
    itemsSince: (since) =>
      op<{ errors: TrackerError }>('changed-items')(async (ctx) => {
        const output = await ctx.use(read([...args, '-f', `r=${name}`]));
        return changesIn(output, since) ?? ctx.fail(unreadable('changed items', false));
      }),
    newestEvents: () =>
      op<{ errors: TrackerError }>('newest-item-events')(async (ctx) => {
        const path = `${api}/issues/events?per_page=${String(EVENT_PAGE)}`;
        const events = await ctx.use(
          rows('item events', ['api', path, '--jq', EVENT_ROWS], (lines) =>
            decodeAll(lines, toEvent),
          ),
        );
        return {
          ids: events.map((event) => event.id),
          edges: events.flatMap(({ edge }) => (edge === undefined ? [] : [edge])),
        };
      }),
  };
}
