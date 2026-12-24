import { ZE_FACTORY_ROOT } from './ze-factory-tags.ts';
import { inTestkitFolder, readSource, sourceFiles } from './ze-factory-scan.ts';

const GUARDED_GROUPS: readonly string[] = Object.freeze(['contracts', 'domain', 'adapters']);
const HARNESS_WORD = /(['"`])(?:claude|codex|grok|opencode)\1|\b(?:CLAUDE|CODEX)_/gu;

export function harnessWordProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  return sourceFiles(root, GUARDED_GROUPS)
    .filter((file) => !inTestkitFolder(file))
    .flatMap((file) => {
      const source = readSource(root, file);
      if (source.kind === 'unreadable') return [`ze-factory/${file}: the file cannot be read`];
      return [...source.text.matchAll(HARNESS_WORD)].map(
        (match) => `ze-factory/${file}: names a harness: ${match[0]}`,
      );
    });
}
