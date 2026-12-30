export const ONLY_THE_OWNER = 'Only the owner closes this issue.';

const lines = (...parts: readonly string[]): string => parts.join('\n');
const inTwo = (text: string, joint: string): string => text.replace('owner ', `owner${joint}`);

export const HIDING_FORMS: Readonly<Record<string, (text: string) => string>> = Object.freeze({
  'a code block on the line of a list item': (text) => lines('- ```', '  code', '  ```', '', text),
  'inline code in three backticks': (text) => lines('```one``` line', '', text),
  'inline code that shows a comment, a later paragraph': (text) =>
    lines('It shows `<!--` here.', '', text),
  'inline code that shows a comment, the same line': (text) => `It shows \`<!--\` here. ${text}`,
  'an indented code block that shows a comment': (text) => lines('text', '', '    <!--', '', text),
  'a row of backticks with 4 spaces in a code block': (text) =>
    lines('```', 'code', '    ```', 'more', '```', '', text),
  'the line that ends a comment': (text) => lines('<!-- a', `note --> ${text}`),
  'a code block': (text) => lines('```text', text, '```'),
  'a code block of tildes that never ends': (text) => lines('~~~', text),
  'an indented code block': (text) => lines('text', '', `    ${text}`),
  'a tab': (text) => lines('text', '', `\t${text}`),
  'inline code': (text) => `\`${text}\``,
  'a comment': (text) => `<!-- ${text} -->`,
  'a comment that never ends': (text) => lines('<!--', text),
  'a quote': (text) => `> ${text}`,
  'a quote over two lines': (text) => `> ${inTwo(text, '\n> ')}`,
  'a quote in a quote over two lines': (text) => `> > ${inTwo(text, '\n> > ')}`,
  'two lines': (text) => inTwo(text, '\n'),
  'two lines with Windows line ends': (text) => `text\r\n\r\n${inTwo(text, '\r\n')}\r\n`,
  'two lines with old Mac line ends': (text) => `text\r\r${inTwo(text, '\r')}`,
  'a nested list over two lines': (text) =>
    lines('- a', '  1. b', `     - ${inTwo(text, '\n       ')}`),
  details: (text) => lines('<details><summary>More</summary>', '', text, '', '</details>'),
  'a pre tag': (text) => lines('<pre>', text, '</pre>'),
  'tags inside the sentence': (text) => inTwo(text, '<br>').replace('closes', 'clo<b>ses</b>'),
  'a zero-width sign in a word': (text) => text.replace('closes', 'clo\u200Bses'),
  'a soft hyphen as an entity': (text) => text.replace('closes', 'clo&shy;ses'),
  'underscores as emphasis': (text) => text.replace('closes', '_closes_'),
  'emphasis inside a word': (text) => text.replace('closes', '**clo**ses'),
  'an abbreviation in the sentence': (text) => inTwo(text, ', i.e. Valorkin, '),
  'a heading with its answer': () => lines('## Who closes it', '', 'Only the owner.'),
  'a colon with its list': () => lines('Only the owner does this:', '', '- close this issue'),
});
