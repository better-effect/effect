import type { ApiFinding, ApiRule, PublicApi, PublicSignature } from '../lint-api.ts';

export const FACTORY_NAMING_RULE = 'factory-naming';

export const CREATE_PREFIX: RegExp = Object.freeze(/^create(?:[A-Z0-9]|$)/);

const CREATE = 'create';
const SPELLABLE_REST = Object.freeze(/^[A-Z][a-z]/);
const BREACH =
  'starts with "create": a function that makes a handle is named for the handle, with no prefix:';
const NO_FIX = 'drop "create" and name the thing it makes';
const CITATION = '(DL-58 C1, PC-118)';

function fixOf(name: string): string | undefined {
  const rest = name.slice(CREATE.length);
  if (!SPELLABLE_REST.test(rest)) return undefined;
  return `${rest.slice(0, 1).toLowerCase()}${rest.slice(1)}`;
}

function messageOf(name: string): string {
  const fix = fixOf(name);
  return `${BREACH} ${fix === undefined ? NO_FIX : `write "${fix}"`} ${CITATION}`;
}

function isPrefixedFunction({ kind, exportName, name }: PublicSignature): boolean {
  return kind === 'function' && exportName === name && CREATE_PREFIX.test(name);
}

function bindingKey({ packageName, subpath, exportName }: PublicSignature): string {
  return JSON.stringify([packageName, subpath, exportName]);
}

function findingOf(signature: PublicSignature): ApiFinding {
  const { packageName, subpath, exportName, name, file, line } = signature;
  const binding = { packageName, subpath, exportName };
  return { rule: FACTORY_NAMING_RULE, ...binding, file, line, name, message: messageOf(name) };
}

function check({ signatures }: PublicApi): readonly ApiFinding[] {
  const prefixed = signatures.filter(isPrefixedFunction);
  const first = new Map(prefixed.toReversed().map((one) => [bindingKey(one), one]));
  return prefixed.filter((one) => first.get(bindingKey(one)) === one).map(findingOf);
}

export const factoryNaming: ApiRule = Object.freeze({ id: FACTORY_NAMING_RULE, check });
