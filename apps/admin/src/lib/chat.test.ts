// Names, previews, times, read marks and the merge of history pages of the messenger screen
// (task M.8, ADR-0102 п. 7, ADR-0108 п. 3, 6).
import { describe, expect, test } from "vitest";
import {
  type Chat,
  type ChatMessage,
  cardParam,
  chatErrorCode,
  chatTitle,
  contiguousEnd,
  dayLabel,
  initials,
  listTime,
  mergeMessages,
  parseCard,
  previewText,
  readMark,
  readMarkText,
  sendErrorText,
} from "./chat";
import { ApiError } from "./errors";

const ME = "0c000000-0000-4000-8000-000000000001";
const ANNA = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };
const UUID = "1a000000-0000-4000-8000-000000000001";

const chat = (overrides: Partial<Chat>): Chat => ({
  id: "1f000000-0000-4000-8000-000000000001",
  kind: "direct",
  title: null,
  peer: null,
  supervisor: null,
  last_seq: 0,
  read_seq: 0,
  unread_count: 0,
  last_message: null,
  can_write: true,
  created_at: "2026-10-20T08:00:00.000Z",
  ...overrides,
});

const message = (seq: number, overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `2b000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
  chat_id: "1f000000-0000-4000-8000-000000000001",
  seq,
  author: ANNA,
  text: `m${seq}`,
  reply_to: null,
  entity: null,
  created_at: "2026-10-24T08:00:00.000Z",
  deleted_at: null,
  read_count: 0,
  ...overrides,
});

describe("names", () => {
  test("each kind of chat; a former member", () => {
    expect(chatTitle(chat({ kind: "announcements" }), ME)).toBe("Announcements");
    expect(chatTitle(chat({ kind: "team", supervisor: { id: ME, name: "Me" } }), ME)).toBe(
      "My team",
    );
    expect(chatTitle(chat({ kind: "team", supervisor: ANNA }), ME)).toBe("Team of Anna Field");
    expect(chatTitle(chat({ kind: "group", title: "Crew" }), ME)).toBe("Crew");
    expect(chatTitle(chat({ kind: "group" }), ME)).toBe("Group");
    expect(chatTitle(chat({ peer: { id: ANNA.id, name: null } }), ME)).toBe("Former member");
  });

  test("initials", () => {
    expect(initials("Anna Maria Field")).toBe("AF");
    expect(initials("anna")).toBe("A");
    expect(initials("  ")).toBe("?");
  });
});

describe("preview", () => {
  const last = (o: Partial<NonNullable<Chat["last_message"]>>) => ({
    id: UUID,
    seq: 1,
    author: ANNA,
    text: "Hi",
    entity: null,
    created_at: "2026-10-24T08:00:00.000Z",
    deleted_at: null,
    ...o,
  });
  test("none, own, others in a group, a card alone, deleted", () => {
    expect(previewText(chat({}), ME)).toBe("No messages yet");
    expect(previewText(chat({ last_message: last({ author: { id: ME, name: "Me" } }) }), ME)).toBe(
      "You: Hi",
    );
    expect(previewText(chat({ kind: "group", last_message: last({}) }), ME)).toBe("Anna Field: Hi");
    expect(
      previewText(
        chat({ last_message: last({ text: "", entity: { kind: "visit", id: UUID } }) }),
        ME,
      ),
    ).toBe("Visit");
    expect(
      previewText(chat({ last_message: last({ deleted_at: "2026-10-24T09:00:00.000Z" }) }), ME),
    ).toBe("Message deleted");
  });
});

describe("times", () => {
  const now = new Date(2026, 9, 24, 12, 0);
  test("today, yesterday, this week, older", () => {
    expect(listTime(new Date(2026, 9, 24, 9, 5).toISOString(), now)).toBe("09:05");
    expect(listTime(new Date(2026, 9, 23, 9, 5).toISOString(), now)).toBe("Yesterday");
    expect(listTime(new Date(2026, 9, 20, 9, 5).toISOString(), now)).toBe("Tue");
    expect(listTime(new Date(2026, 8, 2, 9, 5).toISOString(), now)).toBe("02/09/26");
    expect(dayLabel(new Date(2026, 9, 24, 1).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 9, 23, 1).toISOString(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 9, 1, 1).toISOString(), now)).toBe("1 October 2026");
  });
});

describe("history and read marks", () => {
  test("pages merge by number; the newer copy of a number wins", () => {
    const merged = mergeMessages([message(2), message(3)], [message(1), message(3, { text: "" })]);
    expect(merged.map((m) => [m.seq, m.text])).toEqual([
      [1, "m1"],
      [2, "m2"],
      [3, ""],
    ]);
  });

  test("the last number before the first gap", () => {
    expect(contiguousEnd([])).toBe(0);
    expect(contiguousEnd([message(4), message(5), message(6)])).toBe(6);
    expect(contiguousEnd([message(4), message(6), message(7)])).toBe(4);
  });

  test("direct: delivered, then read; others: read by N of the active members but the author", () => {
    const mine = message(4, { author: { id: ME, name: "Me" } });
    const m = (id: string, read_seq: number, active = true) => ({
      id,
      name: id,
      role: "field_worker" as const,
      read_seq,
      active,
    });
    expect(readMark(mine, { kind: "direct", members: [m(ME, 4), m(ANNA.id, 3)] })).toEqual({
      kind: "delivered",
    });
    const read = readMark(mine, { kind: "direct", members: [m(ME, 4), m(ANNA.id, 4)] });
    expect(readMarkText(read)).toBe("Read");
    expect(readMarkText({ kind: "delivered" })).toBe("Delivered");
    const team = readMark(mine, {
      kind: "team",
      members: [m(ME, 4), m("a", 4), m("b", 2), m("c", 9, false)],
    });
    expect(readMarkText(team)).toBe("Read by 1 of 2");
  });
});

describe("cards and errors", () => {
  test("?card= of «Send to chat»", () => {
    expect(parseCard(cardParam({ kind: "outlet", id: UUID }))).toEqual({
      kind: "outlet",
      id: UUID,
    });
    expect(parseCard("task:nope")).toBeUndefined();
    expect(parseCard(`photo:${UUID}`)).toBeUndefined();
    expect(parseCard(undefined)).toBeUndefined();
  });

  test("what a refused send says; out of reach and 5xx — nothing, «Retry» helps", () => {
    const refused = (status: number, code?: string) =>
      new ApiError(status, "API says no", { statusCode: status, message: "API says no", code });
    expect(sendErrorText(refused(403, "messenger_disabled"))).toBe(
      "The messenger is off in this project.",
    );
    expect(sendErrorText(refused(422, "invalid_entity"))).toBe(
      "The card is not available in this project.",
    );
    expect(sendErrorText(refused(422, "invalid_reply"))).toBe(
      "The message you reply to is not in this chat.",
    );
    expect(sendErrorText(refused(409, "conflict"))).toBe("API says no");
    expect(sendErrorText(refused(503))).toBeUndefined();
    expect(sendErrorText(new TypeError("Failed to fetch"))).toBeUndefined();
    expect(chatErrorCode(new ApiError(400, "x"))).toBeUndefined();
    expect(chatErrorCode(new ApiError(403, "x", { code: 1 }))).toBeUndefined();
  });
});
