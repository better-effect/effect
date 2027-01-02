import { causeOf, NamedError, op, runMain, settle } from '@better-effect/kernel';

const EXIT_OK = 0;
const EXIT_DEFECT = 1;

class ToolExit extends NamedError('ToolExit')<{ readonly code: number }> {}

const EXIT_OPTIONS = Object.freeze({
  exitCode: (failure: ToolExit) => failure.code,
  report: false,
  signals: Object.freeze([]),
});

function printError(thrown: unknown): void {
  console.error(thrown);
}

export function runEntry(main: () => Promise<number>): void {
  const entry = op<{ errors: ToolExit }>('lint-rules-entry')(async (ctx) => {
    const ended = await ctx.use(settle(op('lint-rules-main')(async () => main())));
    if (ended.kind !== 'ok') printError(causeOf(ended));
    const code = ended.kind === 'ok' ? ended.value : EXIT_DEFECT;
    return code === EXIT_OK ? code : ctx.fail(new ToolExit({ code }));
  });
  runMain(entry, EXIT_OPTIONS);
}
