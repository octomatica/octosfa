const russian = new Intl.PluralRules("ru");

/** Russian form of a count: `plural(n, "строка", "строки", "строк")`. */
export function plural(n: number, one: string, few: string, many: string): string {
  const form = russian.select(n);
  return form === "one" ? one : form === "few" ? few : many;
}
