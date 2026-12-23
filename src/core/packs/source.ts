/** Read-only access to the packs folder. Paths are relative to it and use "/". */
export interface PackSource {
  /** File and folder names directly inside `dir`; empty when it does not exist. */
  list(dir: string): Promise<string[]>;
  readText(path: string): Promise<string | null>;
  readBytes(path: string): Promise<Uint8Array | null>;
}
