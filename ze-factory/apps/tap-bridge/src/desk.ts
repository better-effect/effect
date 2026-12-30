import { shellKindOf } from '@better-effect/zf-sessions';
import type { DEFAULT_SESSION_HOST } from '@better-effect/zf-registry';
import { DESK_CHECKS, TERMINAL_NAME, TRUST_WAIT_MS } from './config.ts';
import { done } from './model/types.ts';
import type { Outcome, TerminalPort } from './model/types.ts';

type SessionHost = ReturnType<typeof DEFAULT_SESSION_HOST.connect>;

export interface DeskInput {
  readonly host: Pick<SessionHost, 'terminals' | 'foreground' | 'send'>;
  readonly checkMs: number;
  readonly now: () => number;
  readonly wait: (ms: number) => Promise<void>;
  readonly revive: () => Promise<Outcome<void>>;
  readonly log: (line: string) => void;
}

async function lost(input: DeskInput): Promise<Outcome<boolean>> {
  const listed = await input.host.terminals()({});
  if (listed.kind !== 'ok') return listed;
  const open = listed.value.some((row) => row.name === TERMINAL_NAME && row.ended === undefined);
  if (!open) return done(true);
  const foreground = await input.host.foreground(TERMINAL_NAME)({});
  if (foreground.kind !== 'ok') return foreground;
  const program = foreground.value?.at(0);
  return done(program !== undefined && shellKindOf(program) !== undefined);
}

export function deskTerminalPort(input: DeskInput): TerminalPort {
  let due = input.now() + input.checkMs;

  const alive = async (): Promise<Outcome<void>> => {
    if (input.checkMs === 0) return done(undefined);
    for (let check = 0; check < DESK_CHECKS; check += 1) {
      if (check > 0) await input.wait(TRUST_WAIT_MS);
      const gone = await lost(input);
      if (gone.kind !== 'ok') return gone;
      if (!gone.value) return done(undefined);
    }
    input.log('the desk session is gone: it starts again');
    return input.revive();
  };

  return {
    tend: async () => {
      if (input.checkMs === 0 || input.now() < due) return done(undefined);
      const kept = await alive();
      if (kept.kind === 'ok') due = input.now() + input.checkMs;
      return kept;
    },
    send: async (text) => {
      const kept = await alive();
      return kept.kind === 'ok' ? input.host.send(TERMINAL_NAME, text)({}) : kept;
    },
  };
}
