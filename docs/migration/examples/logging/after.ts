import { NamedError, op, run } from '@better-effect/core';

// There is no logger package: the op asks for a small log port as a dep.
interface LogPort {
  info(message: string): void;
  error(message: string, cause: Error): void;
}

class Boom extends NamedError('boom')<{ readonly message: string }> {}

const risky = op<{ errors: Boom }>('risky')(async (c) => c.fail(new Boom({ message: 'boom' })));

const task = op<{ deps: { readonly log: LogPort } }>('task')(async (c) => {
  c.deps.log.info('started');
  const outcome = await run(risky);
  if (outcome.kind === 'failure') c.deps.log.error('failed', outcome.error);
});

/** Observable log of the structured log lines example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const lines: string[] = [];
  const log: LogPort = {
    info: (message) => lines.push(`info:${message}`),
    error: (message, cause) => lines.push(`error:${message}:${cause.message}`),
  };
  await run(task, { log });
  return lines;
}
