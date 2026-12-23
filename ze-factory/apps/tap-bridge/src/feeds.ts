import { CHANNELS_TOOL, POST_MAX, RUNNERS_MS, STATUS_MS, WORKSPACES_TOOL } from './config.ts';
import type { Pass } from './bridge.ts';
import {
  eventsOf,
  notesOf,
  rosterOf,
  runnerText,
  runText,
  runsOf,
  sameRoster,
  statusText,
} from './model/feeds.ts';
import type { Roster, RosterRow } from './model/feeds.ts';
import { blocksOf } from './model/forward.ts';
import { namedOf, roleChannels } from './model/setup.ts';
import { done, messageOf } from './model/types.ts';
import type { BridgeState, ChatLists, Outcome } from './model/types.ts';

const BLOCK_GAP = '\n\n';

export interface FeedRooms {
  readonly status: string | undefined;
  readonly runners: string | undefined;
}

export interface FeedInput {
  readonly repository: string;
  readonly owner: string;
  readonly events: () => Promise<Outcome<readonly unknown[]>>;
  readonly comments: () => Promise<Outcome<readonly unknown[]>>;
  readonly rows: () => Promise<Outcome<readonly RosterRow[]>>;
  readonly post: (role: keyof FeedRooms, text: string, key: string) => Promise<Outcome<void>>;
  readonly now: () => number;
  readonly keyOf: (reply: string, part: number) => string;
  readonly code: string;
}

const NO_ROOMS: FeedRooms = Object.freeze({ status: undefined, runners: undefined });

export async function roomsOf(lists: ChatLists, desk: string): Promise<Outcome<FeedRooms>> {
  const workspaces = await lists.list(WORKSPACES_TOOL, {});
  if (workspaces.kind !== 'ok') return workspaces;
  for (const workspace of namedOf(workspaces.value, 'workspaceId')) {
    const listed = await lists.list(CHANNELS_TOOL, { workspaceId: workspace.id });
    if (listed.kind !== 'ok') return listed;
    const channels = namedOf(listed.value, 'roomId');
    if (!channels.some((channel) => channel.id === desk)) continue;
    return done({
      status: roleChannels(channels, 'status').at(0)?.id,
      runners: roleChannels(channels, 'runners').at(0)?.id,
    });
  }
  return done(NO_ROOMS);
}

async function posted(
  input: FeedInput,
  role: keyof FeedRooms,
  text: string,
  name: string,
): Promise<string | undefined> {
  const blocks = role === 'status' ? text.split(BLOCK_GAP) : [text];
  const parts = blocks.flatMap((block) => blocksOf(block, POST_MAX));
  for (const [index, part] of parts.entries()) {
    const sent = await input.post(role, part, input.keyOf(`${role}-${name}`, index));
    if (sent.kind !== 'ok') return `${role}: ${messageOf(sent)}`;
  }
  return undefined;
}

export function feedOf(input: FeedInput): (state: BridgeState) => Promise<Pass> {
  let statusDue = 0;
  let runnersDue = 0;
  let told: Roster | undefined;
  let last: Roster | undefined;
  let count = 0;

  const status = async (state: BridgeState): Promise<Pass> => {
    if (input.now() < statusDue) return { state, failure: undefined };
    statusDue = input.now() + STATUS_MS;
    const read = await input.events();
    if (read.kind !== 'ok') return { state, failure: `status: ${messageOf(read)}` };
    const said = await input.comments();
    const comments = said.kind === 'ok' ? said.value : [];
    const events = eventsOf(read.value);
    const ran = runsOf(comments, state.traces);
    const notes = notesOf(comments, events);
    const next = statusText(events, state.events, input.repository, notes, ran.runs);
    const alone = ran.runs.filter((run) => !next.used.includes(run.id));
    const runs = { text: runText(alone, input.repository, events), after: ran.after };
    if (next.after === state.events && runs.after === state.traces) {
      return { state, failure: undefined };
    }
    const text =
      state.events === undefined
        ? `The bridge watches ${input.repository}. Changes show here.`
        : [next.text, runs.text].filter((part) => part !== '').join('\n\n');
    const name = `${String(next.after)}-${String(runs.after)}`;
    const failure = await posted(input, 'status', text, name);
    return failure === undefined
      ? { state: { ...state, events: next.after, traces: runs.after }, failure: undefined }
      : { state, failure };
  };

  const runners = async (): Promise<string | undefined> => {
    if (input.now() < runnersDue) return undefined;
    runnersDue = input.now() + RUNNERS_MS;
    const read = await input.rows();
    if (read.kind !== 'ok') return `runners: ${messageOf(read)}`;
    const now = rosterOf(read.value);
    const steady = told === undefined || (last !== undefined && sameRoster(last, now));
    last = now;
    if (!steady) return undefined;
    const text = runnerText(told, now, input.owner, input.repository);
    count += 1;
    const failure = await posted(input, 'runners', text, `${input.code}-${String(count)}`);
    if (failure === undefined) told = now;
    return failure;
  };

  return async (state) => {
    const seen = await status(state);
    const failure = await runners();
    return { state: seen.state, failure: seen.failure ?? failure };
  };
}
