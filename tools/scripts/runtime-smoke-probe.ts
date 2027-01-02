import process from 'node:process';
import { callbackify } from 'node:util';

const OP_MODE = 'op';
const OP_NAME = 'runtime-smoke probe';
const OP_VALUE = 'runtime-smoke value';

type Callable = (...args: readonly unknown[]) => unknown;

interface Core {
  readonly op: Callable;
  readonly run: Callable;
}

// oxlint-disable-next-line local/no-guard-copy -- runtime-smoke runs this file alone under bun, deno and node, so it imports only node built-in modules
function isCallable(value: unknown): value is Callable {
  return typeof value === 'function';
}

function isCore(value: unknown): value is Core {
  if (typeof value !== 'object' || value === null) return false;
  return 'op' in value && isCallable(value.op) && 'run' in value && isCallable(value.run);
}

async function opProblem(loaded: unknown): Promise<string | undefined> {
  if (!isCore(loaded)) return 'the package exports no op and run';
  const define = loaded.op(OP_NAME);
  if (!isCallable(define)) return 'op did not return a function that takes the body';
  const result: unknown = await loaded.run(define(async () => await Promise.resolve(OP_VALUE)));
  if (typeof result !== 'object' || result === null || !('kind' in result)) {
    return 'run ended with kind undefined';
  }
  if (result.kind !== 'ok') return `run ended with kind ${String(result.kind)}`;
  return 'value' in result && result.value === OP_VALUE ? undefined : 'run gave another value';
}

function failureText(error: unknown): string {
  // oxlint-disable-next-line local/no-guard-copy -- runtime-smoke runs this file alone under bun, deno and node, so it imports only node built-in modules
  return error instanceof Error ? error.message : String(error);
}

async function checkedOpProblem(loaded: unknown): Promise<string | undefined> {
  const { promise, resolve } = Promise.withResolvers<string | undefined>();
  const ended = (error: Error | null, problem: string | undefined): void => {
    resolve(error === null ? problem : `the op check threw: ${failureText(error)}`);
  };
  callbackify(opProblem)(loaded, ended);
  return promise;
}

async function probe(args: readonly string[]): Promise<number> {
  const [url = '', done = '', mode] = args;
  const loaded: unknown = await import(url);
  const problem = mode === OP_MODE ? await checkedOpProblem(loaded) : undefined;
  if (problem === undefined) {
    process.stdout.write(`\n${done}\n`);
    return 0;
  }
  process.stderr.write(`op probe: ${problem}\n`);
  return 1;
}

process.exitCode = await probe(process.argv.slice(2));
