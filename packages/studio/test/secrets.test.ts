import { describe, expect, it } from "vitest";
import { createSecrets } from "../src/server/secrets.ts";

function fakeKeyring() {
  const store = new Map<string, string>();
  class Entry {
    constructor(
      private service: string,
      private account: string,
    ) {}
    private key = () => `${this.service}/${this.account}`;
    getPassword() {
      return store.get(this.key()) ?? null;
    }
    setPassword(password: string) {
      store.set(this.key(), password);
    }
    deletePassword() {
      return store.delete(this.key());
    }
  }
  return { store, module: { Entry } };
}

describe("secrets", () => {
  it("remembers in the keychain when asked", async () => {
    const fake = fakeKeyring();
    const load = async () => fake.module;
    expect(await createSecrets(load).set("a", "pw", true)).toBe("keychain");
    const restarted = createSecrets(load);
    expect(await restarted.get("a")).toBe("pw");
    expect(await restarted.where("a")).toBe("keychain");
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
});
