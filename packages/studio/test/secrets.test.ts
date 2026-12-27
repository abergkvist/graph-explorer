import { describe, expect, it } from "vitest";
import { createSecrets } from "../src/server/secrets.ts";

function fakeKeyring() {
  const store = new Map<string, string>();
  const calls = { get: 0 };
  class Entry {
    constructor(
      private service: string,
      private account: string,
    ) {}
    private key = () => `${this.service}/${this.account}`;
    getPassword() {
      calls.get++;
      return store.get(this.key()) ?? null;
    }
    setPassword(password: string) {
      store.set(this.key(), password);
    }
    deletePassword() {
      return store.delete(this.key());
    }
  }
  return { store, calls, module: { Entry } };
}

describe("secrets", () => {
  it("remembers in the keychain when asked", async () => {
    const fake = fakeKeyring();
    const load = async () => fake.module;
    expect(await createSecrets(load).set("a", "pw", true)).toBe("keychain");
    const restarted = createSecrets(load);
    expect(await restarted.get("a")).toBe("pw");
    expect(await restarted.where("a")).toBe("keychain");
    const reads = fake.calls.get;
    await restarted.where("a");
    expect(fake.calls.get).toBe(reads);
  });

  it("keeps it for the session only when not asked to remember", async () => {
    const fake = fakeKeyring();
    const secrets = createSecrets(async () => fake.module);
    expect(await secrets.set("a", "pw", false)).toBe("session");
    expect(fake.store.size).toBe(0);
    expect(await secrets.get("a")).toBe("pw");
  });

  it("falls back to the session when the keychain cannot be loaded", async () => {
    const secrets = createSecrets(() => Promise.reject(new Error("no native module")));
    expect(await secrets.set("a", "pw", true)).toBe("session");
    expect(await secrets.get("a")).toBe("pw");
  });

  it("delete forgets both", async () => {
    const fake = fakeKeyring();
    const load = async () => fake.module;
    const secrets = createSecrets(load);
    await secrets.set("a", "pw", true);
    await secrets.delete("a");
    expect(fake.store.size).toBe(0);
    expect(await secrets.get("a")).toBeUndefined();
    expect(await secrets.where("a")).toBe("none");
  });

  it("does not leave an older remembered password behind", async () => {
    const fake = fakeKeyring();
    const load = async () => fake.module;
    const secrets = createSecrets(load);
    await secrets.set("a", "old", true);
    await secrets.set("a", "new", false);
    expect(fake.store.size).toBe(0);
    expect(await createSecrets(load).get("a")).toBeUndefined();

    // A password typed without Remember wins over a stored one, and the stored one is gone.
    fake.store.set("mcp-graph-explorer/b", "stored");
    const fresh = createSecrets(load);
    await fresh.set("b", "typed", false);
    expect(await fresh.get("b")).toBe("typed");
    expect(fake.store.size).toBe(0);
  });

  it("survives a keychain that throws", async () => {
    const boom = () => {
      throw new Error("locked");
    };
    class Entry {
      getPassword = boom;
      setPassword = boom;
      deletePassword = boom;
    }
    const secrets = createSecrets(async () => ({ Entry }));
    expect(await secrets.set("a", "pw", true)).toBe("session");
    expect(await secrets.get("a")).toBe("pw");
    await expect(secrets.delete("a")).resolves.toBeUndefined();
    expect(await secrets.get("b")).toBeUndefined();

    const broken = createSecrets(async () => ({
      Entry: class {
        constructor() {
          throw new Error("no keychain");
        }
      } as never,
    }));
    expect(await broken.set("a", "pw", true)).toBe("session");
    expect(await broken.get("a")).toBe("pw");
  });
});
