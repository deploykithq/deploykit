import type { ScanResults } from "./deployment.entity";
import type { Print } from "./print";

export interface ScanOutcome {
  status: "passed" | "error";
  results: ScanResults;
}

/** Port: looks for known vulnerabilities in an image of this server. */
export interface ImageScanner {
  /** For applications that do not say. */
  isOnByDefault: boolean;
  scan(image: string, print: Print): Promise<ScanOutcome>;
}
