# Local OpenClaw boundary checks

`check.mjs` reads a retained real Jobber original supplied through
`OPENCLAW_CHECK_ORIGINAL`. It checks literal command composition without changing that
record. Its channel settings are authored test inputs, not native host configuration.
The check never invokes an OpenClaw executable or sends a channel message.

Set `OPENCLAW_CHECK_DIRECTORY` to a private evidence directory, then run:

```sh
node --test tests/openclaw/check.mjs
```

It observes a genuinely absent executable, native `/usr/bin/false`, and an owned harmless
Node child. That child writes its real PID, waits, then receives the caller's abort signal.
It emits no host receipt. The check awaits actual process closure and retains its PID,
result and script. These process checks currently use POSIX executables and shebangs.
They do not qualify OpenClaw cancellation or descendant cleanup on any platform.

The ordinary `openclaw-notifications.test.mjs` checks user-authored Jobber settings and
recipient identity. Neither test invents OpenClaw responses. Native successful, partial,
queued, suppressed and lost-response behavior requires a running host. See the
[setup checklist](../../skills/jobber-setup/references/openclaw.md).

A separate diagnostic checked shared-store failure evidence
across an isolated PostgreSQL restart. It preserves the earlier original's actual recipient
and attaches a real local process failure to its attempt. This establishes persistence,
not an OpenClaw dispatch or model-driven notification journey.
