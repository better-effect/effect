import { expect, it } from '@rstest/core';
import type { Linter } from 'eslint';
import { MAPPING } from '../../src/mapping.ts';
import type { MappingEntry } from '../../src/mapping/entry-types.ts';

import {
  FALLBACK,
  CALLABLE,
  READ_WITHOUT_CALL,
  messagesOf,
  idOf,
  idsOf,
} from '../support/bare-member-messages.ts';

const rows = MAPPING.filter(
  (entry) =>
    entry.fix === 'auto' &&
    entry.kind === 'value' &&
    entry.member !== '' &&
    entry.rule !== 'migrate-imports' &&
    entry.module !== 'Run' &&
    entry.module !== 'Checks',
);
const ownerRows = rows.filter((row) => READ_WITHOUT_CALL.has(row.key));
const silentRows = rows.filter((row) => !READ_WITHOUT_CALL.has(row.key));
const PIPE_MODULES: ReadonlySet<string> = new Set(['Effect', 'Layer', 'Schedule', 'Stream']);
const recognisedRows = rows.filter((row) => PIPE_MODULES.has(row.module));
const unrecognisedRows = silentRows.filter((row) => !PIPE_MODULES.has(row.module));

type Form = (api: string) => string;
type Accepts = (messages: readonly Linter.LintMessage[], key: string) => boolean;

const BARE_FORMS: readonly Form[] = [
  (api) => `export const probed = ${api};`,
  (api) => `ops.map(${api});`,
  (api) => `export const table = { probed: ${api} };`,
];
const CALL_FORMS: readonly Form[] = [
  (api) => `export const called = ${api}(job);`,
  (api) => `export const piped = pipe(job, ${api});`,
];
const methodPiped: Form = (api) => `export const piped = job.pipe(${api});`;

const asMember = (row: MappingEntry, form: Form): string =>
  `import { ${row.module} } from 'effect'; ${form(row.key)}`;
const besidePipe = (row: MappingEntry, form: Form): string =>
  `import { pipe, ${row.module} } from 'effect'; ${form(row.key)}`;
const asNamed = (row: MappingEntry, form: Form): string =>
  `import { ${row.member} as bare } from 'effect/${row.module}'; ${form('bare')}`;

const isBareReport = (message: Linter.LintMessage): boolean =>
  [FALLBACK, CALLABLE].includes(idOf(message));
const noFallback: Accepts = (messages) => messages.every((message) => !isBareReport(message));
const onlyOwner: Accepts = (messages, key) => messages.length === 1 && noFallback(messages, key);
const onlyFallback: Accepts = (messages, key) =>
  messages.length === 1 &&
  messages.every(
    (message) =>
      isBareReport(message) && message.message.includes(key) && message.fix === undefined,
  );

function unexpected(
  subjects: readonly MappingEntry[],
  forms: readonly Form[],
  source: (row: MappingEntry, form: Form) => string,
  accepts: Accepts,
): Readonly<Record<string, readonly string[]>> {
  const found: Record<string, readonly string[]> = {};
  for (const row of subjects) {
    for (const form of forms) {
      const code = source(row, form);
      const messages = messagesOf(code);
      if (!accepts(messages, row.key)) found[code] = messages.map(idOf);
    }
  }
  return found;
}

const LIMIT_MS = 60_000;

it(
  '[BMU-01] [regression] a bare member that its owner leaves alone gets one fallbackMember with no fix',
  () => {
    expect(unexpected(silentRows, BARE_FORMS, asMember, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-02] a bare member that its owner rewrites keeps its one owner report',
  () => {
    expect(ownerRows).toHaveLength(READ_WITHOUT_CALL.size);
    expect(unexpected(ownerRows, BARE_FORMS, asMember, onlyOwner)).toStrictEqual({});
  },
  LIMIT_MS,
);

it('[BMU-03] [regression] Data.Error and Data.Class as a superclass keep the report of migrate-tagged-error', () => {
  const sources = [
    "import { Data } from 'effect'; export class Probed extends Data.Error {}",
    "import { Data } from 'effect'; export class Probed extends Data.Class {}",
    "import { Error as Bare } from 'effect/Data'; export class Probed extends Bare {}",
    "import { Class as Bare } from 'effect/Data'; export class Probed extends Bare {}",
  ];
  for (const ids of sources.map(idsOf)) {
    expect(ids).not.toContain(FALLBACK);
    expect(ids.some((id) => id.startsWith('migrate-tagged-error/'))).toBe(true);
  }
});

it('[BMU-04] [regression] Data.Error as a constant and Data.TaggedError as a superclass get one fallbackMember', () => {
  const constant = "import { Data } from 'effect'; export const probed = Data.Error;";
  const superclass =
    "import { Data } from 'effect'; export class Probed extends Data.TaggedError {}";
  for (const ids of [constant, superclass].map(idsOf)) {
    expect(ids.filter((id) => id === FALLBACK)).toStrictEqual([FALLBACK]);
  }
});

it(
  '[BMU-05] [regression] a called member or an argument of a recognised pipe gets no fallbackMember',
  () => {
    expect(unexpected(rows, CALL_FORMS, besidePipe, noFallback)).toStrictEqual({});
    expect(unexpected(recognisedRows, [methodPiped], besidePipe, noFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-3760-1] an unrecognised method pipe argument that its owner leaves alone gets one fallbackMember',
  () => {
    expect(unexpected(unrecognisedRows, [methodPiped], asMember, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-3760-2] [regression] a method pipe argument that its owner rewrites keeps the owner report',
  () => {
    expect(unexpected(ownerRows, [methodPiped], asMember, onlyOwner)).toStrictEqual({});
  },
  LIMIT_MS,
);

it(
  '[BMU-3760-3] a named import as a method pipe argument gets one fallbackMember',
  () => {
    expect(unexpected(rows, [methodPiped], asNamed, onlyFallback)).toStrictEqual({});
  },
  LIMIT_MS,
);
