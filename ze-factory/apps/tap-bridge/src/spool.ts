import path from 'node:path';
import { parseJson, removePath } from '@better-effect/tools-io';
import { listFolder, readTextFile } from '@better-effect/zf-host-node';
import { hookEventOf, turnOf } from './model/hook.ts';
import { done } from './model/types.ts';
import type { Outcome, Reply, Seen, SpoolPort } from './model/types.ts';

function withReply(text: string, reply: string | undefined): string {
  const last = (reply ?? '').trim();
  if (last === '' || text.includes(last)) return text;
  return text === '' ? last : `${text}\n\n${last}`;
}

async function replyOf(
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
  const read = await readTextFile(transcript)({});
  if (read.kind !== 'ok') return read;
  const from = seen?.session === session ? seen.line : undefined;
  const turn = turnOf(read.value ?? '', parseJson, from);
  return done({ id: name, session, text: withReply(turn.text, reply), next: turn.next });
}

export function spoolPort(folder: string): SpoolPort {
  return {
    list: async (start) => {
      let seen = start;
      const names = await listFolder(folder)({});
      if (names.kind !== 'ok') return names;
      const replies: Reply[] = [];
      for (const name of names.value.filter((entry) => entry.endsWith('.json')).toSorted()) {
        const reply = await replyOf(folder, name, seen);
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
