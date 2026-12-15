import type { CatalogueRow } from '../../catalogue.ts';
import { TS } from '../scopes.ts';
import type { Scope } from '../scopes.ts';
import { deepFreeze, rootOff } from '../internal-settings.ts';
import { plan } from './factory.ts';

const INITIALISM_WORD = '(?:Json|Url|Http|Sql|Ai|Mcp|Rpc|Sdk|Id)s?(?=[A-Z0-9_]|$)';

const IS_PREFIX_OR_INITIALISM_WORD = `^is[A-Z]|${INITIALISM_WORD}`;

const PROPERTY_SELECTORS: readonly string[] = Object.freeze([
  'classProperty',
  'objectLiteralProperty',
  'typeProperty',
  'parameterProperty',
  'accessor',
]);

export const NAMING_OPTIONS: readonly unknown[] = Object.freeze(
  deepFreeze<unknown[]>([
    {
      selector: 'default',
      format: null,
      filter: { regex: '^(?:messageId|ruleId)$', match: false },
      custom: { regex: INITIALISM_WORD, match: false },
    },
    {
      selector: [...PROPERTY_SELECTORS],
      types: ['boolean'],
      format: null,
      custom: { regex: IS_PREFIX_OR_INITIALISM_WORD, match: false },
    },
    {
      selector: 'typeLike',
      format: ['PascalCase'],
      custom: { regex: INITIALISM_WORD, match: false },
    },
    {
      selector: 'function',
      format: ['camelCase'],
      custom: { regex: INITIALISM_WORD, match: false },
    },
    {
      selector: [
        ...PROPERTY_SELECTORS,
        'classMethod',
        'objectLiteralMethod',
        'typeMethod',
        'enumMember',
      ],
      modifiers: ['requiresQuotes'],
      format: null,
    },
  ]),
);

const RENAME_DEBT: Scope = Object.freeze(['rename-debt'] as const);

export const NAMING_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'naming-convention',
      goal: 'Borrowed: boolean properties carry no is prefix, and initialisms are written in capitals (PC-062, PC-063)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'T',
      kind: 'borrowed',
      status: 'built',
      docRow: 'D1 DL-305 and DL-366',
      what: 'A boolean property starts with `is`, or an initialism is written as a word (`Json`, `Id`)',
      how: 'Name the state without `is` (`closed`, not `isClosed`), and write the initialism in capitals (`toJSON`, `userID`)',
      internal: [
        { gate: 'root', level: 'error', files: TS, options: NAMING_OPTIONS },
        rootOff(RENAME_DEBT, 'temporary until #3138: the names of these files are renamed there'),
      ],
    }),
  ),
]);
