/** What a container is using right now. */
export interface ContainerStats {
  cpu: number;
  memory: { used: number; total: number; percent: number };
  network: { rx: number; tx: number };
}
