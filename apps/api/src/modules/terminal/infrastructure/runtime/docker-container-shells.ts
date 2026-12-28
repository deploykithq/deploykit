import { docker } from "@/shared/infrastructure/docker/docker-daemon";

import type {
  ContainerShell,
  ContainerShells,
  Size,
} from "@/modules/terminal/domain/container-shell";

const SHELLS = ["/bin/sh", "/bin/bash", "/bin/ash"];
const LOOK_FOR_MS = 2000;

const has = async (containerId: string, shell: string): Promise<boolean> => {
  const exec = await docker.getContainer(containerId).exec({
    Cmd: ["which", shell],
    AttachStdout: true,
    AttachStderr: true,
  });
  const stream = await exec.start({ Detach: false, Tty: false });
  const output = await new Promise<string>((resolve) => {
    let text = "";
    const timer = setTimeout(() => resolve(""), LOOK_FOR_MS);
    stream.on("data", (chunk: Buffer) => {
      text += chunk.toString();
    });
    stream.on("end", () => {
      clearTimeout(timer);
      resolve(text);
    });
  });
  return output.includes(shell);
};

const shellIn = async (containerId: string): Promise<string> => {
  for (const shell of SHELLS) {
    if (await has(containerId, shell).catch(() => false)) return shell;
  }
  // Without `which` there is no knowing.
  return "/bin/sh";
};

export const dockerContainerShells: ContainerShells = {
  async open(containerId, size): Promise<ContainerShell> {
    const name = await shellIn(containerId);
    const exec = await docker.getContainer(containerId).exec({
      Cmd: [name],
      AttachStdin: true,
      AttachStdout: true,
      AttachStderr: true,
      Tty: true,
      Env: ["TERM=xterm-256color"],
    });
    const stream = await exec.start({ hijack: true, stdin: true, Tty: true });
    const resize = async ({ columns, rows }: Size): Promise<void> => {
      await exec.resize({ h: rows, w: columns });
    };
    // Some cannot so early.
    await resize(size).catch(() => {});

    return {
      name,
      resize,
      write: (text) => void stream.write(text),
      close() {
        try {
          stream.end();
        } catch {
          // It already was.
        }
      },
      listen({ printed, ended }) {
        stream.on("data", (chunk: Buffer) => printed(chunk.toString("utf-8")));
        stream.on("end", () => ended("process_exit"));
        stream.on("error", () => ended("error"));
      },
    };
  },
};
