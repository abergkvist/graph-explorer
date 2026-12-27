import { useEffect, useRef, useState } from "react";
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from "@mcp-graph-explorer/ui-core";
import type { Connection } from "../../api.ts";
import { ApiCallError, onPasswordRequired, setPassword } from "../api.ts";

type Waiting = { connectionId: string; retry: () => Promise<unknown>; resolve: (value: unknown) => void; reject: (error: unknown) => void };

/** Answers every PASSWORD_REQUIRED: asks once per connection, then retries each waiting call. */
export function PasswordPrompt({ connections, onStored }: { connections: Connection[]; /** The connection list now says where the password is kept. */ onStored(): void }) {
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [password, setPasswordText] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;

  useEffect(() => {
    onPasswordRequired(
      (connectionId, retry) => new Promise((resolve, reject) => setWaiting((list) => [...list, { connectionId, retry, resolve, reject }])),
    );
    return () => onPasswordRequired(undefined);
  }, []);

  const current = waiting[0];
  const connection = connections.find((c) => c.id === current?.connectionId);

  const reset = () => {
    setPasswordText("");
    setRemember(false);
    setError(undefined);
  };
  // Removes by identity: a call that arrives for the same connection while the retry runs stays queued.
  const take = (taken: Waiting[]) => {
    setWaiting((list) => list.filter((w) => !taken.includes(w)));
    return taken;
  };
  const forConnection = (connectionId: string) => waitingRef.current.filter((w) => w.connectionId === connectionId);

  const cancel = () => {
    if (!current || busy) return;
    const name = connection?.name ?? "this connection";
    for (const w of take(forConnection(current.connectionId))) w.reject(new ApiCallError("PASSWORD_REQUIRED", `A password is needed for ${name}.`));
    reset();
  };

  const connect = async () => {
    if (!current) return;
    setBusy(true);
    setError(undefined);
    try {
      // Kept for the session only until the first call proves it; the dialog stays open if it fails.
      await setPassword(current.connectionId, password, false);
      const result = await current.retry();
      // Only a password that worked goes to the keychain.
      if (remember) await setPassword(current.connectionId, password, true);
      onStored();
      const [first, ...rest] = take(forConnection(current.connectionId));
      first.resolve(result);
      for (const w of rest) w.retry().then(w.resolve, w.reject);
      reset();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      // A wrong password keeps the dialog open; any other failure belongs to the waiting call.
      if (failure instanceof ApiCallError && failure.code === "AUTH_FAILED") setError(message);
      else {
        for (const w of take(forConnection(current.connectionId))) w.reject(failure);
        reset();
      }
    } finally {
      setBusy(false);
    }
  };

  const target = connection?.kind === "bolt" ? `${connection.user} at ${connection.uri}. ` : "";

  return (
    <Dialog open={current !== undefined} onOpenChange={(open) => !open && cancel()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void connect();
          }}
        >
          <DialogHeader>
            <DialogTitle>Password for {connection?.name ?? "this connection"}</DialogTitle>
            <DialogDescription>{target}Kept until the studio stops, unless you remember it.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="prompt-password">Password</FieldLabel>
              <Input
                id="prompt-password"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(event) => setPasswordText(event.target.value)}
              />
            </Field>
            <Field orientation="horizontal">
              <Checkbox id="prompt-remember" checked={remember} onCheckedChange={(value) => setRemember(value === true)} />
              <FieldLabel htmlFor="prompt-remember" className="font-normal">
                Remember in keychain
              </FieldLabel>
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={cancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy && <Spinner />}
              Connect
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
