# Connect Claude Code to Jobber

Keep registration in a trusted local operation outside the agent transcript. Only the user or a private helper may handle credentials. Stop if this requires exposing secrets to the agent.

Start with [Claude Code in the setup wizard](../../../docs/mcp.md#private-claude-registration). Use the standalone steps below only for private registration or repair outside the wizard. Run commands from the selected checkout root. Keep the same `JOBBER_HOME` selection throughout setup.

This path uses Jobber's existing launcher and generated owner credential. Claude Code owns its private MCP configuration. The caller skill stays separate from Jobber's runtime skills.

## 1. Check the selected service and client

If Jobber is not ready, return to [the wizard](../../../README.md#get-started). For an installed application, check the service and client.

```sh
npm run status
npm run remote-info
claude --version
claude mcp add-json --help
```

Check the actual service status before registration. `runtime.json` records the selected origin, but its saved ready state is not a live health check. The native MCP endpoint is that origin plus `/eve/v1/mcp`. Do not assume a port when `runtime.port` selects an available one.

Claude Code 2.1.327 or later supports JSON through stdin. Configuration-only checks used 2.1.341. A supported client configuration does not establish a working MCP conversation.

## 2. Register the private connection

Inspect any existing `jobber` entry and its scope without printing its authorization header. Claude gives local entries precedence over project entries, then user entries. Reuse an entry that matches the intended service. Preserve unrelated entries and intentional settings.

For a new user-scoped entry, run this command outside a Claude Code session:

```sh
npm run setup:claude
```

This command checks the ready record in `JOBBER_HOME/runtime.json`, application, home, local origin and live Eve process identity before reading `JOBBER_HOME/connection.json`. It verifies the five tools with authenticated local MCP discovery, composes the native HTTP entry and sends JSON directly to `claude mcp add-json --scope user jobber -`.

The generated Basic credential travels through stdin. It does not appear in command arguments or normal command output. Claude stores the header in its private configuration. Keep that configuration and its backups private. No credential belongs in chat or a project `.mcp.json`.

Success means Claude saved the entry. Discovery cannot verify Claude’s session. The command never starts Jobber or sends a model request. A duplicate name fails without replacing the existing entry.

If the origin or credential changes, update only the intended entry. Preserve its intentional fields before replacement. The native removal command is:

```sh
claude mcp remove --scope user jobber
```

Then register the current connection again. Use removal only when replacement is necessary. If the entry has custom fields, preserve them through the client's native JSON registration. The shortcut registers the standard Jobber entry.

## 3. Make the caller skill available

Skip this step for a connection without a skill. If registration succeeded but the requested skill is missing, [resume Claude Code setup](../../../docs/mcp.md#private-claude-registration) to add it alone. For manual installation, keep the complete `skills/jobber/` folder including its references. Choose the client's personal skill directory. With Claude's default configuration, that directory is `~/.claude/skills/`. If your environment sets `CLAUDE_CONFIG_DIR`, use its `skills/` directory.

Inspect the destination before creating or replacing anything. For a new destination, these commands link the maintained skill from the current application:

```sh
jobber_skill_source="$PWD/skills/jobber"
claude_skill_root="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills"
mkdir -p "$claude_skill_root"
ln -s "$jobber_skill_source" "$claude_skill_root/jobber"
```

Claude supports skill-directory symlinks. Keep the source checkout available while Claude uses the link. A complete folder copy also works when the source will move. An existing destination requires inspection before replacement. Preserve unrelated skills.

The `jobber` description enables relevant natural-language invocation. `/jobber` invokes it explicitly. This is a local caller skill. Installing it does not change Jobber's internal instructions or skills.

## 4. Check connection and loading before delegation

When the user authorizes the client check, open a fresh Claude Code session. Use `/mcp` to inspect the Jobber connection and discovered tools. Check for `agent_start`, `agent_send`, `agent_get`, `agent_update`, and `agent_cancel`. Claude can prefix their displayed names.

If requested, use `/skills` to check that `jobber` is available. Use `/reload-skills` after a local skill change if needed. Availability alone does not establish that Claude followed the skill.

Before a live conversation, check the authorized task and any model or data cost. Both Claude and Jobber can incur provider charges. Then use an explicit request such as:

> /jobber Ask Jobber how it can help me explore my next role.

This is a suggested user input, not a recorded result. Observe Claude's actual skill invocation, tool choices, retained references, and handling of Jobber's answer. Keep configuration saved, MCP connected, skill loaded, and conversation qualified as separate results.

## Receive proactive updates

For destination binding, native Channels opt-in, replay, or processing confirmation, read [Claude notifications](claude-notifications.md).
The ordinary connection above remains responsible for the five conversation tools.

## Diagnose this connection

| Observed result | Next action |
| --- | --- |
| `jobber` already exists | Inspect that entry and scope. Reuse it or replace only the intended entry. |
| The client reaches the wrong Jobber | Check scope precedence and the selected home's current origin. |
| Authentication fails | Check the selected home and credential registration. Refresh only that private entry if its credential changed. |
| Connection fails after a restart | Compare the current origin with the saved entry. Refresh it if the selected port changed. |
| The skill is missing | Check the complete folder, link target, client configuration directory, and `/skills`. |
| The client has only four agent tools | Check the running build and maintained Eve patch. Reconcile the selected release before changing the client. |
| The transport disconnects during work | Reconnect through `/mcp`. Follow the retained Jobber references with the caller skill. |

Report exact errors without copying credential-bearing configuration. Use [general troubleshooting](troubleshooting.md) for launcher or service failures.

## Supported contracts

- [Claude JSON registration](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration) specifies stdin and its minimum version.
- [MCP scopes](https://code.claude.com/docs/en/mcp#mcp-installation-scopes) specify private user configuration and entry precedence.
- [Claude directory locations](https://code.claude.com/docs/en/claude-directory#directory-locations) specify `CLAUDE_CONFIG_DIR`, including `.claude.json`.
- [Skill locations](https://code.claude.com/docs/en/skills#choose-where-skills-load) support personal folders and directory symlinks.
- [Skill invocation](https://code.claude.com/docs/en/skills#control-who-invokes-a-skill) supports model invocation and explicit commands.
- In the selected application, `docs/mcp.md` records implementation ownership, evidence, and remaining qualification.
