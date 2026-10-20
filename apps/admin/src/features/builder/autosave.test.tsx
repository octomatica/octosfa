// Autosave of the builder (task 2.9, ADR-0028): one save at a time, an edit made during a save goes
// with the next one, on the revision the first one returned.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { ConfigDraft } from "@/features/draft-outcome";
import { autosave, useAutosave } from "./autosave";

const draft = (revision: number): ConfigDraft => ({
  document: {},
  revision,
  saved_at: "2026-10-16T10:00:00.000Z",
  saved_by: null,
});

let delay: number;
beforeEach(() => {
  delay = autosave.delayMs;
  autosave.delayMs = 1;
});
afterEach(() => {
  autosave.delayMs = delay;
});

test("an edit during a save goes with the next PUT on the new revision", async () => {
  const calls: { revision: number; document: Record<string, unknown> }[] = [];
  const pending: (() => void)[] = [];
  const save = (body: { revision: number; document: Record<string, unknown> }) => {
    calls.push(body);
    return new Promise<ConfigDraft>((resolve) => {
      pending.push(() => resolve(draft(body.revision + 1)));
    });
  };
  const { result } = renderHook(() => useAutosave(3, save));

  act(() => result.current.schedule({ title: "first" }));
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(result.current.status.kind).toBe("saving");

  // Edited while the first save is in flight: nothing is sent until it is done.
  act(() => result.current.schedule({ title: "second" }));
  await new Promise((r) => setTimeout(r, 20));
  expect(calls).toHaveLength(1);

  await act(async () => pending.shift()?.());
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls).toEqual([
    { revision: 3, document: { title: "first" } },
    { revision: 4, document: { title: "second" } },
  ]);
  await act(async () => pending.shift()?.());
  await waitFor(() => expect(result.current.status.kind).toBe("saved"));
  expect(await result.current.flush()).toBe(5);
});
