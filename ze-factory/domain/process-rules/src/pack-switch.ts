export interface SwitchChoice {
  readonly shown: readonly string[];
  readonly followed: readonly string[];
  readonly left: number;
}

const HEAD_END: Readonly<RegExp> = Object.freeze(
  /, (?:and|also|but|no|plan) | (?:after|and it|and the|that names|with a) |: /u,
);
const STANDING: readonly string[] = Object.freeze([
  'conflict',
  'verdict-changes-requested',
  'verdict-approved',
]);
const WORD_KEYS: Readonly<Record<string, string>> = Object.freeze({
  'red ready': 'tests-ready',
  'green ready': 'implementation-ready',
});

interface SwitchLine {
  readonly text: string;
  readonly markers: readonly string[];
  readonly whole: readonly string[];
}

function quotedKeys(head: string): readonly string[] {
  return [...head.matchAll(/"([a-z ]+)"/gu)].map((match) => {
    const words = match[1] ?? '';
    return WORD_KEYS[words] ?? words.replaceAll(' ', '-');
  });
}

function phraseKeys(head: string): readonly string[] {
  return [
    ...(head.includes('verdict that requests changes') ? ['verdict-changes-requested'] : []),
    ...(/verdict that approves|approved plan verdict/u.test(head) ? ['verdict-approved'] : []),
    ...(head.includes('`SETTLED`') ? ['settled'] : []),
    ...(head.includes('`ANSWER`') ? ['answer'] : []),
  ];
}

function keysOf(head: string): readonly string[] {
  return [...quotedKeys(head), ...phraseKeys(head)];
}

function switchLineOf(text: string): SwitchLine {
  const condition = /^- When (?:it|the marker) is (.*)$/u.exec(text)?.[1];
  if (condition === undefined) return { text, markers: [], whole: [] };
  const end = HEAD_END.exec(condition);
  const head = end === null ? condition : condition.slice(0, end.index);
  const markers = keysOf(head);
  const partial = end?.[0] === ': ' ? [] : keysOf(head.split(', or ').at(-1) ?? '');
  return { text, markers, whole: markers.filter((key) => !partial.includes(key)) };
}

export function chooseSwitch(lines: readonly string[], marker: string | undefined): SwitchChoice {
  const parsed = lines.filter((line) => line.startsWith('- ')).map(switchLineOf);
  const shown = parsed.filter(
    (line) =>
      line.markers.length === 0 ||
      (marker !== undefined &&
        line.markers.some((key) => key === marker || STANDING.includes(key))),
  );
  const own = shown.filter((line) => marker !== undefined && line.markers.includes(marker));
  const end = own.findIndex((line) => marker !== undefined && line.whole.includes(marker));
  const followed =
    end === -1 ? [...own, ...shown.filter((l) => l.markers.length === 0)] : own.slice(0, end + 1);
  return {
    shown: shown.map((line) => line.text),
    followed: followed.map((line) => line.text),
    left: parsed.length - shown.length,
  };
}
