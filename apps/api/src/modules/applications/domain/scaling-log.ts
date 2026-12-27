import type { Application } from "./application.entity";
import type { Load } from "./autoscaling";

/** Port: records that an application was scaled by itself, with no user behind. */
export interface ScalingLog {
  scaled(application: Application, from: number, to: number, load: Load): Promise<void>;
}
