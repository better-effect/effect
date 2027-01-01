import { parseArgs as parseOptions } from 'node:util';
import { err, NamedError, ok, settleSync } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { LAYOUT_FLAGS, LAYOUT_USAGE, layoutArgs } from './layout-args.ts';
import { npmName } from './package-options.ts';
import type { PackageKind, PackageOptions } from './package-options.ts';

export class UsageError extends NamedError('UsageError')<{ readonly message: string }> {}

export type ParsedArgs = PackageOptions & { readonly dryRun: boolean };

export const DEFAULT_DRY_RUN = false;

const USAGE = `usage: new-package ${LAYOUT_USAGE} --name <name> --kind <kind> [--peer <names>] [--description <text>] [--dry-run]`;
const NAME_PATTERN = Object.freeze(/^[a-z][a-z0-9-]*$/);
const KINDS: readonly string[] = Object.freeze(['core', 'package', 'plugin', 'kit']);

function isKind(value: string): value is PackageKind {
  return KINDS.includes(value);
}

export const usageError = (message: string): Err<UsageError> => err(new UsageError({ message }));

function parsePeers(peerText: string): Result<readonly string[], UsageError> {
  const peers = peerText === '' ? [] : [...new Set(peerText.split(','))];
  const invalid = peers.find((peer) => !NAME_PATTERN.test(peer));
  return invalid === undefined ? ok(peers) : usageError(`invalid peer name ${invalid}`);
}

function parseKind(value: string | undefined): Result<PackageKind, UsageError> {
  return value !== undefined && isKind(value)
    ? ok(value)
    : usageError('--kind must be one of core|package|plugin|kit');
}

function parsePeersOf(
  kind: PackageKind,
  value: string | undefined,
): Result<readonly string[], UsageError> {
  const peers = parsePeers(value ?? '');
  if (peers.kind !== 'ok') return peers;
  return kind === 'kit' && peers.value.length === 0
    ? usageError('--kind kit needs --peer with the packages to re-export')
    : peers;
}

function layoutPair(token: { readonly kind: string }): readonly [string, string] | undefined {
  if (token.kind !== 'option') return undefined;
  if (!('rawName' in token) || typeof token.rawName !== 'string') return undefined;
  if (!('value' in token) || typeof token.value !== 'string') return undefined;
  if (!LAYOUT_FLAGS.includes(token.rawName)) return undefined;
  return [token.rawName, token.value];
}

function layoutPairs(tokens: readonly { readonly kind: string }[]): readonly string[] {
  const pairs: string[] = [];
  for (const token of tokens) {
    const pair = layoutPair(token);
    if (pair === undefined) continue;
    pairs.push(...pair);
  }
  return pairs;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function dryRunOf(value: unknown): boolean {
  return typeof value === 'boolean' ? value : DEFAULT_DRY_RUN;
}

function recordOf(values: unknown): Readonly<Record<string, unknown>> {
  return isRecord(values) ? values : {};
}

function packageFrom(
  values: Readonly<Record<string, unknown>>,
  layout: PackageOptions['layout'],
): Result<ParsedArgs, UsageError> {
  const name = textOf(values['name']);
  if (name === undefined || !NAME_PATTERN.test(name)) {
    return usageError('--name is required and must match /^[a-z][a-z0-9-]*$/');
  }
  const kind = parseKind(textOf(values['kind']));
  if (kind.kind !== 'ok') return kind;
  const peers = parsePeersOf(kind.value, textOf(values['peer']));
  if (peers.kind !== 'ok') return peers;
  const described = {
    name,
    kind: kind.value,
    peers: peers.value,
    description: '',
    layout,
    dryRun: dryRunOf(values['dry-run']),
  };
  const description = textOf(values['description']);
  return ok({
    ...described,
    description: description ?? `TODO: describe ${npmName(described)}.`,
  });
}

function readOptions(args: readonly string[]) {
  return parseOptions({
    args: [...args],
    strict: true as const,
    allowPositionals: false as const,
    tokens: true as const,
    options: {
      packages: { type: 'string' as const },
      'size-check': { type: 'string' as const },
      'api-report': { type: 'string' as const },
      'dist-scan': { type: 'string' as const },
      'lowered-using': { type: 'string' as const },
      name: { type: 'string' as const },
      kind: { type: 'string' as const },
      peer: { type: 'string' as const },
      description: { type: 'string' as const },
      'dry-run': { type: 'boolean' as const, default: DEFAULT_DRY_RUN },
    },
  });
}

export function parseArgs(args: readonly string[]): Result<ParsedArgs, UsageError> {
  const parsed = settleSync(() => readOptions(args));
  if (parsed.kind !== 'ok') return usageError(errorMessage(parsed.defect));
  const located = layoutArgs(layoutPairs(parsed.value.tokens));
  if (located === undefined) return usageError(USAGE);
  return packageFrom(recordOf(parsed.value.values), located.layout);
}
