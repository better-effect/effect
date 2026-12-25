import path from 'node:path';
import { parseJson, removePath } from '@better-effect/tools-io';
import { listFolder, readTextFile } from '@better-effect/zf-host-node';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { folderBell, linesFrom } from './airlocks/files.ts';
import type { Bell } from './airlocks/files.ts';
import type { BridgeError } from './model/error.ts';
import { hookEventOf, turnOf } from './model/hook.ts';
import type { Turn } from './model/hook.ts';
import { done } from './model/types.ts';
import type { Outcome, Reply, Seen, SpoolPort } from './model/types.ts';

function withReply(text: string, reply: string | undefined): string {
  const last = (reply ?? '').trim();
  if (last === '' || text.includes(last)) return text;
  return text === '' ? last : `${text}\n\n${last}`;
}

interface Place {
  readonly transcript: string;
  readonly line: number;
  readonly end: number;
}

type TurnReader = (transcript: string, from: number | undefined) => Op<Turn, BridgeError>;

function turnReader(): TurnReader {
  let place: Place | undefined;
  return (transcript, from) =>
    op<{ errors: BridgeError }>('read-turn')(async (ctx) => {
      const known = place?.transcript === transcript && place.line === from ? place : undefined;
      const read = await ctx.use(linesFrom(transcript, known?.end ?? 0));
      const base = known !== undefined && read.start === known.end ? known.line : 0;
      const turn = turnOf(read.text, parseJson, base === 0 ? from : 0);
      const next = base + turn.next;
      place = { transcript, line: next, end: read.end };
      return { text: turn.text, next };
    });
}

export function spoolBell(folder: string): Op<Bell, BridgeError> {
  return op<{ errors: BridgeError }>('spool-bell')(async (ctx) => ctx.use(folderBell(folder)));
}

async function replyOf(
  turnFrom: TurnReader,
  folder: string,
  name: string,
  seen: Seen | undefined,
): Promise<Outcome<Reply>> {
  const text = await readTextFile(path.join(folder, name))({});
  if (text.kind !== 'ok') return text;
  const event = hookEventOf(text.value ?? '', parseJson);
  if (event.kind !== 'ok') return done({ id: name, session: '', text: '' });
  const { reply, session, transcript } = event.value;
  if (transcript === undefined) return done({ id: name, session, text: reply ?? '' });
  const turn = await turnFrom(transcript, seen?.session === session ? seen.line : undefined)({});
  if (turn.kind !== 'ok') return done({ id: name, session, text: reply ?? '' });
  return done({
    id: name,
    session,
    text: withReply(turn.value.text, reply),
    next: turn.value.next,
  });
}

export function spoolPort(folder: string): SpoolPort {
  const turnFrom = turnReader();
  return {
    list: async (start) => {
      let seen = start;
      const names = await listFolder(folder)({});
      if (names.kind !== 'ok') return names;
      const replies: Reply[] = [];
      for (const name of names.value.filter((entry) => entry.endsWith('.json')).toSorted()) {
        const reply = await replyOf(turnFrom, folder, name, seen);
        if (reply.kind !== 'ok') return reply;
        replies.push(reply.value);
        const { next, session } = reply.value;
        if (next !== undefined) seen = { session, line: next };
      }
      return done(replies);
    },
    remove: async (id) =>
      Promise.resolve(
        path.basename(id) === id ? removePath(path.join(folder, id)) : done(undefined),
      ),
  };
}
