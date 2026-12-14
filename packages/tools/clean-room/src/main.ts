import { notImplemented, op, runMain } from '@better-effect/kernel';
import type { CleanRoomExit } from './errors.ts';

runMain(
  op<{ errors: CleanRoomExit }>('clean-room')(() => {
    return notImplemented();
  }),
  { exitCode: ({ code }) => code, report: false, signals: [] },
);
