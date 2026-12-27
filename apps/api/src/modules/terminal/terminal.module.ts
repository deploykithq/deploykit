/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { TerminalSessions } from "./application/terminal-sessions";
import { containerTerminalAccess } from "./infrastructure/runtime/container-terminal-access";
import { dockerContainerShells } from "./infrastructure/runtime/docker-container-shells";
import { createTerminalGateway } from "./infrastructure/socket/terminal.gateway";

/** For each socket that connects. */
export const registerTerminal = createTerminalGateway(
  new TerminalSessions(containerTerminalAccess, dockerContainerShells),
);
