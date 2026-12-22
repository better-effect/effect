import path from 'node:path';
import { parseJson, removePath } from '@better-effect/tools-io';
import { listFolder, readTextFile } from '@better-effect/zf-host-node';
import { hookEventOf, lastReplyOf } from './model/hook.ts';
import { done } from './model/types.ts';
import type { Outcome, Reply, SpoolPort } from './model/types.ts';

async function replyOf(folder: string, name: string): Promise<Outcome<Reply>> {
  const text = await readTextFile(path.join(folder, name))({});
  if (text.kind !== 'ok') return text;
  const event = hookEventOf(text.value ?? '', parseJson);
  if (event.kind !== 'ok') return done({ id: name, session: '', text: '' });
  const { reply, session, transcript } = event.value;
  if (reply !== undefined || transcript === undefined) {
    return done({ id: name, session, text: reply ?? '' });
  }
  const read = await readTextFile(transcript)({});
  if (read.kind !== 'ok') return read;
  return done({ id: name, session, text: lastReplyOf(read.value ?? '', parseJson) ?? '' });
}

export function spoolPort(folder: string): SpoolPort {
  return {
    list: async () => {
      const names = await listFolder(folder)({});
      if (names.kind !== 'ok') return names;
      const replies: Reply[] = [];
      for (const name of names.value.filter((entry) => entry.endsWith('.json')).toSorted()) {
        const reply = await replyOf(folder, name);
        if (reply.kind !== 'ok') return reply;
        replies.push(reply.value);
      }
      return done(replies);
    },
    remove: async (id) =>
      Promise.resolve(
        path.basename(id) === id ? removePath(path.join(folder, id)) : done(undefined),
      ),
  };
}
