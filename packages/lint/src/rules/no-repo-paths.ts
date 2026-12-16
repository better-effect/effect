import type { Node } from '@oxlint/plugins';
import { asRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';
import {
  builtFolder,
  isModuleSource,
  regexFileOf,
  regexFolderOf,
  regexSourceOf,
  regexText,
  repoFileOf,
  repoFolderOf,
  templateTexts,
} from './no-repo-paths/texts.ts';

export { regexFileOf, regexFolderOf, repoFileOf, repoFolderOf } from './no-repo-paths/texts.ts';

const RULE_NAME = 'no-repo-paths';

export interface NoRepoPathsOptions {
  readonly folders: readonly string[];
  readonly files?: readonly string[];
}

export const DEFAULT_NO_REPO_PATHS_OPTIONS: NoRepoPathsOptions = Object.freeze({
  folders: Object.freeze([]),
  files: Object.freeze([]),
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
            files: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
              description:
                'The files at the root of the repository that a package must not name as a location.',
            },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Report a string or template literal or a built path whose first segment names a top-level folder of the repository, a regular expression (a literal, or a string that holds a backslash or a group) that names such a folder as a path segment anywhere, and a literal or regular expression that names a listed root file of the repository.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_NO_REPO_PATHS_OPTIONS],
    createOnce: (context) => {
      let folders: readonly string[] = [];
      let files: readonly string[] = [];
      const judgeFile = (
        node: Node,
        text: string | undefined,
        fileOf: (text: string, files: readonly string[]) => string | undefined,
      ): boolean => {
        if (text === undefined || files.length === 0) return false;
        const file = fileOf(text, files);
        if (file === undefined) return false;
        context.report({ node, messageId: 'repoFile', data: { path: text, file } });
        return true;
      };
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
          files = options.files ?? [];
        },
        Literal(node: Node): void {
          const value = asRecord(node)['value'];
          if (typeof value === 'string' && isModuleSource(node)) return;
          const source = typeof value === 'string' ? regexSourceOf(value) : undefined;
          if (typeof value === 'string' && source === undefined) {
            if (!judgeFile(node, value, repoFileOf)) judge(node, value);
            return;
          }
          const regex = source ?? regexText(node);
          if (!judgeFile(node, regex, regexFileOf)) judge(node, regex, regexFolderOf);
        },
        TemplateLiteral(node: Node): void {
          const parts = templateTexts(node);
          const named = parts.find((part) => repoFileOf(part, files) !== undefined);
          if (judgeFile(node, named, repoFileOf)) return;
          const text = parts.find((part) => repoFolderOf(part, folders) !== undefined);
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
