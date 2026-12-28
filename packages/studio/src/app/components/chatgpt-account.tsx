import { useEffect, useRef, useState } from "react";
import {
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
  FieldError,
  FieldLabel,
} from "@graph-explorer/ui-core";
import { toast } from "@graph-explorer/ui-core/toast";
import type { AiState } from "../../api.ts";
import { aiState, signInToChatGpt, signOutOfChatGpt } from "../api.ts";

const USAGE_URL = "https://chatgpt.com/settings/usage";
const POLL_MS = 1500;

export function ManageUsage() {
  return (
    <a href={USAGE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">
      Manage usage
    </a>
  );
}

/** Signs in and out at once, not on Save: the sign-in happens in another tab. */
export function ChatGptAccount({ state, onState }: { state: AiState; onState(state: AiState): void }) {
  const account = state.chatgpt;
  const signedIn = account.place !== "none";
  const [remember, setRemember] = useState(true);
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const [welcome, setWelcome] = useState(false);
  // Set by a sign-in started here: what to say when it is done.
  const started = useRef<{ first: boolean; remember: boolean }>(undefined);

  useEffect(() => {
    if (!account.pending) return;
    let current = true;
    const timer = setInterval(() => {
      aiState().then(
        (next) => {
          if (!current || next.chatgpt.pending) return;
          if (next.chatgpt.place !== "none" && started.current) {
            if (started.current.first) setWelcome(true);
            if (started.current.remember && next.chatgpt.place === "session") toast("Could not use the keychain; the sign-in is kept until the studio stops.");
          }
          started.current = undefined;
          setUrl(undefined);
          onState(next);
        },
        () => undefined, // the next poll tries again
      );
    }, POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [account.pending]);

  const attempt = async (work: () => Promise<void>) => {
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const signIn = (newAccount: boolean) =>
    attempt(async () => {
      // Opened before the call: browsers block a tab that opens later than the click.
      const tab = window.open("", "_blank");
      if (tab) tab.opener = null;
      try {
        const page = await signInToChatGpt({ remember, newAccount });
        started.current = { first: !account.known, remember };
        setUrl(page.url);
        if (tab) tab.location.href = page.url;
        onState(await aiState());
      } catch (failure) {
        tab?.close();
        throw failure;
      }
    });

  const signOut = () =>
    attempt(async () => {
      const { revoked } = await signOutOfChatGpt();
      onState(await aiState());
      toast(revoked ? "Signed out of ChatGPT" : "Signed out here, but OpenAI did not confirm it. You can disconnect the app in ChatGPT's settings.");
    });

  const shownError = error ?? account.error;
  return (
    <Field>
      <FieldLabel>ChatGPT account</FieldLabel>
      {signedIn ? (
        <>
          <FieldDescription>
            Signed in{account.email && ` as ${account.email}`}. {account.place === "keychain" ? "Stored in the keychain." : "Kept until the studio stops."}{" "}
            <Button type="button" variant="link" size="xs" className="h-auto p-0" onClick={() => void signOut()}>
              Sign out
            </Button>
          </FieldDescription>
          <FieldDescription>
            Questions use your ChatGPT plan, not an API key. <ManageUsage />
          </FieldDescription>
        </>
      ) : (
        <>
          <FieldDescription>Use your ChatGPT plan (Plus or Pro) for the assistant, without an API key.</FieldDescription>
          <Button type="button" variant="outline" onClick={() => void signIn(false)}>
            Continue with ChatGPT
          </Button>
          <Field orientation="horizontal">
            <Checkbox id="chatgpt-remember" checked={remember} disabled={account.pending} onCheckedChange={(value) => setRemember(value === true)} />
            <FieldLabel htmlFor="chatgpt-remember" className="font-normal">
              Remember in keychain
            </FieldLabel>
          </Field>
          {account.pending ? (
            <FieldDescription>
              Waiting for you to sign in, in the other tab.{" "}
              {url && (
                <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  Open it again
                </a>
              )}
            </FieldDescription>
          ) : (
            account.known && (
              <Button type="button" variant="link" size="xs" className="h-auto w-fit p-0" onClick={() => void signIn(true)}>
                Use another account
              </Button>
            )
          )}
        </>
      )}
      {shownError && <FieldError>{shownError}</FieldError>}
      <Dialog open={welcome} onOpenChange={setWelcome}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>You're using your ChatGPT plan</DialogTitle>
            <DialogDescription>
              The assistant's questions use your ChatGPT plan. You can see the usage and set a limit for this app in ChatGPT's settings. <ManageUsage />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" size="sm" onClick={() => setWelcome(false)}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Field>
  );
}
