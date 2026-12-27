const SERVICE = "mcp-graph-explorer";

// The part of @napi-rs/keyring that is used, so a test can pass a fake.
export interface KeyringModule {
  Entry: new (
    service: string,
    account: string,
  ) => {
    getPassword(): string | null | undefined;
    setPassword(password: string): void;
    deletePassword(): boolean | void;
  };
}

export type SecretPlace = "keychain" | "session";

export interface Secrets {
  get(id: string): Promise<string | undefined>;
  set(id: string, password: string, remember: boolean): Promise<SecretPlace>;
  delete(id: string): Promise<void>;
  where(id: string): Promise<SecretPlace | "none">;
}

// Loaded only when a password is used: it is an optional dependency with a native library.
async function loadKeyring(): Promise<KeyringModule> {
  const loaded = (await import("@napi-rs/keyring")) as KeyringModule & { default?: KeyringModule };
  return loaded.default ?? loaded;
}

export function createSecrets(load: () => Promise<KeyringModule> = loadKeyring): Secrets {
  const session = new Map<string, string>();
  // What set and get learned, so listing connections does not query the keychain for each one.
  const known = new Map<string, SecretPlace | "none">();
  let keyring: Promise<KeyringModule | undefined> | undefined;

  // A failed load means no keychain for the rest of the process.
  const keychain = () => (keyring ??= load().catch(() => undefined));

  async function entry(id: string) {
    const module = await keychain();
    if (!module) return undefined;
    try {
      return new module.Entry(SERVICE, id);
    } catch {
      return undefined;
    }
  }

  async function fromKeychain(id: string): Promise<string | undefined> {
    try {
      return (await entry(id))?.getPassword() ?? undefined;
    } catch {
      return undefined; // some platforms throw when nothing is stored, or when the keychain is locked
    }
  }

  async function get(id: string) {
    const kept = session.get(id);
    if (kept !== undefined) return kept;
    const stored = await fromKeychain(id);
    known.set(id, stored === undefined ? "none" : "keychain");
    return stored;
  }

  return {
    get,

    async set(id, password, remember) {
      if (remember) {
        try {
          const e = await entry(id);
          if (e) {
            e.setPassword(password);
            session.delete(id);
            known.set(id, "keychain");
            return "keychain";
          }
        } catch {
          // fall through to the session
        }
      }
      if (!remember) {
        // An older remembered password must not come back after a restart.
        try {
          (await entry(id))?.deletePassword();
        } catch {
          // nothing stored, or the keychain is unavailable
        }
      }
      session.set(id, password);
      known.set(id, "session");
      return "session";
    },

    async delete(id) {
      session.delete(id);
      try {
        (await entry(id))?.deletePassword();
      } catch {
        // nothing to forget, or the keychain is unavailable
      }
      known.set(id, "none");
    },

    async where(id) {
      if (session.has(id)) return "session";
      const cached = known.get(id);
      if (cached) return cached;
      await get(id);
      return known.get(id) ?? "none";
    },
  };
}
