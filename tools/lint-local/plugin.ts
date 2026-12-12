import { eslintCompatPlugin } from '@oxlint/plugins';
import type { CreateOnceRule } from '@oxlint/plugins';
import { noFileWideDisable } from './no-file-wide-disable.ts';
import { noGuardCopy } from './no-guard-copy.ts';
import { noModuleState } from './no-module-state.ts';

const noExportAll: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow export-star re-exports' },
    schema: [],
  },
  createOnce(context) {
    return {
      ExportAllDeclaration(node): void {
        context.report({
          node,
          message: 'Use named re-exports instead of "export *" (hard rule: no wildcard exports).',
        });
      },
    };
  },
};

export default eslintCompatPlugin({
  meta: { name: 'local' },
  rules: {
    'no-export-all': noExportAll,
    'no-file-wide-disable': noFileWideDisable,
    'no-guard-copy': noGuardCopy,
    'no-module-state': noModuleState,
  },
});
