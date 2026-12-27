import { afterEach, describe, expect, it } from '@rstest/core';
import { callbackSignalLast } from '../../../../tools/scripts/lint-api/callback-signal-last.ts';
import { signalInOptions } from '../../../../tools/scripts/lint-api/signal-in-options.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const methods = Array.from(
  { length: 3 },
  (_, index) => `z${String(index)}<B>(o: B): Deep<S, [A, B], [...N, 0]>;`,
).join(' ');

const send = `{ next: N['length'] extends 3 ? { send(signal: S): void } : Deep<S, A, [...N, 0]> }`;
const callback = `{ next: N['length'] extends 3 ? { send: (signal: S, n: number) => void } : Deep<S, A, [...N, 0]> }`;
const growing = `{ ${methods} late: N['length'] extends 12 ? { send(signal: S): void } : 0 }`;

const forms = { literal: '', nullable: ' | undefined', intersection: ' & { readonly key: A }' };

const gate = (body: string, ref: string, binding = 'AbortSignal, B') =>
  `type Deep<S, A, N extends unknown[]> = ${body}; type G<B> = Deep<${binding}, []>; type H<B> = G<B[]>;\nexport interface Gate<B> { readonly late: ${ref} }\n`;

const checked = (source: string) =>
  reportOk(
    createFixtureRoot({ demo: source }),
    [signalInOptions, callbackSignalLast],
    SOURCES,
  ).findings.map(
    ({ rule, line, name, message }) =>
      `${rule} ${String(line)} ${name} ${String(message.includes('the signal check stopped'))}`,
  );

const each = (run: (suffix: string) => unknown) =>
  Object.fromEntries(Object.entries(forms).map(([form, suffix]) => [form, run(suffix)]));

describe('scratch: alias forwarding', () => {
  afterEach(removeFixtureRoots);

  it('a type that ends reports its signal', () => {
    const found = each((suffix) => ({
      array: checked(gate(send + suffix, 'G<B[]>')),
      tuple: checked(gate(send + suffix, 'G<[B]>')),
      bare: checked(gate(send + suffix, 'G<B>')),
      chain: checked(gate(send + suffix, 'H<B>')),
      callback: checked(gate(callback + suffix, 'G<B[]>')),
      unbound: checked(gate(send + suffix, 'G<B[]>', 'B, B')),
    }));
    expect(found).toBe('PRINT');
  }, 120_000);

  it('a type that grows reports its stop', () => {
    const found = each((suffix) => ({
      array: checked(gate(growing + suffix, 'G<B[]>')),
      bare: checked(gate(growing + suffix, 'G<B>')),
      unbound: checked(gate(growing + suffix, 'G<B>', 'B, B')),
    }));
    expect(found).toBe('PRINT');
  }, 120_000);
});
