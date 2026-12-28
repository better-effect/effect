import type { InputBoxShape } from '@better-effect/zf-harness-contract';

export const CODEX_INPUT_BOX: InputBoxShape = Object.freeze({
  first: Object.freeze(/^›(?:\s(.*))?$/u),
  more: Object.freeze(/^\s{2}(\S.*)$/u),
  close: Object.freeze(/^$/u),
  footerMax: 4,
  busy: Object.freeze([
    Object.freeze(/esc to interrupt/iu),
    Object.freeze(/again to (?:quit|exit)/iu),
  ]),
});
