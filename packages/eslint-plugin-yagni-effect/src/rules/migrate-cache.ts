import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Suggests Effect `Cache.make`, `Cache.makeWith` and `Cache.get` as a better-effect `memo`. */
export const migrateCacheRule: YagniRule = defineYagniRule({
  name: 'migrate-cache',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect Cache with a memoised factory built by memo.',
      url: guideUrl('cache-memo'),
    },
    messages: {
      suggestMemo:
        'Replace this cache with `memo(factory, { key, ttl, capacity })`; see `#cache-memo`.',
      toMemo: 'Rewrite into `memo`.',
      suggestCacheGet: 'Call the memoised factory instead of `Cache.get`; see `#cache-memo`.',
      callMemo: 'Call the memoised factory with the key.',
      manualTtl:
        'This TTL cannot be translated automatically; `ttl` receives a Result, not an Exit; see `#cache-memo`.',
      manualCacheApi:
        'Use `invalidate`, `clear` and `peek` on the memoised function; see `#cache-memo`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
