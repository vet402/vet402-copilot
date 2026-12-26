# Payment tools checked by default

| Package | Tool name | URL argument | Read in |
| --- | --- | --- | --- |
| `@cryptoapis-io/mcp-x402-pay` 0.6.1 | `x402_pay` | `url` | package/dist/tools/x402-pay/schema.js:14 |
| `@cryptoapis-io/mcp-x402-pay` 0.6.1 | `x402_pay_tool` | none | package/dist/tools/x402-pay/index.js:139 |
| `agent402-mcp` 0.23.10 | `pay.fetch`, which Copilot names `pay-fetch` | `url` | package/index.d.ts |

`mpp_fetch`, `x402_fetch`, `x402_payment`, `x_payment`, `x_request` and `pay_x402` are checked too. They are names that payment tools for other agents use. Capitals, `-`, `_` and `.` make no difference. `x402_discover` only lists sellers and is not checked.

# Copilot CLI 1.0.129

| Behavior | Seen in |
| --- | --- |
| `preToolUse` answers `deny` or `ask`. A hook that fails denies the call; one that times out (30 s) lets it run | `copilot help hooks` |
| `ask` shows a prompt with the reason, also with `--yolo`. With `-p` and in autopilot it denies | real sessions |
| With Assisted Permissions (`/permissions assisted`, `--assisted-approval`) an AI judge answers the `ask`, and the hook input does not name the mode | real sessions |
| MCP tools are named `<server>-<tool>`; `.` becomes `-`; names are cut to 64 characters, so a long server name leaves nothing of the tool name | hook input in real sessions |
| `preMcpToolCall` cannot stop a call, so it is not used | a hook that answered `deny`: the tool still ran |
| `${NAME}` in the `env` of a plugin's `mcp.json` is passed as literal text | environment of the MCP server |
| `env` in a trusted repository's settings does not reach hooks; `disableAllHooks` or `enabledPlugins` there turns this plugin off | real sessions |

# vet402 API

`GET /api/v1/resolve`, `GET /api/v1/resources/<id>/decision` and `GET /api/v1/find?q=`, all free. See https://vet402.com/llms.txt.
