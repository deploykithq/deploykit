import type { Application } from "./application.entity";
import type { Domain } from "./domain";

export type HealthTarget =
  | { kind: "http"; url: string }
  | { kind: "tcp"; host: string; port: number }
  /** Nothing can be asked. */
  | { kind: "none"; reason: string };

/** Its first domain, or else the port it publishes. */
export const healthTargetOf = (application: Application, domains: Domain[]): HealthTarget => {
  const { healthCheckType, healthCheckPath, port } = application.toState();
  const [first] = domains;
  switch (healthCheckType) {
    case "none":
      return { kind: "none", reason: "Health check disabled, skipping." };
    case "tcp": {
      const target = first?.port ?? port;
      return target
        ? { kind: "tcp", host: first?.domain ?? "localhost", port: target }
        : { kind: "none", reason: "No port configured for TCP health check — skipping." };
    }
    default: {
      const path = `/${healthCheckPath ?? ""}`.replace(/^\/+/, "/");
      if (first) {
        const url = `${first.https ? "https" : "http"}://${first.domain}${path}`;
        return { kind: "http", url };
      }
      return port
        ? { kind: "http", url: `http://localhost:${port}${path}` }
        : {
            kind: "none",
            reason: "No domain or port configured for HTTP health check — skipping.",
          };
    }
  }
};

/** Port: both reject with why there is no answer. */
export interface HealthProbe {
  /** The status it answers with. Redirections are an answer. */
  request(url: string, timeoutMs: number): Promise<number>;
  connect(host: string, port: number, timeoutMs: number): Promise<void>;
}
