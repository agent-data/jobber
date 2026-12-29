"""Run npm setup with a real prompt stream and optional interactive chat."""
import fcntl
import json
import os
from pathlib import Path
import pty
import select
import struct
import subprocess
import sys
import termios
import time


def wizard(steps, *args, env=None, command=None, cwd=None, exit_code=1, chat=False):
    # Clack uses the terminal on stdin and stderr. A pipe alone bypasses setup.
    # https://docs.python.org/3/library/pty.html#pty.openpty
    master, slave = pty.openpty()
    # Python 3.9 lacks tcsetwinsize and an unsized PTY can wrap every character.
    # https://docs.python.org/3.9/library/fcntl.html#fcntl.ioctl
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 80, 0, 0))
    child = subprocess.Popen(command or ["npm", "run", "--silent", "setup", *args], cwd=cwd,
                             stdin=slave, stderr=slave, stdout=slave if chat else subprocess.PIPE, env=env)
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
            os.write(master, keys() if callable(keys) else keys)
        final_prompt = output
        # Keep draining redraws and the final instructions until the command exits.
        while child.poll() is None and time.monotonic() < deadline:
            if select.select([master], [], [], 0.1)[0]:
                chunk = os.read(master, 8192)
                output += chunk
                transcript.extend(chunk)
        if child.poll() is None:
            raise AssertionError(f"Wizard did not exit: {output[-300:]!r}")
        stdout, _ = child.communicate(timeout=10)
        assert child.returncode == exit_code, (child.returncode, transcript[-200:])
        assert stdout == (None if chat else b""), "Keep setup advice on the prompt stream"
        assert b"local input" not in transcript and b"/private-path" not in transcript
        return final_prompt, bytes(transcript)
    finally:
        os.close(slave)
        os.close(master)
        if child.poll() is None:
            child.terminate()
        child.wait(timeout=10)


def cancel_at(steps, *args, env=None):
    prompt, result = wizard(steps, *args, env=env)
    assert b"Setup cancelled" in result
    if not args:
        assert b"Changes not saved" in result
        assert result.count(b"JOBBER_HOME=") == 1
    return prompt


# Node's built-in proxy keeps the account check and any accidental discovery
# away from providers. A refused loopback connection returns no invented data.
# https://nodejs.org/api/http.html#built-in-proxy-support
os.environ.update(NODE_USE_ENV_PROXY="1", HTTPS_PROXY="http://127.0.0.1:1",
                  HTTP_PROXY="http://127.0.0.1:1", NO_PROXY="127.0.0.1,localhost")
down = b"\x1b[B"
up = b"\x1b[A"
checked = "◼ ".encode()
if sys.argv[1:] == ["first"]:
    opened = [(b"Choose a model provider", b"1\r"),
              (b"Back to providers", down + b"\r"), (b"Exact model ID", b"gpt-4.1\r"),
              (b"OpenAI API key", b"local input\r"), (b"Select channels to set up", b"\r"),
              (b"agent-data API key", b"local input\r"),
              (b"Continue unchecked", down + b"\r"), (b"Memory service", b"\r")]
    _, result = wizard(opened + [(b"Save and finish later", down * 2 + b"\r")], exit_code=0)
    assert result.count(b"Checking agent-data access") == 1
    assert b"settings/account#api-key" in result and b"four hours" in result
    assert b"Settings saved" in result and b"Building Jobber" not in result
    assert b"Review your choices" not in result and checked + b"Terminal" not in result
    _, resumed = wizard([(b"Save and install", b"\x1b")])
    for prompt in (b"Select channels to set up", b"API key", b"Checking agent-data access", b"Building Jobber"):
        assert prompt not in resumed, prompt
    sys.exit(0)

if sys.argv[1:] == ["chat"]:
    _, opened = wizard([(b"end a message", b"/exit\r")], command=["node", "scripts/jobber.mjs", "connect"],
                       exit_code=0, chat=True)
    assert opened.count(b"Jobber session ") == 1 and b"No model input recorded" in opened
    sys.exit(0)
if sys.argv[1:] == ["running"]:
    current = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    accounts = [item for item in current["connections"] if item["channel"] != "terminal"]
    check = [(b"Check live services", b"y")]
    menu = b"Finish a connection"
    later = [(menu, up + b"\r")] if accounts else []
    _, result = wizard(check + later, exit_code=0)
    for evidence in [b"Jobber is running", b"Eve", b"Hindsight", b"PostgreSQL", b"Scheduler",
                     b"Heartbeat  active", b"terminal  Conversation", b"Updates", b"unverified"]:
        assert evidence in result, evidence
    assert b"Building Jobber" not in result and b"Choose all connections" not in result
    assert b"fresh terminal" in result and b"Open Terminal now?" not in result
    assert b"first search" in result and b"scheduled update" in result
    assert b"Jobber session " not in result

    _, reopened = wizard(check + later, exit_code=0, chat=True)
    assert b"Jobber session " not in reopened and b"Open Terminal now?" not in reopened
    assert b"fresh terminal" in reopened

    for index, item in enumerate(accounts):
        if item["channel"] not in ("telegram", "linq"):
            continue
        # The managed check selects only deferred accounts without any provider inputs.
        assert item["conversation"] == "setup needed"
        name = item["id"].encode()
        details = [(menu, down * index + b"\r"), (b"Next for " + name, b"\r"),
                   (b"Next for " + name, down + b"\r")]
        _, pending = wizard(check + details + later, exit_code=0)
        summary = f"{item['id']}  Conversation · {item['conversation']}. Updates · {item['delivery']}.".encode()
        assert summary in result and pending.count(summary) >= 2
        assert b"Repair a saved connection" in pending and b"Check live status again" in pending
        assert b"Jobber session " not in pending and b"https://t.me/" not in pending
        if item["channel"] == "telegram":
            assert b"BotFather" in pending and b"five minutes" in pending and b"trusted groups" in pending
            _, refused = wizard([(b"receiver", b"")], "--", "--pair", item["id"])
            assert b"Repair a saved connection" in refused and b"https://t.me/" not in refused
        else:
            assert b"iMessage" in pending and b"RCS" in pending and b"SMS" in pending
            assert b"direct chat" in pending and b"shared line" in pending and b"delivery receipts" in pending
    if accounts:
        _, interrupted = wizard(check + [(menu, b"\x1b")])
        assert b"Jobber remains running" in interrupted and b"Resume connections" in interrupted
        assert b"Changes not saved" not in interrupted and b"did not start" not in interrupted

    # Return without repeating setup. Confirm each named client sees its
    # current local endpoint, private registration and separate update step.
    clients = [(index, item) for index, item in enumerate(accounts) if item["channel"] in ("mcp", "a2a")]
    if clients:
        steps = check.copy()
        for index, item in clients:
            steps.extend([(menu, down * index + b"\r"), (b"Next for " + item["id"].encode(), down + b"\r")])
        _, help_text = wizard(steps + later, exit_code=0)
        assert b"jobber-local" in help_text and b"connection.json" in help_text
        assert b"shared owner" in help_text and b"separate receiver" in help_text
        assert b"Building Jobber" not in help_text and b"Jobber session " not in help_text
        for _, item in clients:
            assert item["url"].encode() in help_text
            if item["channel"] == "mcp":
                assert b"Streamable HTTP" in help_text and b"agent_send" in help_text
            else:
                assert b"JSONRPC" in help_text and b"/eve/v1/a2a" in help_text and b"push" in help_text
    sys.exit(0)
if sys.argv[1:] == ["saved"]:
    accounts = cancel_at([(b"Add a named account", b"\x1b")])
    assert checked + b"mcp:work" in accounts and checked + b"a2a:home" in accounts
    assert checked + b"Terminal" not in accounts
    review = cancel_at([(b"Choose all connections", down * 5 + b" \r"),
                        (b"Review your choices", b"\x1b")])
    assert b"Remove on save  mcp:work" in review and b"Connection     a2a:home" in review
    assert b"Keep your saved preferences" in review
    sys.exit(0)
if sys.argv[1:] == ["prepared"]:
    for answer, status in [(b"\x1b", 1), (b"\r", 0)]:
        _, result = wizard([(b"Choose all connections", b"\r"), (b"Review your choices", b"\r"),
                            (b"Build and start Jobber", answer)], exit_code=status)
        assert b"Prepared" in result and b"did not start" in result, result[-350:]
        assert b"Yes" not in result.rpartition(b"Build and start Jobber")[2], "Never display approval on cancellation or deferral"
        assert b"interrupted" in result and b"charges" in result and b"Building Jobber" not in result
        assert result.count(b"JOBBER_HOME=") == 1 and b" --start" not in result
    sys.exit(0)
if sys.argv[1:] == ["empty"]:
    review = cancel_at([(b"Choose all connections", b"\r"), (b"Review your choices", b"\x1b")])
    assert b"No conversations selected" in review and b"This file is blank" in review
    sys.exit(0)

# Enter on the first row now starts discovery. Choose manual entry
# explicitly on offline paths, including when a custom server is configured.
exact = [(b"Provider connection", b"1\r"),
         (b"Back to providers", b"Enter exact\r"), (b"Exact model ID", b"gpt-4.1\r")]
change = (b"Review your choices", down + b"\r")
channels = [change, (b"Change connections", down * 2 + b"\r")]
edit_memory = [change, (b"Change memory service", down * 4 + b"\r")]
offer = [(b"Choose a number:", b"1\r")]
if sys.argv[1:] == ["deferred-telegram"]:
    # This entry cannot pass local token syntax validation or reach Telegram.
    private = Path(os.environ["JOBBER_HOME"])
    pick = exact + [(b"Choose all connections", down * 2 + b" \r"),
                    (b"Receive messages on telegram", b"\r"),
                    (b"JOBBER_TELEGRAM_BOT_TOKEN", b"local input\r")]
    defer = [(b"Set up later", up + b"\r")]
    save = [(b"Review your choices", b"\r"), (b"Build and start Jobber", b"n")]
    _, result = wizard(pick + channels + [(b"Choose all connections", b"\r")] + defer + save, exit_code=0)
    assert b"t.me/BotFather" in result and b"/newbot" in result and b"local input" not in result
    assert b"JOBBER_TELEGRAM_BOT_TOKEN=" not in (private / ".env").read_bytes()
    assert json.loads((private / "config.json").read_text())["connections"][-1] == {"id":"telegram", "channel":"telegram"}
    # Start a repair, then undo it. No registration or draft credential may survive.
    repair = [change, (b"Repair a saved connection", down * 4 + b"\r")]
    accounts = (b"Which connections need setup again?", down + b" \r")
    _, result = wizard([(b"Choose all connections", b"\r")] + repair + [accounts, *pick[-2:]] +
                       repair + [(accounts[0], b"\r")] + defer + save, exit_code=0)
    assert b"JOBBER_TELEGRAM_BOT_TOKEN=" not in (private / ".env").read_bytes()
    assert b"Repair  telegram" not in result.rpartition(b"Unsaved review")[-1]
    # Proceeding with a malformed token gives one local repair action.
    _, result = wizard([(b"Choose all connections", b"\r")] + repair + [accounts, *pick[-2:]] + save, exit_code=0)
    assert result.count(b"Check the BotFather token") == 1 and b"local input" not in result
    sys.exit(0)
if sys.argv[1:] == ["deferred-linq"]:
    first = exact + [(b"Choose all connections", down + b" \r"),
                     (b"Enter private details for linq", b"n")]
    returning = [(b"Choose all connections", b"\r")]
    for visit in [first, returning]:
        _, result = wizard(visit + [(b"Review your choices", b"\r"),
                                    (b"Build and start Jobber", b"n")], exit_code=0)
        assert b"Prepared" in result and b"Startup deferred" in result
        assert b"Connection     terminal" in result
        assert "Connection     linq · ".encode() in result
        assert b"Linq CLI" not in result and b"checks assigned lines" not in result
    review = cancel_at(returning + [change, (b"Repair a saved connection", down * 5 + b"\r"),
                                    (b"Which connections need setup again?", down + b" \r"),
                                    (b"Enter private details for linq", b"y"),
                                    (b"LINQ_API_KEY", b"local input\r"),
                                    (b"Match your phone number?", b"n"),
                                    (b"Review your choices", b"\x1b")])
    assert b"Linq CLI" in review and b"checks assigned lines" in review
    sys.exit(0)

if sys.argv[1:] == ["partial"]:
    workspace = os.path.join(os.environ["HOME"], "workspace")

    def occupy_workspace():
        # The path was available at review and occupied before confirmation.
        with open(workspace, "xb"):
            pass
        return b"\r"

    _, partial = wizard(exact + [(b"Choose all connections", b"\r"),
                                 (b"Review your choices", occupy_workspace)],
                        env=dict(os.environ, JOBBER_WORKDIR=workspace))
    assert b"Settings saved" in partial and b"Cannot create the workspace" in partial, partial[-420:]
    assert partial.count(b"JOBBER_HOME=") == 1 and b" --json" not in partial
    retry = partial.strip().splitlines()[-1].decode()
    _, fixed = wizard(offer + [(b"Choose all connections", b"\r"), (b"Review your choices", b"\r"),
                       (b"Install the listed software", b"\r")], exit_code=0,
                      command=["bash", "-c", retry], cwd=os.environ["HOME"])
    assert b"Settings saved" in fixed and b"Preparation unfinished" in fixed
    sys.exit(0)

if sys.argv[1:] == ["resume"]:
    owner = os.environ["HOME"]
    private = dict(os.environ, JOBBER_HOME=os.path.join(owner, "owner's private folder"))
    save = offer + exact + [(b"Choose all connections", b"\r")]
    if os.uname().sysname == "Darwin" and os.uname().machine == "x86_64":
        save += [(b"Memory service", b"\r"), (b"Hindsight API URL", b"\r")]
    save += [(b"OPENAI_API_KEY", b"local input\r"), (b"AGENT_DATA_API_KEY", b"local input\r")]
    if not any(name == b"Hindsight API URL" for name, _ in save):
        save += edit_memory + [(b"Memory service", down + b"\r"), (b"Hindsight API URL", b"\r")]
    save += [(b"Review your choices", b"\r")]
    _, saved = wizard(save + [(b"Install the listed software", b"\x1b")], env=private,
                      command=["bash", "setup.sh"])
    assert b"Settings saved" in saved and b"Preparation unfinished" in saved, saved[-500:]
    assert saved.strip().endswith(b" setup") and b" --apply --install" not in saved
    retry = saved.strip().splitlines()[-1].decode()
    # Execute the exact command in another directory, with no home override.
    fresh = dict(os.environ)
    fresh.pop("JOBBER_HOME")
    _, resumed = wizard([(b"Choose all connections", b"\r"), (b"Review your choices", b"\r"),
                         (b"Install the listed software", b"\r")],
                        command=["bash", "-c", retry], cwd=owner, env=fresh, exit_code=0)
    assert b"Keep your saved preferences" in resumed and b"External Hindsight" in resumed
    assert b"Preparation unfinished" in resumed and resumed.strip().endswith(retry.encode())
    sys.exit(0)

# Enter alone never chooses a vendor or exits. Back keeps the question available.
first = cancel_at([(b"Provider connection", b"\x1b")])
assert b"Linq" not in first and b"PostgreSQL" not in first
providers = b"Provider connection"
cancel_at([(providers, b"\r"), (b"Choose a number", b"1\r"),
           (b"Back to providers", up + b"\r"), (providers, b"\x1b")])
cancel_at([(b"Which features", b"\x1b")], "--", "--software-only")
# An exact ID works without even attempting a listing with missing credentials.
model = cancel_at([(providers, b"1\r"), (b"Back to providers", b"\x1b")])
assert "● List models with OPENAI_API_KEY".encode() in model, model
plan = cancel_at([(providers, b"4\r"), (b"Back to providers", b"\x1b")])
assert "● Sign in to ChatGPT".encode() in plan and b"Enter exact model ID" in plan
connections = cancel_at(exact + [(b"Add a named account", b"\x1b")])
assert checked + b"Terminal" in connections and connections.count(checked) == 1, connections
cancel_at([(b"Provider connection", b"2\r"),
           (b"Model ID (type to search)", b"\r"),
           (b"ANTHROPIC_API_KEY", b"\x1b")])

# Navigate the masked prompts only. Cancel before preparing or saving anything.
typed = b"local input\r"
# The interpreter used by setup can differ from this PTY driver.
host_review = json.loads(subprocess.check_output(["npm", "run", "--silent", "setup", "--", "--json"]))
target = host_review["services"].get("pythonArchitecture") or host_review["host"]["machine"]
intel = host_review["host"]["platform"] == "darwin" and target == "x86_64"
service = exact + [(b"Choose all connections", b"\r")]
address = [(b"Memory service", b"\r"), (b"Hindsight API URL", b"\r")] if intel else []
common = service + address + [
    (b"OPENAI_API_KEY", typed),
    (b"AGENT_DATA_API_KEY", typed),
]
search = cancel_at(common[:-1] + [(b"AGENT_DATA_API_KEY", b"\x1b")])
assert b"https://agent-data.motie.dev/" in search and b"charge" in search, search
review = cancel_at(common + [(b"Review your choices", b"\x1b")])
assert b"openai / gpt-4.1 (default reasoning)" in review
if intel:
    assert b"External Hindsight" in review and b"pg0-embedded==" in review
    assert b"hindsight-api==" not in review and b"CPU index" not in review
else:
    assert b"Local Hindsight" in review and b"CPU" in review
assert b"Connection     terminal" in review
for evidence in [b"Unsaved", b"Time zone", b"four hours", b"Existing schedules", b"mobile",
                 b"quiet checks", b"prompts", b"agent-data", b"Downloads", b"Change settings", b"View technical details"]:
    assert evidence in review, evidence
for detail in [b"Linq", b"adapter constructed", b"catalog entries", b"shared owner password", b"context tokens"]:
    assert detail not in review, detail
# The ordinary route reached review without a reasoning prompt. An override
# stays available without selecting the provider or entering the keys again.
override = cancel_at(common + [change, (b"Reasoning and model options", down + b"\r"),
                    (b"Reasoning (Eve setting)", b"low\r"), (b"Review your choices", b"\x1b")])
assert b"low reasoning" in override
details = cancel_at(common + [(b"Review your choices", down * 2 + b"\r"), (b"Back to review", b"\x1b")])
assert b"Checkout build inspection" in details and b"Credentials" in details

# Switch to an existing service without revealing its path.
path = [(b"Hindsight API URL", b"http://127.0.0.1:8888/private-path\r")]
external_steps = (service + [(b"Memory service", b"\r")] + path + common[-2:] if intel else
                  common + edit_memory + [(b"Memory service", down + b"\r")] + path)
review = cancel_at(external_steps + [(b"Review your choices", b"\x1b")])
assert b"External Hindsight" in review and b"hindsight-api==" not in review
assert b"pg0-embedded==" in review and b"HINDSIGHT_API_URL" in review

# A preconfigured URL can be external even before a mode has been saved.
existing = dict(os.environ, HINDSIGHT_API_URL="http://localhost:8888/private-path")
external = exact + [(b"Choose all connections", b"\r"), (b"Memory service", b"\r")]
_, review = wizard(external + [*common[-2:], (b"Review your choices", b"\r"),
                             (b"Approve these destinations", b"\x1b")], env=existing)
assert b"External Hindsight" in review and b"http://localhost:8888" in review
assert b"HINDSIGHT_API_URL" in review and b"HINDSIGHT_API_KEY" not in review

cloud = dict(os.environ, HINDSIGHT_API_URL="https://api.hindsight.vectorize.io")
cancel_at(external + [*common[-2:], (b"HINDSIGHT_API_KEY", b"\x1b")], env=cloud)

# A missing service prerequisite should leave memory editable before private entry.
blocked = dict(os.environ, JOBBER_HINDSIGHT_PYTHON=os.path.join(os.environ["HOME"], "missing", "python"))
review = cancel_at(service + address + [(b"Review your choices", b"\r"), (b"Change memory service", b"\x1b")], env=blocked)
assert b"Change memory service" in review
assert b"Save choices" not in review

# Gateway requires a different generation provider. Returning to the services
# question must still offer an existing Hindsight before asking for credentials.
gateway = [(b"Provider connection", b"3\r"), exact[1],
           (b"Exact model ID", b"openai/gpt-4.1\r"),
           (b"Choose all connections", b"\r"), (b"Memory service", b"\r")]
if intel:
    review = cancel_at(gateway + address + [(b"AI_GATEWAY_API_KEY", typed), (b"AGENT_DATA_API_KEY", typed),
                                             (b"Review your choices", b"\x1b")])
    assert b"gateway / openai/gpt-4.1" in review and b"External Hindsight" in review
else:
    back = cancel_at(gateway + [(b"Provider for memory generation", b"\r"), (b"Choose a number", b"5\r"),
                                (b"Use my existing Hindsight", b"\x1b")])
    assert b"Memory service" in back
    review = cancel_at(gateway + [(b"Provider for memory generation", b"3\r"),
                                  (b"AI_GATEWAY_API_KEY", typed), (b"AGENT_DATA_API_KEY", typed),
                                  (b"Review your choices", b"\x1b")])
    assert b"gateway / openai/gpt-4.1" in review and b"separate ChatGPT sign-in and plan permission" in review

# A custom endpoint from the shell also requires its key there. Keep review
# editable without requesting a key to save in the wrong place.
custom = dict(os.environ, OPENAI_BASE_URL="http://localhost:11434/v1")
review = cancel_at(common[:-2] + [(b"Review your choices", b"\r"), (b"Change memory service", b"\x1b")], env=custom)
assert b"localhost:11434" not in review
assert b"Change memory service" in review and b"Save choices" not in review

pinned = dict(os.environ, JOBBER_TIMEZONE="America/Chicago", JOBBER_HINDSIGHT_MODE="external")
review = cancel_at(exact + [(b"Choose all connections", b"\r"), *common[-2:], (b"Cancel setup", b"\x1b")], env=pinned)
assert b"America/Chicago" in review and b"JOBBER_TIMEZONE" in review and b"Change time zone" not in review
assert b"JOBBER_HINDSIGHT_MODE" in review

os.environ["JOBBER_HINDSIGHT_MODE"] = "external"
# A phone-only setup leads directly to the selected bot. Cancel before
# account verification. Linq software remains available on its own path.
bot_only = exact + [(b"Choose all connections", b" " + down * 2 + b" \r")]
mode = cancel_at(bot_only + [(b"Set up later", b"\x1b")])
assert "● Poll locally".encode() in mode
phone = cancel_at(bot_only + [(b"Receive messages on telegram", b"\r"), (b"JOBBER_TELEGRAM_BOT_TOKEN", typed),
                  *common[-2:], (b"Review your choices", b"\x1b")])
assert b"Connection     telegram" in phone and b"Check pairing" in phone
assert b"Connection     terminal" not in phone and b"Linq" not in phone

# Contact checks and the listener stay available when a line is selected.
# Removing the line must remove its draft downloads from the same review.
line = exact + [(b"Choose all connections", down + b" \r"), (b"Enter private details for linq", b"n"),
                *common[-2:], change, (b"Choose additional software for Linq", down * 4 + b"\r"),
                (b"Which features", b" " + down + b" \r")]
software = cancel_at(line + [(b"Review your choices", b"\x1b")])
assert b"Linq CLI" in software and b"local Linq listener" in software and b"shared Linq line" in software
without = cancel_at(line + channels + [(b"Choose all connections", down + b" \r"), (b"Review your choices", b"\x1b")])
# The terminal redraw still contains the row we just unchecked.
_, heading, review_after_removal = without.rpartition(b"Unsaved review")
assert heading and b"Connection     terminal" in review_after_removal
assert b"linq" not in review_after_removal.lower()

# A new named account and an explicit Terminal deselection survive a draft edit.
accounts = cancel_at(exact + [
    (b"Choose all connections", b" " + down * 3 + b" " + down * 2 + b" \r"),
    (b"Name a connection for", down * 2 + b"\r"),
    (b"Short name", b"work\r"),
    (b"mcp:work", b"\r"),
    *common[-2:],
    *channels,
    (b"Add a named account", b"\x1b"),
])
assert checked + b"mcp:work" in accounts and checked + b"Trusted assistant via MCP" in accounts
assert checked + b"Terminal" not in accounts

webhook = [(b"JOBBER_TELEGRAM_WEBHOOK_SECRET", typed), (b"JOBBER_TELEGRAM_WEBHOOK_URL", typed)]
# Reopen a checked bot, keep polling on Enter, switch to a webhook with
# the same token and finally defer it without removing the connection.
edit_bot = [*channels, (b"Choose all connections", b"\r")]
bot = b"Receive messages on telegram"
review = cancel_at(exact + [
    (b"Choose all connections", down * 2 + b" \r"),
    (bot, b"\r"),
    (b"JOBBER_TELEGRAM_BOT_TOKEN", typed),
    (b"OPENAI_API_KEY", typed),
    (b"AGENT_DATA_API_KEY", typed),
    *edit_bot, (bot, b"\r"),
    *edit_bot, (bot, down + b"\r"), *webhook,
    *edit_bot, (bot, down + b"\r"),
    (b"Review your choices", b"\x1b"),
])
assert b"Connection     telegram" in review and b"Set up later" in review
assert b"JOBBER_TELEGRAM_WEBHOOK" not in review and b"Verify this bot" not in review

for mode, extra in [(down, webhook), (b"", [])]:
    review = cancel_at(exact + [
        (b"Choose all connections", down * 2 + b" \r"),
        (b"Receive messages on telegram", mode + b"\r"),
        (b"JOBBER_TELEGRAM_BOT_TOKEN", typed),
        *extra,
        (b"OPENAI_API_KEY", typed),
        (b"AGENT_DATA_API_KEY", typed),
        *channels,
        (b"Choose all connections", down * 2 + b" \r"),
        (b"Review your choices", b"\x1b"),
    ])
    assert b"Connection     terminal" in review and b"Connection     telegram" not in review
