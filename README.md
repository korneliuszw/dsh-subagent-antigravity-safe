# Antigravity subagent

A [DeepSeek Harness](https://github.com/deepseek-ai/dsh) plugin that lets your
agent delegate work to **Google Antigravity**. Each call starts a fresh
Antigravity agent in headless mode, inside the calling session's workspace,
and returns its final answer to the parent agent as a completion notice.

The plugin adds one tool:

```text
subagent_antigravity(description, prompt, name?)
```

## Requirements

- DeepSeek Harness 0.3.0 or newer.
- The official [Antigravity CLI](https://antigravity.google/cli) (`agy`)
  installed and signed in:

  ```bash
  agy login
  ```

  Antigravity's own authentication, quota, and model selection apply — the
  plugin reads no credentials itself. Check availability with `agy usage`.

## Install

**From this repository (local directory install):**

```bash
git clone git@github.com:korneliuszw/dsh-subagent-antigravity-safe.git
cd dsh-subagent-antigravity-safe
pnpm install
```

Then in DeepSeek Harness: **Plugins → Add plugin** and select the cloned
directory. The bundle installs two rows — the provider and the
`subagent_antigravity` tool — and activates in every session of the profile.

## Usage

Ask the agent to delegate, or use the tool directly:

```text
subagent_antigravity(
  description: "Review the auth module",
  prompt: "Inspect the authentication code, run the tests, and report findings."
)
```

The call returns immediately with the child's name; the final answer arrives
as a completion notice when the Antigravity run settles. Cancellation, depth
limits, and capacity follow the standard DSH subagent rules.

## Configuration

All fields are optional on the provider row (`subagent-antigravity-safe`):

| Field | Default | Meaning |
|---|---|---|
| `providerName` | `antigravity` | Provider name on `ctx.subagents`. |
| `command` | `agy` | Antigravity CLI executable. |
| `model` | — | Native model fixed for every child (`agy --model`). |
| `effort` | — | Reasoning effort: `none`, `low`, `medium`, `high`, `xhigh`, `max`. |
| `agent` | — | Native agent fixed for every child. |
| `mode` | — | Execution mode: `accept-edits`, `auto`, `plan`. |
| `skipPermissions` | `false` | Auto-approve native tool permission requests. |
| `printTimeoutSeconds` | `0` | Print-mode time limit; `0` waits until the turn completes. |
| `env` | `{}` | Extra environment entries for the CLI. |
| `disposeGraceMs` | `3000` | Grace between CLI termination tiers. |

Run `agy --help` and `agy models` for the native options behind these fields.

## Terms of Service

The integration follows the [Google Antigravity Additional Terms of
Service](https://antigravity.google/terms/), section 6: the unmodified
Antigravity harness runs through its supported headless CLI interface, called
as a subagent from another harness. The plugin never extracts Antigravity
credentials and never repurposes the harness as a raw model proxy for the
parent agent loop — DSH keeps its reasoning loop; Antigravity keeps its own.

## Limits

- One task per run: children do not accept follow-up messages and cannot be
  resumed (the DSH seam's external-backend contract).
- The CLI's structured JSON output is the only result channel; mid-run
  progress is not streamed to the parent.
- Failures surface as bounded diagnostics (status, exit code, CLI `error`
  field, and a stderr tail) instead of silent empty answers.

## Development

```bash
pnpm install   # package-local dependencies for the linked bundle
node test.js   # 16 checks over task validation, argv, parsing, status mapping
```

The plugin is plain ESM JavaScript with no build step; `index.js` registers
the provider, `run.js` owns the child lifecycle, and `cordis.patch.yml`
inserts both profile rows.