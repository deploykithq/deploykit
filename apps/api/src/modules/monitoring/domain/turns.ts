/** Port: lets a job be done once at a time, or once in a while, restarts included. */
export interface Turns {
  /** False if somebody took it and those seconds are not over. */
  take(job: string, seconds: number): Promise<boolean>;
  giveBack(job: string): Promise<void>;
}
