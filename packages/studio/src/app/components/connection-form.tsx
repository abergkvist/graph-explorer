import { useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@mcp-graph-explorer/ui-core";
import type { Connection, ConnectionSettings } from "../../api.ts";
import { toast } from "@mcp-graph-explorer/ui-core/toast";
import { deleteConnection, saveConnection } from "../api.ts";

// The server checks the dialect; this is only the list to choose from.
const DIALECTS = ["neo4j", "memgraph", "arcadedb", "relatedb"];

type Draft = {
  kind: "bolt" | "relate";
  name: string;
  uri: string;
  user: string;
  password: string;
  remember: boolean;
  database: string;
  dialect: string;
  write: boolean;
  store: string;
  ontology: string;
};

function draftOf(connection?: Connection): Draft {
  const empty: Draft = { kind: "bolt", name: "", uri: "", user: "neo4j", password: "", remember: false, database: "", dialect: "neo4j", write: false, store: "", ontology: "" };
  if (!connection) return empty;
  if (connection.kind === "relate") return { ...empty, kind: "relate", name: connection.name, store: connection.store, ontology: connection.ontology ?? "" };
  return {
    ...empty,
    name: connection.name,
    uri: connection.uri,
    user: connection.user,
    database: connection.database ?? "",
    dialect: connection.dialect,
    write: connection.accessMode === "write",
    ontology: connection.ontology ?? "",
  };
}

function settingsOf(draft: Draft): ConnectionSettings {
  const ontology = draft.ontology.trim();
  // The server rejects "", so no path is sent as absent.
  const ontologyField = ontology ? { ontology } : {};
  if (draft.kind === "relate") return { kind: "relate", name: draft.name.trim(), store: draft.store.trim(), ...ontologyField };
  const database = draft.database.trim();
  return {
    kind: "bolt",
    name: draft.name.trim(),
    uri: draft.uri.trim(),
    user: draft.user,
    // The server rejects "", so no database is sent as absent.
    ...(database ? { database } : {}),
    dialect: draft.dialect,
    accessMode: draft.write ? "write" : "read",
    ...ontologyField,
  };
}

export function ConnectionForm({
  connection,
  fallbackName,
  onClose,
  onSaved,
  onDeleted,
}: {
  /** The connection to edit; undefined adds one. */
  connection?: Connection;
  /** Where the tabs of a deleted connection go. */
  fallbackName?: string;
  onClose(): void;
  onSaved(connection: Connection, added: boolean): void;
  onDeleted(connection: Connection): void;
}) {
  const [draft, setDraft] = useState(() => draftOf(connection));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const editing = connection !== undefined;

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const password = draft.kind === "bolt" && draft.password !== "" ? draft.password : undefined;
      const remember = password !== undefined && draft.remember;
      const saved = await saveConnection(settingsOf(draft), { id: connection?.id, password, remember });
      if (remember && saved.kind === "bolt" && saved.password === "session") {
        toast("Could not use the keychain; the password is kept until the studio stops.");
      }
      onSaved(saved, !editing);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!connection) return;
    setBusy(true);
    try {
      await deleteConnection(connection.id);
      onDeleted(connection);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${connection.name}` : "New connection"}</DialogTitle>
            <DialogDescription>
              {editing ? "Changes apply to the next query." : "Passwords stay in the studio process, or in the keychain if you remember them."}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="connection-kind">Kind</FieldLabel>
              <Select value={draft.kind} onValueChange={(kind) => set({ kind: kind as Draft["kind"] })}>
                <SelectTrigger id="connection-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bolt">Bolt</SelectItem>
                  <SelectItem value="relate">Relate store</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="connection-name">Name</FieldLabel>
              <Input id="connection-name" required value={draft.name} placeholder="Local Neo4j" onChange={(e) => set({ name: e.target.value })} />
            </Field>
            {draft.kind === "relate" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="connection-store">Store</FieldLabel>
                  <Input id="connection-store" required value={draft.store} placeholder="/path/to/graph.rl" onChange={(e) => set({ store: e.target.value })} />
                </Field>
                <p className="text-sm text-muted-foreground">Relate stores are read-only.</p>
              </>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor="connection-uri">URI</FieldLabel>
                  <Input id="connection-uri" required value={draft.uri} placeholder="bolt://127.0.0.1:7687" onChange={(e) => set({ uri: e.target.value })} />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                  <Field>
                    <FieldLabel htmlFor="connection-user">User</FieldLabel>
                    <Input id="connection-user" autoComplete="username" value={draft.user} onChange={(e) => set({ user: e.target.value })} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="connection-password">Password</FieldLabel>
                    <Input
                      id="connection-password"
                      type="password"
                      autoComplete="new-password"
                      value={draft.password}
                      placeholder={editing && connection.password !== "none" ? "Unchanged" : ""}
                      onChange={(e) => set({ password: e.target.value })}
                    />
                  </Field>
                </div>
                <Field orientation="horizontal">
                  <Checkbox id="connection-remember" checked={draft.remember} disabled={editing && draft.password === ""} onCheckedChange={(value) => set({ remember: value === true })} />
                  <FieldLabel htmlFor="connection-remember" className="font-normal">
                    Remember in keychain
                  </FieldLabel>
                </Field>
                <div className="grid grid-cols-2 gap-4">
                  <Field>
                    <FieldLabel htmlFor="connection-database">Database</FieldLabel>
                    <Input id="connection-database" value={draft.database} placeholder="Default" onChange={(e) => set({ database: e.target.value })} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="connection-dialect">Dialect</FieldLabel>
                    <Select value={draft.dialect} onValueChange={(dialect) => set({ dialect })}>
                      <SelectTrigger id="connection-dialect" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DIALECTS.map((d) => (
                          <SelectItem key={d} value={d}>
                            {d}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Field orientation="horizontal">
                  <Checkbox id="connection-write" checked={draft.write} onCheckedChange={(value) => set({ write: value === true })} />
                  <div className="grid gap-1">
                    <FieldLabel htmlFor="connection-write" className="font-normal">
                      Allow writes on this connection
                    </FieldLabel>
                    {draft.write && <FieldDescription>Queries from the editor can create, change and delete data.</FieldDescription>}
                  </div>
                </Field>
              </>
            )}
            <Field>
              <FieldLabel htmlFor="connection-ontology">Ontology file</FieldLabel>
              <Input id="connection-ontology" value={draft.ontology} placeholder="/path/to/ontology.json" onChange={(e) => set({ ontology: e.target.value })} />
              <FieldDescription>A file that says what the graph's labels and relationships mean. The assistant reads it before writing Cypher.</FieldDescription>
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="sm:justify-between">
            {editing ? (
              <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy && <Spinner />}
                {editing ? "Save" : "Add connection"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
      {editing && (
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {connection.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                {fallbackName ? `Its tabs move to ${fallbackName}. ` : ""}Its saved queries stay.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={busy}
                onClick={(event) => {
                  event.preventDefault();
                  void remove();
                }}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Dialog>
  );
}
