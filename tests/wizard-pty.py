"""Run npm setup with a real prompt stream and redirected stdout."""
import os
import pty
import select
import subprocess
import sys
import termios
import time


def cancel_at(steps, *args, env=None):
    # Clack uses the terminal on stdin and stderr. A pipe alone bypasses setup.
    # https://docs.python.org/3/library/pty.html#pty.openpty
    master, slave = pty.openpty()
    if hasattr(termios, "tcsetwinsize"):
        termios.tcsetwinsize(slave, (48, 128))
    child = subprocess.Popen(["npm", "run", "--silent", "setup", *args],
                             stdin=slave, stderr=slave, stdout=subprocess.PIPE, env=env)
    transcript = bytearray()
    try:
        for prompt, keys in steps:
            output = b""
            deadline = time.monotonic() + 10
            while prompt not in output:
                timeout = max(0, deadline - time.monotonic())
                if not select.select([master], [], [], timeout)[0]:
                    raise AssertionError(f"Expected {prompt!r}, saw {output[-200:]!r}")
                chunk = os.read(master, 8192)
                output += chunk
                transcript.extend(chunk)
            os.write(master, keys)
        final_prompt = output
        # Keep draining redraws and cancellation output until npm exits.
        while child.poll() is None and time.monotonic() < deadline:
            if select.select([master], [], [], 0.1)[0]:
                chunk = os.read(master, 8192)
                output += chunk
                transcript.extend(chunk)
        if child.poll() is None:
            raise AssertionError(f"Did not exit after cancellation: {output[-300:]!r}")
        stdout, _ = child.communicate(timeout=10)
        assert child.returncode == 1 and b"Setup cancelled" in stdout, stdout
        assert b"local input" not in transcript and b"local input" not in stdout
        assert b"/private-path" not in transcript and b"/private-path" not in stdout
        return final_prompt
    finally:
        os.close(slave)
        os.close(master)
        if child.poll() is None:
            child.terminate()
        child.wait(timeout=10)


down = b"\x1b[B"
up = b"\x1b[A"
checked = "◼ ".encode()
if sys.argv[1:] == ["saved"]:
    accounts = cancel_at([(b"Add a named account", b"\x1b")])
    assert checked + b"mcp:work" in accounts and checked + b"a2a:home" in accounts
    assert checked + b"Terminal" not in accounts
    review = cancel_at([(b"Choose all connections", down * 5 + b" \r"),
                        (b"Review your choices", b"\x1b")])
    assert b"Remove on save  mcp:work" in review and b"a2a:home  Conversation" in review
    assert b"Keep your existing guidance" in review
    sys.exit(0)
if sys.argv[1:] == ["empty"]:
    review = cancel_at([(b"Choose all connections", b"\r"), (b"Review your choices", b"\x1b")])
    assert b"No conversations selected" in review and b"This file is blank" in review
    sys.exit(0)

# Enter alone never chooses a vendor or exits. Back keeps the question available.
first = cancel_at([(b"Provider connection", b"\x1b")])
assert b"Linq" not in first and b"PostgreSQL" not in first
providers = b"ChatGPT (eligible plan"
cancel_at([(providers, b"\r"), (providers, b"\r"), (providers, down + b"\r"),
           (b"Back to providers", up + b"\r"), (providers, b"\x1b")])
cancel_at([(b"Which features", b"\x1b")], "--", "--software-only")
exact = [(b"Provider connection", down + b"\r"),
         (b"Model ID (type to search)", b"\r"),
         (b"Exact model ID", b"gpt-4.1\r"),
         (b"Reasoning (Eve setting)", b"\r")]
# An exact ID works without even attempting a listing with missing credentials.
model = cancel_at([(providers, down + b"\r"), (b"Back to providers", b"\x1b")])
assert b"OPENAI_API_KEY is missing" not in model and b"List models" in model, model
connections = cancel_at(exact + [(b"Add a named account", b"\x1b")])
assert checked + b"Terminal" in connections and connections.count(checked) == 1, connections
cancel_at([(b"Provider connection", down * 2 + b"\r"),
           (b"Model ID (type to search)", down + b"\r"),
           (b"ANTHROPIC_API_KEY", b"\x1b")])

# Navigate the masked prompts only. Cancel before preparing or saving anything.
typed = b"local input\r"
common = exact + [
    (b"Choose all connections", b"\r"),
    (b"Memory service", b"\r"),
    (b"OPENAI_API_KEY", typed),
    (b"AGENT_DATA_API_KEY", typed),
]
search = cancel_at(common[:-1] + [(b"AGENT_DATA_API_KEY", b"\x1b")])
assert b"https://agent-data.motie.dev/" in search and b"charge" in search, search
review = cancel_at(common + [(b"Review your choices", b"\x1b")])
assert b"openai / gpt-4.1 (provider-default)" in review
assert b"Hindsight will resolve the model for openai" in review
assert b"terminal  Conversation" in review and b"Linq CLI" not in review
for evidence in [b"Unsaved", b"Local time zone", b"four hours", b"pauses", b"notification-preferences.md",
                 b"mobile", b"Quiet checks", b"prompts", b"agent-data", b"CPU", b"Software to install"]:
    assert evidence in review, evidence
assert b"shared owner password" not in review

# Use an existing service without revealing its path or collecting local keys.
review = cancel_at(exact + [(b"Choose all connections", b"\r"), (b"Memory service", down + b"\r"),
                            (b"Hindsight API URL", b"http://127.0.0.1:8888/private-path\r"),
                            *common[-2:], (b"Review your choices", b"\x1b")])
assert b"External Hindsight" in review and b"hindsight-api==" not in review
assert b"pg0-embedded==" in review and b"HINDSIGHT_API_URL" in review

# A missing service prerequisite should leave memory editable before private entry.
blocked = dict(os.environ, JOBBER_HINDSIGHT_PYTHON=os.path.join(os.environ["HOME"], "missing", "python"))
review = cancel_at(common[:-2] + [(b"Review your choices", b"\x1b")], env=blocked)
assert b"Change memory service" in review and b"OPENAI_API_KEY (missing)" in review
assert b"Save choices" not in review

# Gateway requires a different generation provider. Returning to the services
# question must still offer an existing Hindsight before asking for credentials.
gateway = [(b"Provider connection", down * 3 + b"\r"), exact[1],
           (b"Exact model ID", b"openai/gpt-4.1\r"), exact[3],
           (b"Choose all connections", b"\r"), (b"Memory service", b"\r")]
back = cancel_at(gateway + [(b"Provider for memory generation", b"\r"),
                            (b"Use my existing Hindsight", b"\x1b")])
assert b"Memory service" in back
review = cancel_at(gateway + [(b"Provider for memory generation", down * 3 + b"\r"),
                              (b"AI_GATEWAY_API_KEY", typed), (b"AGENT_DATA_API_KEY", typed),
                              (b"Review your choices", b"\x1b")])
assert b"gateway / openai/gpt-4.1" in review and b"separate ChatGPT sign-in and plan permission" in review

# A custom endpoint from the shell also requires its key there. Keep review
# editable without requesting a key to save in the wrong place.
custom = dict(os.environ, OPENAI_BASE_URL="http://localhost:11434/v1")
review = cancel_at(common[:-2] + [(b"Review your choices", b"\x1b")], env=custom)
assert b"same private environment" in review and b"localhost:11434" not in review
assert b"Change memory service" in review and b"Save choices" not in review

pinned = dict(os.environ, JOBBER_TIMEZONE="America/Chicago", JOBBER_HINDSIGHT_MODE="external")
review = cancel_at(exact + [(b"Choose all connections", b"\r"), *common[-2:], (b"Cancel setup", b"\x1b")], env=pinned)
assert b"America/Chicago" in review and b"JOBBER_TIMEZONE" in review and b"Change time zone" not in review
assert b"JOBBER_HINDSIGHT_MODE" in review

os.environ["JOBBER_HINDSIGHT_MODE"] = "external"
review = cancel_at(exact + [
    (b"Choose all connections", b"\r"),
    (b"OPENAI_API_KEY", typed),
    (b"AGENT_DATA_API_KEY", typed),
    (b"Review your choices", down * 4 + b"\r"),
    (b"Which features", b" " + down + b" \r"),
    (b"Review your choices", b"\x1b"),
])
assert b"terminal  Conversation" in review
assert b"Linq CLI" in review and b"local Linq listener" in review
assert b"shared-line contacts" in review and b"listener after startup" in review

# A new named account and an explicit Terminal deselection survive a draft edit.
accounts = cancel_at(exact + [
    (b"Choose all connections", b" " + down * 3 + b" " + down * 2 + b" \r"),
    (b"Name a connection for", down * 2 + b"\r"),
    (b"Short name", b"work\r"),
    (b"mcp:work", b"\r"),
    *common[-2:],
    (b"Review your choices", down * 3 + b"\r"),
    (b"Add a named account", b"\x1b"),
])
assert checked + b"mcp:work" in accounts and checked + b"Trusted assistant via MCP" in accounts
assert checked + b"Terminal" not in accounts

webhook = [(b"JOBBER_TELEGRAM_WEBHOOK_SECRET", typed), (b"JOBBER_TELEGRAM_WEBHOOK_URL", typed)]
for mode, extra in [(up, webhook), (up * 2, [])]:
    review = cancel_at(exact + [
        (b"Choose all connections", down * 2 + b" \r"),
        (b"Receive messages on telegram", mode + b"\r"),
        (b"JOBBER_TELEGRAM_BOT_TOKEN", typed),
        *extra,
        (b"OPENAI_API_KEY", typed),
        (b"AGENT_DATA_API_KEY", typed),
        (b"Review your choices", down * 3 + b"\r"),
        (b"Choose all connections", down * 2 + b" \r"),
        (b"Review your choices", b"\x1b"),
    ])
    assert b"terminal  Conversation" in review and b"telegram  Conversation" not in review
