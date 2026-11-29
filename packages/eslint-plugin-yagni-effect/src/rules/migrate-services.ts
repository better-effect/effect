import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites Effect services and layers (Context.Service, Layer.*, ManagedRuntime) into interfaces, factories and `wire`. */
export const migrateServicesRule: YagniRule = defineYagniRule({
  name: 'migrate-services',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect services and layers with interfaces, factories and wire.',
      url: guideUrl('services-wire'),
    },
    messages: {
      autoServiceInterface:
        'Replace this service class with an interface or type alias; see `#services-wire`.',
      suggestServiceFactory:
        'Replace this service class with an interface and a factory; see `#services-wire`.',
      toFactory: 'Rewrite into an interface plus an exported factory.',
      suggestLayerEntry: 'Replace this layer with a factory entry; see `#services-wire`.',
      toFactoryEntry: 'Rewrite into a factory map entry.',
      suggestLayerMerge:
        'Replace this layer merge with a spread of factory maps; see `#services-wire`.',
      toFactoryMap: 'Rewrite into a spread of factory maps.',
      suggestManagedRuntime:
        'Replace this runtime with `lazy(() => wire(...))`; see `#runtime-lazy`.',
      toLazyWire: 'Rewrite into `lazy` and `wire`.',
      manualLayerType:
        'Layer types and scoped layers have no automatic migration; see `#services-wire`.',
      manualServiceMember: 'This service member has no automatic migration; see `#services-wire`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
