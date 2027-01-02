import type { InvalidCase } from '../harness.ts';
import { report } from './cases.ts';

export const HEADER = "import { Option } from 'effect';\n";
export const NAMESPACE_HEADER = "import * as O from 'effect/Option';\n";

export const withHeader = (code: string): string => `${HEADER}${code}`;
export const lines = (...rows: string[]): string => rows.join('\n');
export const unionOf = (value: string): string =>
  `{ kind: 'some'; value: ${value} } | { kind: 'none' }`;

export type Declaration = readonly [before: string, after: string];

export const PLAIN: Declaration = [
  'declare const a: Option.Option<string>;',
  'declare const a: string | undefined;',
];
export const NULLABLE: Declaration = [
  'declare const n: Option.Option<string | null>;',
  'declare const n: string | null | undefined;',
];
export const UNION: Declaration = [
  'declare const u: Option.Option<string | undefined>;',
  `declare const u: ${unionOf('string | undefined')};`,
];
export const FIND_PLAIN: Declaration = [
  'declare function find(): Option.Option<string>;',
  'declare function find(): string | undefined;',
];
export const FIND_NULLABLE: Declaration = [
  'declare function find(): Option.Option<string | null>;',
  'declare function find(): string | null | undefined;',
];
export const FIND_UNION: Declaration = [
  'declare function find(): Option.Option<string | undefined>;',
  `declare function find(): ${unionOf('string | undefined')};`,
];

export const typeCase = (
  name: string,
  code: string,
  output: string,
  messageId = 'autoType',
): InvalidCase => ({
  name,
  code: withHeader(code),
  errors: [report(messageId)],
  output: withHeader(output),
});

export const siteCase = (
  name: string,
  declaration: Declaration,
  body: string,
  result: string,
  messageId: string,
): InvalidCase => ({
  name,
  code: withHeader(lines(declaration[0], body)),
  errors: [report('autoType'), report(messageId)],
  output: withHeader(lines(declaration[1], result)),
});

export const shapeCase = (name: string, declaration: Declaration, body: string): InvalidCase => ({
  name,
  code: withHeader(lines(declaration[0], body)),
  errors: [report('autoType'), report('fallbackShape')],
  output: withHeader(lines(declaration[1], body)),
  followUp: true,
});

export const noFixCase = (
  name: string,
  code: string,
  expectedMessages: readonly string[],
): InvalidCase => ({
  name,
  code: withHeader(code),
  errors: expectedMessages.map((message) => report(message)),
  output: null,
});
export const LOAD = 'declare function load(): string;';
