import type { Node } from '@oxlint/plugins';
import { asRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';
import {
  builtFolder,
  isModuleSource,
  regexFolderOf,
  regexText,
  repoFolderOf,
  templateTexts,
} from './no-repo-paths/texts.ts';

export { regexFolderOf, repoFolderOf } from './no-repo-paths/texts.ts';

const RULE_NAME = 'no-repo-paths';

export interface NoRepoPathsOptions {
  readonly folders: readonly string[];
}

export const DEFAULT_NO_REPO_PATHS_OPTIONS: NoRepoPathsOptions = Object.freeze({
  folders: Object.freeze([]),
});

function createRule(): YagniRule {
  return defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            folders: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
              description: 'The top-level folders of the repository that holds the package.',
            },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Report a string or template literal or a built path whose first segment names a top-level folder of the repository, and a regular expression literal that names such a folder as a path segment anywhere.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_NO_REPO_PATHS_OPTIONS],
    createOnce: (context) => {
      let folders: readonly string[] = [];
      const judge = (
        node: Node,
        text: string | undefined,
        folderOf: (text: string, folders: readonly string[]) => string | undefined = repoFolderOf,
      ): void => {
        if (text === undefined || folders.length === 0) return;
        const folder = folderOf(text, folders);
        if (folder === undefined) return;
        context.report({ node, messageId: 'repoPath', data: { path: text, folder } });
      };
      return {
        before(): void {
          const [options] = readOptions<readonly [NoRepoPathsOptions]>(context, [
            DEFAULT_NO_REPO_PATHS_OPTIONS,
          ]);
          ({ folders } = options);
        },
        Literal(node: Node): void {
          const value = asRecord(node)['value'];
          if (typeof value === 'string' && !isModuleSource(node)) judge(node, value);
          else judge(node, regexText(node), regexFolderOf);
        },
        TemplateLiteral(node: Node): void {
          const text = templateTexts(node).find(
            (part) => repoFolderOf(part, folders) !== undefined,
          );
          judge(node, text);
        },
        CallExpression(node: Node): void {
          const folder = folders.length === 0 ? undefined : builtFolder(node, folders);
          if (folder !== undefined) {
            context.report({ node, messageId: 'repoPath', data: { path: folder, folder } });
          }
        },
      };
    },
  });
}

export const noRepoPathsRule: YagniRule = Object.freeze(withEslintCreate(RULE_NAME, createRule()));
