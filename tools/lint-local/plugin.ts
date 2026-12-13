import { eslintCompatPlugin } from '@oxlint/plugins';
import { noFileWideDisable } from './no-file-wide-disable.ts';
import { noGuardCopy } from './no-guard-copy.ts';
import { noModuleState } from './no-module-state.ts';

export default eslintCompatPlugin({
  meta: { name: 'local' },
  rules: {
    'no-file-wide-disable': noFileWideDisable,
    'no-guard-copy': noGuardCopy,
    'no-module-state': noModuleState,
  },
});
