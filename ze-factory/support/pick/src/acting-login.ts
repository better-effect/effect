export const BOT_SUFFIX = '[bot]';

export interface AuthorTrust {
  readonly trustedLogins: readonly string[];
  readonly actsFor?: Readonly<Record<string, string>>;
}

export const NO_TRUSTED_LOGINS: AuthorTrust = Object.freeze({
  trustedLogins: Object.freeze([]),
});

export function ownerOfBot(login: string, trust: AuthorTrust): string | undefined {
  const bot = login.toLowerCase();
  if (!bot.endsWith(BOT_SUFFIX)) return undefined;
  return Object.entries(trust.actsFor ?? {}).find(([name]) => name.toLowerCase() === bot)?.[1];
}

export function actingLogin(login: string, trust: AuthorTrust): string {
  return ownerOfBot(login, trust) ?? login;
}

export function botsOf(login: string, trust: AuthorTrust): readonly string[] {
  const owner = login.toLowerCase();
  return Object.entries(trust.actsFor ?? {})
    .filter(([bot, name]) => bot.endsWith(BOT_SUFFIX) && name.toLowerCase() === owner)
    .map(([bot]) => bot);
}
