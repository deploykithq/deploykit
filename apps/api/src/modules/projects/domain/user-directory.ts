export interface DirectoryUser {
  id: string;
  email: string;
  role: string;
}

/** Port: the instance's users, as far as projects care. */
export interface UserDirectory {
  findById(id: string): Promise<DirectoryUser | null>;
  /** By email. */
  list(): Promise<DirectoryUser[]>;
}
