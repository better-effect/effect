import type { Writable } from 'node:stream';

export interface GuardedConsole {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly quiet: (why: string) => void;
  readonly isQuiet: () => boolean;
}

export function guardedConsole(streams: {
  readonly stdout: Writable;
  readonly stderr: Writable;
}): GuardedConsole {
  const state = { quiet: false };
  const silent = (): void => {
    state.quiet = true;
  };
  streams.stdout.on('error', silent);
  streams.stderr.on('error', silent);
  const writer =
    (stream: Writable) =>
    (line: string): void => {
      if (!state.quiet) stream.write(`${line}\n`);
    };
  return {
    out: writer(streams.stdout),
    err: writer(streams.stderr),
    quiet: silent,
    isQuiet: () => state.quiet,
  };
}
