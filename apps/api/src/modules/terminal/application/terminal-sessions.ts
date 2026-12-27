import { TerminalRefused } from "@/modules/terminal/domain/terminal-access";

import type {
  ContainerShell,
  ContainerShells,
  EndReason,
  Size,
} from "@/modules/terminal/domain/container-shell";
import type { TerminalAccess } from "@/modules/terminal/domain/terminal-access";
import type { TerminalClient } from "./terminal-client";

const UNUSED_MAX_MIN = 15;

interface Session {
  id: string;
  client: TerminalClient;
  shell: ContainerShell;
  unused?: ReturnType<typeof setTimeout>;
}

/** The shells that are open. Each only obeys the client that opened it. */
export class TerminalSessions {
  private readonly sessions = new Map<string, Session>();
  private opened = 0;

  constructor(
    private readonly access: TerminalAccess,
    private readonly shells: ContainerShells,
  ) {}

  async open(
    client: TerminalClient,
    { token, container, size }: { token: string; container: string; size: Size },
  ): Promise<void> {
    const id = `term_${client.id}_${++this.opened}`;
    let shell: ContainerShell;
    try {
      shell = await this.shells.open(await this.access.check(token, container), size);
    } catch (err) {
      const { message } = err as Error;
      const refused = err instanceof TerminalRefused;
      client.failed(id, refused ? message : `Failed to start terminal: ${message}`);
      return;
    }
    // Nobody would ever close it.
    if (client.isGone()) return shell.close();

    const session: Session = { id, client, shell };
    this.sessions.set(id, session);
    this.used(session);
    shell.listen({
      printed: (text) => client.output(id, text),
      ended: (reason) => this.end(session, reason),
    });
    client.ready(id, shell.name);
  }

  write(client: TerminalClient, sessionId: string, text: string): void {
    const session = this.of(client, sessionId);
    if (!session) return;
    this.used(session);
    try {
      session.shell.write(text);
    } catch {
      this.end(session, "write_error");
    }
  }

  async resize(client: TerminalClient, sessionId: string, size: Size): Promise<void> {
    // Not every container can, and it may have just ended.
    await this.of(client, sessionId)
      ?.shell.resize(size)
      .catch(() => {});
  }

  stop(client: TerminalClient, sessionId: string): void {
    const session = this.of(client, sessionId);
    if (session) this.end(session, "user");
  }

  /** The client is gone: there is nobody to tell. */
  forget(client: TerminalClient): void {
    for (const session of this.sessions.values()) {
      if (session.client.id === client.id) this.close(session);
    }
  }

  private of(client: TerminalClient, sessionId: string): Session | undefined {
    const session = this.sessions.get(sessionId);
    return session?.client.id === client.id ? session : undefined;
  }

  private used(session: Session): void {
    clearTimeout(session.unused);
    session.unused = setTimeout(() => {
      const notice = `⚠ Session closed due to inactivity (${UNUSED_MAX_MIN} min)`;
      session.client.output(session.id, `\r\n\x1b[33m${notice}\x1b[0m\r\n`);
      this.end(session, "inactivity");
    }, UNUSED_MAX_MIN * 60_000);
  }

  private end(session: Session, reason: EndReason): void {
    if (this.close(session)) session.client.ended(session.id, reason);
  }

  /** False if it already was. */
  private close(session: Session): boolean {
    if (!this.sessions.delete(session.id)) return false;
    clearTimeout(session.unused);
    session.shell.close();
    return true;
  }
}
