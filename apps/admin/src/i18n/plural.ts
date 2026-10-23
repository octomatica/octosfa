// Plural forms (ADR-0094 п. 4): English has one and other, Russian — one, few and many
// («1 строка», «2 строки», «5 строк»).
const RU = new Intl.PluralRules("ru");

/** «1 row», «2 rows». */
export const pluralEn = (n: number, one: string, other: string) => (n === 1 ? one : other);

/** «1 строка», «2 строки», «5 строк», «1,5 строки». */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  switch (RU.select(n)) {
    case "one":
      return one;
    case "few":
      return few;
    case "many":
      return many;
    default:
      // Fractions («1,5 строки»).
      return few;
  }
}
