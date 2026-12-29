export const EVENT_TITLE_PREFIX = 'event: ';
export const EVENT_LABEL = 'kind:tracking';

export function isEventTitle(title: string): boolean {
  return title.startsWith(EVENT_TITLE_PREFIX);
}
