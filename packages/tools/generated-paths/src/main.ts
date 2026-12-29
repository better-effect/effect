import { argv, cwd } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_CLEAN, main } from './generated-paths.ts';

class GeneratedPathsExit extends NamedError('GeneratedPathsExit')<{ readonly code: number }> {}

const entry = Object.freeze(
  op<{ errors: GeneratedPathsExit }>('generated-paths-entry')(async (ctx) => {
    const code = await main(argv.slice(2), cwd());
    return code === EXIT_CLEAN ? code : ctx.fail(new GeneratedPathsExit({ code }));
  }),
);

runMain(entry, { exitCode: (failure) => failure.code, report: false, signals: [] });
