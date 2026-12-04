import { argv, cwd } from 'node:process';

const main: (args: readonly string[], root: string) => Promise<number> = () => {
  throw new Error('not implemented');
};

process.exitCode = await main(argv.slice(2), cwd());
