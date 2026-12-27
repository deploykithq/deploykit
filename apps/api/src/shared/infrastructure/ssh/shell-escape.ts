/**
 * Shell-escape a string for POSIX shells by wrapping in single quotes.
 * Handles embedded single quotes safely.
 */
const shellEscape = (str: string): string => "'" + str.replace(/'/g, "'\"'\"'") + "'";

export { shellEscape };
