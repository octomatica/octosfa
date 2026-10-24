// Texts of visible pushes (ADR-0116 В2, ADR-0118 п. 4) in the language of the device: what the
// lock screen shows. The words follow the apps («Объявления», «Команда», «Фото»).
import type { PushDevice } from "./message.ts";

export type PushLocale = PushDevice["locale"];

export interface PushTexts {
  newTask: string;
  announcements: string;
  team: string;
  photo: string;
  file: (name: string) => string;
  card: Record<"outlet" | "visit" | "task", string>;
  /** A message with nothing to show (should not happen: a message has text, a file or a card). */
  message: string;
}

export const PUSH_TEXTS: Record<PushLocale, PushTexts> = {
  en: {
    newTask: "New task",
    announcements: "Announcements",
    team: "Team",
    photo: "📷 Photo",
    file: (name) => `📎 ${name}`,
    card: { outlet: "Outlet", visit: "Visit", task: "Task" },
    message: "New message",
  },
  ru: {
    newTask: "Новая задача",
    announcements: "Объявления",
    team: "Команда",
    photo: "📷 Фото",
    file: (name) => `📎 ${name}`,
    card: { outlet: "Точка", visit: "Визит", task: "Задача" },
    message: "Новое сообщение",
  },
};

/** Characters of a text on the lock screen (В2). */
export const PREVIEW_LENGTH = 100;

/**
 * The beginning of a text on one line: whitespace runs become one space, more than `length`
 * characters (code points: an emoji is not cut in half) end with «…».
 */
export function preview(text: string, length = PREVIEW_LENGTH): string {
  const chars = [...text.replace(/\s+/g, " ").trim()];
  return chars.length <= length
    ? chars.join("")
    : `${chars
        .slice(0, length - 1)
        .join("")
        .trimEnd()}…`;
}
