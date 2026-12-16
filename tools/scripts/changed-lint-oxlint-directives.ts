import type { Linter } from 'eslint';

const REPOSITORY_RULE_DIRECTIVE =
  /(\/[/*]\s*)oxlint(?=-disable(?:-next-line|-line)?\s+(?:@better-effect|local)\/)/g;

const processor: Linter.Processor = Object.freeze({
  meta: Object.freeze({ name: 'oxlint-directives' }),
  preprocess: (text: string): string[] => [text.replaceAll(REPOSITORY_RULE_DIRECTIVE, '$1eslint')],
  postprocess: (messages: Linter.LintMessage[][]): Linter.LintMessage[] => messages.flat(),
  supportsAutofix: true,
});

export function oxlintDirectiveSet(): readonly Linter.Config[] {
  return Object.freeze([Object.freeze({ files: ['**/*.ts'], processor })]);
}
