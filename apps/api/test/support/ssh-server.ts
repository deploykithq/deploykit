import { Server, utils } from "ssh2";

import { generateKeyPair } from "../../src/modules/servers/infrastructure/runtime/ssh-keygen";

import type { AddressInfo } from "node:net";
import type { Connection, ServerChannel } from "ssh2";

/** How a command ends. Without a code or a signal, the connection is cut. */
export interface SshAnswer {
  out?: (string | Buffer)[];
  err?: string;
  code?: number;
  signal?: string;
  hangs?: boolean;
}

export interface FakeSshServer {
  connection: { host: string; port: number; username: string; privateKey: string };
  /** What it was told to run, in order. */
  commands: string[];
  close(): Promise<void>;
}

/** A real SSH server on this machine, which runs nothing: `answer` says what happened. */
export const startSshServer = async (
  answer: (command: string) => SshAnswer,
  username = "root",
): Promise<FakeSshServer> => {
  const host = generateKeyPair("ed25519", "host");
  const user = generateKeyPair("ed25519", "user");
  const allowed = utils.parseKey(user.publicKey);
  if (allowed instanceof Error) throw allowed;
  const commands: string[] = [];
  const clients = new Set<Connection>();

  const run = async (client: Connection, command: string, channel: ServerChannel) => {
    commands.push(command);
    const { out = [], err, code, signal, hangs } = answer(command);
    for (const piece of out) {
      channel.write(piece);
      // Apart, for them to arrive so.
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    if (err) channel.stderr.write(err);
    if (hangs) return;
    if (signal) channel.exit(signal, false, "");
    else if (code !== undefined) channel.exit(code);
    else return client.end();
    channel.end();
  };

  const server = new Server({ hostKeys: [host.privateKey] }, (client) => {
    clients.add(client);
    client.on("error", () => {});
    client.on("close", () => clients.delete(client));
    client.on("authentication", (context) => {
      const isKnown =
        context.method === "publickey" &&
        context.username === username &&
        context.key.data.equals(allowed.getPublicSSH()) &&
        (!context.signature ||
          allowed.verify(context.blob!, context.signature, context.hashAlgo) === true);
      if (isKnown) context.accept();
      else context.reject(["publickey"]);
    });
    client.on("session", (accept) => {
      accept().on("exec", (acceptExec, _reject, { command }) => {
        void run(client, command, acceptExec());
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    connection: { host: "127.0.0.1", port, username, privateKey: user.privateKey },
    commands,
    close: () =>
      new Promise((resolve) => {
        for (const client of clients) client.end();
        server.close(() => resolve());
      }),
  };
};

/** The words a shell would make of a command, whatever way they are quoted. */
export const shellWords = (command: string): string[] => {
  const words: string[] = [];
  let word: string | null = null;
  for (const [, single, double, space, other] of command.matchAll(
    /'([^']*)'|"([^"]*)"|(\s+)|([^\s'"]+)/g,
  )) {
    if (space !== undefined) {
      if (word !== null) words.push(word);
      word = null;
    } else word = (word ?? "") + (single ?? double ?? other);
  }
  return word === null ? words : [...words, word];
};
