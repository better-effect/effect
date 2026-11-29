import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

/** Suggests resource, try/finally and log-port rewrites for Effect resource and logging code. */
export const migrateResourcesLoggingRule: YagniRule = defineYagniRule({
  name: 'migrate-resources-logging',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [],
    docs: {
      description:
        'Replace Effect resource management and logging with resource, try/finally and a log port.',
      url: guideUrl('resources'),
    },
    messages: {
      suggestResource:
        'Replace this acquire/release with `resource(...)` and `await using`; see `#resources`.',
      toResource: 'Rewrite into `resource(...)` bound with `await using`.',
      suggestEnsuring: 'Replace this `ensuring` with a try/finally; see `#resources`.',
      toTryFinally: 'Rewrite into a try/finally body.',
      suggestLog:
        'Replace this log call with the log port `deps.log(...)` (the level is dropped); see `#logging`.',
      toLogPort: 'Rewrite into a `deps.log(...)` call.',
      suggestLogger: 'Replace this logger layer with a `log` dependency; see `#logging`.',
      toLogDep: 'Rewrite into a `log` dependency entry.',
      manualResource: 'This resource scope has no automatic migration; see `#resources`.',
      manualLogging: 'This logging call has no automatic migration; see `#logging`.',
      manualReleaseExit: 'A release receives only the value, never the exit; see `#resources`.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
