import { npmName } from './package-options.ts';
import type { PackageOptions } from './package-options.ts';
import { SCHEMA_PEER, schemaOptionalPeer, toJSON } from './templates.ts';

const SCAFFOLD_VERSION = '0.1.0-alpha.0';

function entryExports(subpath: string, withSource: boolean): Readonly<Record<string, string>> {
  const base = {
    types: `./dist/${subpath}.d.ts`,
    import: `./dist/${subpath}.js`,
    default: `./dist/${subpath}.js`,
  };
  return withSource ? { '@better-effect/source': `./src/${subpath}.ts`, ...base } : base;
}

function kitManifest(options: PackageOptions): string {
  const peers = [...options.peers].toSorted();
  const subpaths = (withSource: boolean): Readonly<Record<string, unknown>> => ({
    ...Object.fromEntries(peers.map((peer) => [`./${peer}`, entryExports(peer, withSource)])),
    './package.json': './package.json',
  });
  return toJSON(
    {
      name: npmName(options),
      version: SCAFFOLD_VERSION,
      description: options.description,
      license: 'MIT',
      files: ['dist', 'README.md'],
      type: 'module',
      sideEffects: false,
      private: true,
      exports: subpaths(true),
      publishConfig: { exports: subpaths(false) },
      dependencies: Object.fromEntries(
        peers.map((peer) => [`@better-effect/${peer}`, 'workspace:^']),
      ),
      ...(peers.includes(SCHEMA_PEER) ? schemaOptionalPeer() : {}),
      engines: { node: '>=24' },
    },
    false,
  );
}

export function manifest(options: PackageOptions): string {
  if (options.kind === 'kit') return kitManifest(options);
  const peers = [...options.peers].toSorted();
  const peerEntries = (range: string): Readonly<Record<string, string>> =>
    Object.fromEntries(peers.map((peer) => [`@better-effect/${peer}`, range]));
  return toJSON(
    {
      name: npmName(options),
      version: SCAFFOLD_VERSION,
      description: options.description,
      license: 'MIT',
      files: ['dist', 'README.md'],
      type: 'module',
      sideEffects: false,
      exports: {
        '.': entryExports('index', true),
        './package.json': './package.json',
      },
      publishConfig: {
        exports: {
          '.': entryExports('index', false),
          './package.json': './package.json',
        },
      },
      ...(peers.length > 0
        ? {
            devDependencies: peerEntries('workspace:*'),
            peerDependencies: peerEntries('workspace:^'),
          }
        : {}),
      engines: { node: '>=24' },
    },
    false,
  );
}
