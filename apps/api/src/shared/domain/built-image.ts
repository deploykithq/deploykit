/** For people and image tags. What is not a whole hash is left as it is. */
export const shortHash = (hash: string, length = 7): string =>
  /^[0-9a-f]{40}$/i.test(hash) ? hash.slice(0, length) : hash;

/** The image an application's commit is built into. */
export const builtImage = (applicationName: string, commitHash: string): string =>
  `deploykit/${applicationName}:${shortHash(commitHash, 12)}`;
