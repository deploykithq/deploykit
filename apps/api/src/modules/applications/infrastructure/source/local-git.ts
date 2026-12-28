import { execFileSync, spawn } from "child_process";
import { existsSync, mkdirSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";

import { injectToken, sanitizeGitRef } from "./git-url";

import type { Commit } from "@/modules/applications/domain/deployment.entity";

const BUILDS_DIR = path.join(tmpdir(), "deploykit-builds");

/** Returns where it is. */
export const cloneRepository = async (opts: {
  url: string;
  branch: string;
  deploymentId: string;
  token?: string;
  onLog: (log: string) => void;
}): Promise<string> => {
  const destDir = path.join(BUILDS_DIR, opts.deploymentId);

  // Ensure base dir exists
  if (!existsSync(BUILDS_DIR)) {
    mkdirSync(BUILDS_DIR, { recursive: true });
  }

  deleteCheckout(opts.deploymentId);

  const log = opts.onLog;
  const cloneUrl = injectToken(opts.url, opts.token);

  // Sanitize branch name to prevent command injection
  const safeBranch = sanitizeGitRef(opts.branch);

  log(`Cloning ${opts.url} (branch: ${safeBranch})...\n`);

  return new Promise((resolve, reject) => {
    const args = ["clone", "--depth", "1", "--branch", safeBranch, cloneUrl, destDir];

    const proc = spawn("git", args, { timeout: 120_000 });

    proc.stdout.on("data", (data) => log(data.toString()));
    proc.stderr.on("data", (data) => log(data.toString()));

    proc.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`git clone failed with exit code ${code}`));
      }
      // Git keeps the URL it cloned, token included, and what is in here can
      // end up in the image.
      if (cloneUrl !== opts.url) {
        execFileSync("git", ["remote", "set-url", "origin", opts.url], { cwd: destDir });
      }
      log("Clone complete.\n");
      resolve(destDir);
    });

    proc.on("error", reject);
  });
};

/** The hash is whole: GitHub takes no status about a short one. */
export const commitIn = (cwd: string): Commit => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
  try {
    return { hash: git("rev-parse", "HEAD"), message: git("log", "-1", "--pretty=%B") };
  } catch {
    return { hash: "unknown", message: "" };
  }
};

export const deleteCheckout = (deploymentId: string): void =>
  rmSync(path.join(BUILDS_DIR, deploymentId), { recursive: true, force: true });
