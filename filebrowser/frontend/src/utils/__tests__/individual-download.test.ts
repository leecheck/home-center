import { describe, expect, it } from "vitest";
import { runDownloadQueue } from "../individual-download";

describe("individual original downloads", () => {
  it("processes originals sequentially and continues after one failure", async () => {
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;
    await runDownloadQueue(
      ["a.jpg", "坏图.jpg", "c.png"],
      async (name) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await Promise.resolve();
        active--;
        if (name === "坏图.jpg") throw new Error("404");
      },
      new AbortController().signal,
      (name, state) => events.push(`${name}:${state}`)
    );
    expect(maxActive).toBe(1);
    expect(events).toEqual([
      "a.jpg:loading",
      "a.jpg:sent",
      "坏图.jpg:loading",
      "坏图.jpg:failed",
      "c.png:loading",
      "c.png:sent",
    ]);
  });
  it("stops after cancellation without marking an aborted transfer as sent", async () => {
    const controller = new AbortController();
    const events: string[] = [];
    await runDownloadQueue(
      ["a", "b"],
      async () => {
        controller.abort();
        throw new Error("aborted");
      },
      controller.signal,
      (name, state) => events.push(`${name}:${state}`)
    );
    expect(events).toEqual(["a:loading", "a:pending"]);
  });
  it("does not start requests for an already cancelled queue", async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    await runDownloadQueue(
      ["a"],
      async () => {
        calls++;
      },
      controller.signal,
      () => {}
    );
    expect(calls).toBe(0);
  });
  it("does not retry an already dispatched file when stopped before the next item", async () => {
    const controller = new AbortController();
    const events: string[] = [];
    await runDownloadQueue(
      ["a", "b"],
      async () => {
        controller.abort();
      },
      controller.signal,
      (name, state) => events.push(`${name}:${state}`)
    );
    expect(events).toEqual(["a:loading", "a:sent"]);
  });
});
