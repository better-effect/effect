import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { NO_TRUSTED_LOGINS } from './acting-login.ts';
import type { AuthorTrust } from './acting-login.ts';
import { trustOfConfig } from './author-trust.ts';

export function runnerConfigFile(): string {
  return path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
}

export function trustFromFile(file: string = runnerConfigFile()): AuthorTrust {
  return existsSync(file) ? trustOfConfig(readFileSync(file, 'utf8')) : NO_TRUSTED_LOGINS;
}
