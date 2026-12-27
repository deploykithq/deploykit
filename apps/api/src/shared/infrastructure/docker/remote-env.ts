import { shellEscape } from "@/shared/infrastructure/ssh/shell-escape";

const nameOf = (variable: string): string => variable.slice(0, variable.indexOf("="));
const valueOf = (variable: string): string => variable.slice(variable.indexOf("=") + 1);

/**
 * An environment that is given to `docker run` without being among its
 * arguments, which everybody on that machine can read.
 *
 * `--env-file` takes a line for each variable. One of several lines, such as a
 * private key, is exported by a script, and `-e NAME` takes it from there.
 */
export const remoteEnv = (path: string, env: string[]) => {
  const long = env.filter((variable) => valueOf(variable).includes("\n"));
  const short = env.filter((variable) => !long.includes(variable));
  for (const name of long.map(nameOf)) {
    if (!/^[A-Za-z_]\w*$/.test(name)) {
      throw new Error(`"${name}" has several lines, so its name cannot have special characters`);
    }
  }
  const script = `${path}.sh`;
  const exports = long.map((v) => `export ${nameOf(v)}=${shellEscape(valueOf(v))}`).join("\n");
  const files = [path, script].map(shellEscape).join(" ");
  const write = (content: string, file: string) =>
    `printf '%s' ${shellEscape(content)} > ${shellEscape(file)}`;
  return {
    /** For nobody but its owner to read. */
    write: `rm -f ${files}; umask 077 && ${write(short.join("\n"), path)} && ${write(exports, script)}`,
    /** Before the command, in the same shell. */
    load: `. ${shellEscape(script)}`,
    flags: [`--env-file ${shellEscape(path)}`, ...long.map((v) => `-e ${nameOf(v)}`)],
    remove: `rm -f ${files}`,
  };
};
