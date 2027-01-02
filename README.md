# vet402 for GitHub Copilot CLI and VS Code

Stop Copilot before it pays an x402 or MPP seller that took money and delivered nothing. vet402 buys from sellers and publishes what came back. This plugin reads that record before a payment runs. No key, no wallet, no setup.

## Install

With Node 22 or later on your `PATH`:

```bash
copilot plugin marketplace add vet402/vet402-copilot && copilot plugin install vet402@vet402
```

Restart Copilot, then check that it works. Ask it:

> Run `tempo request not-a-url`

An approval prompt that starts with `vet402` means payments are checked. Choose No. This command cannot pay.

Then try a lookup: `Use vet402_check on https://api.exa.ai/search`.

## Use it in VS Code

VS Code finds the plugin you installed with the commands above. Restart VS Code, open Chat, and select **Copilot** as the Session Target and **Manual permissions**. Then ask it to run `tempo request not-a-url`. The prompt that starts with `vet402` appears in the chat. Choose **Skip**.

- With **Manual permissions**, VS Code asks you about a seller with no record and shows the reason from vet402.
- With **Allow all**, a BLOCK still stops. VS Code does not show the other vet402 prompts, so a seller with no record is paid without asking. Expect the same for each row below that says "Copilot asks you".
- With **Local** as the Session Target, this plugin does not check payments. Microsoft is removing Local by February 2027. Use **Copilot**.

Tested with VS Code 1.151.1 on macOS, without a GitHub sign-in, using a custom model. Not tested yet in VS Code: Autopilot, Assisted permissions, subagents, Windows and Linux.

## What happens before a payment

| vet402 record for this URL and method | Result |
| --- | --- |
| ALLOW | Runs |
| WARN only because vet402 has not bought from it yet | Runs |
| BLOCK | Stops, always |
| Any other WARN | Copilot asks you |
| No record, or vet402 cannot be reached | Copilot asks you |
| The URL cannot be read, for example `tempo request "$URL"` | Copilot asks you |

The prompt names the seller and the reason. In Copilot CLI, it also appears with `--allow-all-tools` and `--yolo`. When nobody can answer in the CLI (`copilot -p`, autopilot), the payment does not run. VS Code is different: see [Use it in VS Code](#use-it-in-vs-code). In one command, every seller must pass.

**Assisted Permissions answers for you.** An AI reviews the prompt and can say Yes without you. A BLOCK still stops. In Copilot CLI, use `/permissions manual` to answer yourself. In VS Code, pick **Manual permissions**.

## Allow a seller yourself

Set this before you start Copilot, and it stops asking about that seller. A BLOCK still stops. A slow lookup asks; a failed one does not.

```bash
export VET402_COPILOT_ALLOW="GET https://api.example.com/paid POST https://api.example.com/other"
```

| Other settings | Use |
| --- | --- |
| `VET402_COPILOT_API_KEY` | Free key from https://vet402.com/signup. Without one, vet402 limits lookups per day (HTTP 402 or 429), and Copilot then asks about every payment. |
| `VET402_COPILOT_GUARD_TOOLS` | More MCP payment tools to check, for example `shop-buy wallet-*` |
| `VET402_COPILOT_API` | For tests |

A project's `.env` or settings file cannot change these. An agent that can write to `~/.copilot/settings.json` or your shell profile can change them for the next session.

## What is checked

- Shell commands that call `tempo request`, `mppx`, `agentcash`, `x402-proxy`, `awal x402 pay`, or Stripe Link (`link-cli mpp pay`, `link-cli ucp checkout complete`), also through `npx`, `sh -c`, `&&` and several lines.
- MCP tools named `x402_pay`, `x402_pay_tool`, `pay_fetch` and [six more](SOURCES.md), on any server. `x402_pay_tool` names no URL, so Copilot always asks.
- The same calls made by subagents and custom agents.

`git`, `npm`, `curl` and file edits run as usual, without a lookup. The check adds about 0.1 seconds to each shell command and MCP call, and up to 12 to a payment.

## Limits

These payments are **not** checked:

- A script that pays, such as `bash pay.sh` or `npm run pay`, even when Copilot wrote it.
- Code that pays through an x402 library, `curl` with a payment header, Copilot extensions, and other payment commands.
- MCP payment tools with other names, until you add them, and tools of an MCP server whose name is longer than 62 characters.
- Sessions in a project you trust whose settings contain `disableAllHooks` or turn this plugin off in `enabledPlugins`. The check under Install shows it.

If a record turns to BLOCK while a prompt is open, your answer still counts. If Node is missing or the hook fails, Copilot stops every shell command and MCP call until you fix it or remove the plugin.

## Tools

- `vet402_check`: the record for one URL and method.
- `vet402_find_sellers`: sellers vet402 paid in the last 30 days (or up to 90 days when none match in 30), for words like `weather`.

## Data sent to vet402

The seller's URL without user name, query or fragment, and the HTTP method. `vet402_find_sellers` sends your search words. If you set a key, it is sent to vet402 too. BLOCK answers are kept on disk for five minutes. The plugin holds no wallet and signs nothing.

## Update or remove

```bash
copilot plugin update vet402@vet402
copilot plugin uninstall vet402@vet402 && copilot plugin marketplace remove vet402
```

## Changes (0.1.2)

- `vet402_find_sellers` now returns sellers from the last 90 days when none match in the last 30. Before, it answered that nothing matched.
- Search results now include the date of the last delivery, and a note when that is more than 30 days ago or when words from your query were not found.
- Payment checks are unchanged. Bundled `@vet402/guard-core` is updated (see `CORE_VERSION`).

## Changes (0.1.1)

- Shell guards now spot Stripe Link payment commands such as `link-cli mpp pay` and `link-cli ucp checkout complete`, including common `npx` and `pnpm` forms.
- Payments inside `package.json` scripts or your own wrapper scripts are still not seen.
- Bundled `@vet402/guard-core` is updated (see `CORE_VERSION`).

MIT license. Tested with Copilot CLI 1.0.129 on macOS.
