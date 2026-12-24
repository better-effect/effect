const PACKAGE_PREFIX = '@better-effect/';
const KIT_PREFIX = '@better-effect/kit/';

export function packageSource(source: unknown): unknown {
  if (typeof source !== 'string' || !source.startsWith(KIT_PREFIX)) return source;
  return `${PACKAGE_PREFIX}${source.slice(KIT_PREFIX.length)}`;
}
