// Sign-in attempt limit (ADR-0002, S0-U8).
import { expect, test } from "vitest";
import { LoginLimiter } from "./rate-limit.ts";

function setup(limits = { perEmail: 3, perIp: 5, windowSeconds: 60 }) {
  let now = new Date("2026-10-15T08:00:00Z");
  const limiter = new LoginLimiter(limits, () => now);
  const advance = (s: number) => {
    now = new Date(now.getTime() + s * 1000);
  };
  return { limiter, advance };
}

test("per email: blocked after the limit until the window ends, case-insensitive", () => {
  const { limiter, advance } = setup();
  for (let i = 0; i < 3; i++) {
    expect(limiter.retryAfter("anna@example.test", `10.0.0.${i}`)).toBe(0);
    limiter.fail("Anna@Example.test", `10.0.0.${i}`);
  }
  expect(limiter.retryAfter("ANNA@example.test", "10.0.0.99")).toBe(60);
  expect(limiter.retryAfter("bob@example.test", "10.0.0.99")).toBe(0);
  advance(59);
  expect(limiter.retryAfter("anna@example.test", "10.0.0.99")).toBe(1);
  advance(1);
  expect(limiter.retryAfter("anna@example.test", "10.0.0.99")).toBe(0);
});

test("per IP: blocked for every email after the limit", () => {
  const { limiter } = setup();
  for (let i = 0; i < 5; i++) limiter.fail(`user${i}@example.test`, "10.0.0.1");
  expect(limiter.retryAfter("new@example.test", "10.0.0.1")).toBe(60);
  expect(limiter.retryAfter("new@example.test", "10.0.0.2")).toBe(0);
});

test("the window is fixed from the first failure", () => {
  const { limiter, advance } = setup();
  limiter.fail("a@example.test", "ip");
  advance(30);
  limiter.fail("a@example.test", "ip");
  advance(29);
  limiter.fail("a@example.test", "ip");
  expect(limiter.retryAfter("a@example.test", "ip")).toBe(1);
  advance(1);
  limiter.fail("a@example.test", "ip");
  expect(limiter.retryAfter("a@example.test", "ip")).toBe(0);
});

test("success clears the email counter, not the IP counter", () => {
  const { limiter } = setup({ perEmail: 2, perIp: 3, windowSeconds: 60 });
  limiter.fail("a@example.test", "ip");
  limiter.succeed("A@example.test");
  limiter.fail("a@example.test", "ip");
  expect(limiter.retryAfter("a@example.test", "other-ip")).toBe(0);
  limiter.fail("b@example.test", "ip");
  expect(limiter.retryAfter("c@example.test", "ip")).toBe(60);
});

test("expired counters are swept once there are many", () => {
  const { limiter, advance } = setup({ perEmail: 1, perIp: 1, windowSeconds: 1 });
  for (let i = 0; i < 6_000; i++) limiter.fail(`u${i}@example.test`, `ip${i}`);
  advance(2);
  limiter.fail("last@example.test", "last-ip");
  expect(limiter.retryAfter("u0@example.test", "ip0")).toBe(0);
  expect(limiter.retryAfter("last@example.test", "x")).toBe(1);
});
