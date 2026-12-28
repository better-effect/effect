import { describe, expect, it } from '@rstest/core';
import {
  ALL_KINDS,
  DECLARATIONS,
  IMPORT_CORE,
  NOT_OK_GUARD,
  STRICT_DIR,
  expectNoSuggestion,
  expectRepaired,
  expectSilent,
  inRead,
  lines,
  reportOf,
  reportsOf,
  sample,
} from '../support/result-lint.ts';

const strict = { dir: STRICT_DIR };

const EXPORTED_RESULT = lines(
  "import type { Result } from '@better-effect/core';",
  'export declare const r: Result<number, string>;',
);

const readerOf = (call: string, ...members: string[]): string =>
  lines(
    IMPORT_CORE,
    EXPORTED_RESULT,
    'export class Reader {',
    ...members,
    'read() {',
    `if (r.kind !== 'ok') return ${call};`,
    'return r.value;',
    '}',
    '}',
  );

type Sample = readonly [call: string, ...members: string[]];

const expectNoneFor = (...samples: readonly Sample[]): void => {
  for (const [call, ...members] of samples) {
    expectNoSuggestion(readerOf(call, ...members), call, STRICT_DIR);
  }
};

const expectRepairFor = (...samples: readonly Sample[]): void => {
  for (const [call, ...members] of samples) {
    expectRepaired(readerOf(call, ...members), call, strict);
  }
};

describe('[no-unreachable-rethrow] the suggestion strands no private member', () => {
  const LABEL = 'unreachable(this.label + r.kind)';
  const HASH_LABEL = 'unreachable(this.#label + r.kind)';
  const SET_LABEL = 'unreachable((this.label = r.kind))';
  const LABEL_FIELD = "private label: string = 'lost ';";
  const LABEL_GETTER = "private get label() { return 'lost '; }";
  const LABEL_SETTER = 'private set label(value: string) { void value; }';
  const TAG = 'unreachable(this[Symbol.toStringTag] + r.kind)';
  const TAG_FIELD = "private [Symbol.toStringTag] = 'lost ';";

  it('[NUR-85] [regression] no suggestion when the message holds the only read of a private member', () => {
    const samples = [
      [HASH_LABEL, "readonly #label = 'lost ';"],
      [LABEL, "private readonly label: string = 'lost ';"],
      [LABEL, 'constructor(private readonly label: string) {}'],
      ["unreachable(this['label'] + r.kind)", "private readonly label: string = 'lost ';"],
      ['unreachable(this.#label() + r.kind)', "#label() { return 'lost '; }"],
      ['unreachable(Reader.label + r.kind)', "private static readonly label: string = 'lost ';"],
      ['unreachable(String(#label in this) + r.kind)', "readonly #label = 'lost ';"],
    ] as const;
    for (const [call, member] of samples) {
      expectNoSuggestion(readerOf(call, member), call, STRICT_DIR);
    }
  });

  it('[NUR-86] [regression] a private member that is read elsewhere does not stop the suggestion', () => {
    const samples = [
      [HASH_LABEL, "readonly #label = 'lost ';", 'size() { return this.#label.length; }'],
      [LABEL, "private readonly label: string = 'x';", 'size() { return this.label.length; }'],
      [LABEL, 'constructor(private readonly label: string) {}', 'size() { return this.label; }'],
      [LABEL, "private readonly label = 'x';", 'size() { const { label } = this; return label; }'],
    ] as const;
    for (const [call, ...members] of samples) {
      expectRepaired(readerOf(call, ...members), call, strict);
    }
  });

  it('[NUR-87] [regression] a write and a call of a member by itself are no other read', () => {
    const samples = [
      [HASH_LABEL, "#label = 'lost ';", "reset() { this.#label = ''; }"],
      ['unreachable(this.label() + r.kind)', 'private label(): string { return this.label(); }'],
    ] as const;
    for (const [call, ...members] of samples) {
      expectNoSuggestion(readerOf(call, ...members), call, STRICT_DIR);
    }
  });

  it('[NUR-88] [regression] a call of a function by itself is no other read', () => {
    const call = 'unreachable(label(1) + r.kind)';
    const code = lines(
      IMPORT_CORE,
      EXPORTED_RESULT,
      "function label(left: number): string { return left > 0 ? label(left - 1) : ''; }",
      inRead(`if (r.kind !== 'ok') return ${call};`, 'return r.value;'),
    );
    expectNoSuggestion(code, call, STRICT_DIR);
  });

  it('[NUR-89] [regression] a private member that holds the result is still read by the suggestion', () => {
    const call = 'unreachable(other.held.kind)';
    const code = lines(
      IMPORT_CORE,
      EXPORTED_RESULT,
      "type Lost = Exclude<Result<number, string>, { readonly kind: 'ok' }>;",
      'export class Reader {',
      'constructor(private readonly held: Lost) {}',
      `stop(other: Reader) { return ${call}; }`,
      '}',
    );
    const output = expectRepaired(code, call, { ...strict, result: 'other.held' });
    expect(output).toContain('return panic(causeOf(other.held));');
  });

  it('[NUR-90] [regression] a public member that only the message reads does not stop the suggestion', () => {
    expectRepaired(readerOf(LABEL, "readonly label: string = 'lost ';"), LABEL, strict);
  });

  it('[NUR-100] [regression] no suggestion when a destructuring assignment of the message is the only read', () => {
    const renamed = 'unreachable((({ label: this.text } = this), this.text) + r.kind)';
    const shorthand = "unreachable(((label = '') => (({ label } = this), label))() + r.kind)";
    expectNoneFor(
      [renamed, LABEL_FIELD, "text = '';"],
      [renamed, 'constructor(private label: string) {}', "text = '';"],
      [shorthand, LABEL_FIELD],
    );
  });

  it('[NUR-101] [regression] no suggestion when a computed key of the message is the only read', () => {
    const either = "unreachable(this[r.kind === 'failure' ? 'label' : 'other'] + r.kind)";
    expectNoneFor(
      ['unreachable(this[0] + r.kind)', "private 0 = 'lost ';"],
      [TAG, TAG_FIELD],
      [either, LABEL_FIELD, "private other = 'x';"],
    );
  });

  it('[NUR-102] [regression] no suggestion when the message holds the only use of a private accessor', () => {
    expectNoneFor(
      [SET_LABEL, LABEL_SETTER],
      [SET_LABEL, LABEL_GETTER, LABEL_SETTER],
      ['unreachable((this.#label = r.kind))', 'set #label(value: string) { void value; }'],
      [LABEL, LABEL_GETTER, 'private set label(value: string) { void [value, this.label]; }'],
    );
  });

  it('[NUR-103] [regression] a private member that another form still uses does not stop the suggestion', () => {
    expectRepairFor(
      [LABEL, LABEL_FIELD, "size() { let text = ''; ({ label: text } = this); return text; }"],
      [LABEL, LABEL_FIELD, "size(label = '') { ({ label } = this); return label; }"],
      [LABEL, LABEL_FIELD, 'size(text: string) { return text as typeof this.label; }'],
      [LABEL, LABEL_FIELD, "size(flag: boolean) { return this[flag ? 'label' : 'read']; }"],
      ['unreachable(this[0] + r.kind)', "private 0 = 'lost ';", 'size() { return this[0]; }'],
      [TAG, TAG_FIELD, 'size() { return this[Symbol.toStringTag]; }'],
      [SET_LABEL, LABEL_SETTER, "reset() { this.label = ''; }"],
    );
  });

  it('[NUR-104] [regression] a private member that the message cannot reach does not stop the suggestion', () => {
    const tag = "private tag = 'x';";
    const last = "last(list: Reader[], tag = '') { for ({ tag } of list) void tag; return tag; }";
    const size = 'size() { return this.tag; }';
    expectRepairFor(
      [LABEL, "readonly label: string = 'lost ';", tag, last],
      ['unreachable(this.names[0] + r.kind)', "readonly names = ['lost '];", tag, size],
    );
  });
});

describe('[no-unreachable-rethrow] the shape of the call does not change the result', () => {
  const afterReturn = (call: string): string =>
    sample("if (r.kind === 'ok') return r.value;", `return ${call};`);

  it('[NUR-91] [regression] the same name from another module is not judged', () => {
    const code = lines("import { unreachable } from './other.ts';", DECLARATIONS, NOT_OK_GUARD);
    expect(reportsOf(code)).toStrictEqual([]);
  });

  it('[NUR-92] [regression] two calls in one statement are both reported', () => {
    const code = sample(
      "if (r.kind !== 'ok') return flag ? unreachable(r.kind) : unreachable(String(r.kind));",
      'return 0;',
    );
    expect(reportsOf(code)).toStrictEqual([
      reportOf('unreachable(r.kind)', ALL_KINDS),
      reportOf('unreachable(String(r.kind))', ALL_KINDS),
    ]);
  });

  it('[NUR-93] [regression] a call inside the message of another call is reported too', () => {
    const inner = 'unreachable(r.kind)';
    const outer = `unreachable(String(${inner}))`;
    expect(reportsOf(afterReturn(outer))).toStrictEqual([
      reportOf(outer, ALL_KINDS),
      reportOf(inner, ALL_KINDS),
    ]);
  });

  it('[NUR-94] [regression] comments between the tokens do not hide the read', () => {
    const call = 'unreachable(/* why */ r./* the */kind)';
    const output = expectRepaired(afterReturn(call), call);
    expect(output).toContain('return panic(causeOf(r));');
  });

  it('[NUR-95] [regression] a wrapper around the read does not hide it', () => {
    const reads = [
      '(r.kind)',
      'r.kind as string',
      'r.kind!',
      'r.kind satisfies string',
      '(r).kind',
    ];
    for (const read of reads) {
      expectRepaired(afterReturn(`unreachable(${read})`), `unreachable(${read})`);
    }
  });

  it('[NUR-96] [regression] a wrapper around the result itself is not judged', () => {
    const reads = [
      'r!.kind',
      '(r as Result<number, string>).kind',
      '(r satisfies Result<number, string>).kind',
    ];
    for (const read of reads) expectSilent(afterReturn(`unreachable(${read})`));
  });

  it('[NUR-99] [regression] a plain message after another read of the result is not reported', () => {
    const code = sample(
      "if (r.kind !== 'ok') return flag ? unreachable(r.kind) : unreachable('x');",
      'return 0;',
    );
    expect(reportsOf(code)).toStrictEqual([reportOf('unreachable(r.kind)', ALL_KINDS)]);
  });
});

describe('[no-unreachable-rethrow] the type of the result is read by its named members', () => {
  const readOf = (type: string): string =>
    lines(IMPORT_CORE, `declare const r: ${type};`, inRead('return unreachable(r.kind);'));

  it('[NUR-97] [regression] an intersection and an index signature beside the kind are reported', () => {
    const types = [
      "{ readonly kind: 'defect'; readonly defect: unknown } & { readonly extra: number }",
      "{ readonly [key: string]: unknown; readonly kind: 'defect'; readonly defect: unknown }",
    ];
    for (const type of types) {
      expectRepaired(readOf(type), 'unreachable(r.kind)', { kinds: 'defect' });
    }
  });

  it('[NUR-98] [regression] a kind that only an index signature gives is not reported', () => {
    expectSilent(readOf('{ readonly [key: string]: string }'));
  });
});
