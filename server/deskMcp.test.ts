import { describe, expect, test } from "bun:test";
import { deskToolNames, offered, plainAnswer, refusedCall, withHost } from "./deskMcp.js";

/** An agent's desk tools as ruri hands them on: never the user's own
 *  screen, the user's chosen host by default, pictures as files. */
describe("desk tools", () => {
  const tools = [
    { name: "desk_new", description: "", inputSchema: {} },
    { name: "desk_view", description: "", inputSchema: {} },
    { name: "computer", description: "", inputSchema: {} },
  ];

  test("the live-view link is the user's, and left out", () => {
    expect(offered(tools).map((t) => t.name)).toEqual(["desk_new", "computer"]);
    expect(deskToolNames(tools)).toEqual(["mcp__desk__desk_new", "mcp__desk__computer"]);
    expect(refusedCall("desk_view", {})).toBeDefined();
  });

  test("the user's own screen is refused, however it is asked for", () => {
    expect(refusedCall("desk_new", { host: "local" })).toBeDefined();
    expect(refusedCall("desk_use", { desk: "local/desktop" })).toBeDefined();
    expect(refusedCall("desk_new", { host: "tenet" })).toBeUndefined();
    expect(refusedCall("computer", { action: "screenshot" })).toBeUndefined();
  });

  test("a new desk goes to the chosen host unless the agent named one", () => {
    expect(withHost("desk_new", { name: "a" }, "tenet")).toEqual({ name: "a", host: "tenet" });
    expect(withHost("desk_new", { host: "other" }, "tenet")).toEqual({ host: "other" });
    expect(withHost("desk_new", { name: "a" }, undefined)).toEqual({ name: "a" });
    expect(withHost("shell", { command: "ls" }, "tenet")).toEqual({ command: "ls" });
  });

  test("an answer for a harness reading JSON: its words, its pictures as files", () => {
    const answer = plainAnswer(`test-${process.pid}`, {
      content: [
        { type: "text", text: "ready" },
        { type: "image", data: Buffer.from("png").toString("base64"), mimeType: "image/png" },
      ],
    });
    expect(answer.ok).toBe(true);
    expect(answer.text).toBe("ready");
    expect(answer.images).toHaveLength(1);
    expect(answer.images[0]).toMatch(/desk-\d+-1\.png$/);
    expect(plainAnswer("x", { content: [{ type: "text", text: "no" }], isError: true }).ok).toBe(false);
  });
});
