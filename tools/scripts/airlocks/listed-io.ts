import { readFile } from 'node:fs/promises';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';

export type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

function reasonOf(thrown: unknown): string {
  return errorCode(thrown) ?? errorMessage(thrown);
}

async function settle<T>(
  work: Promise<T>,
  describe: (thrown: unknown) => string,
): Promise<Outcome<T>> {
  const [outcome] = await Promise.allSettled([work]);
  return outcome.status === 'fulfilled'
    ? { ok: true, value: outcome.value }
    : { ok: false, reason: describe(outcome.reason) };
}

export async function readTextFile(file: string, label: string): Promise<Outcome<string>> {
  return settle(readFile(file, 'utf8'), (thrown) => `${label} cannot be read: ${reasonOf(thrown)}`);
}

export async function parseJsonText(text: string, label: string): Promise<Outcome<unknown>> {
  return settle(
    new Promise<unknown>((resolve) => {
      resolve(JSON.parse(text));
    }),
    () => `${label} is not valid JSON`,
  );
}
