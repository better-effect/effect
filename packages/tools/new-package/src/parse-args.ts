import { err, NamedError, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { LAYOUT_FLAGS, LAYOUT_USAGE, layoutArgs } from './layout-args.ts';
import { npmName } from './package-options.ts';
import type { PackageKind, PackageOptions } from './package-options.ts';

export class UsageError extends NamedError('UsageError')<{ readonly message: string }> {}

export type ParsedArgs = PackageOptions & { readonly dryRun: boolean };

interface SeparatedArgs {
  readonly layoutTokens: readonly string[];
  readonly packageTokens: readonly string[];
}

interface RawFlags {
  readonly values: ReadonlyMap<string, string>;
  readonly dryRun: boolean;
}

const USAGE = `usage: new-package ${LAYOUT_USAGE} --name <name> --kind <kind> [--peer <names>] [--description <text>] [--dry-run]`;
const NAME_PATTERN = Object.freeze(/^[a-z][a-z0-9-]*$/);
const KINDS: readonly string[] = Object.freeze(['core', 'package', 'plugin', 'kit']);
const VALUE_FLAGS: ReadonlySet<string> = new Set(['--name', '--kind', '--peer', '--description']);

function isKind(value: string): value is PackageKind {
  return KINDS.includes(value);
}

export const usageError = (message: string): Err<UsageError> => err(new UsageError({ message }));

// A token after a flag that takes a value is that value, also when it names a layout flag.
function separateArgs(args: readonly string[]): SeparatedArgs {
  const layoutTokens: string[] = [];
  const packageTokens: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    const isLayout = LAYOUT_FLAGS.includes(arg);
    const width = isLayout || VALUE_FLAGS.has(arg) ? 2 : 1;
    const target = isLayout ? layoutTokens : packageTokens;
    target.push(...args.slice(index, index + width));
    index += width - 1;
  }
  return { layoutTokens, packageTokens };
}

function readFlags(args: readonly string[]): Result<RawFlags, UsageError> {
  const values = new Map<string, string>();
  let dryRun = false;
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (flag === undefined || !VALUE_FLAGS.has(flag)) {
      return usageError(`unknown argument ${String(flag)}`);
    }
    index += 1;
    const value = args[index];
    if (value === undefined) {
      return usageError(`missing value for ${flag}`);
    }
    values.set(flag, value);
  }
  return ok({ values, dryRun });
}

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

export function parseArgs(args: readonly string[]): Result<ParsedArgs, UsageError> {
  const { layoutTokens, packageTokens } = separateArgs(args);
  const located = layoutArgs(layoutTokens);
  if (located === undefined) return usageError(USAGE);
  const flags = readFlags(packageTokens);
  if (flags.kind !== 'ok') return flags;
  const { values, dryRun } = flags.value;
  const name = values.get('--name');
  if (name === undefined || !NAME_PATTERN.test(name)) {
    return usageError('--name is required and must match /^[a-z][a-z0-9-]*$/');
  }
  const kind = parseKind(values.get('--kind'));
  if (kind.kind !== 'ok') return kind;
  const peers = parsePeersOf(kind.value, values.get('--peer'));
  if (peers.kind !== 'ok') return peers;
  const options = {
    name,
    kind: kind.value,
    peers: peers.value,
    description: '',
    layout: located.layout,
    dryRun,
  };
  const description = values.get('--description');
  return ok({ ...options, description: description ?? `TODO: describe ${npmName(options)}.` });
}
