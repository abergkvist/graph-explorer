import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, TriangleAlert } from "lucide-react";
import {
  Button,
  Checkbox,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@graph-explorer/ui-core";
import { toast } from "@graph-explorer/ui-core/toast";
import type { AiState, ModelInfo, ProviderId } from "../../api.ts";
import { ChatGptAccount } from "./chatgpt-account.tsx";
import { forgetKey, listModels, saveAi, aiState } from "../api.ts";

const PROVIDERS: Record<ProviderId, { label: string; from: string; keyEnv?: string; keyUrl?: string; subscription?: string }> = {
  anthropic: { label: "Claude (Anthropic)", from: "Anthropic", keyEnv: "ANTHROPIC_API_KEY", keyUrl: "https://console.anthropic.com/settings/keys", subscription: "A Claude subscription" },
  chatgpt: { label: "ChatGPT (your plan)", from: "ChatGPT" },
  openai: { label: "OpenAI (API key)", from: "OpenAI", keyEnv: "OPENAI_API_KEY", keyUrl: "https://platform.openai.com/api-keys", subscription: "A ChatGPT plan" },
  ollama: { label: "Ollama (local)", from: "Ollama" },
};
const keyNames = { anthropic: "Anthropic", openai: "OpenAI" } as const;
const OLLAMA_DEFAULT = "http://localhost:11434";

/** What the key line says; the key itself never reaches the browser. */
function keyLine(place: AiState["keys"]["anthropic"], env: string): string {
  if (place === "keychain") return "Stored in the keychain.";
  if (place === "session") return "Kept until the studio stops.";
  if (place === "env") return `From ${env}.`;
  return "No key set.";
}

function ModelCombobox({ id, value, models, loading, onChange }: { id: string; value: string; models: ModelInfo[]; loading: boolean; onChange(model: string): void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const typed = search.trim();
  const needle = typed.toLowerCase();
  const shown = models.filter((m) => `${m.id} ${m.name ?? ""}`.toLowerCase().includes(needle));
  const pick = (model: string) => {
    onChange(model);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
          <span className={value ? "truncate" : "truncate text-muted-foreground"}>{value || "Choose or type a model"}</span>
          <ChevronsUpDown className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search or type a model…" value={search} onValueChange={setSearch} />
          <CommandList>
            {loading && <p className="px-3 py-2 text-sm text-muted-foreground">Loading models…</p>}
            {!loading && !shown.length && !typed && <CommandEmpty>No models listed.</CommandEmpty>}
            <CommandGroup>
              {shown.map((m) => (
                <CommandItem key={m.id} value={m.id} onSelect={() => pick(m.id)}>
                  <span className="truncate">{m.name ?? m.id}</span>
                  {m.id === value && <Check className="ml-auto" />}
                </CommandItem>
              ))}
              {typed && !models.some((m) => m.id === typed) && (
                <CommandItem value={`use ${typed}`} onSelect={() => pick(typed)}>
                  {shown.length ? "Use" : "No model matches. Use"} “{typed}”
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function AiSettings({ onClose, onSaved }: { onClose(): void; onSaved(state: AiState): void }) {
  const [state, setState] = useState<AiState>();
  const [loadError, setLoadError] = useState<string>();
  useEffect(() => {
    aiState().then(setState, (e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* Scrolls in a short window: the Claude form is taller than 1024×700 leaves. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        {state ? (
          <SettingsForm state={state} onClose={onClose} onSaved={onSaved} onState={setState} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>AI settings</DialogTitle>
              <DialogDescription>{loadError ?? "Loading…"}</DialogDescription>
            </DialogHeader>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SettingsForm({ state, onClose, onSaved, onState }: { state: AiState; onClose(): void; onSaved(state: AiState): void; onState(state: AiState): void }) {
  const saved = state.settings;
  const [provider, setProvider] = useState<ProviderId>(saved?.provider ?? "anthropic");
  const [model, setModel] = useState(saved?.model ?? "");
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? "");
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(true);
  const [maxToolCalls, setMaxToolCalls] = useState(String(saved?.maxToolCalls ?? 20));
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsError, setModelsError] = useState<string>();
  const [loading, setLoading] = useState(false);
  // Bumped when the Ollama address or the key field loses focus.
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Set by a provider change: the model is cleared once the new list shows it is not there.
  const clearUnlisted = useRef(false);
  const baseUrlRef = useRef(baseUrl);
  baseUrlRef.current = baseUrl;
  const keyRef = useRef(key);
  keyRef.current = key;

  const signedIn = state.chatgpt.place !== "none";

  useEffect(() => {
    let current = true;
    if (provider === "chatgpt" && !signedIn) {
      // Nothing to list yet, and the account field says what to do.
      setModels([]);
      setModelsError(undefined);
      setLoading(false);
      return;
    }
    setLoading(true);
    setModelsError(undefined);
    listModels(provider, provider === "ollama" ? baseUrlRef.current.trim() || undefined : undefined, provider === "anthropic" || provider === "openai" ? keyRef.current.trim() || undefined : undefined)
      .then(
        (result) => ({ models: result.models, error: result.error }),
        (e: unknown) => ({ models: [] as ModelInfo[], error: e instanceof Error ? e.message : String(e) }),
      )
      .then((result) => {
        if (!current) return;
        setModels(result.models);
        setModelsError(result.error);
        setLoading(false);
        if (clearUnlisted.current && !result.error) setModel((m) => (result.models.some((x) => x.id === m) ? m : ""));
        clearUnlisted.current = false;
        // The first is the one ChatGPT puts first.
        if (provider === "chatgpt" && result.models[0]) setModel((m) => m || result.models[0]!.id);
      });
    return () => {
      current = false;
    };
  }, [provider, reload, signedIn]);

  const info = PROVIDERS[provider];
  const keyed = provider === "anthropic" || provider === "openai";
  const place = keyed ? state.keys[provider] : "none";
  const calls = Number(maxToolCalls);
  const callsValid = maxToolCalls.trim() !== "" && Number.isInteger(calls) && calls >= 1 && calls <= 50;
  const noTools = models.find((m) => m.id === model)?.tools === false;

  const changeProvider = (next: string) => {
    clearUnlisted.current = true;
    setProvider(next as ProviderId);
    setKey("");
  };

  const forget = async () => {
    if (!keyed) return;
    try {
      await forgetKey(provider);
      const next = await aiState();
      onState(next);
      onSaved(next);
      toast(`Forgot the ${keyNames[provider]} key`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const url = baseUrl.trim();
      const newKey = keyed && key.trim() !== "" ? key.trim() : undefined;
      const next = await saveAi(
        { provider, model: model.trim(), ...(provider === "ollama" && url ? { baseUrl: url } : {}), maxToolCalls: calls },
        { key: newKey, remember: newKey !== undefined && remember },
      );
      if (newKey && remember && keyed && next.keys[provider] === "session") toast("Could not use the keychain; the key is kept until the studio stops.");
      toast("AI settings saved");
      onSaved(next);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>AI settings</DialogTitle>
        <DialogDescription>The assistant answers with your own key or ChatGPT plan. Keys and sign-ins stay in the studio server; the browser never sees them.</DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="ai-provider">Provider</FieldLabel>
          <Select value={provider} onValueChange={changeProvider}>
            <SelectTrigger id="ai-provider" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
                <SelectItem key={p} value={p}>
                  {PROVIDERS[p].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {provider === "ollama" && (
          <Field>
            <FieldLabel htmlFor="ai-base-url">Ollama address</FieldLabel>
            <Input id="ai-base-url" value={baseUrl} placeholder={OLLAMA_DEFAULT} onChange={(e) => setBaseUrl(e.target.value)} onBlur={() => setReload((n) => n + 1)} />
            <FieldDescription>Where Ollama listens. It needs no key.</FieldDescription>
          </Field>
        )}
        {provider === "chatgpt" && (
          <ChatGptAccount
            state={state}
            onState={(next) => {
              onState(next);
              onSaved(next);
            }}
          />
        )}
        <Field>
          <FieldLabel htmlFor="ai-model">Model</FieldLabel>
          <ModelCombobox id="ai-model" value={model} models={models} loading={loading} onChange={setModel} />
          <FieldDescription>
            {modelsError ? `${modelsError} You can still type a model name.` : `Models from ${info.from}. You can also type a model name.`}
          </FieldDescription>
          {noTools && (
            <p className="flex gap-1.5 text-sm text-destructive">
              <TriangleAlert className="size-4 shrink-0 translate-y-0.5" />
              This model cannot call tools, so it cannot query the graph.
            </p>
          )}
        </Field>
        {keyed && info.keyEnv && (
          <Field>
            <FieldLabel htmlFor="ai-key">API key</FieldLabel>
            <Input
              id="ai-key"
              type="password"
              autoComplete="off"
              value={key}
              placeholder={place === "none" ? "Paste a key" : "Paste a new key"}
              onChange={(e) => setKey(e.target.value)}
              onBlur={() => key.trim() && setReload((n) => n + 1)}
            />
            <FieldDescription>
              {keyLine(place, info.keyEnv)}{" "}
              {(place === "keychain" || place === "session") && (
                <Button type="button" variant="link" size="xs" className="h-auto p-0" onClick={() => void forget()}>
                  Forget
                </Button>
              )}
            </FieldDescription>
            <Field orientation="horizontal">
              <Checkbox id="ai-remember" checked={remember} disabled={key.trim() === ""} onCheckedChange={(value) => setRemember(value === true)} />
              <FieldLabel htmlFor="ai-remember" className="font-normal">
                Remember in keychain
              </FieldLabel>
            </Field>
            <FieldDescription>
              {info.subscription} is not an API key. Create a key at{" "}
              <a href={info.keyUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                {info.keyUrl?.replace("https://", "")}
              </a>
              .
            </FieldDescription>
          </Field>
        )}
        <Field data-invalid={!callsValid || undefined}>
          <FieldLabel htmlFor="ai-max-tool-calls">Tool calls per question</FieldLabel>
          <Input id="ai-max-tool-calls" type="number" min={1} max={50} value={maxToolCalls} aria-invalid={!callsValid} onChange={(e) => setMaxToolCalls(e.target.value)} />
          {callsValid ? <FieldDescription>The assistant stops after this many and says so. 1–50.</FieldDescription> : <FieldError>Choose a number from 1 to 50.</FieldError>}
        </Field>
      </FieldGroup>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !model.trim() || !callsValid || (provider === "chatgpt" && !signedIn)}>
          {busy && <Spinner />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
