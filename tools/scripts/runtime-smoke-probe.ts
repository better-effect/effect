import process from 'node:process';

const OP_MODE = 'op';
const OP_NAME = 'runtime-smoke probe';
const OP_VALUE = 'runtime-smoke value';

type Callable = (...args: readonly unknown[]) => unknown;

interface Core {
  readonly op: Callable;
  readonly run: Callable;
}

// oxlint-disable-next-line local/no-guard-copy -- runtime-smoke runs this file alone under bun, deno and node, so it imports only node:process
function isCallable(value: unknown): value is Callable {
  return typeof value === 'function';
}

function isCore(value: unknown): value is Core {
  if (typeof value !== 'object' || value === null) return false;
  return isCallable(Reflect.get(value, 'op')) && isCallable(Reflect.get(value, 'run'));
}

async function opProblem(loaded: unknown): Promise<string | undefined> {
  if (!isCore(loaded)) return 'the package exports no op and run';
  const define = loaded.op(OP_NAME);
  if (!isCallable(define)) return 'op did not return a function that takes the body';
  const result: unknown = await loaded.run(define(async () => await Promise.resolve(OP_VALUE)));
  const kind: unknown = Reflect.get(Object(result), 'kind');
  if (kind !== 'ok') return `run ended with kind ${String(kind)}`;
  return Reflect.get(Object(result), 'value') === OP_VALUE ? undefined : 'run gave another value';
}

function failureText(error: unknown): string {
  // oxlint-disable-next-line local/no-guard-copy -- runtime-smoke runs this file alone under bun, deno and node, so it imports only node:process
  return error instanceof Error ? error.message : String(error);
}

async function checkedOpProblem(loaded: unknown): Promise<string | undefined> {
  const [settled] = await Promise.allSettled([opProblem(loaded)] as const);
  return settled.status === 'fulfilled'
    ? settled.value
    : `the op check threw: ${failureText(settled.reason)}`;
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
