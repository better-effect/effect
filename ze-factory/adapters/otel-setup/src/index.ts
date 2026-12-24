export { SETUP_SYSTEM } from './airlocks/setup-system.ts';
export { SetupError } from './errors.ts';
export { checkProfile, guardProfile, openProfile, writeProfile } from './profile-home.ts';
export type { ProfileCheck, ProfileHome, ProfileWrite } from './profile-home.ts';
export { setupOtel } from './setup-otel.ts';
export type { SetupOrder } from './setup-otel.ts';
export { t3Observed, t3TargetFor, t3Want } from './setup-t3.ts';
export { pathsOf } from './setup-context.ts';
export type { Setup } from './setup-context.ts';
