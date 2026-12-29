import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin, PassPlan } from './contract.ts';

export const ASK_MODEL: PassPlan = Object.freeze({ kind: 'ask-model', inputs: Object.freeze([]) });

export const askModel: JobPlugin['prepare'] = notImplemented;
