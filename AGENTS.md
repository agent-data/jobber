# Jobber

Jobber is an open-source job search assistant built on eve. Each person runs their own copy on a computer they choose. Begin with the [README](README.md) and [contributor guide](CONTRIBUTING.md).

## Design for personal use

**VERY IMPORTANT:** Before asking any design question or addressing any implementation detail, read the relevant [official eve documentation](https://eve.dev/docs) and check the source for Jobber’s pinned version. Repeat this for each decision. Get the user’s explicit approval before deviating from native eve behavior, adding custom code on top of eve, or retaining a restriction on native functionality. In the approval request, cite the docs, describe eve’s defaults and built-in options, and explain exactly what Jobber would change or add, why the native options fall short, and what the owner would gain or lose.

Treat the person running Jobber as its trusted owner. Protect access to their computer, files, and credentials. If a concern only arises when an organization manages access for many users, leave it out of the design.

Before asking a design question, identify what the answer would change for the owner. Resolve questions the project’s purpose or available evidence already answers.

## Solve the underlying problem

Before recommending a design or writing code, trace the owner’s task from a clean installation to a working result using only documented prerequisites. Fix the root cause across all affected paths, even if that means replacing an existing design.

Use the supported public interface of the component that owns the data or behavior. Do not propose or add a separate path just because another tool or its cache happens to be available on some machines. Recheck explicitly approved exceptions, including [eve’s internal ChatGPT account operations](docs/model-controls.md#implementation-contracts), against the pinned release on every upgrade.

Propose a workaround only when evidence shows that no supported approach meets a specific requirement. Explain which alternatives failed and why, what the workaround costs to maintain, and when to remove it. Get explicit approval before implementing it.

## Help with setup

For installation, resuming setup or changing connections, use the [terminal handoff](skills/jobber-setup/SKILL.md). Give the owner one command for the computer they’ll keep running. They run the wizard and enter secrets privately. Caller registration is a [separate choice](docs/mcp.md#connect-a-trusted-assistant). Keep credentials, enrollment details, histories and logs out of chat and Git.

## Where to work

- Keep the agent definition, instructions, runtime skills, and tools in `agent/`. Use native eve channels, sessions, memory, sandbox, and tools. Preserve the agent’s behavior unless a change is requested.
- Keep the external [setup skill](skills/jobber-setup/) and [calling skill](skills/jobber/) separate from Jobber’s runtime skills.
- Use the shared [model controls](docs/model-controls.md), [managed memory](docs/managed-memory.md), and [storage](docs/storage.md) contracts. Keep both install commands on one wizard. Preserve [structured operations](skills/jobber-setup/references/local-setup.md) for recovery, automation and tests.
- For background work, trace the [schedule](scheduling/README.md) through [destination selection](notifications/DESTINATIONS.md) and [delivery](notifications/README.md).
- Preserve the pinned [patches](patches/README.md). Keep the npm package private.

## Check the result

Use public interfaces and genuine evidence. A build or catalog check cannot establish successful inference, memory recall, or visible arrival. Report the observed result and remaining limits separately.

Use an isolated checkout and home for tests. Get approval before using the user’s live accounts, sending test messages, or making calls that could incur charges. Do not publish, deploy, or change a personal installation as part of a check.
