import type { EndReason } from "@/modules/terminal/domain/container-shell";

/** Port: whoever sits at the other end. */
export interface TerminalClient {
  id: string;
  isGone(): boolean;
  ready(sessionId: string, shell: string): void;
  output(sessionId: string, text: string): void;
  ended(sessionId: string, reason: EndReason): void;
  failed(sessionId: string, error: string): void;
}
