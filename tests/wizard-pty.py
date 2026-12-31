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


mark = b" \r"


def find_provider(name):
    return name + down + mark


openai = b"OpenAI (API key)"


def wizard(steps, *args, env=None, command=None, cwd=None, exit_code=1, chat=False, step_timeout=10):
    # Clack uses the terminal on stdin and stderr. A pipe alone bypasses setup.
    # https://docs.python.org/3/library/pty.html#pty.openpty
    master, slave = pty.openpty()
    # Python 3.9 lacks tcsetwinsize and an unsized PTY can wrap every character.
    # https://docs.python.org/3.9/library/fcntl.html#fcntl.ioctl
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, int((env or {}).get("COLUMNS", 80)), 0, 0))
    child = subprocess.Popen(command or ["npm", "run", "--silent", "setup", *args], cwd=cwd,
                             stdin=slave, stderr=slave, stdout=slave if chat else subprocess.PIPE, env=env)
    transcript = bytearray()
    try:
        for prompt, keys in steps:
            output = b""
            deadline = time.monotonic() + step_timeout
            # A heading and its prompt can arrive together or in separate reads.
            # https://docs.python.org/3.9/library/os.html#os.read
            markers = prompt if isinstance(prompt, tuple) else (prompt,)
            start = 0
            for marker in markers:
                while (position := output.find(marker, start)) < 0:
                    timeout = max(0, deadline - time.monotonic())
                    if not select.select([master], [], [], timeout)[0]:
                        raise AssertionError(f"Expected {marker!r}, saw {output[-200:]!r}")
                    chunk = os.read(master, 8192)
                    output += chunk
                    transcript.extend(chunk)
                start = position + len(marker)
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
if sys.argv[1:] == ["servers"]:
    # An exact ID is a local form input. No inference or inventory required.
    root = Path(os.environ["JOBBER_HOME"])
    custom = [(b"Model provider", find_provider(b"custom server")),
              (b"Server address", b"http://127.0.0.1:1/private-path/v1\r"),
              (b"Optional server key", b"local input\r"),
              (b"List models on this server", down + mark),
              (b"Exact model ID", b"gpt-oss:20b\r")]
    _, shown = wizard(custom + [(b"Memory service", b"\x1b")])
    assert b"Reading Custom" not in shown and not (root / ".env").exists()
    # The terminal can soft-wrap a long origin. Setup must not insert
    # a newline into the address when it is copied. Exit before lookup.
    origin = b"https://generativelanguage.googleapis.com"
    _, narrow = wizard([custom[0], (b"Server address", origin + b"/v1beta\r"),
                        (b"Optional server key", b"\x1b")], env=dict(os.environ, COLUMNS="32"))
    assert origin in narrow.rpartition(b"Server")[2] and b"/v1beta" not in narrow
    stopped = [(b"Model provider", find_provider(b"Ollama (Local")),
               (b"Server address", b"http://127.0.0.1:1/v1\r"),
               (b"Optional server key", b"\r"),
               (b"List models on this server", mark),
               (b"Retry models", mark), (b"Retry models", down * 2 + mark),
               (b"Server address", b"\x1b")]
    # A different server must never see the existing key, and Back must
    # restore the original destination for another visit to this provider.
    shell = dict(os.environ, JOBBER_CUSTOM_BASE_URL="http://localhost:1234/v1", JOBBER_CUSTOM_API_KEY="local input")
    _, shown = wizard(custom[:3] + [(b"Back to providers", up + mark),
                                    (b"Model provider", find_provider(b"custom server")),
                                    (b"Server address", b"\r"),
                                    (b"Use the existing key", b"\x1b")], env=shell, step_timeout=4)
    first, _, revisited = shown.rpartition(b"Model provider")
    assert b"Use the existing key" not in first and b"localhost:1234" in revisited
    _, shown = wizard(stopped)
    assert shown.count(b"Could not reach http://127.0.0.1:1") == 2
    assert b"ollama serve" in shown and b"No models found" not in shown
    assert not (root / ".env").exists()
    _, shown = wizard(custom + [(b"Save and finish later", up + mark),
                                 (b"Approve these destinations", b"y")], exit_code=0)
    assert b"Reading Custom" not in shown
    saved = json.loads((root / "config.json").read_text())
    assert saved["models"]["main"]["provider"] == "custom" and saved["hindsight"]["provider"] == "custom"
    assert "private-path" not in str(saved) and "local input" not in str(saved)
    server = (root / ".env").read_text()
    assert "127.0.0.1:1/private-path/v1" in server and "local input" in server
    sys.exit(0)

if sys.argv[1:] == ["provider"]:
    for columns in ("60", "80"):
        _, shown = wizard([(b"Model provider", b"\r"), (b"Press Space", b"gro"),
                           ((b"Groq", b"xAI Grok"), b"kz"), (b"No matching providers.", down + b"\r"),
                           (b"Press Space", b"\x7f" + down + mark),
                           (b"xAI Grok API key", b"\x1b")], env=dict(os.environ, COLUMNS=columns, NO_COLOR="1"))
        assert "── Model provider ".ljust(55, "─").encode() in shown and b"Enter Continue to API access" in shown
        assert "› ○ Alibaba".encode() in shown and "● xAI Grok".encode() in shown
        assert b"Enter a model ID" not in shown and b"Reading" not in shown
        assert b"Groq API key" not in shown and b"Checking ChatGPT sign-in" not in shown
    _, accessible = wizard([(b"Model provider", b"gemiz"), (b"No matching providers.", b"\x15anthropic"),
                            (b"results", down + b" "), (b"Selected", b"\x1b")],
                           env=dict(os.environ, COLUMNS="60", NO_COLOR="1", ACCESSIBLE="1"))
    assert b"Anthropic" in accessible and b"\x1b[" not in accessible
    sys.exit(0)

if sys.argv[1:] == ["cloud"]:
    # Empty HOME, no cloud account or fabricated list. Ask the SDK for a
    # missing profile twice, then save only an explicit offline selection.
    root = Path(os.environ["JOBBER_HOME"])
    profile = [(b"Model provider", find_provider(b"Amazon Bedrock (AWS profile)")),
               (b"Which AWS profile", b"\r"), (b"AWS region", b"\r")]
    env = dict(os.environ, AWS_PROFILE="default", AWS_DEFAULT_REGION="us-west-2", AWS_EC2_METADATA_DISABLED="true",
               AWS_SESSION_TOKEN="local input", AWS_BEARER_TOKEN_BEDROCK="local input", GOOGLE_APPLICATION_CREDENTIALS="/private-path")
    _, shown = wizard(profile + [(b"Retry models with AWS profile", mark),
                                 (b"Retry models with AWS profile", up + mark),
                                 (b"Model provider", b"\x1b")], env=env)
    assert b"aws sso login" not in shown and shown.count(b"Reading Amazon Bedrock") == 2
    assert b"AWS profile missing" in shown and b"us-west-2" in shown and not root.exists()
    vertex = [(b"Model provider", find_provider(b"Google Vertex AI (Google Cloud credentials)")),
              (b"Google Cloud project", b"my-project\r"), (b"Vertex location", b"global\r")]
    _, shown = wizard(vertex + [(b"Check the file selected by GOOGLE_APPLICATION_CREDENTIALS", b"\x1b")], env=env)
    assert b"gcloud auth" not in shown and not root.exists()
    # Use a relative gcloud directory and a missing explicit ADC file.
    # The latter stops resolution locally before any account request.
    directory = Path(env["HOME"]) / "gcloud"
    directory.mkdir()
    vertex_root = Path(env["HOME"]) / "vertex"
    _, shown = wizard(vertex + [(b"Retry models with Google Cloud credentials", down + mark),
                                (b"Exact model ID", b"gemini-2.5-flash\r"),
                                (b"Save and finish later", up + mark)],
                      env=dict(env, JOBBER_HOME=str(vertex_root), CLOUDSDK_CONFIG=os.path.relpath(directory)), exit_code=0)
    assert b"gcloud auth" not in shown
    saved = (vertex_root / ".env").read_text()
    assert "CLOUDSDK_CONFIG=" in saved and str(directory) in saved
    _, shown = wizard([(b"Model provider", find_provider(b"Azure OpenAI (Deployment API key)")),
                       (b"Azure OpenAI resource name", b"\r"), (b"Azure OpenAI API key", b"local input\r"),
                       (b"Enter a model ID", mark), (b"Exact model ID", b"o3-mini\r"), (b"Memory service", b"\x1b")],
                      env=dict(env, AZURE_RESOURCE_NAME="your-resource-name"))
    assert b"Reading Azure" not in shown and not root.exists()
    # Selecting a memory-only cloud key must leave the terminal grant alone.
    memory_root = Path(env["HOME"]) / "memory"
    chat = [(b"Model provider", find_provider(b"Azure OpenAI (Deployment API key)")),
            (b"Azure OpenAI resource name", b"your-resource-name\r"),
            (b"Azure OpenAI API key", b"chat entry\r"),
            (b"Enter a model ID", mark), (b"Exact model ID", b"o3-mini\r"),
            (b"Memory service", down * 2 + mark)]
    _, shown = wizard(chat + [(b"Provider for memory generation", find_provider(b"Amazon Bedrock (API key)")),
                              (b"Save and finish later", up + mark), (b"AWS region", b"\r"),
                              (b"  Amazon Bedrock API key", b"memory entry\r")],
                      env=dict(env, JOBBER_HOME=str(memory_root)), exit_code=0, step_timeout=4)
    assert shown.count(b"Enter a long-term Bedrock API key") == 1
    saved = (memory_root / ".env").read_text()
    assert "JOBBER_MEMORY_AWS_BEARER_TOKEN_BEDROCK=" in saved and "memory entry" in saved
    assert "\nAWS_BEARER_TOKEN_BEDROCK=" not in saved and "local input" not in saved
    cloud_root = Path(env["HOME"]) / "cloud"
    _, shown = wizard(chat + [(b"Provider for memory generation", find_provider(b"Amazon Bedrock (AWS profile)")),
                              (b"Save and finish later", up + mark), (b"Which AWS profile", b"\r"), (b"AWS region", b"\r"),
                              (b"Approve these destinations", b"y")],
                      env=dict(env, JOBBER_HOME=str(cloud_root), AWS_ENDPOINT_URL="http://localhost:8889",
                               AWS_ENDPOINT_URL_BEDROCK_RUNTIME="http://localhost:8890"), exit_code=0, step_timeout=4)
    assert b"JOBBER_MEMORY_AWS_ENDPOINT_URL_BEDROCK_RUNTIME" in shown and b"localhost:" not in shown
    saved = (cloud_root / ".env").read_text()
    for field in ["AWS_PROFILE", "AWS_REGION", "AWS_ENDPOINT_URL", "AWS_ENDPOINT_URL_BEDROCK_RUNTIME"]:
        assert f"JOBBER_MEMORY_{field}=" in saved
    assert "AWS_BEARER_TOKEN_BEDROCK" not in saved and "local input" not in saved
    _, shown = wizard(profile + [(b"Retry models with AWS profile", down + mark),
                                 (b"Exact model ID", b"openai.gpt-oss-120b-1:0\r"),
                                 (b"Save and finish later", up + mark)], env=env, exit_code=0)
    saved = (root / ".env").read_text()
    assert "AWS_PROFILE=" in saved and "AWS_REGION=" in saved and "local input" not in saved
    assert "AWS_SESSION_TOKEN" not in saved and "GOOGLE_APPLICATION_CREDENTIALS" not in saved
    assert json.loads((root / "config.json").read_text())["models"]["main"]["provider"] == "bedrock"
    sys.exit(0)

if sys.argv[1:] == ["models"]:
    for columns in ("60", "80"):
        _, shown = wizard([(b"Model provider", find_provider(b"Anthropic")), (b"Anthropic API key", b"local input\r"),
                           (b"Browse dated", down * 2 + b" \r"), (b"Type to search", b"\r"),
                           (b"Press Space", b"Claude Sonnet 5"), (b"Space types", down + b" "),
                           ("● Claude Sonnet 5".encode(), b"z\r"), (b"Press Space", b"\x1b")],
                          env=dict(os.environ, COLUMNS=columns, NO_COLOR="1"))
        assert "› ○ Claude Sonnet 5 (Eve default)".encode() in shown
        assert b"Enter a model ID" in shown and shown.count(b"Reading Anthropic") == 1
        assert b"Memory service" not in shown
    # GPT-5.4 Pro supports chat tools without native schema on the direct
    # OpenAI route. Exercise the real backup and the same model both ways.
    browse = [(b"Model provider", find_provider(openai)), (b"OpenAI API key", b"local input\r"),
              (b"Browse dated", down * 2 + mark), (b"Chat model", b"gpt-5.4-pro")]
    _, broad = wizard(browse + [(b"No matching models.", down * 2 + mark),
                                (b"All models", b"gpt-5.4-pro" + down),
                                (b"GPT-5.4 Pro", b"\x1b")])
    assert b"No structured output for quick review" in broad and broad.count(b"Reading OpenAI") == 1
    _, chat = wizard(browse + [(b"GPT-5.4 Pro", down + mark), (b"Memory service", b"\x1b")],
                     env=dict(os.environ, JOBBER_QUICK_MODEL="gpt-4.1"))
    assert b"No structured output for quick review" not in chat and chat.count(b"Reading OpenAI") == 1
    sys.exit(0)

if sys.argv[1:] == ["first"]:
    root = Path(os.environ["JOBBER_HOME"])
    opened = [(b"Model provider", find_provider(openai)), (b"OpenAI API key", b"local input\r"),
              (b"Enter a model ID", down + b" \r"), (b"Exact model ID", b"gpt-4.1\r")]
    _, result = wizard(opened + [(b"Save and finish later", up + b" \r")], exit_code=0)
    assert b"Checking agent-data access" not in result and b"Start Jobber when" not in result
    assert b"Save settings and install Hindsight locally" in result
    assert b"Settings saved" in result and b"Building Jobber" not in result
    saved = json.loads((root / "config.json").read_text())
    assert "connections" not in saved and "login" not in saved and saved["checklistPending"] is True
    assert saved["hindsight"]["provider"] == "openai" and saved["models"]["main"]["model"] == "gpt-4.1"
    assert not (root / "runtime.json").exists()
    _, resumed = wizard([(b"install Hindsight locally", b"\x1b")])
    assert b"Model provider" not in resumed and b"Checking agent-data access" not in resumed
    checked = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "setup", "--json", "--start"]))
    assert checked["missing"] == ["AGENT_DATA_API_KEY"] and "start" not in checked["completed"]
    # A contributor can supply a key separately. That does not answer the checklist.
    command = ["node", "scripts/jobber.mjs"]
    env = dict(os.environ, AGENT_DATA_API_KEY="local input")
    blocked = subprocess.run(command + ["start"], env=env, capture_output=True)
    assert blocked.returncode == 1 and b"checklist" in blocked.stderr and b"setup" in blocked.stderr
    report = json.loads(subprocess.check_output(command + ["setup", "--json", "--start"], env=env))
    assert report["status"] == "needs-preparation" and "checklist" in report["next"]
    assert not (root / "runtime.json").exists()
    sys.exit(0)

if sys.argv[1:] == ["chat"]:
    _, opened = wizard([(b"end a message", b"/exit\r")], command=["node", "scripts/jobber.mjs", "connect"],
                       exit_code=0, chat=True)
    assert opened.count(b"Jobber session ") == 1 and b"No model input recorded" in opened
    sys.exit(0)
# Run in a second terminal during a managed launch. See docs/install-checks.md.
if sys.argv[1:] == ["starting"]:
    current = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    assert current["state"] == "starting" and "Wait" in current["next"]
    assert "dailyWakeUp" not in current and "startingProcess" not in current
    assert "Connection refused" not in json.dumps(current) and "stop" not in current["next"]
    chat = subprocess.run(["node", "scripts/jobber.mjs", "connect"], capture_output=True, text=True)
    assert chat.returncode == 1 and chat.stderr.strip() == current["next"]
    _, result = wizard([(b"Check live services", b"y")], chat=True)
    assert b"Jobber is starting" in result and b"Wait" in result
    assert b"heartbeat" not in result and b"stop" not in result and b"Jobber session " not in result
    sys.exit(0)
if sys.argv[1:] == ["running"]:
    current = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    accounts = [item for item in current["connections"] if item["channel"] != "terminal"]
    check = [(b"Check live services", b"y")]
    menu = b"Finish a connection"
    later = [(menu, up + mark)] if accounts else []
    _, result = wizard(check + later, exit_code=0, step_timeout=90)
    for evidence in [b"Jobber is running", b"Heartbeat  active", b"Next run", b"Stop background work"]:
        assert evidence in result, evidence
    assert b"Building Jobber" not in result and b"Choose all connections" not in result
    assert (b"fresh terminal" in result) == (not accounts) and b"Open Terminal now?" not in result
    assert b"Jobber session " not in result

    _, reopened = wizard(check + later, exit_code=0, chat=True, step_timeout=90)
    assert b"Jobber session " not in reopened and b"Open Terminal now?" not in reopened
    assert (b"Open a new chat with" in reopened) == (not accounts) and b"redirecting" not in reopened

    for index, item in enumerate(accounts):
        if item["channel"] not in ("telegram", "linq"):
            continue
        # The managed check selects only deferred accounts without any provider inputs.
        assert item["conversation"] == "setup needed"
        heading = b"Finish Telegram setup" if item["channel"] == "telegram" else b"Finish Linq setup"
        details = [(menu, down * index + mark), (heading, mark),
                   (heading, down + mark)]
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
        first_mcp = True
        for index, item in clients:
            steps.append((menu, down * index + mark))
            if item["channel"] == "mcp":
                steps += [(b"Which instructions would you like?", b"\r"),
                          (b"Finish connecting your MCP app", down + mark)]
                steps.append((b"Assistant access is still unverified", b""))
                if first_mcp:
                    for guide in range(1, 6):
                        steps += [(b"Finish connecting your MCP app", up * 2 + mark),
                                  (b"Which instructions would you like?", down * guide + b"\r")]
                    first_mcp = False
            steps.append((b"Finish connecting your " + (b"MCP" if item["channel"] == "mcp" else b"A2A") + b" app", up + mark))
        _, help_text = wizard(steps + later, exit_code=0)
        assert b"Refresh Jobber" in help_text and b"Finish connecting in your assistant" in help_text
        assert b"shared owner" in help_text and b"separate receiver" in help_text
        assert b"Building Jobber" not in help_text and b"Jobber session " not in help_text
        for _, item in clients:
            assert item["url"].encode() in help_text
            if item["channel"] == "mcp":
                for label in [b"OpenClaw", b"Hermes", b"Claude Code", b"Codex", b"OpenCode", b"Other MCP app",
                              b"Streamable HTTP", b"agent_send", b"JOBBER_MCP_AUTHORIZATION", b"--no-probe",
                              b"hermes -p NAME mcp test jobber", b"npm run setup:claude", b"env_http_headers",
                              b"opencode mcp list", b"private HTTP Basic credential", b"Assistant access is still unverified"]:
                    assert label in help_text
            else:
                assert b"A2A 1.0 over JSON-RPC 2.0" in help_text and b"/eve/v1/a2a" in help_text and b"push" in help_text
    sys.exit(0)
provider = b"Model provider"
optional = b"What would you like to connect?"
finish = b"Review or change settings"
cancel = (finish, b"\x1b")
change = (finish, down + b"\r")
channels = [change, (b"Change connections", down * 2 + b"\r")]
later = (b"Save and finish later", down * 2 + b"\r")
typed = b"local input\r"
enter_id = [(b"Enter a model ID", down + mark), (b"Exact model ID", b"gpt-4.1\r")]
direct = [(provider, find_provider(openai)), (b"OpenAI API key", typed), *enter_id]
skip = (optional, b"\r")
offline = (b"Continue unchecked", down + mark)
search_key = [(b"agent-data API key", typed), offline]
existing = [(provider, find_provider(openai)), (b"Use your existing OpenAI API key?", b"\r"), *enter_id]
reuse = [(b"Use your existing agent-data API key?", b"\r"), offline]
offer = [(b"Choose a number:", b"1\r")]

claude = (optional, down * 4 + mark)
if sys.argv[1:] == ["phone-reuse"]:
    # An unused terminal input must never trigger provider discovery.
    _, shown = wizard(direct + [(b"agent-data API key", typed), (b"Continue unchecked", b"\r"),
        (b"Press Space", down + mark), (optional, b" " + down + mark),
        (b"Check assigned numbers with Linq", b"\r"), (b"Press Space", down * 2 + mark),
        (b"How would you like to receive messages?", b"\r"), (b"Use it", b"\r"),
        (b"Press Space", down + mark), later], exit_code=0,
        env=dict(os.environ, LINQ_API_KEY="local input", JOBBER_TELEGRAM_BOT_TOKEN="local input"))
    assert shown.count(b"Checking agent-data access") == 1
    assert b"Finding your Linq numbers" not in shown and b"Checking Telegram" not in shown
    assert b"Finish Linq setup later" in shown and b"Finish Telegram setup later" in shown
    sys.exit(0)

if sys.argv[1:] == ["mixed-defer"]:
    # Block the bot locally and defer. Neither key order authorizes a client.
    for index, sequence in enumerate([down + b" " + down * 3 + mark, down * 4 + b" " + up * 3 + mark,
                                      down * 4 + b" " + up * 3 + b" " + up + mark]):
        home = Path(os.environ["JOBBER_HOME"]) / str(index)
        steps = direct + search_key + [(optional, sequence)]
        if index == 2:
            steps.append((b"Linq API token", b"\r"))
        _, shown = wizard(steps + [(b"How would you like to receive messages?", b"\r"),
                         (b"Telegram bot token", typed), (b"Enter a different bot token", down + mark),
                         (b"Connect without the skill", down * 2 + mark), later],
                         env=dict(os.environ, JOBBER_HOME=str(home), COLUMNS="60" if index else "80"), exit_code=0)
        order = [b"Setup order   "]
        if index == 2:
            order += [b"Connect Linq", b"Finish Linq setup later."]
        order += [b"How would you like to receive messages?", b"Check the BotFather token",
                  b"Finish Telegram setup later.", b"Connect Claude Code", b"Save and finish later"]
        assert [shown.index(label) for label in order] == sorted(shown.index(label) for label in order)
        assert "Telegram → Claude Code".encode() in b" ".join(shown.split()) and b"Start within five minutes" not in shown
        assert b"Jobber added" not in shown and not (home / "runtime.json").exists()
        settings = json.loads((home / "config.json").read_text())
        assert [item["id"] for item in settings["connections"]] == ["terminal"] + (["linq"] if index == 2 else []) + ["telegram", "mcp:claude"]
        assert settings["connections"][-1]["assistant"]["deferred"]
        assert "telegram" not in settings["connections"][-2] and settings["connections"][-2]["deferred"]
        assert b"TELEGRAM" not in (home / ".env").read_bytes()
    home = Path(os.environ["JOBBER_HOME"]) / "profiles"
    # Clack redraws the submitted OpenClaw question before Hermes is ready.
    # See text() in https://unpkg.com/@clack/prompts@1.9.0/dist/index.mjs
    _, shown = wizard(direct + search_key + [(optional, down * 3 + b" " + up + mark),
                      ((b"Connect OpenClaw", b"Local profile ID"), b"\r"),
                      ((b"Connect Hermes", b"Local profile ID"), b"\r"), later],
                      env=dict(os.environ, JOBBER_HOME=str(home)), exit_code=0)
    assert shown.index(b"Connect OpenClaw") < shown.index(b"Connect Hermes")
    assert b"Connect without the skill" not in shown
    choices = json.loads((home / "config.json").read_text())["connections"][1:]
    assert [item["assistant"] for item in choices] == [dict(app=app, deferred=True) for app in ("openclaw", "hermes")]
    sys.exit(0)

if sys.argv[1:] == ["assistant-defer"]:
    root = Path(os.environ["JOBBER_HOME"])
    env = dict(os.environ, JOBBER_HINDSIGHT_MODE="external", COLUMNS=os.environ.get("COLUMNS", "60"), NO_COLOR="1")
    _, shown = wizard(direct + search_key + [claude, (b"Connect without the skill", b"\r"), (b"Press Space", down * 2 + mark), later],
                      env=env, exit_code=0)
    order = [optional, b"Messaging", b"Assistants", b"Connect Claude Code", b"all your Claude Code projects",
             b"Connect without the skill", b"Save and finish later"]
    assert [shown.index(label) for label in order] == sorted(shown.index(label) for label in order)
    # Static guidance and the active Clack frame share one boundary.
    access = shown.replace(b"\r", b"").split(b"Connect Claude Code", 1)[1]
    assert b"all your Claude Code projects.\n\nUser settings" in access
    assert b"\n\nClaude saves a copy" in access
    assert "instructions.\n\n── Claude Code access".encode() in access.replace(b"\x1b[?25l", b"")
    if os.environ.get("ACCESSIBLE"):
        assert b"Claude Code   Selected" in shown
    else:
        assert "› □ iMessage".encode() in shown and "› ■ Claude Code".encode() in shown
    settings = json.loads((root / "config.json").read_text())
    assert "checklistPending" not in settings
    assert [item["id"] for item in settings["connections"]] == ["terminal", "mcp:claude"]
    assert settings["connections"][1]["assistant"]["deferred"]
    assert not (root / "runtime.json").exists()
    assert b"Jobber added" not in shown and b"Starting Jobber" not in shown
    sys.exit(0)

if sys.argv[1:] in (["client-scope"], ["phone-return"], ["mixed-first"], ["mixed-return"], ["coding-clients"], ["profile-clients"], ["shared-clients"], ["manual-clients"], ["assistant-existing"], ["assistant-first"], ["assistant-resume"], ["assistant-edited"], ["assistant-add"], ["assistant-stopped"]):
    # Exercise only disposable profiles within the dedicated QA root.
    qa = Path(os.environ["JOBBER_TEST_ASSISTANTS"]).resolve(strict=True)
    for key in ("HOME", "JOBBER_HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_CONFIG_HOME",
                "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "OPENCLAW_HOME", "OPENCLAW_STATE_DIR",
                "OPENCLAW_CONFIG_PATH", "HERMES_HOME", "HERMES_REAL_HOME", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR"):
        if key in os.environ or key in ("HOME", "JOBBER_HOME", "CLAUDE_CONFIG_DIR"):
            path = Path(os.environ[key])
            if not path.is_absolute() or qa not in path.resolve().parents:
                raise RuntimeError(f"{key} is outside JOBBER_TEST_ASSISTANTS.")
    if any(os.environ.get(key) for key in ("OPENCODE_CONFIG_CONTENT", "OPENCLAW_GATEWAY_URL", "HERMES_CONTAINER", "OPENCLAW_CONTAINER")):
        raise RuntimeError("Use local, unmodified QA profiles.")
    client_home = Path(os.environ["HOME"])
    for path in (client_home / ".codex", client_home / ".config/opencode", client_home / ".agents",
                 client_home / ".openclaw", client_home / ".openclaw-mixed", client_home / ".hermes/profiles/mixed",
                 client_home / ".hermes/profiles/shared"):
        if qa not in path.resolve().parents:
            raise RuntimeError("The selected client resolves outside JOBBER_TEST_ASSISTANTS.")

if sys.argv[1:] == ["client-scope"]:
    sys.exit(0)

if sys.argv[1:] == ["manual-clients"]:
    private = Path(os.environ["JOBBER_HOME"])
    credential = json.loads((private / "connection.json").read_text())["password"]
    original = (private / "runtime.json").read_bytes()
    steps = [(b"Check live services", b"n")] + channels + [
        (optional, up * 2 + b" " + up + mark), (b"Save settings and check live services", b"\r"),
        (b"Finish connecting your MCP app", down + mark), (b"Finish connecting your A2A app", down + mark)]
    previous = json.loads((private / "config.json").read_text())["connections"]
    if [item["id"] for item in previous[-2:]] == ["mcp", "a2a"]:
        menu = b"Finish a connection"
        steps = [(b"Check live services", b"y"), (menu, b"\r"), (b"Press Space", up * 3 + mark),
                 (b"Refresh Jobber", mark), (b"Assistant access is still unverified", b""), steps[-2],
                 (menu, up * 2 + mark), steps[-1], (menu, up + mark)]
    _, shown = wizard(steps, exit_code=0, step_timeout=15)
    evidence = [b"Streamable HTTP at ", b"Finish connecting your MCP app",
                b"Read the public Agent Card without credentials", b"A2A 1.0 over JSON-RPC 2.0",
                b"A2A-Version: 1.0", b"Finish connecting your A2A app"]
    assert [shown.index(item) for item in evidence] == sorted(shown.index(item) for item in evidence)
    assert b"Which instructions" not in shown and b"Help me get started." not in shown
    assert b"Open a new chat" not in shown and b"A2A app" in shown.split(b"Stop background work")[-1]
    assert credential.encode() not in shown and original == (private / "runtime.json").read_bytes()
    assert all(item["assistant"]["deferred"] for item in json.loads((private / "config.json").read_text())["connections"][-2:])
    print("Other MCP and A2A received only their own verified directions. No invitation or restart.")
    sys.exit(0)

if sys.argv[1:] == ["shared-clients"]:
    # After manual-clients. Start with an unused local default OpenClaw
    # profile and Hermes "shared" using ~/.agents/skills in external_dirs.
    private = Path(os.environ["JOBBER_HOME"])
    home = Path(os.environ["HOME"])
    credential = json.loads((private / "connection.json").read_text())["password"]
    stable = [private / "runtime.json", private / "connection.json", home / ".agents/skills/jobber/SKILL.md"]
    start = [(p.stat().st_mtime_ns, p.read_bytes()) for p in stable]
    for index, name, profile in [(2, b"personal", b"default"), (3, b"shared", b"shared")]:
        previous = json.loads((private / "config.json").read_text())["connections"]
        steps = [(b"Check live services", b"n")] + channels + [
            (optional, up + mark), (b"Name a connection for", down * index + mark),
            (b"Short name", name + b"\r"), (b"mcp:" + name, b"\r"),
            (b"Local profile ID", profile + b"\r"), (b"Connect without the skill", mark),
            (b"Save settings and check live services", b"\r")]
        if index == 3:
            steps.append((b"Continue without the skill", down + mark))
        _, shown = wizard(steps, exit_code=0, step_timeout=45)
        assert credential.encode() not in shown and shown.rstrip().endswith(b"Help me get started.")
        assert b"Jobber added to " in shown
        assert (b"Jobber skill already installed" if index == 2 else b"hermes -p shared skills list") in shown
        current = json.loads((private / "config.json").read_text())["connections"]
        assert current[:-1] == previous and current[-1]["assistant"]["skill"] == (index == 2)
    assert start == [(p.stat().st_mtime_ns, p.read_bytes()) for p in stable]
    assert not (home / ".openclaw/workspace/skills/jobber").exists()
    assert not (home / ".hermes/profiles/shared/skills/jobber").exists()
    print("Default OpenClaw reused the shared skill. Hermes preserved its alternate skill directory. Prior connections unchanged.")
    sys.exit(0)

if sys.argv[1:] == ["profile-clients"]:
    # Run after coding-clients with native private profiles named mixed.
    import base64
    home = Path(os.environ["HOME"])
    private = Path(os.environ["JOBBER_HOME"])
    profiles = [home / ".openclaw-mixed", home / ".hermes/profiles/mixed"]
    def facts(paths):
        return [(p.stat().st_mtime_ns, p.read_bytes()) for p in paths]
    stable = [private / "runtime.json", private / "connection.json", Path(".output/jobber-config.json")]
    original = facts(stable)
    credential = json.loads((private / "connection.json").read_text())["password"]
    header = b"Basic " + base64.b64encode(("jobber-local:" + credential).encode())
    profile_step = (b"Local profile ID", b"mixed\r")
    steps = [(b"Check live services", b"n")] + channels + [
        (optional, down * 2 + b" " + up + mark), profile_step, (b"Connect without the skill", down + mark),
        (b"Save settings and check live services", b"\r"), profile_step, (b"Connect without the skill", mark)]
    _, shown = wizard(steps, exit_code=0, step_timeout=25)
    order = [b"Connect OpenClaw", b"Save settings and check live services", b"Jobber added to OpenClaw",
             b"Connect Hermes", b"Jobber added to Hermes", b"Jobber skill installed", b"Open a new OpenClaw or Hermes session"]
    assert [shown.index(item) for item in order] == sorted(shown.index(item) for item in order)
    assert shown.count(b"Help me get started.") == 1 and shown.rstrip().endswith(b"Help me get started.")
    assert credential.encode() not in shown and header not in shown and b"Building Jobber" not in shown
    for folder in profiles:
        assert (folder / ".env").read_bytes().count(header) == 1
    configs = [profiles[0] / "openclaw.json", profiles[1] / "config.yaml"]
    for path in configs:
        assert b"$" + b"{JOBBER_MCP_AUTHORIZATION}" in path.read_bytes() and header not in path.read_bytes()
    assert not (profiles[0] / "workspace/skills/jobber").exists()
    skill = profiles[1] / "skills/jobber/SKILL.md"
    assert skill.read_bytes() == Path("skills/jobber/SKILL.md").read_bytes()
    paths = configs + [folder / ".env" for folder in profiles] + [skill]
    saved = facts(paths)
    for index, label in [(4, b"OpenClaw"), (5, b"Hermes")]:
        _, repeat = wizard([(b"Check live services", b"y"), (b"Finish a connection", down * index + mark)],
                           exit_code=0, step_timeout=40)
        assert b"already saved in " + label in repeat and b"Connect without the skill" not in repeat
        assert header not in repeat and credential.encode() not in repeat
    assert original == facts(stable) and saved == facts(paths)
    print("OpenClaw and Hermes saved literal references in named profiles. Connection alone and optional skill verified. Live service files unchanged.")
    sys.exit(0)

if sys.argv[1:] == ["coding-clients"]:
    # Run after mixed-first in an isolated shell with network-denied
    # Codex and OpenCode binaries. These two apps share a caller skill.
    import base64
    home = Path(os.environ["HOME"])
    private = Path(os.environ["JOBBER_HOME"])
    def facts(paths):
        return [(p.stat().st_mtime_ns, p.read_bytes()) for p in paths]
    stable = [private / "runtime.json", private / "connection.json", Path(".output/jobber-config.json")]
    original = facts(stable)
    current = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    assert current["state"] == "ready" and not current["pendingBuild"]
    url = current["eve"]["url"] + "/eve/v1/mcp"
    credential = json.loads((private / "connection.json").read_text())["password"]
    header = b"Basic " + base64.b64encode(("jobber-local:" + credential).encode())
    steps = [(b"Check live services", b"n")] + channels + [
        (optional, down * 4 + b" " + up + mark), (b"Connect without the skill", mark),
        (b"Save settings and check live services", b"\r"), (b"Connect without the skill", mark)]
    _, shown = wizard(steps, exit_code=0, step_timeout=40)
    order = [b"Connect Codex", b"Save settings and check live services", b"Jobber added to Codex",
             b"Jobber skill installed", b"Connect OpenCode", b"Jobber added to OpenCode",
             b"Jobber skill already installed", b"Open a new Codex or OpenCode session"]
    assert [shown.index(item) for item in order] == sorted(shown.index(item) for item in order)
    assert shown.count(b"Help me get started.") == 1 and shown.rstrip().endswith(b"Help me get started.")
    assert credential.encode() not in shown and header not in shown and b"Building Jobber" not in shown
    codex = json.loads(subprocess.check_output(["codex", "mcp", "get", "jobber", "--json"], cwd=home))
    assert codex["transport"]["url"] == url and codex["transport"]["http_headers"]["Authorization"].encode() == header
    opencode = home / ".config/opencode"
    entry = json.loads((opencode / "opencode.json").read_text())["mcp"]["servers"]["jobber"]
    assert entry["url"] == url and entry["oauth"] is False and entry["headers"]["Authorization"] == "{file:jobber.auth}"
    assert (opencode / "jobber.auth").read_bytes().strip() == header
    shared = home / ".agents/skills/jobber/SKILL.md"
    assert shared.read_bytes() == Path("skills/jobber/SKILL.md").read_bytes()
    assert not (opencode / "skills/jobber").exists()
    paths = [opencode / "jobber.auth", opencode / "opencode.json", home / ".codex/config.toml", shared]
    saved = facts(paths)
    for index, label in [(2, b"Codex"), (3, b"OpenCode")]:
        _, repeat = wizard([(b"Check live services", b"y"), (b"Finish a connection", down * index + mark)],
                           exit_code=0, step_timeout=40)
        assert b"already saved in " + label in repeat and b"Connect without the skill" not in repeat
        assert header not in repeat and credential.encode() not in repeat
    assert original == facts(stable) and saved == facts(paths)
    print("Codex and OpenCode saved. Shared caller reused. Single invitation last. Repeated visits preserved client, build and service files.")
    sys.exit(0)

if sys.argv[1:] == ["phone-return"]:
    # A running, isolated checkout with one unfinished Telegram account.
    root = Path(os.environ["JOBBER_HOME"])
    current = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    assert current["state"] == "ready"
    bot, = [c for c in current["connections"] if c["channel"] != "terminal"]
    assert bot["id"] == "telegram" and bot["conversation"] == "setup needed"
    config = root / "config.json"
    def facts(path):
        return path.stat().st_mtime_ns, path.read_bytes()
    stable = [root / "runtime.json", root / "connection.json", root / ".env", Path(".output/jobber-config.json")]
    previous = [facts(p) for p in stable]
    steps = [(b"Check live services", b"y"), (b"Finish a connection", b"\r"), (b"Press Space", mark)]
    before = facts(config)
    _, cancelled = wizard(steps + [(b"Set up this account", b"\x1b")])
    assert b"Jobber remains running" in cancelled and before == facts(config)
    for attempt in range(2):
        _, shown = wizard(steps + [(b"Finish this connection later", down * 2 + mark),
                          (b"Finish a connection", up + mark)], chat=True, exit_code=0)
        assert b"Jobber session " not in shown and b"Open a new chat" not in shown
        assert b"Telegram" in shown.split(b"Stop background work")[-1] and b"https://t.me/" not in shown
        assert json.loads(config.read_text())["connections"][-1]["deferred"]
        if attempt or bot.get("deferred"):
            assert before == facts(config)
        before = facts(config)
    after = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    assert after["connections"][-1]["deferred"] and not after["pendingBuild"]
    assert previous == [facts(p) for p in stable]
    print("Pending phone retained, cancellation unchanged, deferral saved once. Final action stays with Telegram.")
    sys.exit(0)

if sys.argv[1:] == ["mixed-return"]:
    # Start mixed-first before this check. Leave the service and the
    # earlier registration alone on both cancellation and deferral.
    home = Path(os.environ["JOBBER_HOME"])
    user = Path(os.environ["CLAUDE_CONFIG_DIR"]) / ".claude.json"
    files = [home / name for name in ("runtime.json", "connection.json", "config.json", ".env")] + [user]
    before = [(path.stat().st_mtime_ns, path.read_bytes()) for path in files]
    steps = [(b"Check live services", b"y"), (b"Finish a connection", mark),
             (b"Set up this account", up + mark)]
    _, stopped = wizard(steps + [(b"How would you like to receive messages?", b"\x1b")], step_timeout=20)
    assert b"Jobber remains running" in stopped
    _, deferred = wizard(steps + [(b"How would you like to receive messages?", down * 2 + b"\r"),
                         (b"Finish a connection", up + mark)], step_timeout=20, exit_code=0)
    assert b"Finish Telegram setup later." in deferred and b"Connect Claude Code" not in deferred
    assert before == [(path.stat().st_mtime_ns, path.read_bytes()) for path in files]
    print("Cancelled and deferred Telegram on live return. Registration, service receipt, settings and credentials unchanged.")
    sys.exit(0)

if sys.argv[1:] == ["assistant-stopped"]:
    # Start a stopped installation to set up another app. No previously
    # saved assistant is a request to inspect or modify its client.
    root = Path(os.environ["JOBBER_HOME"])
    user = Path(os.environ["CLAUDE_CONFIG_DIR"]) / ".claude.json"
    original = (user.stat().st_mtime_ns, user.read_bytes())
    assert json.loads((root / "runtime.json").read_text())["state"] == "stopped"
    assert os.environ["JOBBER_TIMEZONE"] == "UTC" and 14400 - time.time() % 14400 > 3600
    _, resumed = wizard([change, (b"Repair a saved connection or edit an account", down * 4 + b"\r"),
                         (b"Which connection needs setup?", down + mark), cancel], step_timeout=35)
    assert b"Repair  mcp:second" in resumed
    pending = channels + [(optional, up * 2 + mark)]
    _, before = wizard(pending + [cancel], step_timeout=35)
    assert b"Setup order   A2A app" in before and b"Resume a saved assistant" in before
    _, shown = wizard(pending + [(b"Save and start Jobber", b"\r"), (b"Finish connecting your A2A app", down + mark)],
                      step_timeout=240, exit_code=0)
    assert b"Next   Check connections" in shown and b"Read the public Agent Card" in shown
    for unexpected in [b"Connect Claude Code", b"User settings", b"Adding Jobber to Claude", b"Add Jobber to Claude",
                       b"Checking Jobber", b"already saved in Claude Code", b"Claude Code session"]:
        assert unexpected not in shown, unexpected
    assert original == (user.stat().st_mtime_ns, user.read_bytes())
    print("Stopped return started only the requested A2A walkthrough. Earlier Claude user file unchanged.")
    sys.exit(0)

if sys.argv[1:] == ["assistant-existing"]:
    profile = Path(os.environ["CLAUDE_CONFIG_DIR"])
    file = profile / ".claude.json"
    document = profile / "skills/jobber/SKILL.md"
    original = (file.stat().st_mtime_ns, file.read_bytes(), document.stat().st_mtime_ns)
    select_existing = [(b"Check live services", b"y"), (b"Finish a connection", mark)]
    _, shown = wizard(select_existing, exit_code=0, step_timeout=35)
    assert b"Jobber skill already installed" in shown and b"Adding Jobber to" not in shown
    assert original == (file.stat().st_mtime_ns, file.read_bytes(), document.stat().st_mtime_ns)
    print("Exact skill and saved registration reused with no writes.")
    sys.exit(0)

if sys.argv[1:] == ["assistant-edited"]:
    # Start with a saved Claude selection and a fresh disposable profile.
    import shutil
    root = Path(os.environ["JOBBER_HOME"])
    profile = Path(os.environ["CLAUDE_CONFIG_DIR"])
    assert not profile.exists()
    def choices():
        return [item for item in json.loads((root / "config.json").read_text())["connections"]
                if item["channel"] != "terminal"]
    index = next(i for i, item in enumerate(choices()) if item.get("assistant", {}).get("app") == "claude")
    skill = profile / "skills/jobber"
    shutil.copytree("skills/jobber", skill)
    note = skill / "SKILL.md"
    with note.open("a") as writer:
        writer.write("\nMy own instructions.\n")
    original = (note.stat().st_mtime_ns, note.read_bytes())
    mark_skill = (up if choices()[index]["assistant"].get("skill") is False else b"") + mark
    _, shown = wizard([(b"Check live services", b"y"), (b"Finish a connection", down * index + mark),
                       (b"Connect without the skill", mark_skill), (b"Continue without the skill", b"\r"),
                       (b"Press Space", down + mark)], exit_code=0, step_timeout=15)
    assert b"Jobber added to Claude Code" in shown and b"Jobber skill installed" not in shown
    assert shown.rstrip().endswith(b"Help me get started.")
    assert choices()[index]["assistant"]["skill"] is False
    assert original == (note.stat().st_mtime_ns, note.read_bytes())
    print("Edited skill preserved and connection-only choice saved.")
    sys.exit(0)

if sys.argv[1:] == ["assistant-resume"]:
    # Use a new disposable Claude profile each time. The interruption
    # driver signals this wizard after a successful native save.
    profile = Path(os.environ["CLAUDE_CONFIG_DIR"])
    assert not profile.exists()
    root = Path(os.environ["JOBBER_HOME"])
    accounts = [item for item in json.loads((root / "config.json").read_text())["connections"]
                if item["channel"] != "terminal"]
    assert accounts[-1]["assistant"]["app"] == "claude"
    run = [(b"Check live services", b"y"), (b"Finish a connection", down * (len(accounts) - 1) + mark)]
    before = [(p.stat().st_mtime_ns, p.read_bytes()) for p in
              [root / "runtime.json", root / "connection.json", Path(".output/jobber-config.json")]]
    interrupted = dict(os.environ, PATH=os.environ["JOBBER_TEST_INTERRUPT_BIN"] + ":" + os.environ["PATH"])
    previous = accounts[-1]["assistant"]
    select_skill = (up if previous.get("skill") is False else b"") + mark
    _, stopped = wizard(run + [(b"Connect without the skill", select_skill)],
                        env=interrupted, step_timeout=35)
    assert b"Jobber remains running" in stopped
    file = profile / ".claude.json"
    original = (file.stat().st_mtime_ns, file.read_bytes())
    skill = profile / "skills/jobber"
    assert not skill.exists()
    choice = os.environ["JOBBER_TEST_SKILL"]
    _, shown = wizard(run + [(b"Continue without the skill", b"\r"), (b"Press Space", down * ["add", "only", "later"].index(choice) + mark)],
                       exit_code=0, step_timeout=35)
    assert b"already saved in Claude Code" in shown and b"Add the Jobber skill" in shown
    assert b"Adding Jobber to" not in shown and b"Connect without the skill" not in shown
    assert b"Building Jobber" not in shown and b"Starting Jobber" not in shown
    assert original == (file.stat().st_mtime_ns, file.read_bytes())
    assert skill.exists() == (choice == "add")
    if skill.exists():
        source = Path("skills/jobber")
        assert {p.relative_to(skill): p.read_bytes() for p in skill.rglob("*") if p.is_file()} == {
            p.relative_to(source): p.read_bytes() for p in source.rglob("*") if p.is_file()}
    intent = json.loads((root / "config.json").read_text())["connections"][-1]["assistant"]
    assert intent["skill"] == (choice != "only")
    assert bool(intent.get("deferred")) == (choice == "later")
    assert before == [(p.stat().st_mtime_ns, p.read_bytes()) for p in
                      [root / "runtime.json", root / "connection.json", Path(".output/jobber-config.json")]]
    print("Interrupted after real save and before skill creation. Resume", choice,
          "preserved user file, receipt, credential and build. Requested", intent["skill"], "installed", skill.exists())
    sys.exit(0)

if sys.argv[1:] == ["assistant-add"]:
    # Already running in a disposable managed home. The edit must not
    # regenerate the build, rotate access or change service identities.
    private = Path(os.environ["JOBBER_HOME"])
    profile = Path(os.environ["CLAUDE_CONFIG_DIR"])
    assert private.exists() and not profile.exists()
    command = ["node", "scripts/jobber.mjs"]
    def status():
        return json.loads(subprocess.check_output(command + ["status"]))
    before = status()
    assert before["state"] == "ready"
    retained = [item["id"] for item in before["connections"]]
    if "mcp:claude" in retained:
        addition = [(optional, up + mark), (b"Name a connection for", down * 4 + mark),
                    (b"Short name", b"second\r"), (b"mcp:second", b"\r")]
        selected_id = "mcp:second"
    else:
        addition = [claude]
        selected_id = "mcp:claude"
    paths = [private / "connection.json", Path(".output/jobber-config.json"), private / "runtime.json"]
    original = [(p.stat().st_mtime_ns, p.read_bytes()) for p in paths]
    _, shown = wizard([(b"Check live services", b"n")] + channels + addition + [(b"Connect without the skill", down + mark),
                      (b"Save settings and check live services", b"\r")], exit_code=0, step_timeout=30)
    assert b"Jobber added to Claude Code" in shown and b"Jobber skill installed" not in shown
    assert shown.rstrip().endswith(b"I'd like to start looking for jobs with Jobber. Help me get started.")
    assert b"restart Jobber" not in shown and b"Building Jobber" not in shown and b"Jobber session " not in shown
    assert not (profile / "skills/jobber").exists()
    entry = json.loads((profile / ".claude.json").read_text())["mcpServers"]["jobber"]
    assert entry["url"] == before["eve"]["url"] + "/eve/v1/mcp"
    assert entry["headers"]["Authorization"].encode() not in shown
    current = status()
    assert current["state"] == "ready" and not current["pendingBuild"]
    assert [item["id"] for item in current["connections"]] == retained + [selected_id]
    for service in ["eve", "hindsight", "postgres", "scheduler"]:
        assert before[service]["process"] == current[service]["process"]
    assert original == [(p.stat().st_mtime_ns, p.read_bytes()) for p in paths]
    assert not json.loads(subprocess.check_output(command + ["config"]))["pendingBuild"]
    print("Connection alone saved. Service PIDs before and after", [current[name]["process"]["pid"]
          for name in ("eve", "hindsight", "postgres", "scheduler")], "pendingBuild", current["pendingBuild"])
    sys.exit(0)

if sys.argv[1:] in (["assistant-first"], ["mixed-first"]):
    # Disposable prepared managed environment only. Use a fresh UTC
    # schedule and the same blocked provider access as the installer.
    root = Path(os.environ["JOBBER_HOME"])
    profile = Path(os.environ["CLAUDE_CONFIG_DIR"])
    assert not root.exists() and not profile.exists() and os.environ["JOBBER_TIMEZONE"] == "UTC"
    assert 14400 - time.time() % 14400 > 3600
    choices = [claude]
    if sys.argv[1] == "mixed-first":
        choices = [(optional, down * 4 + b" " + up * 3 + mark),
                   (b"How would you like to receive messages?", down * 2 + b"\r")]
    _, shown = wizard(direct + [(b"Memory service", mark)] + search_key + choices + [
                   (b"Connect without the skill", mark), (b"Save and start Jobber", b"\r")],
                   step_timeout=180, exit_code=0, chat=True)
    if sys.argv[1] == "mixed-first":
        assert shown.index(b"Finish Telegram setup later.") < shown.index(b"Connect Claude Code")
        assert shown.count(b"Next   Add Jobber to Claude Code") == 1 and b"Pair Telegram" not in shown
    evidence = [optional, b"Connect Claude Code", b"Save and start Jobber", b"Next   Add Jobber to Claude Code",
                b"Jobber is running.", b"Jobber added to Claude Code", b"Jobber skill installed",
                b"Open a new Claude Code session"]
    assert [shown.index(item) for item in evidence] == sorted(shown.index(item) for item in evidence)
    assert shown.rstrip().endswith(b"I'd like to start looking for jobs with Jobber. Help me get started.")
    assert b"Jobber session " not in shown and b"Which instructions" not in shown
    credential = json.loads((root / "connection.json").read_text())["password"]
    entry = json.loads((profile / ".claude.json").read_text())["mcpServers"]["jobber"]
    assert credential.encode() not in shown and entry["headers"]["Authorization"].encode() not in shown
    current = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    assert entry["url"] == current["eve"]["url"] + "/eve/v1/mcp"
    assert (profile / "skills/jobber/SKILL.md").read_bytes() == Path("skills/jobber/SKILL.md").read_bytes()
    print("First visit passed in order", [item.decode() for item in evidence], "registration saved, skill matched, invitation last")
    sys.exit(0)

if sys.argv[1:] == ["assistant-unavailable"]:
    profile = Path(os.environ["CLAUDE_CONFIG_DIR"])
    assert not profile.exists()
    env = dict(os.environ, HINDSIGHT_API_URL="http://127.0.0.1:61999", JOBBER_HINDSIGHT_MODE="external")
    _, shown = wizard(direct + search_key + [claude, (b"Connect without the skill", mark),
                         (b"Save and start Jobber", b"\r"), (b"Approve these destinations", b"y")],
                         env=env, step_timeout=140, chat=True)
    assert b"Next   Add Jobber to Claude Code" in shown and b"External Hindsight is not ready" in shown
    assert not profile.exists() and b"Jobber added" not in shown and b"Jobber session " not in shown
    sys.exit(0)

if sys.argv[1:] == ["startup-unavailable"]:
    # Refusal from a real closed loopback port before launch creates no service.
    env = dict(os.environ, HINDSIGHT_API_URL="http://127.0.0.1:61999", JOBBER_HINDSIGHT_MODE="external")
    _, shown = wizard(direct + [*search_key, skip, (b"Save and start Jobber", b"\r"),
                                (b"Approve these destinations", b"y")], env=env, step_timeout=120, chat=True)
    assert b"Next   Open chat" in shown and b"Building Jobber   [0s]" in shown
    assert b"Checking Hindsight" in shown and b"External Hindsight is not ready" in shown
    assert b"Jobber session " not in shown
    sys.exit(0)

if sys.argv[1:] == ["memory-builtin"]:
    # Existing search and model controls. The real proxy refuses all public
    # metadata lookups. Do not download a model or touch a provider account.
    root = Path(os.environ["JOBBER_HOME"])
    env = dict(os.environ, HOME=str(root.parent), NO_COLOR="1")
    env.pop("JOBBER_HINDSIGHT_PYTHON", None)
    select_builtin = [*direct, (b"Memory service", down * 2 + mark),
                      (b"Provider for memory generation", find_provider(b"llama.cpp (built into Hindsight)"))]
    _, shown = wizard([*select_builtin, (b"Built-in memory model", mark),
                       (b"GGUF file path", b"/private-path/missing.gguf\r"),
                       ((b"GGUF file not found", b"Back to memory settings"), down + mark),
                       ((b"Cannot confirm the current download size", b"Back to memory settings"), up + mark),
                       (b"Memory service", up + mark)], env=env, exit_code=0, step_timeout=20)
    assert b"google_gemma-4-E2B-it-Q4_K_M.gguf" in shown
    assert b"Downloading" not in shown
    saved = json.loads((root / "config.json").read_text())
    assert saved["models"]["main"]["model"] == "gpt-4.1"
    assert saved["hindsight"]["provider"] == "openai"
    assert "LLAMACPP" not in (root / ".env").read_text()
    sys.exit(0)

if sys.argv[1:] == ["memory-back"]:
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    env = dict(os.environ, HINDSIGHT_API_LLM_API_KEY="local input")
    gateway = [(provider, find_provider(b"Gateway")), enter_id[0], (b"Exact model ID", b"openai/gpt-4.1\r"),
               (b"Vercel AI Gateway API key", typed)]
    prior = b"http://127.0.0.1:8889"
    _, result = wizard(gateway + [(b"Memory service", down + mark),
        (b"Hindsight API URL", prior + b"\r"), *search_key, skip, change, (b"Change memory service", down * 4 + b"\r"),
        (b"Memory service", up + mark), (b"Provider for memory generation", up + mark),
        (b"Memory service", mark), (b"Hindsight API URL", b"\r"), cancel], env=env)
    assert prior in result.rpartition(b"Hindsight API URL")[2] and not root.exists()
    sys.exit(0)

if sys.argv[1:] == ["memory-switch"]:
    # Opt in with a populated offline cache in a disposable home. See CONTRIBUTING.md.
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists() and "JOBBER_HINDSIGHT_PYTHON" not in os.environ
    assert (Path(os.environ["XDG_CACHE_HOME"]) / "uv").is_dir()
    config = root / "config"
    (config / "uv").mkdir(parents=True)
    (config / "uv/uv.toml").write_text("offline = true\n")
    env = dict(os.environ, JOBBER_HOME=str(root / "jobber"), XDG_CONFIG_HOME=str(config))
    home = Path(env["JOBBER_HOME"])
    command = ["node", "scripts/jobber.mjs", "setup"]
    for name in ["OPENAI_API_KEY", "AGENT_DATA_API_KEY"]:
        subprocess.run([*command, "--credential", name, "--stdin"], env=env, input=typed.strip(), check=True,
                       capture_output=True)
    subprocess.run([*command, "--json", "--provider", "openai", "--model", "gpt-4.1",
                    "--memory", "external", "--memory-url", "http://127.0.0.1:8899", "--accept-endpoints",
                    "--channel", "terminal", "--apply"], env=env, check=True, stdout=subprocess.PIPE)

    def state():
        return [(home / name).read_bytes() for name in ("config.json", ".env")]

    before = state()
    assert json.loads(before[0])["hindsight"]["url"] == "http://127.0.0.1:8899"

    def confirm():
        assert state() == before
        return later[1]

    steps = [change, (b"Change a private credential", down * 3 + b"\r"),
             (b"Which value do you want to replace?", b"\r"), (b"OpenAI API key", b"local input approved\r"),
             change, (b"Change memory service", down * 4 + b"\r"), (b"Memory service", down + mark),
             (b"Provider for memory generation", find_provider(b"MiniMax")),
             (b"Install and save without starting", down * 2 + b"\r"),
             ((b"Installed hindsight-api==", b"MiniMax API key"), typed), (b"Memory model", b"MiniMax-M3"),
             (b"No matching models.", down + mark), (b"Exact model ID", b"MiniMax-M3\r"), (later[0], confirm)]
    _, shown = wizard(steps, env=env, step_timeout=90, exit_code=0)
    saved, private = state()
    memory = json.loads(saved)["hindsight"]
    assert memory["mode"] == "managed" and memory["model"] == "MiniMax-M3"
    assert b"approved" in private and b"MINIMAX_API_KEY=" in private
    assert shown.count(b"Installed hindsight-api==") == 1 and not (home / "runtime.json").exists()
    sys.exit(0)

if sys.argv[1:] == ["memory-default"]:
    env = dict(os.environ, AGENT_DATA_BASE_URL="http://127.0.0.1:1")
    steps = [(provider, find_provider(b"MiniMax")), (b"MiniMax API key", typed),
             (b"Chat model", find_provider(b"MiniMax-M3")), (b"Memory service", mark),
             (b"Memory model", b"MiniMax-M3"), (b"No matching models.", down + mark),
             (b"Exact model ID", b"MiniMax-M3\r"), (b"agent-data API key", typed), skip, later,
             (b"Approve these destinations", b"y")]
    _, shown = wizard(steps, env=env, exit_code=0, step_timeout=25)
    assert shown.index(b"No structured output for memory") < shown.index(b"Exact model ID")
    assert b"Reading MiniMax" not in shown
    saved = json.loads((Path(env["JOBBER_HOME"]) / "config.json").read_text())
    assert saved["models"]["main"]["model"] == saved["hindsight"]["model"] == "MiniMax-M3"
    sys.exit(0)

if sys.argv[1:] == ["memory-draft"]:
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    env = dict(os.environ, OPENAI_API_KEY="local input", OPENAI_BASE_URL="http://127.0.0.1:1/v1",
               AGENT_DATA_BASE_URL="http://127.0.0.1:1")
    setup = [(provider, find_provider(openai)), enter_id[1], (b"Use your existing OpenAI API key?", b"\r"),
             (b"Memory service", mark), (b"HINDSIGHT_API_LLM_API_KEY", typed),
             (b"agent-data API key", typed), skip, change]
    for route, steps in [
        ("memory", [(b"Change memory service", down * 4 + b"\r"), (b"Memory service", down * 2 + mark),
                    (b"Provider for memory generation", find_provider(b"Anthropic (API key)")), (b"Anthropic API key", typed)]),
        ("chat", [(b"Change provider or model", b"\r"), (provider, find_provider(b"Anthropic")),
                  (b"Anthropic API key", typed), enter_id[0], (b"Exact model ID", b"claude-haiku-5-5\r")])]:
        private = root / route
        check = [(b"Approve these destinations", b"y")]
        _, result = wizard(setup + steps + [later, *check],
                           env=dict(env, JOBBER_HOME=str(private)), exit_code=0, step_timeout=30)
        assert b"Checking agent-data access" not in result
        assert result.count(b"Reading Anthropic") == (1 if route == "chat" else 0)
        assert b"HINDSIGHT_API_LLM_API_KEY=" not in (private / ".env").read_bytes()
        review = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "setup", "--json"],
                            env=dict(os.environ, JOBBER_HOME=str(private))))
        assert review["memory"]["credential"] == "ANTHROPIC_API_KEY"
    sys.exit(0)

if sys.argv[1:] == ["memory-developer"]:
    # The proxy refuses discovery. A compatible provider still needs the
    # owner's model, while an installed native default remains editable.
    root = Path(os.environ["JOBBER_HOME"])
    for service, model, identity, credential in [
        (b"xAI Grok", b"grok-4.5", "xai", "XAI_API_KEY"),
        (b"Anthropic", b"claude-sonnet-5", "anthropic", "ANTHROPIC_API_KEY"),
    ]:
        home = root / identity
        env = dict(os.environ, JOBBER_HOME=str(home), AGENT_DATA_BASE_URL="http://127.0.0.1:1")
        steps = [(provider, find_provider(service)), (service + b" API key", typed),
                 enter_id[0], (b"Exact model ID", model + b"\r"), (b"Memory service", mark)]
        if identity == "xai":
            steps += [(b"Enter a model ID", down + mark), (b"Exact model ID", model + b"\r")]
        _, result = wizard(steps + [(b"agent-data API key", typed), skip, later,
                                    (b"Approve these destinations", b"y")],
                           env=env, exit_code=0, step_timeout=25)
        selected = json.loads((home / "config.json").read_text())
        assert selected["hindsight"]["provider"] == identity
        assert (home / ".env").read_text().count(credential + "=") == 1
        assert "HINDSIGHT_API_LLM_API_KEY=" not in (home / ".env").read_text()
        memory = result.partition(b"Memory service")[2]
        assert b"Gateway" not in memory and b"llama.cpp" not in memory and b"Sign in with ChatGPT" not in memory
        assert result.count(b"Reading " + service) == 1
        if identity == "xai":
            assert selected["hindsight"]["model"] == model.decode()
        else:
            assert b"Hindsight default" in result
    sys.exit(0)

if sys.argv[1:] == ["memory-key"]:
    # A separate direct memory provider can be selected before or after the
    # local install. Reopen without the export and check the saved choice.
    for installed in (True, False):
        for accept in (True, False):
            root = Path(os.environ["JOBBER_HOME"]) / f"{installed}-{accept}"
            env = dict(os.environ, JOBBER_HOME=str(root), ANTHROPIC_API_KEY="local input",
                       AGENT_DATA_BASE_URL="http://127.0.0.1:1")
            if not installed:
                del env["JOBBER_HINDSIGHT_PYTHON"]
            steps = [*direct, (b"Memory service", down * 2 + mark),
                     (b"Provider for memory generation", find_provider(b"Anthropic (API key)")),
                     (b"Memory service", mark if installed else up + mark),
                     (b"Use your existing Anthropic API key?", b"\r" if accept else b"n")]
            if not accept:
                steps.append((b"  Anthropic API key", b"local input replacement\r"))
            if installed:
                steps += [(b"agent-data API key", typed), skip, later, (b"Approve these destinations", b"y")]
            _, result = wizard(steps, env=env, exit_code=0)
            assert b"Checking agent-data access" not in result and b"Reading Anthropic" not in result
            assert (b"replacement" in (root / ".env").read_bytes()) == (not accept)
            del env["ANTHROPIC_API_KEY"]
            review = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "setup", "--json"], env=env))
            assert review["memory"]["provider"] == "anthropic"
            assert review["missing"] == ([] if installed else ["AGENT_DATA_API_KEY"])
            assert review["services"]["hindsightInstalled"] == installed
            if not installed:
                # The installed provider now decides whether the saved
                # account is required. Keep the shell key absent.
                env["JOBBER_HINDSIGHT_PYTHON"] = os.environ["JOBBER_HINDSIGHT_PYTHON"]
                review = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "setup", "--json"], env=env))
            assert review["credentials"]["ANTHROPIC_API_KEY"] == "file"
            assert review["missing"] == ([] if installed else ["AGENT_DATA_API_KEY"])
    sys.exit(0)

if sys.argv[1:] == ["memory-conflict"]:
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    command = ["node", "scripts/jobber.mjs", "setup"]
    subprocess.run(command + ["--provider", "openai", "--model", "gpt-4.1"], check=True,
                   env=dict(os.environ, HINDSIGHT_API_LLM_PROVIDER="anthropic"), stdout=subprocess.PIPE)
    file = root / ".env"
    file.write_text("OPENAI_API_KEY=local input\nAGENT_DATA_API_KEY=local input\n")
    file.chmod(0o600)
    original = file.read_bytes()
    env = dict(os.environ, ANTHROPIC_API_KEY="local input", HINDSIGHT_API_LLM_API_KEY="local input separate")
    def selected():
        return json.loads(subprocess.check_output(command + ["--json"], env=env))["memory"]["credential"]
    assert selected() == "HINDSIGHT_API_LLM_API_KEY"
    edits = [skip, change, (b"Change provider or model", b"\r"), (provider, find_provider(b"Anthropic")),
             (b"Use your existing Anthropic API key?", b"\r"), enter_id[0], (b"Exact model ID", b"claude-haiku-5-5\r"), later]
    _, transcript = wizard(edits, env=env, exit_code=1, step_timeout=30)
    assert selected() == "HINDSIGHT_API_LLM_API_KEY"
    assert file.read_bytes() == original and b"HINDSIGHT_API_LLM_API_KEY" in transcript
    del env["ANTHROPIC_API_KEY"]
    manual = subprocess.run(command + ["--credential", "ANTHROPIC_API_KEY", "--stdin"], input=typed.strip(),
                            env=env, capture_output=True)
    assert manual.returncode == 1 and b"HINDSIGHT_API_LLM_API_KEY" in manual.stderr
    assert file.read_bytes() == original and selected() == "HINDSIGHT_API_LLM_API_KEY"
    sys.exit(0)

if sys.argv[1:] == ["memory-install"]:
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    command = ["node", "scripts/jobber.mjs", "setup"]
    subprocess.run(command + ["--provider", "openai", "--model", "gpt-4.1"], check=True,
                   env=dict(os.environ, HINDSIGHT_API_LLM_PROVIDER="chatgpt"), stdout=subprocess.PIPE)
    env = dict(os.environ, OPENAI_API_KEY="local input", AGENT_DATA_API_KEY="local input")
    del env["JOBBER_HINDSIGHT_PYTHON"]
    review = json.loads(subprocess.check_output(command + ["--json"], env=env))
    assert review["memory"]["provider"] == "chatgpt" and review["memory"]["model"]
    assert not review["services"]["hindsightInstalled"]
    _, result = wizard([(b"Save settings and install Hindsight", b"\x1b")], env=env)
    assert b"Memory service" in result and b"agent-data API key" not in result
    assert b"Change memory model" not in result and b"Checking ChatGPT" not in result
    sys.exit(0)

if sys.argv[1:] == ["memory-plan"]:
    # Hindsight reads a genuinely absent grant in a disposable home.
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    env = dict(os.environ, JOBBER_HINDSIGHT_MODE="managed", HINDSIGHT_API_LLM_PROVIDER="chatgpt",
               HINDSIGHT_API_LLM_CHATGPT_HOME=str(root / "absent-grant"))
    choose = direct + [(b"Memory service", mark), (b"Sign in with ChatGPT", b"\r")]
    _, result = wizard(choose + [(b"Press Space", b"\x1b")], env=env, step_timeout=45)
    assert b"separate permission" in result and b"Settings saved" not in result
    # Check the settled output between menus, independent of cursor redraws.
    text = result.replace(b"\r\n", b"\n")
    assert "\n✓ Hindsight installed\n  Memory model   ".encode() in text
    assert b"Use Review or change settings to change the memory model." in text
    assert b"\n\nChecking local Hindsight sign-in and plan permission" in text and b"\n\nHindsight needs separate permission" in text
    assert b"\n  Manage usage at https://chatgpt.com/settings/usage\n" in text
    assert b"agent-data API key" not in result and b"Checking ChatGPT sign-in" not in result
    assert not root.exists()
    _, result = wizard(choose + [(b"Press Space", up + mark)], env=env, step_timeout=45, exit_code=0)
    assert b"Settings saved" in result and b"agent-data API key" not in result
    saved = json.loads((root / "config.json").read_text())
    assert saved["models"]["main"]["model"] == "gpt-4.1" and saved["hindsight"]["provider"] == "chatgpt"
    assert "login" not in saved and "connections" not in saved
    _, result = wizard([(b"Sign in with ChatGPT", b"\x1b")], env=env, step_timeout=45)
    assert b"Model provider" not in result and b"agent-data API key" not in result
    sys.exit(0)

if sys.argv[1:] == ["memory-consent"]:
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    env = dict(os.environ, OPENAI_BASE_URL="http://127.0.0.1:1/v1", OPENAI_API_KEY="local input")
    env.pop("JOBBER_HINDSIGHT_PYTHON", None)
    choose = [(provider, find_provider(openai)), (b"Exact model ID", b"gpt-4.1\r"),
              (b"Use your existing OpenAI API key?", b"\r"), (b"Memory service", up + mark)]
    _, result = wizard(choose + [(b"Approve these destinations", b"n")], env=env)
    assert b"OPENAI_BASE_URL" in result and not root.exists()
    _, result = wizard(choose + [(b"Approve these destinations", b"y")], env=env, exit_code=0)
    assert b"Settings saved" in result and b"agent-data API key" not in result
    assert (root / "config.json").exists() and (root / ".env").exists()
    sys.exit(0)

if sys.argv[1:] == ["server-edit"]:
    # Start from actual setup with one shared Ollama connection. The
    # refusal proxy above keeps the agent-data check on loopback.
    root = Path(os.environ["JOBBER_HOME"])
    root.mkdir(mode=0o700)
    file = root / ".env"
    file.write_text('OLLAMA_BASE_URL=http://127.0.0.1:11111/private-path/v1\nOLLAMA_API_KEY="local input"\n')
    file.chmod(0o600)
    subprocess.check_output(["node", "scripts/jobber.mjs", "setup", "--provider", "ollama", "--model", "gpt-oss:20b"])
    _, result = wizard([*search_key, skip, change, (b"Change provider or model", b"\r"),
                        (b"Model provider", find_provider(b"Ollama (Local")),
                        (b"Server address", b"http://127.0.0.1:11434/v1\r"),
                        (b"Optional server key", b"\r"),
                        (b"Change chat only", mark), (b"List models on this server", down + mark),
                        (b"Exact model ID", b"gpt-oss:20b\r"), later,
                        (b"Approve these destinations", b"y")], exit_code=0, step_timeout=30)
    assert b"Settings saved" in result and b"Reading Ollama" not in result
    assert b"Chat server    http://127.0.0.1:11434" in result and b"Memory server  http://127.0.0.1:11111" in result
    subprocess.check_call(["node", "--input-type=module", "-e", """
        import { eveEnvironment, settings } from './scripts/settings.mjs';
        import { generationEnvironment } from './scripts/managed-memory.mjs';
        import assert from 'node:assert/strict';
        const chat = eveEnvironment();
        const memory = generationEnvironment(settings().values.hindsight);
        assert.equal(chat.OLLAMA_BASE_URL, 'http://127.0.0.1:11434/v1');
        assert.ok(!chat.OLLAMA_API_KEY);
        assert.equal(memory.HINDSIGHT_API_LLM_BASE_URL, 'http://127.0.0.1:11111/private-path/v1');
        assert.ok(memory.HINDSIGHT_API_LLM_API_KEY === 'local input');
    """])
    sys.exit(0)

if sys.argv[1:] == ["memory-manual"]:
    # Router always invokes the configured default group. Only direct
    # LiteLLM asks for a backend/model ID. See docs/managed-memory.md.
    home = Path(os.environ["JOBBER_HOME"])
    defer = direct + [(b"Memory service", up + mark)]
    router = dict(os.environ, HINDSIGHT_API_LLM_PROVIDER="litellmrouter")
    _, blocked = wizard(defer, env=router, step_timeout=30)
    assert b"HINDSIGHT_API_LLM_LITELLMROUTER_CONFIG" in blocked and b'model_name "default"' in blocked
    assert b"Exact model ID" not in blocked.rpartition(b"Memory service")[2]
    assert b"Settings saved" not in blocked and not (home / "config.json").exists() and not (home / ".env").exists()

    env = dict(os.environ, HINDSIGHT_API_LLM_PROVIDER="litellm")
    _, saved = wizard(defer, env=env, exit_code=0, step_timeout=30)
    assert b"Exact model ID" not in saved.rpartition(b"Memory service")[2] and b"Settings saved" in saved
    config = json.loads((home / "config.json").read_text())
    assert config["hindsight"]["provider"] == "litellm" and "model" not in config["hindsight"]
    pick = [(b"Enter a model ID", mark), (b"Exact model ID", b"openai/gpt-4o-mini\r")]
    _, result = wizard(pick + [(b"agent-data API key", b"\x1b")], env=env, step_timeout=30)
    assert b"Memory model   openai/gpt-4o-mini" in result and b"(Hindsight default)" not in result
    assert b"Setup cancelled" in result and b"No supported Hindsight" not in result
    assert json.loads((home / "config.json").read_text()) == config

    env["AGENT_DATA_BASE_URL"] = "http://127.0.0.1:1"
    wizard(pick + [(b"agent-data API key", typed), skip, later, (b"Approve these destinations", b"y")],
           env=env, exit_code=0, step_timeout=30)
    saved = json.loads((home / "config.json").read_text())
    assert saved["hindsight"]["provider"] == "litellm" and saved["hindsight"]["model"] == "openai/gpt-4o-mini"
    sys.exit(0)

if sys.argv[1:] == ["memory-checklist"]:
    _, shown = wizard(direct + [(b"Memory service", up + mark)], exit_code=0, step_timeout=30)
    assert b"agent-data API key" not in shown and b"Settings saved" in shown
    command = ["node", "scripts/jobber.mjs", "setup", "--json"]
    env = dict(os.environ, AGENT_DATA_API_KEY="local input")
    def review(*args):
        return json.loads(subprocess.check_output([*command, *args], env=env))
    for flags in [[], ["--apply"], ["--start"]]:
        pending = review(*flags)
        assert pending["checklistPending"] and pending["nextAction"] == "checklist", pending["nextAction"]
        assert "checklist" in pending["next"] and "--start" not in pending["next"]
        assert pending["status"] != "prepared" and "start" not in pending["completed"]
    finished = review("--apply", "--channel", "terminal")
    assert finished["status"] == "prepared" and not finished["checklistPending"]
    assert "--start" in finished["next"] and finished["nextAction"] == "start"
    assert not (Path(env["JOBBER_HOME"]) / "runtime.json").exists()
    sys.exit(0)

if sys.argv[1:] == ["running-account"]:
    # Opt-in disconnected managed launch. Use only local form entries in a
    # disposable terminal-only installation. No provider listing or sign-in.
    assert all(os.environ[key] == "local input" for key in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AGENT_DATA_API_KEY"))
    assert os.environ["HF_HUB_OFFLINE"] == "1" and os.environ["EVE_TELEMETRY_DISABLED"] == "1"
    current = json.loads(subprocess.check_output(["node", "scripts/jobber.mjs", "status"]))
    assert current["state"] == "ready" and [c["id"] for c in current["connections"]] == ["terminal"]
    switch = [(b"Check live services", b"n"), change, (b"Change provider or model", b"\r"),
              (provider, find_provider(b"Anthropic")),
             (b"Use your existing Anthropic API key?", b"\r"), enter_id[0], (b"Exact model ID", b"claude-haiku-5-5\r")]
    preview = [*switch, (b"Use Anthropic for memory too", b"\x1b")]
    _, changed = wizard(preview, env=dict(os.environ, ANTHROPIC_API_KEY="local input replacement"))
    assert b"Save and restart Jobber" in changed
    _, same = wizard(preview)
    assert b"Save settings" in same.rpartition(b"Use your existing Anthropic API key?")[2]
    assert b"Save and restart Jobber" not in same
    _, result = wizard([*switch, (b"Use Anthropic for memory too", down + b"\r"),
                       (b"Save and restart Hindsight", b"\r")], exit_code=0, step_timeout=390)
    assert b"Jobber is running" in result and b"Save and restart Jobber" not in result
    sys.exit(0)

if sys.argv[1:] in (["running-conflict"], ["running-preferences"]):
    # Same disconnected launch after switching both roles to Anthropic.
    assert all(os.environ[key] == "local input" for key in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AGENT_DATA_API_KEY"))
    assert os.environ["HF_HUB_OFFLINE"] == "1" and os.environ["EVE_TELEMETRY_DISABLED"] == "1"
    command = ["node", "scripts/jobber.mjs"]
    before = json.loads(subprocess.check_output(command + ["status"]))
    assert before["state"] == "ready" and [c["id"] for c in before["connections"]] == ["terminal"]

    preferences = sys.argv[1] == "running-preferences"
    path = Path(os.environ["JOBBER_HOME"]) / "workspace" / "notification-preferences.md"
    edit = [(b"Use OpenAI for memory too", down * 2 + b"\r"),
            (b"Heartbeat and notification preferences", up * 2 + b"\r"),
            (b"Tab then Enter to return to review", b"Use Terminal.\t\r")] if preferences else []
    if preferences:
        revised = path.read_text() + "\nPlease send updates to Terminal.\n"

    def concurrent_edit():
        if preferences:
            path.write_text(revised)
        else:
            subprocess.run(command + ["models", "set", "--role", "main", "--provider", "anthropic",
                                      "--model", "claude-haiku-5-5", "--reasoning", "low"], check=True, capture_output=True)
        return b"\r"

    _, result = wizard([(b"Check live services", b"n"), change, (b"Change provider or model", b"\r"),
                        (provider, find_provider(openai)),
                        (b"Use your existing OpenAI API key?", b"\r"), *enter_id,
                        *edit, (b"Save and restart Jobber", concurrent_edit)],
                       env=dict(os.environ, OPENAI_API_KEY="local input replacement"), step_timeout=130)
    assert (b"Notification preferences changed" if preferences else b"Settings changed") in result
    after = json.loads(subprocess.check_output(command + ["status"]))
    assert after["state"] == "ready"
    if preferences:
        assert path.read_text() == revised
    else:
        assert after["modelSettings"]["saved"]["main"]["reasoning"] == "low"
    for name in ("eve", "scheduler", "hindsight", "postgres"):
        assert before[name]["process"]["pid"] == after[name]["process"]["pid"]
    sys.exit(0)

if sys.argv[1:] == ["running-previous-key"]:
    assert all(os.environ[key] == "local input" for key in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AGENT_DATA_API_KEY"))
    _, result = wizard([(b"Check live services", b"n"), change, (b"Change provider or model", b"\r"),
                        (provider, find_provider(openai)),
                        (b"Use your existing OpenAI API key?", b"\r"), *enter_id,
                        (b"Use OpenAI for memory too", down * 2 + b"\r"),
                        (b"Change a private credential", down * 3 + b"\r"),
                        (b"Which value do you want to replace?", down * 2 + b"\r"),
                        (b"Anthropic API key", b"local input replacement\r"), cancel], step_timeout=30)
    assert b"Save and restart Jobber" in result.rpartition(b"Anthropic API key")[2]
    sys.exit(0)

if sys.argv[1:] == ["key-back"]:
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    command = ["node", "scripts/jobber.mjs", "setup"]
    subprocess.check_output(command + ["--provider", "anthropic", "--model", "claude-haiku-5-5"])
    file = root / ".env"
    file.write_text("ANTHROPIC_API_KEY=local input\nOPENAI_API_KEY=local input\nAGENT_DATA_API_KEY=local input\n")
    file.chmod(0o600)
    original = file.read_bytes()
    choose = [(b"Change provider or model", b"\r"), (provider, find_provider(b"Anthropic (API key)"))]
    replace = (b"Replace key and list models", up * 2 + mark)
    back = [replace, (b"Anthropic API key", b"local input abandoned\r"), (b"Back to providers", up + mark)]
    _, shown = wizard([skip, change, *choose, *back, (provider, find_provider(openai)), *enter_id,
                       (b"Use OpenAI for memory too", down * 3 + b"\r")], exit_code=0, step_timeout=30)
    review = json.loads(subprocess.check_output(command + ["--json"]))
    assert review["models"]["main"]["provider"] == "openai"
    assert review["memory"]["credential"] == "ANTHROPIC_API_KEY"
    assert b"Replacing ANTHROPIC_API_KEY" in shown and shown.count(b"Reading Anthropic") == 2
    assert file.read_bytes() == original

    # A deliberate replacement stays shared. A second visit must restore
    # that draft, discard only the later edit and drop its lookup result.
    subprocess.check_output(command + ["--provider", "anthropic", "--model", "claude-haiku-5-5"])
    accept = [replace, (b"Anthropic API key", b"local input approved\r"), enter_id[0],
              (b"Exact model ID", b"claude-haiku-5-5\r")]
    _, shown = wizard([change, *choose, *accept, change, *choose, *back,
                       (provider, find_provider(b"Anthropic (API key)")), (b"Back to providers", up + mark),
                       (provider, find_provider(b"Keep anthropic")), later], exit_code=0, step_timeout=30)
    assert shown.count(b"Reading Anthropic") == 4
    assert file.read_bytes().count(b"approved") == 1 and b"abandoned" not in file.read_bytes()
    review = json.loads(subprocess.check_output(command + ["--json"]))
    assert review["models"]["main"]["provider"] == "anthropic"
    assert review["memory"]["credential"] == "ANTHROPIC_API_KEY"
    sys.exit(0)

if sys.argv[1:] == ["provider-change"]:
    # Existing saved setup, then a different provider available only in this
    # shell. Finish without launching and inspect from a clean process.
    root = Path(os.environ["JOBBER_HOME"])
    assert not root.exists()
    command = ["node", "scripts/jobber.mjs", "setup"]
    subprocess.run(command + ["--provider", "openai", "--model", "gpt-4.1"], check=True, stdout=subprocess.PIPE)
    (root / ".env").write_text("OPENAI_API_KEY=local entry\nAGENT_DATA_API_KEY=local entry\n")
    (root / ".env").chmod(0o600)
    edits = [skip, change, (b"Change provider or model", b"\r"), (provider, find_provider(b"Anthropic")),
             (b"Use your existing Anthropic API key?", b"\r"), enter_id[0], (b"Exact model ID", b"claude-haiku-5-5\r"),
             (b"Use Anthropic for memory too", down + b"\r"), later]
    _, transcript = wizard(edits, env=dict(os.environ, ANTHROPIC_API_KEY="local input"), exit_code=0)
    assert b"Reading Anthropic" not in transcript and b"Checking agent-data" not in transcript
    reviewed = json.loads(subprocess.check_output(command + ["--json"]))
    assert reviewed["memory"]["provider"] == reviewed["models"]["main"]["provider"] == "anthropic"
    assert reviewed["credentials"]["ANTHROPIC_API_KEY"] == "file" and not reviewed["missing"]
    sys.exit(0)

if sys.argv[1:] == ["saved"]:
    accounts = cancel_at(channels + [(b"Add another account", b"\x1b")])
    assert checked not in accounts and b"mcp:work" not in accounts
    kept = cancel_at(channels + [(optional, down * 2 + mark), (b"Local profile ID", b"\r"), cancel])
    for name in (b"mcp:work", b"a2a:home", b"mcp:openclaw "):
        assert b"Connection     " + name in kept
    assert b"Remove on save" not in kept
    remove = [change, (b"Remove a saved connection", down * 5 + b"\r"),
              (b"Remove on save?", b" \r")]
    review = cancel_at(remove + [cancel])
    assert b"Remove on save  mcp:work" in review and b"Connection     a2a:home" in review
    assert b"Copied passwords" in review
    restored = cancel_at(remove * 2 + [cancel])
    assert b"Remove on save  mcp:work" not in restored and b"Connection     mcp:work" in restored
    sys.exit(0)
if sys.argv[1:] == ["prepared"]:
    for answer, status in [(cancel, 1), (later, 0)]:
        _, result = wizard([answer], exit_code=status)
        assert b"Save and start Jobber" in result and optional not in result
        assert b"quiet checks" not in result and b"Building Jobber" not in result
        assert b"Startup resumes" not in result and b"Starting Jobber can resume" not in result
        assert result.count(b"JOBBER_HOME=") == 1 and b" --start" not in result
    sys.exit(0)
if sys.argv[1:] == ["empty"]:
    _, review = wizard([change, (b"Change memory service", b"\x1b")])
    assert b"updates off" in review and b"This file is blank" in review
    assert optional not in review
    sys.exit(0)

if sys.argv[1:] == ["deferred-telegram"]:
    # This entry cannot pass local token syntax validation or reach Telegram.
    private = Path(os.environ["JOBBER_HOME"])
    bot = [(b"How would you like to receive messages?", b"\r"), (b"Telegram bot token", typed),
           (b"Enter a different bot token", down + mark)]
    pick = existing + reuse + [(optional, down + b" \r")] + bot
    _, result = wizard(pick + [later], exit_code=0)
    assert b"Check the BotFather token" in result and b"t.me/BotFather" in result and b"/newbot" in result and b"/token" in result
    assert b"Jobber will check the bot and its webhook settings with Telegram." in result
    assert b"JOBBER_TELEGRAM_BOT_TOKEN=" not in (private / ".env").read_bytes()
    assert json.loads((private / "config.json").read_text())["connections"][-1] == {"id":"telegram", "channel":"telegram", "deferred": True}
    repair = [change, (b"Back to review", down * 4 + b"\r")]
    _, result = wizard(repair + [(b"Which connection", b"\r"), (b"Press Space", mark), *bot, later], exit_code=0)
    assert b"JOBBER_TELEGRAM_BOT_TOKEN=" not in (private / ".env").read_bytes()
    assert b"Repair  telegram" not in result.rpartition(b"Save and start Jobber")[-1]
    sys.exit(0)
if sys.argv[1:] == ["deferred-linq"]:
    first = existing + reuse + [(optional, b" \r"), (b"Linq API token", b"\r")]
    for visit in [first, []]:
        _, result = wizard(visit + [later], exit_code=0)
        assert b"Settings saved" in result and b"did not start" in result
        assert "Connection     linq · Set up later".encode() in result
        assert b"Linq CLI" not in result and b"checks assigned lines" not in result
    _, result = wizard([change, (b"Back to review", down * 5 + b"\r"),
                        (b"Which connection", b"\r"), (b"Press Space", mark),
                        (b"Linq API token", typed), (b"Retry", up + mark), later], exit_code=0)
    assert b"dashboard.linqapp.com/api-tooling" in result and b"leave blank to set up later" in result
    assert result.index(b"Jobber will ask before listing participants") < result.index(b"Linq API token")
    assert b"Linq CLI" not in result and b"LINQ_API_KEY" not in (Path(os.environ["JOBBER_HOME"]) / ".env").read_bytes()
    sys.exit(0)
if sys.argv[1:] == ["partial"]:
    workspace = os.path.join(os.environ["HOME"], "workspace")

    def occupy_workspace():
        # The path was available at review and occupied before confirmation.
        with open(workspace, "xb"):
            pass
        return down * 2 + b"\r"

    _, partial = wizard(existing + [*reuse, skip, (finish, occupy_workspace)],
                        env=dict(os.environ, JOBBER_WORKDIR=workspace))
    assert b"Settings saved" in partial and b"Cannot create the workspace" in partial, partial[-420:]
    assert partial.count(b"JOBBER_HOME=") == 1 and b" --json" not in partial
    retry = partial.strip().splitlines()[-1].decode()
    _, fixed = wizard(offer + [later], exit_code=0, command=["bash", "-c", retry], cwd=os.environ["HOME"])
    assert b"Settings saved" in fixed and b"did not start" in fixed
    sys.exit(0)

intel = os.uname().sysname == "Darwin" and os.uname().machine == "x86_64"
external = [(b"Memory service", mark if intel else down + mark), (b"Hindsight API URL", b"\r")]
if sys.argv[1:] == ["resume"]:
    owner = os.environ["HOME"]
    private = dict(os.environ, JOBBER_HOME=os.path.join(owner, "owner's private folder"))
    _, saved = wizard(offer + direct + [*external, *search_key, skip, later], env=private,
                      command=["bash", "setup.sh"], exit_code=0)
    assert b"Settings saved" in saved and b"did not start" in saved
    assert saved.strip().endswith(b" setup") and b" --apply --install" not in saved
    retry = saved.strip().splitlines()[-1].decode()
    fresh = dict(os.environ)
    fresh.pop("JOBBER_HOME")
    _, resumed = wizard([later], command=["bash", "-c", retry], cwd=owner, env=fresh, exit_code=0)
    assert optional not in resumed and b"External Hindsight" in resumed
    assert b"Checking agent-data access" not in resumed and resumed.strip().endswith(retry.encode())
    sys.exit(0)

if sys.argv[1:] == ["replace-draft-line"]:
    line = channels + [(optional, b" \r"), (b"Linq API token", b"\r")]
    withdraw = [change, (b"Manage update destinations", down * 6 + b"\r"),
                (b"Turn off updates for which destinations?", b" \r")]
    switch = channels + [(optional, b" " + down + b" \r"),
                         (b"How would you like to receive messages?", down * 2 + b"\r")]
    _, saved = wizard(line + withdraw + switch + [later], exit_code=0, step_timeout=30)
    assert "Connection     linq · Set up later · Updates off".encode() in saved
    assert b"Settings saved" in saved
    assert b"Finding your Linq numbers" not in saved and b"Telegram bot token" not in saved
    sys.exit(0)

if sys.argv[1:] == ["linq-withdraw"]:
    path = Path(os.environ["JOBBER_HOME"]) / "config.json"
    original = path.read_bytes()
    toggle = [change, (b"Manage update destinations", down * 7 + b"\r"),
              (b"Turn off updates for which destinations?", b" \r")]
    _, cancelled = wizard(toggle + [cancel], step_timeout=30)
    assert b"all chats on this line" in cancelled and b"mcp-events" in cancelled
    assert b"private-events-name" not in cancelled and path.read_bytes() == original
    _, undone = wizard(toggle * 2 + [cancel], step_timeout=30)
    assert b"Turn off updates for all chats" not in undone.rpartition(toggle[-1][0])[2]
    assert path.read_bytes() == original
    _, saved = wizard(toggle + [later], exit_code=0, step_timeout=30)
    assert b"First text needed" not in saved and b"Connect Linq" not in saved
    off = json.loads(original)
    off["connections"][0]["updates"] = False
    assert json.loads(path.read_bytes()) == off
    _, restored = wizard(toggle + [later], exit_code=0, step_timeout=30)
    assert b"Pending deliveries can resume" in restored
    assert json.loads(path.read_bytes()) == json.loads(original)
    sys.exit(0)

if sys.argv[1:] == ["withdraw"]:
    _, result = wizard([change, (b"Terminal updates", down * 6 + b"\r"),
                        (b"Allow updates in authenticated terminal chats?", b"n"), later], exit_code=0)
    assert b"updates off" in result and b"Remove on save  terminal" in result
    assert b"Checking agent-data access" not in result
    sys.exit(0)

if sys.argv[1:] == ["memory"]:
    _, result = wizard([*search_key, skip, change, (b"Change memory model", down * 5 + b"\r"),
        (b"Back to memory", down + mark), (b"Exact model ID", b"gpt-4.1-mini\r"), later], exit_code=0, step_timeout=45)
    assert result.count(b"Checking agent-data access") == 1
    assert "checklistPending" not in json.loads((Path(os.environ["JOBBER_HOME"]) / "config.json").read_text())
    for item in [b"Hindsight installed", b"(Hindsight default)", b"agent-data", optional, finish]:
        assert item in result, item
    assert result.index(b"(Hindsight default)") < result.index(b"agent-data") < result.index(optional)
    startup = result.split(b"Startup preferences", 1)[1].split(optional, 1)[0]
    assert b"heartbeat" not in startup.lower() and b"four hours" not in startup
    assert b"Paid tasks" not in startup and b"Keys set only" not in startup
    launch = result.split(b"No extra connections", 1)[1].split(b"Save and start Jobber", 1)[0]
    # Only the action menu belongs between the completed choice and Start.
    for recap in [b"First start", b"Hugging Face", b"Chat   ", b"Memory access", b"Start at login",
                  b"Local Hindsight", b"heartbeat", b"four hours", b"quiet checks", b"cost money",
                  b"Models receive", b"Search criteria", b"plaintext", b"Startup resumes"]:
        assert recap not in launch, recap
    full_review = result.split(b"Unsaved review", 1)[1]
    for item in [b"Local Hindsight", b"heartbeat", b"quiet checks", b"Search criteria go to agent-data."]:
        assert item in full_review, item
    assert b"Use this model and start" not in result and b"gpt-4.1-mini" in result
    assert b"Settings saved" in result and b"Building Jobber" not in result
    edit = [change, (b"Change memory model", down * 5 + b"\r")]
    _, again = wizard(edit + [(b"Back to memory", up + mark), cancel], step_timeout=30)
    assert optional not in again and b"Checking agent-data" not in again
    assert again.count(b"Review or change settings") >= 2
    for key in (b"\x1b", b"\x03"):
        _, closed = wizard(edit + [(b"Back to memory", key)], step_timeout=30)
        assert b"Setup cancelled" in closed
        assert b"Review or change settings" not in closed.rpartition(b"Back to memory")[2]
    sys.exit(0)

if sys.argv[1:] == ["custom"]:
    _, result = wizard([(provider, find_provider(openai)), enter_id[1],
        (b"Use your existing OpenAI API key?", b"\r"),
        (b"agent-data API key", typed), skip, cancel])
    assert b"OPENAI_BASE_URL" in result and b"AGENT_DATA_BASE_URL" in result
    assert b"platform.openai.com" not in result and b"agent-data.motie.dev" not in result
    assert b"Checking agent-data access" not in result and b"Access remains unchecked" in result
    sys.exit(0)

# Enter alone never chooses a vendor. Search only after the owner asks for models.
first = cancel_at([(provider, b"\x1b")])
assert b"Linq" not in first and b"PostgreSQL" not in first
cancel_at([(provider, find_provider(openai)), (b"OpenAI API key", typed), (b"Back to providers", up + mark), (provider, b"\x1b")])
cancel_at([(b"Which features", b"\x1b")], "--", "--software-only")
for label in [b"OpenAI", b"Anthropic", b"Google Gemini", b"OpenRouter"]:
    model = cancel_at([(provider, find_provider(label + b" (API key)")), (label + b" API key", b"\x1b")])
    assert b"Back to providers" not in model
plan = cancel_at([(provider, b"chatgpt"), (b"ChatGPT (sign in)", b"\x1b")])
assert b"ChatGPT" in plan and b"sign in" in plan and b"Enter a model ID" not in plan + first
if not intel:
    local = cancel_at(direct + [(b"Save and finish later", b"\x1b")])
    assert b"Hindsight" in local and b"CPU" in local and b"hindsight-api==" in local
    assert optional not in local and b"agent-data API key" not in local
    assert b"separate permission" not in local
    details = local.replace(b"\r\n", b"\n")
    assert b"Jobber uses Hindsight to remember your preferences and past searches." in details
    assert b"\n\nLocal installation needs several GB of disk space.\nRetrieval uses CPU by default." in details
    assert b"\n\n  Software to install\n" in details
    assert "\n  • hindsight-api==".encode() in details and b"\n\nLocal memory sends" in details
memory = direct + external
search = cancel_at(memory + [(b"agent-data API key", b"\x1b")])
assert b"https://agent-data.motie.dev/settings/account#api-key" in search
assert b"Jobber uses agent-data to find current job openings.\n\nGet your API key" in search.replace(b"\r", b"")
assert b"Jobber sends your messages" not in search and b"Jobber saves your key in plaintext" not in search
service = memory + search_key
for columns in ("60", "80"):
    connections = cancel_at(service + [(optional, b"\x1b")], env=dict(os.environ, COLUMNS=columns))
    # The preceding account retry list has its own Space hint.
    connections = connections.partition(optional)[2]
    assert checked not in connections and b"Terminal" not in connections
    assert b"Telegram\n\n  Assistants\n" in connections.replace(b"\r", b"")
    assert connections.count(b"Space Select") == 1 and b"Space: select" not in connections
    for name in [b"iMessage, RCS or SMS (Linq)", b"Telegram", b"OpenClaw", b"Hermes", b"Claude Code", b"A2A app"]:
        assert name in connections
common = service + [skip]
review = cancel_at(common + [cancel])
assert b"openai / gpt-4.1" in review and b"Jobber saves keys in plaintext in your private .env." in review
assert b"External Hindsight" in review and b"pg0-embedded==" in review
assert b"hindsight-api==" not in review
for evidence in [b"Software to install", b"Review or change settings", b"View technical details"]:
    assert evidence in review, evidence
for detail in [b"Linq", b"adapter constructed", b"catalog entries", b"shared owner password", b"context tokens"]:
    assert detail not in review, detail
_, override = wizard(common + [change, (b"Reasoning and model options", down + b"\r"),
                    (b"Reasoning (Eve setting)", b"low\r"), change, (b"Change connections", b"\x1b")])
assert b"openai / gpt-4.1" in override and b"low reasoning" in override
assert override.count(b"Checking agent-data access") == 1
details, closed = wizard(common + [(finish, down * 3 + b"\r"), (b"Back to review", b"\x1b")])
assert b"Checkout build inspection" in details and b"Credentials" in details
assert b"\n\nCheckout build inspection" in details.replace(b"\r", b"")
assert b"Run npm run connect after startup." in details
assert b"Setup cancelled" in closed and b"Changes not saved" in closed
assert closed.count(b"JOBBER_HOME=") == 1 and b"\n\nJOBBER_HOME=" in closed.replace(b"\r", b"")

# External addresses and custom account settings must stay private.
review = cancel_at(direct + [external[0], (b"Hindsight API URL", b"http://127.0.0.1:8888/private-path\r"), *search_key, skip, cancel])
assert b"External Hindsight" in review and b"hindsight-api==" not in review
assert b"pg0-embedded==" in review and b"HINDSIGHT_API_URL" in review
preconfigured = dict(os.environ, HINDSIGHT_API_URL="http://localhost:8888/private-path")
_, review = wizard(direct + [(b"Memory service", mark), *search_key, skip, (finish, b"\r"), (b"Approve these destinations", b"\x1b")], env=preconfigured)
assert b"External Hindsight" in review and b"http://localhost:8888" in review
assert b"HINDSIGHT_API_URL" in review and b"HINDSIGHT_API_KEY" not in review
cloud = dict(os.environ, HINDSIGHT_API_URL="https://api.hindsight.vectorize.io")
cancel_at(direct + [(b"Memory service", mark), (b"HINDSIGHT_API_KEY", b"\x1b")], env=cloud)
blocked = dict(os.environ, JOBBER_HINDSIGHT_PYTHON=os.path.join(os.environ["HOME"], "missing", "python"))
_, review = wizard(direct + [external[0], external[1]], env=blocked)
assert b"JOBBER_HINDSIGHT_PYTHON" in review and b"Checking agent-data access" not in review
gateway = [(provider, find_provider(b"Gateway")), (b"Enter a model ID", down + mark), (b"Exact model ID", b"openai/gpt-4.1\r"),
           (b"Vercel AI Gateway API key", typed), (b"Memory service", b"\x1b")]
review = cancel_at(gateway)
if not intel:
    assert b"public Gateway catalog" in review
custom = dict(os.environ, OPENAI_BASE_URL="http://localhost:11434/v1")
_, review = wizard([(provider, find_provider(openai)), enter_id[1], (b"Memory service", b"\x1b")], env=custom)
assert b"localhost:11434" not in review and b"Public discovery is disabled" in b" ".join(review.split())
pinned = dict(os.environ, JOBBER_TIMEZONE="America/Chicago", JOBBER_HINDSIGHT_MODE="external")
review = cancel_at(direct + [*search_key, skip, change, (b"Change connections", b"\x1b")], env=pinned)
assert b"America/Chicago" in review and b"JOBBER_TIMEZONE" in review and b"Change time zone" not in review
assert b"JOBBER_HINDSIGHT_MODE" in review

os.environ["JOBBER_HINDSIGHT_MODE"] = "external"
bot_only = direct + search_key + [(optional, down + b" \r")]
mode = cancel_at(bot_only + [(b"Set up later", b"\x1b")])
assert "● On this computer (recommended)".encode() in mode
assert b"Through an existing HTTPS webhook" in mode
bot = [(b"How would you like to receive messages?", b"\r"), (b"Telegram bot token", typed),
       (b"Enter a different bot token", down + mark)]
phone = cancel_at(bot_only + bot + [cancel])
assert b"Connection     telegram" in phone
line = direct + [*search_key, (optional, b" \r"), (b"Linq API token", b"\r"), change,
                 (b"Choose additional software for Linq", down * 4 + b"\r"), (b"Which features", b" " + down + b" \r")]
software = cancel_at(line + [cancel])
assert b"Linq CLI" in software
without = cancel_at(line + channels + [(optional, b" \r"), cancel])
assert b"Linq CLI" not in without and b"Connection     linq" not in without
accounts = cancel_at(direct + search_key + [skip] + channels + [
    (optional, down * 7 + b" " + down * 2 + b" \r"),
    (b"Name a connection for", b"\r"), (b"Press Space", down * 2 + mark), (b"Short name", b"work\r"), (b"mcp:work", b"\x1b")])
assert b"mcp:work" in accounts and b"Other MCP app" in accounts
assert checked + b"Terminal" not in accounts
review = cancel_at(bot_only + bot + channels + [(optional, down + b" \r"), cancel])
assert b"Connection     telegram" not in review
