import { isArray, isRecordOrArray } from '@better-effect/kernel/guards';
import { argumentsOf, childrenOf, isLocation, programOf } from './idempotent-marks.ts';
import type { Node } from './idempotent-marks.ts';
import type { MissingOptionCounts, OptionCallName } from './report-model.ts';

interface ExplicitOption {
  readonly position: number;
  readonly key: string;
  readonly written: string;
}

export const EXPLICIT_OPTIONS: Readonly<Record<OptionCallName, ExplicitOption>> = Object.freeze({
  all: Object.freeze({ position: 1, key: 'concurrency', written: 'concurrency: 1' }),
  wire: Object.freeze({ position: 1, key: 'onBuildFailure', written: "onBuildFailure: 'keep'" }),
  airlock: Object.freeze({ position: 0, key: 'retryOnError', written: 'retryOnError: false' }),
});

export interface CallWithoutOption {
  readonly name: OptionCallName;
  readonly line: number;
}

type LocalNames = ReadonlyMap<string, OptionCallName>;

const KIT_SCOPE = '@better-effect/';

function isOptionCallName(name: unknown): name is OptionCallName {
  return typeof name === 'string' && Object.hasOwn(EXPLICIT_OPTIONS, name);
}

function identifierName(node: unknown): string | undefined {
  if (!isRecordOrArray(node) || node['type'] !== 'Identifier') return undefined;
  const name = node['name'];
  return typeof name === 'string' ? name : undefined;
}

function kitSpecifiers(statement: unknown): readonly unknown[] {
  if (!isRecordOrArray(statement) || statement['type'] !== 'ImportDeclaration') return [];
  const source = statement['source'];
  if (!isRecordOrArray(source)) return [];
  const from = source['value'];
  if (typeof from !== 'string' || !from.startsWith(KIT_SCOPE)) return [];
  const specifiers = statement['specifiers'];
  return isArray(specifiers) ? specifiers : [];
}

function localNameOf(specifier: unknown): readonly (readonly [string, OptionCallName])[] {
  if (!isRecordOrArray(specifier) || specifier['type'] !== 'ImportSpecifier') return [];
  const imported = identifierName(specifier['imported']);
  const local = identifierName(specifier['local']);
  return isOptionCallName(imported) && local !== undefined ? [[local, imported]] : [];
}

function localNamesOf(program: Node): LocalNames {
  const body = program['body'];
  return new Map(isArray(body) ? body.flatMap(kitSpecifiers).flatMap(localNameOf) : []);
}

function isOtherKey(property: unknown, key: string): boolean {
  if (!isRecordOrArray(property) || property['type'] !== 'Property') return false;
  if (property['computed'] !== false) return false;
  const name = property['key'];
  if (!isRecordOrArray(name)) return false;
  return (identifierName(name) ?? name['value']) !== key;
}

function lacksOption(node: Node, { position, key }: ExplicitOption): boolean {
  const args = argumentsOf(node);
  const spread = args
    .slice(0, position + 1)
    .some((arg) => isRecordOrArray(arg) && arg['type'] === 'SpreadElement');
  if (spread) return false;
  const options = args[position];
  if (options === undefined) return true;
  if (!isRecordOrArray(options) || options['type'] !== 'ObjectExpression') return false;
  const properties = options['properties'];
  return isArray(properties) && properties.every((property) => isOtherKey(property, key));
}

function callOf(node: Node, names: LocalNames): readonly CallWithoutOption[] {
  if (node['type'] !== 'CallExpression') return [];
  const local = identifierName(node['callee']);
  const name = local === undefined ? undefined : names.get(local);
  const loc = node['loc'];
  if (name === undefined || !isLocation(loc)) return [];
  return lacksOption(node, EXPLICIT_OPTIONS[name]) ? [{ name, line: loc.start.line }] : [];
}

function collect(node: unknown, names: LocalNames, found: CallWithoutOption[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, names, found);
    return;
  }
  if (!isRecordOrArray(node) || typeof node['type'] !== 'string') return;
  found.push(...callOf(node, names));
  for (const child of childrenOf(node)) collect(child, names, found);
}

export function callsWithoutOption(text: string): readonly CallWithoutOption[] | undefined {
  const program = programOf(text);
  if (!isRecordOrArray(program)) return undefined;
  const found: CallWithoutOption[] = [];
  collect(program, localNamesOf(program), found);
  return found.toSorted((a, b) => a.line - b.line);
}

export function missingOptionCounts(text: string): MissingOptionCounts | undefined {
  const calls = callsWithoutOption(text);
  if (calls === undefined) return undefined;
  const count = (name: OptionCallName): number => calls.filter((call) => call.name === name).length;
  return { all: count('all'), wire: count('wire'), airlock: count('airlock') };
}
