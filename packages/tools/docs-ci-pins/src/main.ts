import process from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, main } from './docs-ci-pins.ts';

class DocsCiPinsExit extends NamedError('DocsCiPinsExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: DocsCiPinsExit }>('docs-ci-pins-entry')(async (ctx) => {
    const code = await Promise.resolve(main(process.argv.slice(2), process.cwd(), console.log));
    return code === EXIT_PASS ? code : ctx.fail(new DocsCiPinsExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);
