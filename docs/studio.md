# Studio

The studio is a local web app for working with your databases without an MCP client: several
named connections, query tabs, history, saved queries, results side by side and a schema browser.
It uses the same view, limits and read-only check as the MCP server.

```bash
npx @abergkvist/graph-explorer [--port 7400] [--no-open]
```

It listens on `http://127.0.0.1:7400/` and opens the browser (not with `--no-open`). It starts without
connections: add your database first. Connections, history and saved queries
are kept in `studio.json`, in `~/Library/Application Support/graph-explorer/` on macOS,
`%APPDATA%\graph-explorer\` on Windows and `$XDG_CONFIG_HOME/graph-explorer/` (default
`~/.config/`) on Linux. Set `GRAPH_EXPLORER_STUDIO_DIR` to use another directory. Passwords are not
in that file, see [Security](security.md#studio).

| macOS | Windows, Linux | Does |
|---|---|---|
| ⌘↵ | Ctrl+Enter | Run the draft (in the editor) |
| ⇧⌘↵ | Shift+Ctrl+Enter | Run the selection, or the draft if nothing is selected |
| ⌥N | Alt+N | New tab on the active connection, focus in its editor |
| ⌥W | Alt+W | Close the active tab |
| ⌃1 … ⌃9 | Alt+1 … Alt+9 | Go to tab 1–9, focus in its editor |
| ⌥K | Alt+K | Open the palette: connections, open tabs, actions |
| ⌥I | Alt+I | Open the assistant with focus in its prompt, or close it when focus is there |
| ⌘B | Ctrl+B | Show or hide the sidebar |
| Esc | Esc | Close a popover, dialog or the palette |

On macOS the tabs are ⌃1–9, not ⌥1–9, because Option+digit types `@ $ | [ ] { }` on Swedish and
German layouts, which Cypher needs. The ⌨ button in the studio shows the list for your platform.

## Assistant

The assistant (✦ Assistant, ⌥I / Alt+I) answers questions about the active connection's graph. It
reads the schema, runs read-only queries to explore, and hands you the query it used: **Open in new
tab** runs it in a tab, **Replace draft** puts it in your editor. A failed query has an **Explain**
button, and the editor a **Plan** button (not for Relate, which shows no plans). There is one chat per
connection, kept in the page's memory only: a reload starts empty.

If the connection has an **Ontology file** (set in the connection form: an absolute path you type, since the
browser cannot give one), the assistant also reads it, and again whenever it changes, before it writes
Cypher. See [ontology.md](ontology.md).

## AI configuration

Open the AI settings from the panel's ⚙ or from the palette, choose a provider and a model, and save.
The model list comes from the provider; you can also type a model name.

| Provider | Needs | Environment variable |
|---|---|---|
| Claude (Anthropic API) | an API key from [console.anthropic.com](https://console.anthropic.com/settings/keys) | `ANTHROPIC_API_KEY` |
| ChatGPT (your plan) | a ChatGPT Plus or Pro account; no key | |
| OpenAI (API key) | an API key from [platform.openai.com](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` |
| Ollama (local) | Ollama running, by default at `http://localhost:11434`; no key | |

**ChatGPT (your plan)** uses [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source),
which OpenAI offers as a preview. Press **Continue with ChatGPT**, sign in in the tab that opens and allow Graph
Explorer to use your plan. Questions then count against your plan, and never fall back to an API key. See the usage
and set a limit for the app under [Manage usage](https://chatgpt.com/settings/usage). The browser must run on the
same computer as the studio, since OpenAI sends you back to `127.0.0.1`. **Sign out** ends the sign-in at OpenAI too;
the app stays listed in ChatGPT's settings, where you can disconnect it.

With an API key, the API is billed on its own. A Claude subscription cannot be used here. A key you paste is
kept in the OS keychain if you tick "Remember in keychain", otherwise until the studio stops. Without
a stored key the studio uses the environment variable, read when it starts.

With Ollama, the model must be able to call tools. `ollama show <model>` lists `tools` under
Capabilities, and the settings warn about a model that cannot. Llama 3.1 and later, Qwen 3, Mistral
Small 3 and Gemma 4 can, for example. Small local models often answer in text without handing you a
query. The panel then shows the last query the assistant ran.

The assistant stops after the number of tool calls set in the settings (default 20, 1 to 50) and says
so. When the model asks for several tools at once in its last step, they all run, so a question can
pass the limit by those few calls. A question is aborted after 3 minutes.
