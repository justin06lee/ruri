import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { folderAgentBriefing } from "./folderAgents.js";
import { ProjectStore } from "./projects.js";

let dir = "";
let saved: string | undefined;

beforeAll(() => {
  saved = process.env["RURI_CONFIG_DIR"];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruri-folder-agents-"));
  process.env["RURI_CONFIG_DIR"] = dir;
});

afterAll(() => {
  if (saved === undefined) delete process.env["RURI_CONFIG_DIR"];
  else process.env["RURI_CONFIG_DIR"] = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A store with two projects, web in the folder "work". */
function store() {
  const projects = new ProjectStore();
  const make = (name: string) => {
    const at = path.join(dir, name);
    fs.mkdirSync(at, { recursive: true });
    return projects.add(name, at);
  };
  const web = make("web");
  make("api");
  projects.addFolder("F", "work", web.id);
  return { projects, web };
}

describe("a folder's agent in the store", () => {
  test("is made once, hidden, in a folder of ruri's, and has no place in the sidebar", () => {
    const { projects } = store();
    const where = path.join(dir, "folders", "F");
    const agent = projects.makeFolderAgent("F", where)!;
    expect(agent).toMatchObject({ name: "work", path: where, hidden: true, folderAgent: "F" });
    expect(fs.existsSync(where)).toBe(true);
    expect(projects.makeFolderAgent("F", where)).toBe(agent);
    expect(projects.folderAgentOf("F")).toBe(agent);
    // the layout never names it, however it is tidied
    const layout = projects.sidebar();
    expect(JSON.stringify(layout)).not.toContain(agent.id);
    projects.moveInSidebar(agent.id, {});
    expect(JSON.stringify(projects.sidebar())).not.toContain(agent.id);
    // nor is it found by the name it shares with its folder
    expect(projects.findByName("work")).toBeUndefined();
    expect(projects.findByQuery("work")).toBeUndefined();
  });

  test("none is made for a folder that isn't there", () => {
    const { projects } = store();
    expect(projects.makeFolderAgent("nope", path.join(dir, "folders", "nope"))).toBeUndefined();
  });

  test("goes by its folder's name, and hears of its projects only when asked to", () => {
    const { projects } = store();
    const agent = projects.makeFolderAgent("F", path.join(dir, "folders", "F"))!;
    projects.setFolder("F", { name: "clients" });
    expect(projects.folderAgentOf("F")?.name).toBe("clients");
    expect(agent.folderWatch).toBeUndefined();
    projects.setFolderWatch("F", true);
    expect(projects.folderAgentOf("F")?.folderWatch).toBe(true);
    projects.setFolderWatch("F", false);
    expect(projects.folderAgentOf("F")?.folderWatch).toBeUndefined();
  });

  test("is told what it is: the folder's, over its projects, not working in their code", () => {
    const told = folderAgentBriefing("work", true, "http://x/talk/c");
    expect(told).toContain('the folder "work"');
    expect(told).toContain("mcp__ruri__read_project");
    expect(told).toContain("<ruri:folder-event>");
    const http = folderAgentBriefing("work", false, "http://x/talk/c");
    expect(http).toContain('{"do": "read_project"');
  });
});
