import { BOOTSTRAP_FLAG } from './constants.ts';
import type { LiteralSite, ReleaseTree } from './constants.ts';

const GROUP_FLAG = '--packages';
const SITE_FLAG = '--site';
const SITE_PARTS = 3;
const SHAPES: readonly string[] = Object.freeze(['single', 'record']);

export const TREE_USAGE = `usage: release-version ${GROUP_FLAG} <folder>... ${SITE_FLAG} <file>:<constant>:<single|record>... [${BOOTSTRAP_FLAG}]`;

export interface TreeArgs {
  readonly groups: readonly string[];
  readonly sites: readonly LiteralSite[];
  readonly rest: readonly string[];
}

function siteOf(text: string): LiteralSite | undefined {
  const parts = text.split(':');
  const [file, name, shape] = parts;
  if (parts.length !== SITE_PARTS || file === undefined || file === '' || name === undefined) {
    return undefined;
  }
  if (name === '' || shape === undefined || !SHAPES.includes(shape)) return undefined;
  return { file, name, shape: shape === 'record' ? 'record' : 'single' };
}

function pairsOf(
  args: readonly string[],
): { pairs: [string, string][]; rest: string[] } | undefined {
  const pairs: [string, string][] = [];
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg !== GROUP_FLAG && arg !== SITE_FLAG) {
      rest.push(arg);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value === '') return undefined;
    pairs.push([arg, value]);
    index += 1;
  }
  return { pairs, rest };
}

export function treeArgs(args: readonly string[]): TreeArgs | undefined {
  const found = pairsOf(args);
  if (found === undefined) return undefined;
  const groups = found.pairs.filter(([flag]) => flag === GROUP_FLAG).map(([, value]) => value);
  const named = found.pairs
    .filter(([flag]) => flag === SITE_FLAG)
    .map(([, value]) => siteOf(value));
  const sites = named.filter((site) => site !== undefined);
  if (sites.length !== named.length || groups.length === 0 || sites.length === 0) return undefined;
  return { groups, sites, rest: found.rest };
}

export const treeOf = (root: string, parsed: TreeArgs): ReleaseTree => ({
  root,
  groups: parsed.groups,
  sites: parsed.sites,
});
