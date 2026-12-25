/** PostgreSQL's 23505, which some drivers wrap. */
export const isUniqueViolation = (err: unknown): boolean => {
  const { code, cause } = err as { code?: string; cause?: { code?: string } };
  return code === "23505" || cause?.code === "23505";
};
