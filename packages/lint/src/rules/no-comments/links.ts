export const HTTPS_PROTOCOL = 'https:';

export const MIN_HOST_LABELS = 2;

export function isHttpsLink(token: string): boolean {
  if (/\s/.test(token) || !URL.canParse(token)) return false;
  const url = new URL(token);
  const labels = url.hostname.split('.');
  return (
    url.protocol === HTTPS_PROTOCOL &&
    labels.length >= MIN_HOST_LABELS &&
    labels.every((label) => label !== '')
  );
}
