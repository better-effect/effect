import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Owner of import declarations: adds imports for introduced better-effect names, drops dead effect specifiers, reports the rest. */
export const migrateImportsRule: YagniRule = defineYagniRule({
  name: 'migrate-imports',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Move effect imports to the better-effect packages.',
      url: guideUrl('imports'),
    },
    messages: {
      autoAddImport: 'Import `{{name}}` from `{{source}}`.',
      autoRemoveSpecifier: 'The effect import `{{name}}` has no references left.',
      manualMember: '`{{api}}` has no automatic migration; see the guide section `#{{anchor}}`.',
      manualModule:
        'The effect module `{{module}}` has no automatic path ({{fate}}); see `#not-yet-covered`.',
      manualImportShape:
        'A default import of effect cannot be migrated automatically; see `#imports`.',
      manualReExport: 'A re-export from effect cannot be migrated automatically; see `#imports`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
