/** Port: which services a stack declares. */
export interface StackServices {
  /** Null if there is no such stack. */
  namesIn(stackId: string): Promise<string[] | null>;
}
