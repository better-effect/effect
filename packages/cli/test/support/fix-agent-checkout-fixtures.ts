import { nodeExec } from '../../src/node-host.ts';
import type { PolishRequest } from '../../src/polish.ts';
import type { Ports } from '../../src/ports.ts';
import { FIXTURE_TSCONFIG, realPorts, writeTree } from './project.ts';
import { FIXED_SOURCE, LATE_SOURCE, lateName } from './fix-agent-fixtures.ts';

const compilingPorts: Ports = {
  ...realPorts,
  exec: {
    run: async (command, args, cwd, options) =>
      args[0]?.endsWith('run-jscpd.js') === true
        ? { code: 127, stdout: '', stderr: '' }
        : nodeExec.run(command, args, cwd, options),
  },
};

export const compiled = (): Ports => compilingPorts;

export const LATE_FILE = lateName(1);
export const OTHER_FILE = 'src/other.ts';
export const PACKAGE_FILE = 'src/pkg/other.ts';
export const IGNORE = 'node_modules/\nbe-check.jsonl\n';

const libTsconfig = (outDir: string): string =>
  JSON.stringify({
    compilerOptions: {
      composite: true,
      strict: true,
      target: 'es2023',
      types: [],
      rootDir: 'src',
      outDir,
    },
    include: ['src'],
  });

const ROOT_WITH_LIB = JSON.stringify({
  ...JSON.parse(FIXTURE_TSCONFIG),
  references: [{ path: './lib' }],
});

export const libFiles = (outDir: string): Record<string, string> => ({
  '.gitignore': `${IGNORE}lib/${outDir}/\n`,
  'tsconfig.json': ROOT_WITH_LIB,
  'lib/tsconfig.json': libTsconfig(outDir),
  'lib/src/index.ts': 'export const built = 1;\n',
  [`lib/${outDir}/index.d.ts`]: 'export declare const built: number;\n',
  [LATE_FILE]: LATE_SOURCE,
});

export const writing =
  (files: Readonly<Record<string, string>>): ((request: PolishRequest) => Promise<void>) =>
  async (request: PolishRequest): Promise<void> =>
    writeTree(request.repo, files);

export const LATE_FIX = writing({ [LATE_FILE]: FIXED_SOURCE });
