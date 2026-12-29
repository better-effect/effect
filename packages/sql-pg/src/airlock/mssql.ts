import { settleSync } from '@better-effect/core';
import { CHECK, CONNECTION, DEADLOCK, FOREIGN_KEY, NOT_NULL } from './verdict.ts';
import { OTHER_CONSTRAINT, SERIALIZATION, TIMEOUT, UNIQUE } from './verdict.ts';
import { nameIn, otherVerdict, ownValue, textOf, verdictOf } from './verdict.ts';
import type { Rule, Verdict } from './verdict.ts';

const MSSQL_REQUEST_ERROR = 'RequestError';
const MSSQL_CONNECTION_ERROR = 'ConnectionError';
const MSSQL_CLASSES: ReadonlySet<string> = new Set([MSSQL_REQUEST_ERROR, MSSQL_CONNECTION_ERROR]);
const MSSQL_SERVER_CODE = 'EREQUEST';
const MSSQL_TIMEOUT_CODE = 'ETIMEOUT';
const MSSQL_LOST_CODES: ReadonlySet<string> = new Set(['ESOCKET', 'ECONNCLOSED', 'ECLOSE']);
const MSSQL_DUPLICATE_KEY = 2627;
const MSSQL_DUPLICATE_ROW = 2601;
const MSSQL_CONFLICT = 547;
const MSSQL_NUMBERS: ReadonlyMap<number, Rule> = new Map<number, Rule>([
  [MSSQL_DUPLICATE_KEY, UNIQUE],
  [MSSQL_DUPLICATE_ROW, UNIQUE],
  [515, NOT_NULL],
  [1205, DEADLOCK],
  [3960, SERIALIZATION],
  [1222, TIMEOUT],
]);

interface NameForm {
  readonly start: RegExp;
  readonly end: RegExp;
}

function constructorNameOf(error: unknown): string | undefined {
  const parent = settleSync((): unknown => Object.getPrototypeOf(error));
  const made = parent.kind === 'ok' ? ownValue(parent.value, 'constructor') : undefined;
  if (typeof made !== 'function') return undefined;
  const name = settleSync((): unknown => Object.getOwnPropertyDescriptor(made, 'name')?.value);
  return name.kind === 'ok' ? textOf(name.value) : undefined;
}

export function mssqlClassOf(error: unknown, ownName: unknown): string | undefined {
  const own = textOf(ownName);
  const name = own === undefined || own === 'Error' ? constructorNameOf(error) : own;
  return name !== undefined && MSSQL_CLASSES.has(name) ? name : undefined;
}

function conflictRuleOf(message: string): Rule {
  const kind = /conflicted with the ([A-Z ]+) constraint/.exec(message)?.[1] ?? '';
  if (kind === 'CHECK') return CHECK;
  if (kind.includes('FOREIGN KEY') || kind.includes('REFERENCE')) return FOREIGN_KEY;
  return OTHER_CONSTRAINT;
}

function nameFormOf(number: number): NameForm | undefined {
  if (number === MSSQL_DUPLICATE_KEY) {
    return {
      start: /^Violation of [A-Z ]+ constraint ['"]/,
      end: /\. Cannot insert duplicate key in object ['"]|\.?$/,
    };
  }
  if (number === MSSQL_DUPLICATE_ROW) {
    return {
      start: /^Cannot insert duplicate key row (?:in object (['"]).+?\1 )?with unique index ['"]/s,
      end: /\. The duplicate key value is \(|\.?$/,
    };
  }
  if (number !== MSSQL_CONFLICT) return undefined;
  return {
    start: /^The [A-Z ]+ statement conflicted with the [A-Z ]+ constraint ['"]/,
    end: /\. The conflict occurred in database ['"]|\.?$/,
  };
}

function quotedNameOf(number: number, message: string): string | undefined {
  const form = nameFormOf(number);
  const start = form?.start.exec(message)?.[0];
  if (form === undefined || start === undefined) return undefined;
  const rest = message.slice(start.length).trimEnd();
  const quoted = rest.slice(0, rest.search(form.end));
  return quoted.endsWith(start.slice(-1)) ? nameIn(quoted.slice(0, -1)) : undefined;
}

function numberVerdict(seen: unknown, number: number): Verdict {
  const message = textOf(ownValue(seen, 'message')) ?? '';
  const rule = number === MSSQL_CONFLICT ? conflictRuleOf(message) : MSSQL_NUMBERS.get(number);
  if (rule === undefined) return otherVerdict(String(number));
  return verdictOf(rule, String(number), quotedNameOf(number, message));
}

function clientVerdict(code: string, className: string): Verdict | undefined {
  if (MSSQL_LOST_CODES.has(code)) return verdictOf(CONNECTION, code);
  if (code !== MSSQL_TIMEOUT_CODE) return undefined;
  return verdictOf(className === MSSQL_CONNECTION_ERROR ? CONNECTION : TIMEOUT, code);
}

export function mssqlVerdict(seen: unknown): Verdict | undefined {
  const code = textOf(ownValue(seen, 'code'));
  const className = textOf(ownValue(seen, 'className'));
  if (code !== undefined && className !== undefined && code !== MSSQL_SERVER_CODE) {
    return clientVerdict(code, className);
  }
  const number = ownValue(seen, 'number');
  const requested = className === MSSQL_REQUEST_ERROR || code === MSSQL_SERVER_CODE;
  return requested && typeof number === 'number' ? numberVerdict(seen, number) : undefined;
}

export function mssqlRestVerdict(seen: unknown): Verdict | undefined {
  const code = textOf(ownValue(seen, 'code'));
  return code !== undefined && ownValue(seen, 'className') !== undefined
    ? otherVerdict(code)
    : undefined;
}
