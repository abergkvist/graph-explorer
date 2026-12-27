import { describe, expect, it } from "vitest";
import { parseStudioArgs } from "../src/server/index.ts";

describe("parseStudioArgs", () => {
  it("reads the port and --no-open, and rejects anything else", () => {
    expect(parseStudioArgs([])).toEqual({ port: 7400, open: true });
    expect(parseStudioArgs(["--port", "0", "--no-open"])).toEqual({ port: 0, open: false });
    expect(() => parseStudioArgs(["--port", "x"])).toThrow(/Usage/);
    expect(() => parseStudioArgs(["--port", "70000"])).toThrow(/Usage/);
    expect(() => parseStudioArgs(["--bogus"])).toThrow(/Usage/);
  });
});
