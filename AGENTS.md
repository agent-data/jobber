# Jobber

Jobber is an open-source job search assistant built on eve. Each person runs their own copy on a computer they choose. Begin with the [README](README.md) and [contributor guide](CONTRIBUTING.md).

## Design for personal use

**VERY IMPORTANT:** Before asking any design question or addressing any implementation detail, read the relevant [official eve documentation](https://eve.dev/docs) and check the source for Jobber’s pinned version. Repeat this for each decision. Get the user’s explicit approval before deviating from native eve behavior, adding custom code on top of eve, or retaining a restriction on native functionality. In the approval request, cite the docs, describe eve’s defaults and built-in options, and explain exactly what Jobber would change or add, why the native options fall short, and what the owner would gain or lose.

Treat the person running Jobber as its trusted owner. Protect access to their computer, files, and credentials. If a concern only arises when an organization manages access for many users, leave it out of the design.

Before asking a design question, identify what the answer would change for the owner. Resolve questions the project’s purpose or available evidence already answers.

## Help with setup

Follow [Jobber setup](skills/jobber-setup/SKILL.md) for installation, startup, and connecting accounts. Preserve the user’s settings, data, and edits. Have the user enter secrets in their own terminal. Keep credentials, enrollment details, histories, and logs out of chat and Git.

## Where to work

- Keep the agent definition, instructions, runtime skills, and tools in `agent/`. Use native eve channels, sessions, memory, sandbox, and tools. Preserve the agent’s behavior unless a change is requested.
- Keep the external [setup skill](skills/jobber-setup/) and [calling skill](skills/jobber/) separate from Jobber’s runtime skills.
- Use the shared [model controls](docs/model-controls.md), [managed memory](docs/managed-memory.md), and [storage](docs/storage.md) contracts. Keep both setup methods on the same operations.
- For background work, trace the [schedule](scheduling/README.md) through [destination selection](notifications/DESTINATIONS.md) and [delivery](notifications/README.md).
- Preserve the pinned [patches](patches/README.md). Keep the npm package private.

## Check the result

Use public interfaces and genuine evidence. A build or catalog check cannot establish successful inference, memory recall, or visible arrival. Report the observed result and remaining limits separately.

Use an isolated checkout and home for tests. Get approval before using the user’s live accounts, sending test messages, or making calls that could incur charges. Do not publish, deploy, or change a personal installation as part of a check.
