// Settings «Messenger» of a project in the admin app (task M.9, ADR-0104, ADR-0110): the form of the
// switch, both terms and the flags of team chats and «Announcements», its checks and the text that
// confirms a shorter term.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { RETENTION_MONTHS } from "./retention";
import { dateText } from "./visit-format";

export type MessengerSettings = components["schemas"]["MessengerSettings"];
export type MessengerSettingsPreview = components["schemas"]["MessengerSettingsPreview"];

/** The form as typed: terms stay text until they are checked. */
export interface MessengerForm {
  enabled: boolean;
  retention: string;
  media: string;
  teamChats: boolean;
  announcements: boolean;
}

export const formOf = (s: MessengerSettings): MessengerForm => ({
  enabled: s.enabled,
  retention: String(s.retention_months),
  media: String(s.media_retention_months),
  teamChats: s.team_chats_enabled,
  announcements: s.announcements_enabled,
});

const months = (value: string): number | undefined => {
  const n = Number(value);
  return value.trim() !== "" &&
    Number.isInteger(n) &&
    n >= RETENTION_MONTHS.min &&
    n <= RETENTION_MONTHS.max
    ? n
    : undefined;
};

/** What is wrong with the form, field by field; empty — it can be saved. */
export interface MessengerFormErrors {
  retention?: string;
  media?: string;
}

export function formErrors(form: MessengerForm): MessengerFormErrors {
  const m = t().messengerSettings;
  const range = m.range(RETENTION_MONTHS.min, RETENTION_MONTHS.max);
  const retention = months(form.retention);
  const media = months(form.media);
  const errors: MessengerFormErrors = {};
  if (retention === undefined) errors.retention = range;
  if (media === undefined) errors.media = range;
  else if (retention !== undefined && media > retention) errors.media = m.mediaLonger;
  return errors;
}

/** The body of `PUT …/messenger-settings` of a valid form. */
export function bodyOf(form: MessengerForm): MessengerSettings {
  return {
    enabled: form.enabled,
    retention_months: Number(form.retention),
    media_retention_months: Number(form.media),
    team_chats_enabled: form.teamChats,
    announcements_enabled: form.announcements,
  };
}

export const changed = (saved: MessengerSettings, body: MessengerSettings): boolean =>
  (Object.keys(body) as (keyof MessengerSettings)[]).some((k) => body[k] !== saved[k]);

/** A term is shorter than the saved one: the change is confirmed first (ADR-0104 п. 1). */
export const shorter = (saved: MessengerSettings, body: MessengerSettings): boolean =>
  body.retention_months < saved.retention_months ||
  body.media_retention_months < saved.media_retention_months;

const count = (n: number, noun: (n: number) => string) =>
  `${new Intl.NumberFormat(intlLocale()).format(n).replace(/,/g, " ")} ${noun(n)}`;

/**
 * What a confirmation of shorter terms says: the new terms, then what is deleted in 14 days, or that
 * nothing is deleted earlier than that.
 */
export function shorterText(p: MessengerSettingsPreview): string {
  const m = t().messengerSettings;
  const parts = [m.keptFor(p.retention_months, p.media_retention_months)];
  if (p.messages) {
    parts.push(m.soon(count(p.messages.count, m.messages), dateText(p.messages.date) ?? ""));
  }
  if (p.files) parts.push(m.soon(count(p.files.count, m.files), dateText(p.files.date) ?? ""));
  parts.push(p.messages || p.files ? m.notRestored : m.notEarlier);
  return parts.join(" ");
}
