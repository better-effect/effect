import { NamedError, any, op, race, run } from '@better-effect/core';

class MirrorDown extends NamedError('mirror-down') {}

// An op that never finishes on its own: it only ends when the run aborts it.
function hang(name: string, aborted: string[]) {
  return op('hang')(async (c) => {
    await new Promise<never>((_resolve, reject) => {
      c.signal.addEventListener('abort', () => {
        aborted.push(name);
        reject(c.signal.reason);
      });
    });
    return name;
  });
}

const fast = op('fast')(async () => 'fast');
const down = op<{ errors: MirrorDown }>('down')(async (c) => c.fail(new MirrorDown()));
const second = op('second')(async () => 'second');

/** Observable log of the first success wins, losers are aborted example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const aborted: string[] = [];
  const log: string[] = [];
  // race: the first op to finish decides, whether it succeeded or failed.
  const raced = await run(race([hang('slow', aborted), fast]));
  if (raced.kind === 'ok') log.push(`race:${raced.value}`);
  // any: the first success decides; a failure before it is ignored.
  const picked = await run(any([down, second, hang('late', aborted)]));
  if (picked.kind === 'ok') log.push(`any:${picked.value}`);
  log.push(`losers-aborted:${String(aborted.includes('slow') && aborted.includes('late'))}`);
  return log;
}
