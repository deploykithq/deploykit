import { shellEscape } from "../../../../shared/infrastructure/ssh/shell-escape";
import { credentialStoreLine, sanitizeGitRef } from "./git-url";

import type { RemoteShell } from "../../../../shared/infrastructure/ssh/remote-shell";

/** Clones and builds on another machine. */
export class RemoteBuilder {
  constructor(private readonly shell: RemoteShell) {}

  async buildImage(
    contextPath: string,
    tag: string,
    dockerfilePath = "Dockerfile",
    onProgress?: (log: string) => void,
    buildArgs?: Record<string, string>,
  ): Promise<void> {
    // Build --build-arg flags with proper shell escaping
    const buildArgFlags = buildArgs
      ? Object.entries(buildArgs)
          .map(([k, v]) => `--build-arg ${shellEscape(`${k}=${v}`)}`)
          .join(" ")
      : "";

    // Same-commit redeploys rebuild a tag that already exists; Docker's
    // containerd image store can fail to overwrite it ("failed to create an
    // image ... AlreadyExists"). Untag first — best-effort, layers stay
    // cached and running containers keep the image ID.
    await this.shell.docker(`rmi -f ${shellEscape(tag)} 2>/dev/null || true`, 30_000);

    // Stream-like: we run the build and get all output at once.
    // Everything user-influenced is shell-escaped.
    const result = await this.shell.run(
      `cd ${shellEscape(contextPath)} && ${this.shell.sudo}docker build -t ${shellEscape(tag)} -f ${shellEscape(dockerfilePath)} ${buildArgFlags} .`,
      600_000,
    );

    if (onProgress) {
      for (const line of result.stdout.split("\n")) {
        if (line.trim()) onProgress(line + "\n");
      }
      for (const line of result.stderr.split("\n")) {
        if (line.trim()) onProgress(line + "\n");
      }
    }

    if (result.code !== 0) {
      throw new Error(`Build failed: ${result.stderr || result.stdout}`);
    }
  }

  async gitClone(opts: {
    url: string;
    branch: string;
    destPath: string;
    token?: string;
    onLog?: (msg: string) => void;
  }): Promise<void> {
    const { sudo } = this.shell;
    await this.shell.run(
      `command -v git >/dev/null || { ${sudo}apt-get update -qq && ${sudo}apt-get install -y -qq git || ${sudo}yum install -y git; } 2>/dev/null || true`,
      120_000,
    );

    const safeBranch = sanitizeGitRef(opts.branch);
    await this.shell.run(`rm -rf ${shellEscape(opts.destPath)}`);

    // A credential in the clone URL sits in the remote process list for the
    // whole clone, which can be minutes. Hand it to git through a 0600 file
    // instead — the same trade runOneOff makes with --env-file — so the only
    // exposure is an instantaneous printf. The file is removed whatever the
    // clone does, and nothing is left in the repo's .git/config either. Only it
    // is private: what is cloned ends up in an image, for any user to read.
    const credential = opts.token ? credentialStoreLine(opts.url, opts.token) : null;

    const cloneArgs = `clone --depth 1 --branch ${shellEscape(safeBranch)}`;
    let cmd: string;

    if (credential) {
      const credPath = `/tmp/dk-clone-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.cred`;
      const helper = shellEscape(`store --file=${credPath}`);
      cmd =
        `(umask 077 && printf '%s\n' ${shellEscape(credential)} > ${shellEscape(credPath)}) && ` +
        `git -c credential.helper=${helper} ${cloneArgs} ` +
        `${shellEscape(opts.url)} ${shellEscape(opts.destPath)} 2>&1; ` +
        `__code=$?; rm -f ${shellEscape(credPath)}; exit $__code`;
    } else {
      // No token, or an SSH URL the server authenticates with its own key.
      cmd = `git ${cloneArgs} ${shellEscape(opts.url)} ${shellEscape(opts.destPath)} 2>&1`;
    }

    const result = await this.shell.run(cmd, 120_000);

    if (result.code !== 0) {
      throw new Error(`Git clone failed: ${result.stderr || result.stdout}`);
    }

    if (opts.onLog) {
      opts.onLog(`Cloned ${opts.url} (branch: ${opts.branch})\n`);
    }
  }

  async gitGetCommitInfo(repoPath: string): Promise<{ hash: string; message: string }> {
    const hashResult = await this.shell.run(`cd ${shellEscape(repoPath)} && git rev-parse HEAD`);
    const msgResult = await this.shell.run(`cd ${shellEscape(repoPath)} && git log -1 --format=%s`);
    return {
      // Full 40-char SHA: GitHub's commit status API rejects an abbreviated
      // one. Callers shorten it for display and for image tags.
      hash: hashResult.stdout.trim(),
      message: msgResult.stdout.trim(),
    };
  }

  async cleanup(dirPath: string): Promise<void> {
    await this.shell.run(`rm -rf ${shellEscape(dirPath)}`);
  }

  /**
   * Write a .env file on the remote server (for frontend build-time env vars).
   */
  async writeEnvFile(dirPath: string, envVars: Record<string, string>): Promise<void> {
    const lines = Object.entries(envVars)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");
    const result = await this.shell.run(
      `printf '%s' ${shellEscape(lines)} > ${shellEscape(dirPath)}/.env`,
    );
    if (result.code !== 0) {
      throw new Error(`Could not write the environment: ${result.stderr || result.stdout}`);
    }
  }
}
