import { describe, expect, test } from "vitest";
import { startContainer } from "./testing.ts";

const portTaken = new Error(
  "(HTTP code 500) server error - failed to set up container networking: error while calling " +
    "RootlessKit PortManager.AddPort(): listen tcp4 0.0.0.0:32788: bind: address already in use",
);

describe("startContainer", () => {
  test("starts again after a taken host port", async () => {
    let calls = 0;
    const started = await startContainer(async () => {
      calls++;
      if (calls < 3) throw portTaken;
      return "container";
    });
    expect(started).toBe("container");
    expect(calls).toBe(3);
  });

  test("gives up after the last attempt with the port error", async () => {
    let calls = 0;
    const start = () => {
      calls++;
      return Promise.reject(portTaken);
    };
    await expect(startContainer(start, 2)).rejects.toBe(portTaken);
    expect(calls).toBe(2);
  });

  test("any other error fails at once", async () => {
    let calls = 0;
    const pullFailed = new Error("manifest unknown");
    const start = () => {
      calls++;
      return Promise.reject(pullFailed);
    };
    await expect(startContainer(start)).rejects.toBe(pullFailed);
    expect(calls).toBe(1);
  });
});
