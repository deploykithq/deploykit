import type { Application } from "./application.entity";
import type { Domain } from "./domain";

export type HealthTarget =
  /** Its first domain, through the proxy as anybody would. */
  | { kind: "url"; url: string }
  /** The container itself: without a domain, and for TCP, which has no proxy. */
  | { kind: "http"; port: number; path: string }
  | { kind: "tcp"; port: number }
  /** Nothing can be asked. */
  | { kind: "none"; reason: string };

export const healthTargetOf = (application: Application, domains: Domain[]): HealthTarget => {
  const { healthCheckType, healthCheckPath, port } = application.toState();
  const [first] = domains;
  switch (healthCheckType) {
    case "none":
      return { kind: "none", reason: "Health check disabled, skipping." };
    case "tcp": {
      const target = first?.port ?? port;
      return target
        ? { kind: "tcp", port: target }
        : { kind: "none", reason: "No port configured for TCP health check — skipping." };
    }
    default: {
      const path = `/${healthCheckPath ?? ""}`.replace(/^\/+/, "/");
      if (first) {
        const url = `${first.https ? "https" : "http"}://${first.domain}${path}`;
        return { kind: "url", url };
      }
      return port
        ? { kind: "http", port, path }
        : {
            kind: "none",
            reason: "No domain or port configured for HTTP health check — skipping.",
          };
    }
  }
};

/** A port of a container, wherever that runs. */
export interface ContainerPort {
  serverId: string | null;
  containerId: string;
  port: number;
  /** On its server too, under the same number. */
  isPublished: boolean;
}

/** Port: all reject with why there is no answer. */
export interface HealthProbe {
  /** The status it answers with. Redirections are an answer. */
  request(url: string, timeoutMs: number): Promise<number>;
  requestContainer(container: ContainerPort, path: string, timeoutMs: number): Promise<number>;
  connect(container: ContainerPort, timeoutMs: number): Promise<void>;
}
