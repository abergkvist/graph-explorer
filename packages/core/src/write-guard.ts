// Rejects queries that write before they are sent, in read mode. A Cypher parser would be exact, but
// Neo4j's language support parses only Neo4j's dialect (not Memgraph's `CREATE INDEX ON :A(x)` or
// `STORAGE MODE …`) and is a large ANTLR runtime. So this tokenizer knows strings, comments, quoted
// names and parameters, checks keywords by their position, and rejects when in doubt.
// The read-mode transaction stays behind it as a second layer.
import type { QueryRunner } from "./runner.ts";

type Token = { kind: "word" | "name" | "string" | "number" | "punct"; text: string; start: number; end: number };

// INSERT is GQL's synonym for CREATE. The administration words here can follow other clauses
// (`SHOW TRANSACTIONS … TERMINATE TRANSACTIONS t`), so they count anywhere.
const DATA_WRITES = new Set([
  "CREATE", "INSERT", "MERGE", "SET", "DELETE", "DETACH", "REMOVE", "DROP", "FOREACH",
  "ALTER", "RENAME", "GRANT", "DENY", "REVOKE", "TERMINATE", "DEALLOCATE", "REALLOCATE",
]);
// Common variable names, so they count only as the first word of a statement.
const ADMINISTRATION = new Set([
  "START", "STOP", "ANALYZE", "FREE", "STORAGE", "REGISTER", "UNREGISTER", "LOCK", "UNLOCK", "RECOVER", "ENABLE", "DISABLE",
]);
const WRITING_SEGMENTS = new Set([
  "create", "merge", "refactor", "periodic", "do", "atomic", "lock", "trigger", "export", "import", "export_util",
  "import_util", "uuid", "ttl", "cypher", "write", "mutate", "drop", "delete", "set", "remove", "link", "assert", "execute",
  "bolt", "systemdb", "custom",
]);
const WRITING_PREFIXES = ["create", "drop", "delete", "set", "remove", "merge", "write", "mutate", "kill", "terminate",
  "update", "add", "insert", "upsert"];
// A word next to these is a property, label, map key, parameter or alias, not a clause.
const NOT_AFTER = new Set([".", ":", "$", "(", ","]);
const NOT_BEFORE = new Set([":", ".", "=", ")", ",", "]", ";"]);

const WORD = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

/** How a refused write starts on a write connection; the studio assistant replaces this text with its own. */
export const WRITE_MODE_REFUSAL = "Only query_cypher can write on this connection;";

// In write mode only query_cypher may write, so "read-only" would be false there.
const writes = (what: string, writeMode: boolean) =>
  writeMode
    ? `${WRITE_MODE_REFUSAL} show_result and the editor only read, and the query writes (${what}). It was not sent to the database.`
    : `This connection is read-only and the query writes (${what}). It was not sent to the database.`;
const uncheckable = (writeMode: boolean) =>
  `${writeMode ? "Only query_cypher can write on this connection, and this query" : "This connection is read-only and the query"} could not be checked: it has an unterminated string, comment or quoted name. It was not sent to the database.`;

/** The tokens of a query, without whitespace and comments; undefined if something is unterminated. */
function tokenize(cypher: string): Token[] | undefined {
  const tokens: Token[] = [];
  let i = 0;
  const match = (pattern: RegExp) => {
    pattern.lastIndex = i;
    return pattern.exec(cypher)?.[0];
  };
  while (i < cypher.length) {
    const c = cypher[i]!;
    const start = i;
    if (/\s/u.test(c)) {
      i++;
    } else if (cypher.startsWith("//", i)) {
      // Neo4j ends a line comment at \r as well as \n.
      const end = cypher.slice(i).search(/[\r\n]/);
      i = end < 0 ? cypher.length : i + end + 1;
    } else if (cypher.startsWith("/*", i)) {
      const end = cypher.indexOf("*/", i + 2);
      if (end < 0) return undefined;
      i = end + 2;
    } else if (c === "'" || c === '"') {
      i++;
      while (i < cypher.length && cypher[i] !== c) i += cypher[i] === "\\" ? 2 : 1;
      if (i >= cypher.length) return undefined;
      i++;
      tokens.push({ kind: "string", text: cypher.slice(start, i), start, end: i });
    } else if (c === "`") {
      i++;
      for (;;) {
        const end = cypher.indexOf("`", i);
        if (end < 0) return undefined;
        i = end + 1;
        if (cypher[i] !== "`") break;
        i++; // `` is an escaped backtick
      }
      tokens.push({ kind: "name", text: cypher.slice(start, i), start, end: i });
    } else {
      const word = match(WORD);
      const number = word ? undefined : match(NUMBER);
      const text = word ?? number ?? c;
      i += text.length;
      tokens.push({ kind: word ? "word" : number ? "number" : "punct", text, start, end: i });
    }
  }
  return tokens;
}

/** Whether a word is used as a keyword here, rather than as a property, key, label or variable. */
function isKeyword(tokens: Token[], i: number): boolean {
  const before = tokens[i - 1];
  const after = tokens[i + 1];
  if (before && (NOT_AFTER.has(before.text) || (before.kind === "word" && before.text.toUpperCase() === "AS"))) return false;
  return after !== undefined && !NOT_BEFORE.has(after.text);
}

const writingSegment = (segment: string) =>
  WRITING_SEGMENTS.has(segment) || WRITING_PREFIXES.some((prefix) => segment.startsWith(prefix));

/** The rejection message, or undefined if the query only reads. */
export function checkReadOnly(cypher: string, writeMode = false): string | undefined {
  const tokens = tokenize(cypher);
  if (!tokens) return uncheckable(writeMode);
  let statementStart = true;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const first = statementStart;
    statementStart = token.text === ";";
    if (token.kind !== "word") continue;
    const upper = token.text.toUpperCase();
    if (first && (upper === "EXPLAIN" || upper === "PROFILE")) {
      statementStart = true;
      continue;
    }
    if (first && upper === "USE") {
      // `USE db` (dotted or quoted) leaves the next word first in the statement.
      while ((tokens[i + 1]?.kind === "word" || tokens[i + 1]?.kind === "name") && tokens[i + 2]?.text === ".") i += 2;
      if (tokens[i + 1]?.kind === "word" || tokens[i + 1]?.kind === "name") i++;
      statementStart = true;
      continue;
    }
    if (first && ADMINISTRATION.has(upper)) return writes(upper, writeMode);
    if (!isKeyword(tokens, i)) continue;
    if (DATA_WRITES.has(upper)) return writes(upper, writeMode);
    if (upper !== "CALL") continue;
    // A procedure call: a dotted name, whose segments may be quoted in backticks.
    let j = i + 1;
    const segments: Token[] = [];
    while (tokens[j]?.kind === "word" || tokens[j]?.kind === "name") {
      segments.push(tokens[j]!);
      if (tokens[j + 1]?.text !== ".") break;
      j += 2;
    }
    const lower = segments.map((s) => (s.kind === "name" ? s.text.slice(1, -1).replaceAll("``", "`") : s.text).toLowerCase());
    if (lower.some(writingSegment)) return writes(`CALL ${cypher.slice(segments[0]!.start, segments.at(-1)!.end)}`, writeMode);
  }
  return undefined;
}

/** The same runner, but a query that writes is sent only when the call asks to write and the runner may. */
export function guardReads(runner: QueryRunner): QueryRunner {
  return {
    accessMode: runner.accessMode,
    run(cypher, params, maxRows, write) {
      if (!(write === true && runner.accessMode === "write")) {
        const message = checkReadOnly(cypher, runner.accessMode === "write");
        if (message) return Promise.reject(new Error(message));
      }
      return runner.run(cypher, params, maxRows, write);
    },
    runShow: (statement) => runner.runShow(statement),
    close: () => runner.close(),
  };
}

// Procedures and functions that read files or URLs, or run Cypher from a string (which can hide LOAD CSV).
// json_util and migrate are Memgraph's counterparts of apoc.load.
const OUTSIDE = [["apoc", "load"], ["apoc", "import"], ["apoc", "export"], ["apoc", "cypher"], ["apoc", "periodic"], ["apoc", "do"], ["apoc", "when"], ["apoc", "case"], ["apoc", "spatial", "geocode"], ["json_util"], ["migrate"]];
const OUTSIDE_MESSAGE =
  "The assistant does not run queries that reach outside the database (LOAD CSV, apoc.load, …). Pass it to suggest_query so the user can run it.";

/**
 * The refusal, or undefined if the query stays inside the database. A query that cannot be tokenized
 * passes here: checkReadOnly refuses it.
 */
export function checkOutside(cypher: string): string | undefined {
  const tokens = tokenize(cypher);
  if (!tokens) return undefined;
  const segment = (t: Token | undefined) =>
    t?.kind === "word" ? t.text.toLowerCase() : t?.kind === "name" ? t.text.slice(1, -1).replaceAll("``", "`").toLowerCase() : undefined;
  for (let i = 0; i < tokens.length; i++) {
    const before = tokens[i - 1];
    if (before && [".", ":", "$"].includes(before.text)) continue; // n.load, :Load, $load, or inside a dotted name
    if (segment(tokens[i]) === "load" && segment(tokens[i + 1]) === "csv") return OUTSIDE_MESSAGE;
    // A dotted name that is called: CALL a.b.c or a.b.c(…).
    const name: string[] = [];
    let j = i;
    while (segment(tokens[j]) !== undefined) {
      name.push(segment(tokens[j])!);
      if (tokens[j + 1]?.text !== ".") break;
      j += 2;
    }
    const called = tokens[j + 1]?.text === "(" || segment(before) === "call";
    if (name.length > 1 && called && OUTSIDE.some((prefix) => prefix.every((part, k) => name[k] === part))) return OUTSIDE_MESSAGE;
  }
  return undefined;
}

/**
 * The same runner, but a query that reads files or URLs is refused. Only the studio assistant uses it:
 * the editor and the MCP server still run LOAD CSV and apoc.load, which imports need.
 */
export function guardOutside(runner: QueryRunner): QueryRunner {
  return {
    accessMode: runner.accessMode,
    run(cypher, params, maxRows, write) {
      const message = checkOutside(cypher);
      if (message) return Promise.reject(new Error(message));
      return runner.run(cypher, params, maxRows, write);
    },
    runShow: (statement) => runner.runShow(statement),
    close: () => runner.close(),
  };
}
