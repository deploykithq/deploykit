type DomainErrorCodeT =
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "CONFLICT"
  | "BAD_REQUEST"
  | "PAYLOAD_TOO_LARGE"
  | "TOO_MANY_REQUESTS"
  | "PRECONDITION_FAILED"
  | "SERVICE_UNAVAILABLE";

/**
 * A request the business rules refuse. It knows nothing of the transport:
 * `trpc.ts` turns it into the tRPC error with the same code and message.
 */
class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCodeT,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export { DomainError, type DomainErrorCodeT };
