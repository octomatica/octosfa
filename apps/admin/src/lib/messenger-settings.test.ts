import { describe, expect, test } from "vitest";
import { setLanguagePreference } from "@/i18n/locale";
import {
  bodyOf,
  changed,
  formErrors,
  formOf,
  type MessengerSettings,
  shorter,
  shorterText,
} from "./messenger-settings";

const saved: MessengerSettings = {
  enabled: true,
  retention_months: 12,
  media_retention_months: 3,
  team_chats_enabled: true,
  announcements_enabled: true,
};

describe("the form of the settings «Messenger» (M.9)", () => {
  test("round trip: an untouched form changes nothing", () => {
    const body = bodyOf(formOf(saved));
    expect(body).toEqual(saved);
    expect(changed(saved, body)).toBe(false);
    expect(changed(saved, { ...body, team_chats_enabled: false })).toBe(true);
  });

  test("terms are whole months 1–120, files never longer than messages", () => {
    const form = formOf(saved);
    expect(formErrors(form)).toEqual({});
    for (const value of ["", "0", "121", "1.5", "abc"]) {
      expect(formErrors({ ...form, retention: value }).retention).toBe("From 1 to 120 months");
      expect(formErrors({ ...form, media: value }).media).toBe("From 1 to 120 months");
    }
    expect(formErrors({ ...form, media: "13" })).toEqual({
      media: "Photos and files cannot be kept longer than messages",
    });
    // A bad term of messages does not also blame the files.
    expect(formErrors({ ...form, retention: "", media: "13" })).toEqual({
      retention: "From 1 to 120 months",
    });
  });

  test("either term shorter asks to confirm; flags and the switch do not", () => {
    expect(shorter(saved, { ...saved, retention_months: 11 })).toBe(true);
    expect(shorter(saved, { ...saved, media_retention_months: 2 })).toBe(true);
    expect(shorter(saved, { ...saved, retention_months: 24, enabled: false })).toBe(false);
  });
});

describe("the confirmation of shorter terms", () => {
  test("nothing due within 14 days", () => {
    expect(
      shorterText({
        retention_months: 1,
        media_retention_months: 1,
        shorter: true,
        messages: null,
        files: null,
      }),
    ).toBe(
      "Messages will be kept 1 month, photos and files 1 month. Nothing is deleted earlier than 14 days from now.",
    );
  });

  test("in Russian, with the counts", () => {
    setLanguagePreference("ru");
    try {
      expect(
        shorterText({
          retention_months: 2,
          media_retention_months: 1,
          shorter: true,
          messages: { date: "2026-11-05", count: 21 },
          files: { date: "2026-11-05", count: 5 },
        }),
      ).toBe(
        "Переписка будет храниться 2 месяца, фото и файлы — 1 месяц. Удалится 5 нояб. 2026 г.: 21 сообщение. Удалится 5 нояб. 2026 г.: 5 фото и файлов. Удалённые сообщения и файлы не восстановить.",
      );
    } finally {
      setLanguagePreference("system");
    }
  });
});
