// Interim shim for the rename error-extends-tagged -> no-tag-class-mismatch (T-787); the GREEN task moves the
// implementation here and drops the old module.
export { errorExtendsTaggedRule as noTagClassMismatchRule } from './error-extends-tagged.ts';
