/**
 * Inject a PAT into an HTTPS git URL for private repo access.
 * https://github.com/user/repo → https://x-access-token:{token}@github.com/user/repo
 * Works with GitHub, GitLab, Bitbucket, Gitea, etc.
 */
const injectToken = (url: string, token?: string): string => {
  if (!token) return url;

  try {
    const parsed = new URL(url);
    // Only inject into HTTPS URLs
    if (parsed.protocol !== "https:") return url;
    parsed.username = "x-access-token";
    parsed.password = token;
    return parsed.toString();
  } catch {
    // Not a valid URL, return as-is (e.g. SSH URLs)
    return url;
  }
};

/**
 * One line of a git credential store, or null when the URL is not HTTPS.
 *
 * Format is git's own: `https://user:password@host`. Used instead of putting
 * the credential in the clone URL when the URL would otherwise be visible in a
 * process list for the whole duration of the clone.
 */
const credentialStoreLine = (url: string, token: string): string | null => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    return `https://x-access-token:${encodeURIComponent(token)}@${parsed.host}`;
  } catch {
    return null;
  }
};

/**
 * Sanitize a git ref (branch/tag name) to prevent shell injection.
 * Git refs only allow: alphanumeric, -, _, ., /
 */
const sanitizeGitRef = (ref: string): string => {
  const sanitized = ref.replace(/[^a-zA-Z0-9._\-\/]/g, "");
  if (!sanitized || sanitized !== ref) {
    throw new Error(`Invalid git ref: "${ref}"`);
  }
  return sanitized;
};

export { injectToken, sanitizeGitRef, credentialStoreLine };
