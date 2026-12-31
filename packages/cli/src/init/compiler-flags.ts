import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  flattenDiagnosticMessageText,
  parseJsonConfigFileContent,
  readConfigFile,
  sys,
} from 'typescript';
import type { Diagnostic } from 'typescript';
import type { CompilerFlags } from '@better-effect/lint';

export type CompilerFlagsRead =
  | { readonly kind: 'found'; readonly file: string; readonly flags: CompilerFlags }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly file: string; readonly message: string };

const TSCONFIG = 'tsconfig.json';
const NO_INPUTS_FOUND = 18003;

function unreadable(file: string, diagnostic: Diagnostic): CompilerFlagsRead {
  return {
    kind: 'unreadable',
    file,
    message: flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  };
}

export function readCompilerFlags(directory: string): CompilerFlagsRead {
  const file = join(directory, TSCONFIG);
  if (!existsSync(file)) return { kind: 'missing' };
  const loaded = readConfigFile(file, (path) => sys.readFile(path));
  if (loaded.error !== undefined) return unreadable(file, loaded.error);
  const parsed = parseJsonConfigFileContent(loaded.config, sys, dirname(file), undefined, file);
  const problem = parsed.errors.find((diagnostic) => diagnostic.code !== NO_INPUTS_FOUND);
  if (problem !== undefined) return unreadable(file, problem);
  const { options } = parsed;
  return {
    kind: 'found',
    file,
    flags: {
      strictNullChecks: options.strictNullChecks ?? options.strict ?? false,
      isolatedDeclarations: options.isolatedDeclarations ?? false,
    },
  };
}
