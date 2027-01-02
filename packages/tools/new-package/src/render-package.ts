import { manifest } from './manifest.ts';
import { npmName } from './package-options.ts';
import type { PackageOptions, RenderedFile } from './package-options.ts';
import { project } from './project.ts';
import {
  kitRslibConfig,
  rootPrefix,
  rslibConfig,
  RSTEST_CONFIG,
  toJSON,
  tsconfig,
  tsconfigDts,
  tsconfigSpec,
} from './templates.ts';

function tsconfigLib(options: PackageOptions): string {
  return toJSON({
    extends: `${rootPrefix(options.layout)}tsconfig.base.json`,
    compilerOptions: {
      rootDir: 'src',
      outDir: 'out-tsc/lib',
      tsBuildInfoFile: 'out-tsc/lib/tsconfig.lib.tsbuildinfo',
      ...(options.kind === 'plugin' ? { types: ['node'] } : {}),
    },
    include: ['src/**/*.ts'],
  });
}

function indexSource(options: PackageOptions): string {
  return `// Public entry of ${npmName(options)}. Named re-exports only (no wildcard re-exports).\nexport {};\n`;
}

function kitReadme(options: PackageOptions): string {
  const npm = npmName(options);
  const rows = [...options.peers]
    .toSorted()
    .map((peer) => `| \`${npm}/${peer}\` | \`@better-effect/${peer}\` |`)
    .join('\n');
  return `# ${npm}

${options.description}

## Entry points

| Import path | Contents |
| ----------- | -------- |
${rows}
`;
}

function readme(options: PackageOptions): string {
  if (options.kind === 'kit') return kitReadme(options);
  const npm = npmName(options);
  const cell = `\`${npm}\``;
  return `# ${npm}

${options.description}

Status: skeleton — no public API yet.

## Entry points

| ${'Import path'.padEnd(cell.length)} | Contents |
| ${'-'.repeat(cell.length)} | -------- |
| ${cell} | (empty)  |
`;
}

export function renderPackage(options: PackageOptions): readonly RenderedFile[] {
  const { layout } = options;
  const dir = `${layout.packagesFolder}/${options.name}`;
  const files: (readonly [string, string])[] = [
    ['package.json', manifest(options)],
    ['project.json', project(options)],
    ['tsconfig.json', tsconfig()],
    ['tsconfig.lib.json', tsconfigLib(options)],
    ['tsconfig.dts.json', tsconfigDts()],
    ['tsconfig.spec.json', tsconfigSpec(layout)],
    [
      'rslib.config.ts',
      options.kind === 'kit' ? kitRslibConfig(options.peers, layout) : rslibConfig(layout),
    ],
    ['rstest.config.ts', RSTEST_CONFIG],
  ];
  if (options.kind === 'kit') {
    for (const peer of [...options.peers].toSorted()) {
      files.push([`src/${peer}.ts`, 'export {};\n']);
    }
  } else {
    files.push(['src/index.ts', indexSource(options)]);
  }
  files.push(['README.md', readme(options)]);
  return files.map(([file, content]) => ({ path: `${dir}/${file}`, content }));
}
