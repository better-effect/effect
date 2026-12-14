import { argv } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import { main } from './clean-room.ts';
import { CleanRoomExit } from './errors.ts';

runMain(
  op<{ errors: CleanRoomExit }>('clean-room')(async (context) => {
    const code = await context.use(main(argv.slice(2), process.cwd()));
    return code === 0 ? undefined : context.fail(new CleanRoomExit({ code }));
  }),
  { exitCode: ({ code }) => code, report: false, signals: [] },
);
