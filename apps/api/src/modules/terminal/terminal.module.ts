/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { TerminalSessions } from "@/modules/terminal/application/terminal-sessions";
import { containerTerminalAccess } from "@/modules/terminal/infrastructure/runtime/container-terminal-access";
import { dockerContainerShells } from "@/modules/terminal/infrastructure/runtime/docker-container-shells";
import { createTerminalGateway } from "@/modules/terminal/infrastructure/socket/terminal.gateway";

/** For each socket that connects. */
export const registerTerminal = createTerminalGateway(
  new TerminalSessions(containerTerminalAccess, dockerContainerShells),
);
