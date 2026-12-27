import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { execInLocalContainer } from "../../../../src/shared/infrastructure/docker/container-exec";

/** `docker` stands for a real process that runs `script`. */
const h = vi.hoisted(() => ({ script: "", args: [] as string[] }));
vi.mock("child_process", async (orig) => {
  const actual = await orig<typeof import("child_process")>();
  return {
    ...actual,
    spawn: (_command: string, args: string[], options: object) => {
      h.args = args;
      return actual.spawn(process.execPath, ["-e", h.script], options);
    },
  };
});

const directory = mkdtempSync(join(tmpdir(), "dk-exec-"));
const input = join(directory, "in");
const output = join(directory, "out");
afterAll(() => rmSync(directory, { recursive: true, force: true }));
beforeEach(() => writeFileSync(input, "x".repeat(5_000_000)));

const run = (script: string, opts: { inputFile?: string; outputFile?: string } = {}) => {
  h.script = script;
  return execInLocalContainer("c1", ["cmd", "$(arg)"], { timeoutMs: 20_000, ...opts });
};

describe("execInLocalContainer", () => {
  it("passes files through, whole", async () => {
    await run("process.stdin.pipe(process.stdout)", { inputFile: input, outputFile: output });
    expect(readFileSync(output).equals(readFileSync(input))).toBe(true);
    expect(h.args).toEqual(["exec", "-i", "c1", "cmd", "$(arg)"]);
  });

  it("does not open stdin without a file", async () => {
    await run("process.stdin.resume()");
    expect(h.args).toEqual(["exec", "c1", "cmd", "$(arg)"]);
  });

  it("fails with what the command said, even if it wrote something", async () => {
    const script = "console.log('half'); console.error('it broke'); process.exitCode = 3";
    await expect(run(script, { outputFile: output })).rejects.toThrow("it broke");
    await expect(run("process.exit(3)")).rejects.toThrow("Command exited with code 3");
  });

  it("does not hang if the command stops reading", async () => {
    await expect(run("process.exit(1)", { inputFile: input })).rejects.toThrow("code 1");
  });

  it("fails if a file cannot be read or written", async () => {
    const missing = join(directory, "no", "file");
    const echo = "process.stdin.pipe(process.stdout)";
    await expect(run(echo, { inputFile: missing })).rejects.toThrow("ENOENT");
    await expect(run("console.log(1)", { outputFile: missing })).rejects.toThrow("ENOENT");
  });

  it("gives up after a while", async () => {
    h.script = "setTimeout(() => {}, 60000)";
    await expect(execInLocalContainer("c1", [], { timeoutMs: 300 })).rejects.toThrow("timed out");
  });
});
