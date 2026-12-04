import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { DeviationsReader } from './deviations-audit.ts';

export function diskReader(root: string): DeviationsReader {
  return {
    listFiles: (directory) => {
      const folder = path.join(root, directory);
      return existsSync(folder) ? readdirSync(folder) : [];
    },
    readFile: (file) => readFileSync(path.join(root, file), 'utf8'),
    exists: () => {
      throw new Error('not implemented');
    },
  };
}
