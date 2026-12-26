import type { AuthorTrust } from '@better-effect/tools-pick';
import { CHANNELS_TOOL, EVENTS_PAGE, POST_MAX, WORKSPACES_TOOL } from './config.ts';
import type { Feed, Pass } from './bridge.ts';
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
import type { RepoEvent, Roster, RosterRow } from './model/feeds.ts';
import { blocksOf } from './model/forward.ts';
import { namedOf, roleChannels } from './model/setup.ts';
import { done, messageOf } from './model/types.ts';
import type { BridgeState, ChatLists, Outcome } from './model/types.ts';

const BLOCK_GAP = '\n\n';
const GAP_LINE =
  'Some earlier changes are not shown: more changes came than the bridge could read at one time.';

export interface FeedRooms {
  readonly status: string | undefined;
  readonly runners: string | undefined;
}

export interface FeedInput {
  readonly repository: string;
  readonly owner: string;
  readonly trust?: AuthorTrust;
  readonly events: () => Promise<Outcome<readonly unknown[]>>;
  readonly comments: () => Promise<Outcome<readonly unknown[]>>;
  readonly rows: () => Promise<Outcome<readonly RosterRow[]>>;
  readonly post: (role: keyof FeedRooms, text: string, key: string) => Promise<Outcome<void>>;
  readonly now: () => number;
  readonly keyOf: (reply: string, part: number) => string;
  readonly code: string;
  readonly statusMs: number;
  readonly runnersMs: number;
}

export interface Feeds {
  readonly status: Feed;
  readonly runners: Feed;
}

interface Part {
  readonly text: string;
  readonly key: string;
}

interface Told {
  readonly parts: Part[];
  readonly events: number | undefined;
  readonly traces: number | undefined;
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

function partsOf(input: FeedInput, role: keyof FeedRooms, text: string, name: string): Part[] {
  const blocks = role === 'status' ? text.split(BLOCK_GAP) : [text];
  return blocks
    .flatMap((block) => blocksOf(block, POST_MAX))
    .map((part, index) => ({ text: part, key: input.keyOf(`${role}-${name}`, index) }));
}

async function posted(
  input: FeedInput,
  role: keyof FeedRooms,
  parts: Part[],
): Promise<string | undefined> {
  for (let part = parts[0]; part !== undefined; part = parts[0]) {
    const sent = await input.post(role, part.text, part.key);
    if (sent.kind !== 'ok') return `${role}: ${messageOf(sent)}`;
    parts.shift();
  }
  return undefined;
}

function missed(events: readonly RepoEvent[], rows: number, after: number | undefined): boolean {
  if (after === undefined || rows < EVENTS_PAGE || events.length === 0) return false;
  return Math.min(...events.map((event) => event.id)) > after;
}

async function toldOf(input: FeedInput, state: BridgeState): Promise<Outcome<Told>> {
  const [read, said] = await Promise.all([input.events(), input.comments()]);
  if (read.kind !== 'ok') return read;
  const comments = said.kind === 'ok' ? said.value : [];
  const events = eventsOf(read.value);
  const ran = runsOf(comments, state.traces, input.trust);
  const notes = notesOf(comments, events, input.trust);
  const next = statusText(events, state.events, input.repository, notes, ran.runs);
  const alone = ran.runs.filter((run) => !next.used.includes(run.id));
  const runs = runText(alone, input.repository, events);
  const gap = missed(events, read.value.length, state.events) ? GAP_LINE : '';
  const text =
    state.events === undefined
      ? `The bridge watches ${input.repository}. Changes show here.`
      : [gap, next.text, runs].filter((part) => part !== '').join(BLOCK_GAP);
  const same = next.after === state.events && ran.after === state.traces;
  const name = `${String(next.after)}-${String(ran.after)}`;
  return done({
    parts: same ? [] : partsOf(input, 'status', text, name),
    events: next.after,
    traces: ran.after,
  });
}

function statusFeed(input: FeedInput): Feed {
  let due = 0;
  let told: Told | undefined;
  return async (state) => {
    if (input.now() < due) return { state, failure: undefined };
    if (told === undefined) {
      const read = await toldOf(input, state);
      if (read.kind !== 'ok') return { state, failure: `status: ${messageOf(read)}` };
      told = read.value;
    }
    const failure = await posted(input, 'status', told.parts);
    if (failure !== undefined) return { state, failure };
    const { events, traces } = told;
    told = undefined;
    due = input.now() + input.statusMs;
    const same = events === state.events && traces === state.traces;
    return { state: same ? state : { ...state, events, traces }, failure: undefined };
  };
}

function runnersFeed(input: FeedInput): Feed {
  let due = 0;
  let told: Roster | undefined;
  let last: Roster | undefined;
  let count = 0;
  let tried: string | undefined;
  let parts: Part[] = [];
  let failure: string | undefined;
  return async (state) => {
    if (input.now() < due) return { state, failure };
    const read = await input.rows();
    if (read.kind !== 'ok') return { state, failure: `runners: ${messageOf(read)}` };
    due = input.now() + input.runnersMs;
    const now = rosterOf(read.value);
    const steady = told === undefined || (last !== undefined && sameRoster(last, now));
    last = now;
    if (!steady) return { state, failure };
    const text = runnerText(told, now, input.owner, input.repository);
    if (text !== tried) {
      count += 1;
      tried = text;
      parts = partsOf(input, 'runners', text, `${input.code}-${String(count)}`);
    }
    failure = await posted(input, 'runners', parts);
    if (failure === undefined) {
      told = now;
      tried = undefined;
    } else {
      due = 0;
    }
    return { state, failure };
  };
}

export function feedsOf(input: FeedInput): Feeds {
  return { status: statusFeed(input), runners: runnersFeed(input) };
}

export function inTurn(feeds: Feeds): Feed {
  return async (state) => {
    const seen = await feeds.status(state);
    const { failure } = await feeds.runners(seen.state);
    return { state: seen.state, failure: seen.failure ?? failure };
  };
}

export function lateFeeds(open: () => Promise<Outcome<Feeds>>): Feeds {
  let opening: Promise<Outcome<Feeds>> | undefined;
  const late = (role: keyof Feeds): Feed => {
    return async (state): Promise<Pass> => {
      opening ??= open();
      const feeds = await opening;
      if (feeds.kind === 'ok') return feeds.value[role](state);
      opening = undefined;
      return { state, failure: `${role}: the channels were not read: ${messageOf(feeds)}` };
    };
  };
  return { status: late('status'), runners: late('runners') };
}
