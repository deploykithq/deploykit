export interface TestResult {
  success: boolean;
  error?: string;
}

/** Port: sends a test message. That it does not arrive is a result, not an error. */
export interface ChannelTester {
  send(type: string, config: Record<string, string>): Promise<TestResult>;
}
