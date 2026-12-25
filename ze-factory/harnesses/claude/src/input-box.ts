import type { InputBoxShape } from '@better-effect/zf-harness-contract';

export const CLAUDE_INPUT_BOX: InputBoxShape = Object.freeze({
  open: Object.freeze(/^─{3,}(?:\s\S.*─)?$/u),
  first: Object.freeze(/^❯(?:\s(.*))?$/u),
  more: Object.freeze(/^\s{2}(.*)$/u),
  close: Object.freeze(/^─{3,}$/u),
  footerMax: 3,
  busy: Object.freeze([
    Object.freeze(/esc to interrupt/iu),
    Object.freeze(/again to exit/iu),
    Object.freeze(/esc to cancel/iu),
  ]),
});
