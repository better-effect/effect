import { afterEach, describe, expect, it } from '@rstest/core';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { API_RULES } from '../../../../tools/scripts/lint-api.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const SIGNAL_RULES = API_RULES.filter(({ id }) => id.includes('signal'));
const GROWING = ['1 create.send', '2 create', '2 create'];
const PORT = 'interface Port<T> { send(signal: T): void }';
const NESTED = 'type Port<T> = { nested: { send(signal: T): void } };';
const VAULT = 'declare class Vault<T> { private seal(signal: T): void }';
const WRAP = 'type Wrap<T> = { inner: T };';
const LEVELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
const METHODS = LEVELS.flatMap((left) =>
  LEVELS.map((right) => `${left}${right}<A>(value: A): Builder<A>;`),
);

function reportedIn(...rows: readonly string[]): readonly string[] {
  const root = createFixtureRoot({ demo: `${rows.join('\n')}\n` });
  const { findings } = reportOk(root, SIGNAL_RULES, SOURCES);
  return findings.map(({ line, name }) => `${String(line)} ${name}`);
}

const reported = (type: string, ...rows: readonly string[]): readonly string[] =>
  reportedIn(...rows, `export declare function create(): ${type};`);

afterEach(removeFixtureRoots);

describe('lint:api signal rules through instantiated types', () => {
  it('[IGS-01] [regression] a nested method is reported like its inline form', () => {
    const inline = '{ nested: { send(signal: AbortSignal): void } }';
    expect(reported('Port<AbortSignal>', NESTED)).toStrictEqual(['1 create.nested.send']);
    expect(reported(inline)).toStrictEqual(['1 create.nested.send']);
  });

  it('[IGS-02] [regression] a nested callback with the signal first is reported once', () => {
    const port = 'type Port<T> = { nested: { accept: (signal: T, context: number) => void } };';
    expect(reported('Port<AbortSignal>', port)).toStrictEqual(['1 create.nested.accept']);
  });

  it('[IGS-03] [regression] a signature inherited from a generic base is reported once', () => {
    const base = 'declare class Base<T> { send(signal: T): void }';
    const sender = 'export interface Sender extends Port<AbortSignal> {}';
    const mailer = 'export declare class Mailer extends Base<AbortSignal> {}';
    expect(reportedIn(PORT, sender)).toStrictEqual(['1 Sender.send']);
    expect(reportedIn(base, mailer)).toStrictEqual(['1 Mailer.send']);
  });

  it('[IGS-04] [regression] shapes that expose no signal are not reported', () => {
    expect(reported('Port<number>', NESTED)).toStrictEqual([]);
    expect(reported('Port<AbortController>', NESTED)).toStrictEqual([]);
    expect(reported('Vault<AbortSignal>', VAULT)).toStrictEqual([]);
    expect(reportedIn(PORT, 'export interface Sender extends Port<number> {}')).toStrictEqual([]);
  });

  it.each([
    ['the same argument', 'Ring<T>'],
    ['an argument that grows', 'Ring<{ held: T }>'],
  ])('[IGS-05] [regression] recursion with %s reports send, only growth stops', (_what, next) => {
    const ring = `interface Ring<T> { next: ${next}; send(signal: T): void }`;
    const expected = next === 'Ring<T>' ? ['1 create.send'] : GROWING;
    expect(reported('Ring<AbortSignal>', ring)).toStrictEqual(expected);
  });

  it.each([
    ['a union', 'held: Port<T> | string'],
    ['an array element', 'held: readonly Port<T>[]'],
    ['a method return', 'held(): Port<T>'],
  ])('[IGS-06] [regression] %s that carries the member is reported once', (_what, member) => {
    const box = `interface Box<T> { ${member} }`;
    expect(reported('Box<AbortSignal>', PORT, box)).toStrictEqual(['1 create.held.send']);
  });

  it('[IGS-07] [regression] a signal nine levels deep is reported once', () => {
    const open = LEVELS.map((level) => `{ ${level}: `).join('');
    const close = ' }'.repeat(LEVELS.length);
    const body = `${open}{ send(signal: T): void }${close}`;
    const wrapped = `${'Wrap<'.repeat(LEVELS.length)}Port<AbortSignal>${'>'.repeat(LEVELS.length)}`;
    const deepName = `1 create.${LEVELS.join('.')}.send`;
    const wrappedName = `1 create${'.inner'.repeat(LEVELS.length)}.send`;
    expect(reported('Deep<AbortSignal>', `type Deep<T> = ${body};`)).toStrictEqual([deepName]);
    expect(reported(wrapped, PORT, WRAP)).toStrictEqual([wrappedName]);
  });

  it('[IGS-08] [regression] many generic methods that return their own type end', () => {
    const builder = `interface Builder<T> { ${METHODS.join(' ')} send(signal: T): void }`;
    expect(reported('Builder<AbortSignal>', builder)).toStrictEqual(['1 create.send']);
  });

  it.each([3, 8])('[IGS-09] [regression] a conditional type of limit %i is followed', (limit) => {
    const end = `N['length'] extends ${String(limit)} ? { send(signal: T): void }`;
    const deep = `interface Deep<T, N extends unknown[]> { next: ${end} : Deep<T, [...N, 0]> }`;
    const name = `1 create${'.next'.repeat(limit + 1)}.send`;
    expect(reported('Deep<AbortSignal, []>', deep)).toStrictEqual([name]);
  });

  it.each([
    ['an array', 'a: Grow<T[]>;'],
    ['three forms', 'a: Grow<[T]>; b: Grow<T[]>; c: Grow<{ x: T }>;'],
    ['a pair', 'a: Grow<[T, T]>;'],
  ])('[IGS-10] [regression] growth as %s reports send and both stops', (_what, members) => {
    const grow = `interface Grow<T> { ${members} send(signal: T): void }`;
    expect(reported('Grow<AbortSignal>', grow)).toStrictEqual(GROWING);
  });
});
