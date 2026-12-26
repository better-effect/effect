import type { FileScope } from '@better-effect/tools-changed-files/changed-files';

export const CHANGED_LINT_SCOPE: FileScope = Object.freeze({
  files: Object.freeze(
    /^(?:(?:apps\/[^/]+|packages\/(?:tools\/)?[^/]+|ze-factory\/[^/]+\/[^/]+)\/(?:src|test)|tools\/scripts)\/.+\.ts$/,
  ),
  data: Object.freeze(/(?:^|\/)fixtures\//),
  manifest: 'packages/kernel/package.json',
});
