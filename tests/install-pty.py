"""Exercise the owner's two installation commands in disposable terminal sessions."""
import errno
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import select
import shlex
import shutil
import signal
import socket
import struct
import subprocess
import tempfile
import termios
import time
import unittest

from uninstall import check_full, check_busy_repair, check_preview, check_ownership, check_running, check_protection, check_git_history

# Isolate a contributor's existing jobber command from the empty-home checks.
# Exercise conflicts explicitly below. https://docs.python.org/3/library/shutil.html#shutil.which
os.environ["PATH"] = os.pathsep.join(folder for folder in os.get_exec_path()
                                    if folder and not shutil.which("jobber", path=folder))
candidate = Path(__file__).resolve().parents[1]
cache = subprocess.check_output(["npm", "config", "get", "cache"], text=True).strip()
wizard = ("Model provider",)


def terminal(home, command, steps, *, code=1, **options):
    # A piped bootstrap needs a controlling terminal, not just an open descriptor.
    # https://docs.python.org/3/library/pty.html#pty.fork
    env = dict(HOME=str(home), PATH=os.environ["PATH"], TERM="xterm-256color",
               EVE_TELEMETRY_DISABLED="1", GIT_ALLOW_PROTOCOL="file",
               GIT_CONFIG_NOSYSTEM="1", npm_config_offline="true",
               npm_config_cache=cache, npm_config_update_notifier="false")
    columns = int(os.environ.get("JOBBER_TEST_COLUMNS", "80"))
    env.update(COLUMNS=str(columns), LINES="24")
    if os.environ.get("NO_COLOR"):
        env.update(NO_COLOR="1")
    elif os.environ.get("FORCE_COLOR"):
        env.update(FORCE_COLOR="1")
    env.update(options)
    # Refuse external provider connections. Preserve local HTTP and file mirrors.
    env.update(NODE_USE_ENV_PROXY="1", HTTPS_PROXY="http://127.0.0.1:1",
               HTTP_PROXY="http://127.0.0.1:1", NO_PROXY="127.0.0.1,localhost")
    pid, fd = pty.fork()
    if not pid:
        os.chdir(home)
        os.execvpe("bash", ["bash", "-o", "pipefail", "-c", command], env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 24, columns, 0, 0))
    result = bytearray()
    responses = iter(steps)
    prompt = next(responses, None)
    start = 0
    # A cold managed install under translation includes its first service
    # launch. Bound both the full PTY and each prompt on a monotonic clock.
    total, step = (600, 360) if "JOBBER_TEST_MANAGED" in os.environ else (300, 180)
    opened = time.monotonic()
    deadline = opened + total
    step_end = opened + step
    last = "start"
    try:
        while True:
            remaining = min(step_end, deadline) - time.monotonic()
            if remaining <= 0 or not select.select([fd], [], [], remaining)[0]:
                bound = "total" if deadline <= step_end else "step"
                raise AssertionError(f"{bound} timeout at {time.monotonic() - opened:.1f}s waiting for "
                                     f"{prompt[0] if prompt else 'exit'}, last matched {last}")
            try:
                chunk = os.read(fd, 8192)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
                break
            if not chunk:
                break
            result += chunk
            if prompt and any(s.encode() in result[start:] for s in prompt[0]):
                os.write(fd, (prompt[1]() if callable(prompt[1]) else prompt[1]).encode())
                now = time.monotonic()
                last = f"{prompt[0]} at {now - opened:.1f}s"
                step_end = now + step
                start = len(result)
                prompt = next(responses, None)
    except BaseException:
        os.killpg(pid, signal.SIGKILL)
        raise
    finally:
        os.close(fd)
        status = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
    output = result.decode().replace("\r", "")
    if os.environ.get("JOBBER_TEST_MANAGED") and "Model provider" in output:
        name = "wizard.log" if "Jobber session " in output else "reinstall.log"
        with (home.parent / name).open("x") as stream:
            stream.write(output)
    assert not prompt, (prompt[0], status)
    assert (status != 0 if code is None else status == code), status
    return output


def baseline(owner):
    # Translated Linux executables can populate empty cache directories even
    # for true. Compare every path with this baseline, including hidden files.
    subprocess.run(["true"], env=dict(HOME=str(owner), PATH=os.environ["PATH"]), check=True)
    return set(owner.rglob("*"))


def shell(owner, command, *, path, executable="bash", code=0, login=False):
    # Each invocation starts without the installer’s current directory or environment.
    folder = owner / "another folder"
    folder.mkdir(exist_ok=True)
    # Login shells source /etc/profile, which can replace the controlled PATH.
    # https://manpages.debian.org/bookworm/bash/bash.1.en.html#INVOCATION
    flags = "-lc" if login else "-c"
    result = subprocess.run([executable, flags, command], cwd=folder, capture_output=True,
                            text=True, stdin=subprocess.DEVNULL, timeout=30,
                            env=dict(HOME=str(owner), PATH=path, EVE_TELEMETRY_DISABLED="1",
                                     npm_config_offline="true", npm_config_cache=cache))
    assert result.returncode == code, result.returncode
    return result


cancel = [(wizard, "\x1b")]
prepare = [(("Choose a number:",), "1\r")]
cancel_install = [(("Choose a number:",), "\r"), (("Choose a number:",), "3\r")]


def check_persistent_path(checkout):
    # Real interactive login and non-login shells start without the previous
    # terminal's exports. Exercise refusal, acceptance and idempotence.
    for name in ("bash", "zsh"):
        executable = shutil.which(name)
        if not executable:
            continue
        with tempfile.TemporaryDirectory() as tmp:
            owner = Path(tmp).resolve()
            profiles = [owner / ".bashrc", owner / ".bash_profile"] if name == "bash" else [owner / ".zshrc"]
            for profile in profiles:
                profile.write_text("# previous configuration")
            start = "bash " + shlex.quote(str(checkout / "setup.sh"))
            ask = "Update these shell settings?"
            decline = terminal(owner, start, [*prepare, key(ask, "n\r"), *cancel],
                               SHELL=executable)
            for profile in profiles:
                assert profile.name in decline and profile.read_text() == "# previous configuration"
            terminal(owner, start, [key(ask, "y\r"), *cancel], SHELL=executable)
            written = [profile.read_text() for profile in profiles]
            assert all(text.startswith("# previous configuration\n") and text.count("export PATH=") == 1 for text in written)
            if name == "bash":
                assert not (owner / ".profile").exists()
            again = terminal(owner, start, cancel, SHELL=executable)
            assert ask not in again and written == [profile.read_text() for profile in profiles]
            for flags in ["-ic", "-lic"]:
                env = dict(HOME=str(owner), SHELL=executable, PATH="/usr/bin:/bin:/usr/sbin:/sbin",
                           EVE_TELEMETRY_DISABLED="1", npm_config_offline="true")
                result = subprocess.run([executable, flags, "command -v jobber && jobber status"],
                                        env=env, cwd=owner, text=True, stdin=subprocess.DEVNULL,
                                        capture_output=True, check=True, timeout=30)
                path, state = result.stdout.split("\n", 1)
                assert path == str(owner / ".local/bin/jobber") and json.loads(state)["state"] == "stopped"
            print(f"Fresh {name} finds jobber after explicit approval. Decline and repeat preserve profiles.")


def check_launcher(checkout):
    manual = "bash " + shlex.quote(str(checkout / "setup.sh"))
    with tempfile.TemporaryDirectory() as tmp:
        owner = Path(tmp).resolve()
        short_path = str(owner / ".local/bin") + ":" + os.environ["PATH"]
        output = terminal(owner, f"cd {shlex.quote(str(checkout))} && bash setup.sh",
                          [*prepare, *cancel],
                          JOBBER_HOME=str(owner / "private data"), PATH=short_path)
        assert str(checkout) in output and str(owner / "private data") in output
        assert "Setup cancelled" in output
        node = subprocess.check_output(["node", "-p", "process.versions.node"], text=True).strip()
        assert "Node.js " + node in output and "npm " in output and "reused" in output
        print("Checkout opens the wizard in place with the selected private home.")

        fresh_path = str(owner / ".local/bin") + ":/usr/bin:/bin:/usr/sbin:/sbin"
        for executable in ["bash", "zsh"]:
            if not shutil.which(executable, path=fresh_path):
                continue
            state = json.loads(shell(owner, "jobber status", path=fresh_path, executable=executable).stdout)
            assert state["state"] == "stopped" and state["home"] == str(owner / "private data")
            print(f"Fresh {executable} finds the selected private home outside the application.")

        assert "jobber setup" in state["modelSettings"]["next"] and state["next"].endswith("jobber setup")
        full = owner / ".local/bin/jobber"
        direct = shell(owner, shlex.quote(str(full)) + " --help", path="/usr/bin:/bin:/usr/sbin:/sbin")
        assert str(full) in direct.stdout and "npm run" not in direct.stdout
        for command in ["jobber", 'jobber --print "one message"', "jobber usage --session ID",
                        "jobber models show", "jobber config"]:
            failed = shell(owner, command, path=fresh_path, code=1)
            assert not failed.stdout and failed.stderr.strip().endswith("jobber setup")
            assert "ENOENT" not in failed.stderr and "npm run" not in failed.stderr
        assert not (owner / "private data/config.json").exists()
        start = shell(owner, "jobber start", path=fresh_path, code=1)
        assert start.stderr.strip().endswith("jobber setup") and "npm run" not in start.stderr
        assert not (owner / "private data/runtime.json").exists()
        assert json.loads(shell(owner, "jobber status", path=fresh_path).stdout)["state"] == "stopped"
        print("An unconfigured chat points to setup and leaves the installation stopped.")

        # Even an unavailable credential file must not prevent launcher help.
        unusable = owner / "private data/.env"
        unusable.mkdir()
        help_text = shell(owner, "jobber --help", path=fresh_path).stdout
        assert shell(owner, "jobber -h", path=fresh_path).stdout == help_text
        assert shell(owner, shlex.quote(str(full)) + " -h", path="/usr/bin:/bin:/usr/sbin:/sbin").stdout == direct.stdout
        for text in (help_text, direct.stdout):
            assert re.search(r" start +Start.*\n.* stop +Stop.*\n.* status +Check", text)
            assert "/exit" in text and "leave Jobber running" in text
        unusable.rmdir()
        for operation in ("setup", "start", "stop", "status", "uninstall"):
            assert "jobber " + operation in help_text
            assert str(full) + "' " + operation in direct.stdout
        assert "jobber --session ID" in help_text and "jobber --print" in help_text
        assert "jobber usage --session" in help_text and "npm run" not in help_text
        options = shell(owner, "jobber setup --json --help", path=fresh_path)
        assert "--repair" in json.loads(options.stdout)["options"] and "npm run" not in options.stdout
        repair = terminal(owner, "jobber setup --software-only", [(("Which features",), "\x1b")], PATH=fresh_path)
        assert repair.strip().endswith("jobber setup --software-only")
        print("One-shot and resume help plus optional software repair use the same entry.")

        # Contributor setup saves the selection without preparing this home or a build.
        shell(owner, "JOBBER_HINDSIGHT_MODE=external jobber setup --provider openai --model gpt-4.1", path=fresh_path)
        models = json.loads(shell(owner, "jobber models show", path=fresh_path).stdout)
        config = json.loads(shell(owner, "jobber config", path=fresh_path).stdout)
        assert models["saved"]["main"]["model"] == "gpt-4.1"
        assert config["nativeModels"]["saved"] == models["saved"]
        assert shell(owner, "jobber", path=fresh_path, code=1).stderr.strip().endswith("jobber setup")
        assert not (owner / "private data/runtime.json").exists()
        print("Saved choices alone never make a different home's build ready.")

        # Reopen without the original Node, npm or uv directory in PATH.
        tools = owner / "utilities"
        tools.mkdir()
        for name in ("bash", "grep", "stat", "mkdir", "dirname", "basename", "mktemp", "mv",
                     "rm", "uname", "sw_vers", "getconf", "curl", "tar", "sha256sum", "shasum",
                     "ps", "env", "printenv", "sed", "cat", "cmp"):
            if shutil.which(name):
                (tools / name).symlink_to(shutil.which(name))
        clean = str(tools)
        for mode in ("add", "skip", "occupied"):
            with tempfile.TemporaryDirectory() as blank:
                fresh = Path(blank).resolve()
                target = fresh / ".local/bin/jobber"
                edit = [key("Choose a number:", "2\r")] if mode == "skip" else []
                output = terminal(fresh, manual, [*edit, *prepare, key("Download private Node", "n\r")], PATH=clean)
                assert not (fresh / ".jobber/node").exists() and "24.24.0" in output and not target.exists()
                assert "Application ready" not in output and "Setup unfinished" in output
                if mode == "occupied":
                    target.parent.mkdir(parents=True)
                    target.write_text("Keep this file")
                retry = output.strip().splitlines()[-1]
                reopened = terminal(fresh, retry, [*prepare, *cancel])
                if mode == "occupied":
                    assert target.read_text() == "Keep this file"
                    assert "Skip adding" not in reopened and "Add the jobber" not in reopened
                else:
                    assert target.exists() == (mode == "add")
                status = installed_commands(reopened)[1]
                checked = shell(fresh, status, path="/usr/bin:/bin:/usr/sbin:/sbin")
                assert json.loads(checked.stdout)["home"] == str(fresh / ".jobber")
                print(f"Declined private Node, restored tools and followed the printed retry ({mode}).")
        output = terminal(owner, manual, [key("Memory service", "\x1b")], PATH=clean)
        assert node in output
        assert str(owner / "private data") in output
        print("Returning without an override reuses the same private home.")

        moved = owner / "owner's moved data"
        (owner / "private data").rename(moved)
        output = terminal(owner, "jobber setup", [], PATH=fresh_path, JOBBER_HOME=str(moved))
        assert "unavailable" in output and "JOBBER_HOME" in output
        # Replace only the missing location. Keep the printed checkout command.
        retry = output.strip().splitlines()[-1]
        assert shlex.split(retry) == ["JOBBER_HOME=" + str(owner / "private data"), "bash", str(checkout / "setup.sh")]
        retry = "JOBBER_HOME=" + shlex.quote(str(moved)) + " bash " + retry.split(" bash ", 1)[1]
        terminal(owner, retry, [key("Choose a number:", "2\r")], PATH=fresh_path)
        assert "unavailable" in shell(owner, "jobber status", path=fresh_path, code=1).stderr
        # Reselection preserves the saved absolute Python path. A missing
        # interpreter stops setup before the memory prompt. See docs/storage.md#installation.
        settings = moved / "config.json"
        before = settings.read_bytes()
        assert Path(json.loads(before)["hindsight"]["python"]).is_relative_to(owner / "private data")
        output = terminal(owner, retry, prepare, PATH=fresh_path)
        assert "no usable Python" in output and "JOBBER_HINDSIGHT_PYTHON" in output
        assert output.strip().endswith("jobber setup") and settings.read_bytes() == before
        state = json.loads(shell(owner, "jobber status", path=fresh_path).stdout)
        assert state["home"] == str(moved) and state["state"] == "stopped"
        assert not (owner / "private data").exists()
        print("Reselection remembers the moved home, preserves saved paths and explains how to restore Python.")

    with tempfile.TemporaryDirectory() as tmp:
        owner = Path(tmp).resolve()
        before = baseline(owner)
        detached = subprocess.run(["bash", str(checkout / "setup.sh")], capture_output=True,
                                  cwd=owner, start_new_session=True, stdin=subprocess.DEVNULL,
                                  env=dict(HOME=str(owner), JOBBER_HOME="private data",
                                           EVE_TELEMETRY_DISABLED="1", PATH=os.environ["PATH"]))
        assert detached.returncode != 0 and set(owner.rglob("*")) == before
        retry = detached.stderr.decode().strip().splitlines()[-1]
        output = terminal(owner, retry, [key("Choose a number:", "2\r"), *prepare, *cancel])
        assert not (owner / ".local/bin/jobber").exists()
        fallback = output.strip().splitlines()[-1]
        assert fallback.endswith(" setup") and fallback != "jobber setup"
        assert "Setup cancelled" in terminal(owner, fallback, cancel)
        assert not (owner / ".local/bin/jobber").exists()
        assert str(owner / "private data") in output
        print("Detached checkout writes nothing. Its command works in a new terminal.")

    with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory(dir=checkout) as inside:
        owner = Path(tmp).resolve()
        (owner / "alias").symlink_to(inside)
        output = terminal(owner, manual, [], JOBBER_HOME="alias/private")
        assert "outside" in output and not list(Path(inside).iterdir())
        print("A private home inside the checkout is refused, even through a link.")
    with tempfile.TemporaryDirectory() as tmp:
        owner = Path(tmp).resolve()
        private = owner / ".jobber"
        private.mkdir()
        private.chmod(0o755)
        output = terminal(owner, manual, [])
        assert "700" in output and not list(private.iterdir())
        print("Setup never stores paths in a shared private home.")

    # A foreign executable anywhere on the incoming PATH, or an occupied file
    # even off PATH, must survive. Only exercise the printed full command.
    for conflict in ["elsewhere", "file", "dangling link"]:
        with tempfile.TemporaryDirectory() as tmp:
            owner = Path(tmp).resolve()
            target = owner / ".local/bin/jobber"
            other = owner / "private tools/jobber" if conflict == "elsewhere" else target
            other.parent.mkdir(parents=True)
            profile = owner / ".bash_profile"
            profile.write_text("# My shell settings\n")
            path = os.environ["PATH"]
            if conflict == "file":
                other.write_bytes((checkout / "scripts/jobber").read_bytes() + b"\n# My edits\n")
                other.chmod(0o700)
                saved = other.read_bytes()
            elif conflict == "elsewhere":
                other.symlink_to(shutil.which("true"))
                path = str(target.parent) + ":" + str(other.parent) + ":" + path
            else:
                other.symlink_to(owner / "missing")
            output = terminal(owner, manual, [*prepare, *cancel], PATH=path)
            fallback = output.strip().splitlines()[-1]
            assert "untouched" in output and "export PATH" not in output
            assert fallback.endswith(" setup") and fallback != "jobber setup"
            status = installed_commands(output)[1]
            result = shell(owner, status, path=path)
            assert json.loads(result.stdout)["home"] == str(owner / ".jobber")
            assert profile.read_text() == "# My shell settings\n" and not (owner / ".zshrc").exists()
            if conflict == "file":
                assert other.read_bytes() == saved
            else:
                assert other.is_symlink()
            if conflict == "elsewhere":
                assert not target.exists()
            print(f"Full command works and preserves the conflict ({conflict}) and shell settings.")


def key(prompt, keys="\r"):
    return ((prompt,), keys)


def check_setup_order(output, *, managed):
    memory = ["Hindsight installed", "Memory model"] if managed else ["Hindsight API URL"]
    order = ["Model provider", "OpenAI API key", "Exact model ID", "Memory service", *memory,
             "agent-data API key", "Startup preferences", "What would you like to connect?",
             "Messaging", "iMessage, RCS or SMS (Linq)", "Telegram", "Assistants",
             "OpenClaw", "Hermes", "Claude Code", "Codex", "OpenCode", "Other MCP app", "A2A app",
             "Enter Continue or skip", "No extra connections"]
    startup = output.split("Startup preferences", 1)[1].split("What would you like to connect?", 1)[0]
    assert "heartbeat" not in startup.lower() and "four hours" not in startup
    position = 0
    for label in order:
        position = output.index(label, position) + len(label)
    return output[position:]


def check_first_chat(output, warnings):
    start, _, chat = output.partition("Jobber session ")
    start = check_setup_order(start, managed=True)
    order = ["Save and start Jobber", "Next   Open chat", "Building Jobber", "Local database ready",
             "Starting Hindsight", "Hindsight ready", "Checking background work", "Heartbeat  active · every four hours"]
    positions = [start.index(item) for item in order]
    assert positions == sorted(positions) and start.count("Next   Open chat") == 1
    assert re.search(r"(?:Building Jobber|Preparing local database|Starting Hindsight \(memory\)|Starting Jobber) +\[[1-9]\d*s\]", start)
    assert "Hindsight needs separate permission" not in start
    approval = start.split("Save and start Jobber", 1)[0]
    assert "397 MB" not in approval and "Memory access" not in approval
    assert "heartbeat" not in approval.lower() and "quiet checks" not in approval
    assert start.count("Heartbeat  active · every four hours") == 1
    assert re.search(r"Next run +.+ \d{2}:\d{2} UTC \(scheduled\)", start)
    assert "Check status" in start and " status" in start
    assert "Stop background work" in start and "This conversation can receive updates." in start
    assert "Tell Jobber" in start and "/exit" in start and "Open a new" not in start
    assert "Open a new" in chat and chat.count("⚠") == warnings


def managed_return(owner, app, command, steps, options, full):
    # Explicit local run only. Retain the home for recovery if shutdown fails.
    # See CONTRIBUTING.md for isolated assets and scheduling requirements.
    private = owner / ".jobber"
    # A shell-only address disappears on clean resume. Use the ordinary
    # managed endpoint and refuse to share it. Launch rechecks availability.
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", 8888))
    env = dict(PATH=os.environ["PATH"], HOME=str(owner), TMPDIR=str(owner.parent),
               EVE_TELEMETRY_DISABLED="1", HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
               HF_HOME=os.environ["HF_HOME"], JOBBER_HINDSIGHT_PYTHON=os.environ["JOBBER_HINDSIGHT_PYTHON"],
               JOBBER_TIMEZONE="UTC", JOBBER_PORT="0",
               npm_config_offline="true", npm_config_cache=cache)
    if "JOBBER_TEST_PG0" in os.environ:
        env["PG0_EXECUTABLE"] = str(shutil.copy2(os.environ["JOBBER_TEST_PG0"], owner.parent / "pg0"))
    for name in ("PG0_INSTALLATION_DIR",):
        if name in os.environ:
            env[name] = os.environ[name]

    env.update(NODE_USE_ENV_PROXY="1", HTTPS_PROXY="http://127.0.0.1:1",
               HTTP_PROXY="http://127.0.0.1:1", NO_PROXY="127.0.0.1,localhost")
    launcher = owner / ".local/bin/jobber"

    def accept():
        if "JOBBER_TEST_CATALOG" in os.environ:
            target = app / ".eve/cache/model-catalog.json"
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(os.environ["JOBBER_TEST_CATALOG"], target)
        return "\r"

    # The new test schedule is 00:00, 04:00, ... UTC. Avoid a live wake-up.
    if 4 * 3600 - time.time() % (4 * 3600) < 15 * 60:
        raise RuntimeError("Repeat with a new workspace after the next four-hour boundary in UTC.")
    try:
        output = terminal(owner, command, [*prepare, *steps,
                          key("Save and start Jobber", accept), key("end a message", "/exit\r")],
                          code=0, **options, **env)
        assert "local input" not in output and output.count("Checking agent-data access") == 1
        assert output.count("Jobber session ") == 1 and "No model input recorded" in output
        warnings = 0
        if full and "JOBBER_TEST_CATALOG" not in os.environ and "⚠" in output.split("Jobber session ", 1)[1]:
            # An offline unseeded build can lack only the public model catalog.
            # Seeding it would intentionally preserve an owner-modified .eve.
            diagnostics = json.loads((app / ".eve/discovery/diagnostics.json").read_bytes())
            assert diagnostics["summary"] == dict(errors=0, warnings=1)
            assert [item["code"] for item in diagnostics["diagnostics"]] == ["compile/model-metadata-unavailable"]
            warnings = 1
            print("Unseeded build reported the unavailable public catalog.")
        check_first_chat(output, warnings)
        assert "Build and start Jobber now?" not in output and "Open Terminal now?" not in output
        session = output.split("Jobber session ", 1)[1].split()[0]
        resume = next(line for line in reversed(output.splitlines()) if line.endswith("--session " + session))
        assert shlex.split(resume) == [str(launcher), "--session", session]
        resumed = terminal(owner, resume, [key("end a message", "/exit\r")], code=0,
                           PATH="/usr/bin:/bin:/usr/sbin:/sbin")
        assert "Jobber session " + session in resumed and "No model input recorded" in resumed
        assert resumed.count("⚠") == warnings
        print("Reached an idle chat and resumed the same session through the printed command.")
        check_running(owner, app, terminal, env)
        if full:
            return check_full(owner, app, command, options, terminal, env)
        if "JOBBER_TEST_PG0" in os.environ:
            from retain import check_retained
            return check_retained(owner, app, command, options, env, terminal, resume)
        with (owner.parent / "operation.log").open("xb") as log:
            subprocess.run(["npm", "run", "test:operation"], cwd=app, check=True,
                           env=dict(env, JOBBER_HOME=str(private), JOBBER_TEST_LAUNCHER="1",
                                    JOBBER_TEST_SESSION=session, JOBBER_TEST_CONNECTIONS="terminal"),
                           stdout=log, stderr=subprocess.STDOUT)
        print("Repeated start, idle resume, heartbeat and shutdown verified.")
    finally:
        if (private / "runtime.json").exists() and json.loads((private / "runtime.json").read_text())["state"] != "stopped":
            subprocess.run([launcher, "stop"], cwd=owner, env=env, check=True)


def installed_commands(output):
    before_wizard = output.split("── Model provider", 1)[0]
    commands = [line.strip() for line in before_wizard.splitlines()
                if line.strip() != "Resume setup" and line.strip().endswith((" setup", " status"))]
    assert len(commands) == 1
    setup = commands[0].removeprefix("Resume setup   ")
    assert "Resume setup   " + setup in before_wizard or "Resume setup\n    " + setup in before_wizard
    assert setup.endswith(" setup")
    return setup, setup.removesuffix("setup") + "status"


def review_and_return(owner, app, retry, entry, revision, full=False, **options):
    private = owner / ".jobber"
    down = "\x1b[B"
    mark = " \r"
    chat = [key("Model provider"), key("Press Space", "OpenAI (API key)" + down + mark), key("OpenAI API key", "local input\r"),
            key("Enter a model ID", down + mark), key("Exact model ID", "gpt-4.1\r")]
    search = [key("agent-data API key", "local input\r"), key("Continue unchecked"), key("Press Space", down + mark),
              key("What would you like to connect?")]
    if "JOBBER_TEST_MANAGED" in os.environ:
        return managed_return(owner, app, retry, [*chat, key("Memory service", mark), *search], options, full)
    intel = os.uname().sysname == "Darwin" and os.uname().machine == "x86_64"
    change = key("Review or change settings", down + "\r")
    external = [key("Memory service", mark if intel else down + mark), key("Hindsight API URL")]
    choose = [*chat, *external, *search]
    if full:
        output = terminal(owner, retry, [*prepare, *choose, key("Save and finish later", down * 2 + "\r")],
                          code=0, **options)
        assert "Settings saved" in output and "External Hindsight" in output and "local input" not in output
        return check_full(owner, app, retry, options, terminal)
    output = terminal(owner, retry, [*prepare, *choose,
                      change, key("Change connections", down * 2 + "\r"), key("Add another account", down * 7 + mark),
                      key("Review or change settings", "\x1b")], **options)
    # Clack colors the tick separately from the label in a controlling PTY.
    # https://nodejs.org/api/util.html#utilstripvtcontrolcharactersstr
    visible = subprocess.check_output(["node", "-p",
        "require('node:util').stripVTControlCharacters(require('node:fs').readFileSync(0,'utf8'))"],
        input=output, text=True)
    for label in ["Jobber packages and Eve patch verified", "── Model provider", "What would you like to connect?",
                  "openai / gpt-4.1", "Setup cancelled", "Changes not saved",
                  "External Hindsight"]:
        assert label in visible, label
    first, _, edited = visible.partition("Review or change settings")
    check_setup_order(first, managed=False)
    assert "Enter Continue or skip" in edited and "Setup order   Other MCP app" in edited
    assert "Connection     terminal · Updates enabled" in edited
    assert "Connection     mcp" not in first and "Connection     mcp · " in edited
    assert "local input" not in output
    assert not (private / "config.json").exists() and not (private / ".env").exists()
    assert (app / "node_modules/eve/package.json").exists()
    assert not (app / "optional/linq/node_modules").exists()
    assert str(app) in output and str(private) in output
    acquisition = "checkout " + revision
    if entry == "pipe":
        info = app.stat()
        acquisition = f"downloaded {revision} {info.st_dev}:{info.st_ino}"
    info = (owner / ".local/bin/jobber").stat()
    assert (private / "installation").read_text().splitlines() == [
        str(app), str(private), "installed", acquisition, f"launcher {info.st_dev}:{info.st_ino}"]
    assert private.stat().st_mode & 0o777 == 0o700
    tools = (private / "installation-tools").read_text().splitlines()
    assert tools[:2] == [str(Path(shutil.which(tool)).parent.resolve()) for tool in ("node", "npm")]
    version = subprocess.check_output(["node", "-p", "process.versions.node"], text=True).strip()
    npm = subprocess.check_output(["npm", "--version"], text=True).strip()
    assert f"✓ Node.js {version} and npm {npm} reused" in output
    assert "patch-package" not in output and "apply-patches" not in output
    print("Installed base packages and verified Eve. Added MCP alongside Terminal, then cancelled without saving.")
    setup, status = installed_commands(output)
    assert shlex.split(setup) == [str(owner / ".local/bin/jobber"), "setup"]
    enable = 'export PATH="$PATH:$HOME/.local/bin"'
    assert enable in output and "command -v jobber" in output
    verify = '[[ $(command -v jobber) -ef "$HOME/.local/bin/jobber" ]]'
    for instruction in [status, enable + " && " + verify + " && jobber status"]:
        returned = shell(owner, instruction, path="/usr/bin:/bin:/usr/sbin:/sbin", login=True)
        state = json.loads(returned.stdout)
        assert state["state"] == "stopped" and state["home"] == str(owner / ".jobber")
    print("A login shell runs the full command and the documented PATH instruction.")

    resume = output.strip().splitlines()[-1]
    assert shlex.split(resume) == [str(owner / ".local/bin/jobber"), "setup"]
    elsewhere = "cd 'another folder' && "
    edit = [change, key("Heartbeat and notification", "\x1b[A" * 2 + "\r"),
            key("Tab then Enter", "Use Terminal for brief updates.\t\r")]
    records = [private / name for name in ("installation", "installation-tools")]
    original = [record.stat().st_mtime_ns for record in records]
    draft = terminal(owner, elsewhere + setup, [*choose, *edit, key("Save edited instructions", "\x1b")])
    assert original == [record.stat().st_mtime_ns for record in records]
    assert "Install Jobber" not in draft and "Update these shell settings?" not in draft
    assert "npm warnings" not in draft and "Installing Jobber packages" not in draft
    assert "local input" not in draft and not (private / "workspace/notification-preferences.md").exists()
    saved = terminal(owner, elsewhere + resume, [*choose, *edit,
                     key("Save and finish later", down * 2 + "\r")], code=0)
    assert saved.strip().endswith(resume) and "local input" not in saved
    assert all(label in saved for label in ["Settings saved", "did not start", "External Hindsight"])
    files = [private / name for name in ("config.json", ".env", "workspace/notification-preferences.md")]
    assert files[-1].read_text() == (app / 'notifications/preferences-default.md').read_text() + 'Use Terminal for brief updates.'
    before = [file.read_bytes() for file in files]
    resumed = terminal(owner, elsewhere + resume, [key("Save and finish later", down * 2 + "\r")], code=0)
    assert resumed.strip().endswith(resume) and "local input" not in resumed
    assert all(label in resumed for label in ["Settings saved", "External Hindsight", "did not start"])
    assert before == [file.read_bytes() for file in files]
    assert not (private / "runtime.json").exists() and not (private / "uv").exists()
    stopped = shell(owner, status, path="/usr/bin:/bin:/usr/sbin:/sbin", login=True)
    state = json.loads(stopped.stdout)
    assert state["state"] == "stopped" and state["home"] == str(private)
    print("Saved for later. Resumed elsewhere and kept all three files unchanged. Jobber stayed stopped.")
    check_preview(owner, app, entry, shell, terminal)


# Resolve exactly the local candidate as the preview. The only substitution
# in the downloaded script is the raw-file origin, served from disk here.
# https://git-scm.com/docs/git-config#Documentation/git-config.txt-urlltbasegtinsteadOf
def exercise(root, entry, *, full=False):
    owner = root / "user"
    owner.mkdir(mode=0o700)
    source = root / "source.git"
    remote = "https://github.com/agent-data/jobber.git"
    rewrite = dict(GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0=f"url.{source.as_uri()}.insteadOf",
                   GIT_CONFIG_VALUE_0=remote)
    local = dict(HOME=str(owner), GIT_CONFIG_NOSYSTEM="1", GIT_ALLOW_PROTOCOL="file",
                 PATH=os.environ["PATH"])

    def git(directory, *args):
        return subprocess.check_output(["git", "-C", directory, *args], env=local)

    revision = git(candidate, "rev-parse", "HEAD").decode().strip()
    tree = git(candidate, "rev-parse", "HEAD^{tree}").decode().strip()
    print(f"{entry} · local mirror {revision} · tree {tree}")
    readme = git(candidate, "show", "HEAD:README.md").decode()
    branch = "codex/apt584-preview"
    ref = f"refs/heads/{branch}"
    git(root, "init", "-q", "--bare", str(source))
    git(source, "fetch", "-q", "--no-tags", "--depth=1", candidate.as_uri(), f"{revision}:{ref}")
    raw = root / revision
    raw.mkdir()
    (raw / "setup.sh").write_bytes(git(source, "show", f"{revision}:setup.sh"))
    bootstrap = root / "codex/apt584-preview/install.sh"
    bootstrap.parent.mkdir(parents=True)
    url = b"https://raw.githubusercontent.com/agent-data/jobber"
    program = git(source, "show", f"{revision}:install.sh")
    bootstrap.write_bytes(program.replace(url, root.as_uri().encode()))
    install, clone, setup = re.findall(r"```sh\n([^\n]+)\n```", readme)[:3]
    assert install == f"curl -fsSL {url.decode()}/{branch}/install.sh | bash"
    assert clone == f"git clone --branch {branch} {remote} && cd jobber"
    assert setup == "bash setup.sh"

    if entry == "checkout":
        folder = root / "new checkout"
        folder.mkdir()
        subprocess.run(["bash", "-c", clone], cwd=folder, check=True, capture_output=True,
                       env=dict(local, **rewrite), timeout=60)
        app = folder / "jobber"
        command = f"cd {shlex.quote(str(app))} && {setup}"
    else:
        command = install.replace(url.decode(), root.as_uri())
        before = baseline(owner)
        detached = subprocess.run(["bash", "-o", "pipefail", "-c", command], cwd=owner, capture_output=True,
                                  stdin=subprocess.DEVNULL, start_new_session=True,
                                  env=dict(local, JOBBER_HOME="private data", **rewrite))
        assert detached.returncode != 0 and set(owner.rglob("*")) == before
        handoff = detached.stderr.decode().strip().splitlines()[-1]
        assert str(owner) in handoff and command in handoff
        output = terminal(owner, handoff, cancel_install, **rewrite)
        assert str(owner / "private data") in output and set(owner.rglob("*")) == before
        print("Detached pipe gives a usable command and decline leaves no installation.")
        occupied = root / "occupied"
        taken = occupied / ".jobber/app"
        taken.mkdir(mode=0o700, parents=True)
        taken.parent.chmod(0o700)
        (taken / "notes").write_text("Keep me")
        alternate = root / "new location"
        output = terminal(occupied, command, [key("Choose another folder", str(alternate) + "\r"),
                          *cancel_install], **rewrite)
        assert str(alternate) in output and not alternate.exists()
        assert (taken / "notes").read_text() == "Keep me" and not (taken.parent / "installation").exists()
        print("An occupied default folder can be changed without touching existing files.")

        app = owner / ".jobber" / "app"
    if entry == "history":
        terminal(owner, command, [*prepare, *cancel], **rewrite)
        check_git_history(owner, app, shell, stash=False)
        return

    if entry == "retained":
        from retain import check_download
        return check_download(owner, root / "detachable drive", command, rewrite, shell, terminal)
    if entry == "interrupted":
        # A missing offline cache interrupts a real install after the transfer.
        output = terminal(owner, command, prepare, npm_config_cache=str(root / "empty cache"), **rewrite)
        assert "ENOTCACHED" in output and "offline" in output and "Model provider" not in output
        assert "npm error" not in output and "npm log" in output
        assert any(str(log) in output for log in (root / "empty cache/_logs").glob("*.log"))
        record = owner / ".jobber/installation"
        info = app.stat()
        proof = f"downloaded {revision} {info.st_dev}:{info.st_ino}"
        assert record.read_text().splitlines()[2:] == ["preparing-add", proof, "-"]
        assert not (owner / ".local/bin/jobber").exists()
        retry = output.strip().splitlines()[-1]
        def retry_steps():
            replace = [key("Replace the existing packages?", "y\r")] if (app / "node_modules").exists() else []
            return [*prepare, *replace]

        no_logs = root / "offline without logs"
        failed = terminal(owner, retry, retry_steps(), npm_config_cache=str(no_logs), npm_config_logs_max="0")
        assert "ENOTCACHED" in failed and "Private npm log" not in failed and "Model provider" not in failed
        assert not list(no_logs.glob("_logs/*.log"))
        success = terminal(owner, retry, [*retry_steps(), *cancel], npm_config_loglevel="verbose")
        assert "Private npm log" in success and "npm verbose" not in success
        assert "prebuild-install --runtime" not in success and "npm install-scripts approve" not in success
        assert "prebuild-install is deprecated" in success and "npm warnings" in success
        assert "patch-package" not in success and "npm run" not in success.split("Model provider")[0]
        assert "Jobber packages and Eve patch verified" in success
        info = (owner / ".local/bin/jobber").stat()
        assert record.read_text().splitlines()[2:] == ["installed", proof, f"launcher {info.st_dev}:{info.st_ino}"]
        check_git_history(owner, app, shell, stash=True)
        return
    before = baseline(owner)
    for flag in ("-h", "--help"):
        help_command = command + (" -s -- " if entry == "pipe" else " ") + flag
        help_text = subprocess.check_output(["bash", "-o", "pipefail", "-c", help_command], cwd=owner,
                                            env=local, text=True, stdin=subprocess.DEVNULL)
        assert "jobber setup" in help_text and "jobber uninstall" in help_text
        assert re.search(r"jobber start +Start.*\njobber stop +Stop.*\njobber status +Check", help_text)
    assert set(owner.rglob("*")) == before
    output = terminal(owner, command, cancel_install, **rewrite)
    assert set(owner.rglob("*")) == before
    assert "Install Jobber" in output and output.count("Choose a number:") == 2
    assert all(text in output for text in ("Application", "Personal data", "Command", str(app),
                                           str(owner / ".jobber"), str(owner / ".local/bin/jobber")))
    assert "package scripts" in output and "Application ready" not in output
    if entry == "pipe":
        assert "Jobber will download the app and run its package scripts." in output
        assert "Choose another folder or skip adding the jobber command" in output
    else:
        assert "download the app" not in output and "Skip adding the jobber command" in output
        assert "Choose another folder" not in output
    assert not (app / "node_modules").exists()
    print("Blank Enter stays. Cancel leaves the home and checkout untouched.")
    review_and_return(owner, app, command, entry, revision, full=full, **rewrite)
    if full:
        return
    assert git(app, "rev-parse", "HEAD").decode().strip() == revision
    assert (app / "setup.sh").read_bytes() == (raw / "setup.sh").read_bytes()
    for client in (".agents", ".claude"):
        assert (app / client / "skills/jobber-setup/SKILL.md").samefile(app / "skills/jobber-setup/SKILL.md")
    print("One Install opened the wizard at the selected revision. Both assistant links resolve.")
    if "JOBBER_TEST_MANAGED" in os.environ:
        return
    if entry == "checkout":
        # Remove one real dependency from lookup in this disposable checkout.
        dependency = app / "node_modules/eve"
        dependency.rename(root / "saved eve")
        output = terminal(owner, command, [key("Replace the existing packages?", "n\r")])
        assert "npm ci replaces node_modules" in output and not dependency.exists()
        assert "Dependency check failed" in output and "eve is missing" in output and "Model provider" not in output
        assert (app / "node_modules/ai/package.json").is_file()
        check_busy_repair(owner, app, terminal)
        (root / "saved eve").rename(dependency)
        for path in ("patches/distribution/eve+1.27.0.patch", "patches/eve-1.27.0.json"):
            source_file = app / path
            source_file.rename(root / "saved source")
            output = terminal(owner, command, [])
            assert "Restore " + path in output and "Model provider" not in output
            assert "Replace the existing packages?" not in output and "ENOENT" in output
            (root / "saved source").rename(source_file)
        output_file = dependency / next(iter(json.loads((app / "patches/eve-1.27.0.json").read_text())["files"]))
        output_file.rename(root / "saved output")
        output = terminal(owner, command, [key("Replace the existing packages?", "n\r")])
        assert "Eve patch verification failed" in output and "Model provider" not in output
        assert "Dependency check failed" not in output and "ENOENT" in output
        (root / "saved output").rename(output_file)
        print("Declining package repair preserves the installed dependencies.")
        check_persistent_path(app)
        check_launcher(app)
        return

    check_ownership(owner, app, shell)
    linked = root / "linked application"
    (linked / ".jobber").mkdir(mode=0o700, parents=True)
    (linked / ".jobber/app").symlink_to(app)
    output = terminal(linked, command, [*prepare, *cancel], **rewrite)
    status = installed_commands(output)[1]
    result = shell(linked, status, path="/usr/bin:/bin:/usr/sbin:/sbin")
    assert str(app) in output and json.loads(result.stdout)["home"] == str(linked / ".jobber")
    assert (linked / ".jobber/installation").read_text().splitlines()[3] == "checkout " + revision
    print("An existing linked application opens from another folder with its selected home.")

    for account in (owner, linked):
        forecast = shell(account, shlex.quote(str(app / "scripts/jobber")) + " uninstall --dry-run",
                         path="/usr/bin:/bin:/usr/sbin:/sbin").stdout
        assert "Shared application" in forecast and "Installed packages" not in forecast
        assert "Downloaded application" not in forecast
    (app / "node_modules/eve").rename(root / "saved shared dependency")
    terminal(linked, command, [key("Replace the existing packages?", "y\r"), *cancel], **rewrite)
    for account in (owner, linked):
        forecast = shell(account, shlex.quote(str(account / ".local/bin/jobber")) + " uninstall --full --dry-run",
                         path="/usr/bin:/bin:/usr/sbin:/sbin").stdout
        assert "Shared application" in forecast and "Installed packages" not in forecast
    print("Shared packages stayed protected through replacement and both launchers.")

    owner = root / "second user"
    owner.mkdir(mode=0o700)
    drive = root / "external drive"
    drive.mkdir()
    app = drive / "Jobber checkout"
    destination = [key("Choose a number:", "2\r"), key("Choose a number:", "1\r"),
                   key("New folder or existing checkout", str(app) + "\r"), *prepare]
    # Bound the disposable transfer below its pack size. Git can propagate
    # its own nonzero status (128 on macOS) instead of a wizard exit code.
    output = terminal(owner, "ulimit -f 64; " + command, destination, code=None, **rewrite)
    assert not list(drive.iterdir())
    assert "retry" in output.lower() and str(app) in output
    print("An interrupted Git transfer leaves no partial checkout and gives a retry command.")
    retry = output.strip().splitlines()[-1]
    assert retry == command
    record = owner / ".jobber/installation"
    location = record.read_bytes()
    assert location.splitlines()[2:] == [b"downloading-add", b"-", b"-"]
    missing = root / "unavailable"
    drive.rename(missing)
    recovery = terminal(owner, retry, [], **rewrite)
    assert "Reconnect the drive" in recovery and "Download Jobber" not in recovery
    assert not drive.exists() and record.read_bytes() == location
    assert recovery.strip().splitlines()[-1] == retry
    missing.rename(drive)
    print("Unavailable transfer directory prompts for reconnect before any download.")
    output = terminal(owner, retry, [*prepare, *cancel], **rewrite)
    assert str(app) in output and git(app, "rev-parse", "HEAD").decode().strip() == revision
    print("Retry installs to the chosen external folder and opens the same wizard.")

    check_protection(owner, app, shell)
    readme = app / "README.md"
    readme.write_text(readme.read_text() + "\nPersonal note\n")
    note = app / "notes"
    note.write_text("Keep me\n")
    resume = output.strip().splitlines()[-1]
    elsewhere = root / "elsewhere"
    elsewhere.mkdir()
    output = terminal(owner, f"cd {shlex.quote(str(elsewhere))} && {resume}",
                      cancel)
    assert str(app) in output and "Setup cancelled" in output
    assert git(app, "rev-parse", "HEAD").decode().strip() == revision
    assert readme.read_text().endswith("Personal note\n") and note.read_text() == "Keep me\n"
    print("The cancellation command works elsewhere without replacing edits or unrelated files.")

    outside = shell(owner, shlex.quote(str(owner / ".local/bin/jobber")) + " status",
                    path="/usr/bin:/bin:/usr/sbin:/sbin")
    assert json.loads(outside.stdout)["home"] == str(owner / ".jobber")
    # Reopen with the single command after a drive is removed.
    unavailable = root / "unavailable"
    drive.rename(unavailable)
    missing = shell(owner, shlex.quote(str(owner / ".local/bin/jobber")) + " status",
                    path="/usr/bin:/bin:/usr/sbin:/sbin", code=1)
    assert str(app) in missing.stderr and "Reconnect" in missing.stderr
    absent = shell(owner, shlex.quote(str(owner / ".local/bin/jobber")) + " uninstall --full --dry-run",
                   path="/usr/bin:/bin:/usr/sbin:/sbin", code=1)
    assert str(app) in absent.stderr and "Reconnect" in absent.stderr
    output = terminal(owner, command, [], **rewrite)
    assert str(app) in output and "bash setup.sh" in output
    assert not drive.exists() and not (owner / ".jobber/app").exists()
    unavailable.rename(drive)
    print("A missing drive never creates a second application.")

    # A previous CLI-only setup has no install record. Use its saved settings
    # and direct the installer to the existing checkout.
    old_owner = root / "before installer"
    old_owner.mkdir(mode=0o700)
    legacy = root / "original checkout"
    git(root, "clone", "-q", "--no-local", "-b", "codex/apt584-preview", str(source), str(legacy))
    (legacy / "node_modules").symlink_to(app / "node_modules")
    subprocess.run(["node", "scripts/jobber.mjs", "setup", "--provider", "openai", "--model", "gpt-4.1"],
                   cwd=legacy, check=True, capture_output=True,
                   env=dict(local, HOME=str(old_owner), EVE_TELEMETRY_DISABLED="1",
                            JOBBER_HINDSIGHT_MODE="external"))
    config = old_owner / ".jobber/config.json"
    saved = config.read_bytes()
    output = terminal(old_owner, command, [key("Choose another folder")], **rewrite)
    assert "download the app" not in output and "existing" in output
    output = terminal(old_owner, command, [key("Choose another folder", str(legacy) + "\r"),
                      *prepare, key("Memory service", "\x1b")], **rewrite)
    assert config.read_bytes() == saved and not (old_owner / ".jobber/app").exists()
    print("Saved settings without a location record require selecting the existing app.")

    output = terminal(owner, command, [key("Choose a number:", "2\r")],
                      JOBBER_HOME="different", **rewrite)
    assert str(owner / ".jobber") in output and str(owner / "different") in output
    assert not (owner / "different").exists()
    print("Conflicting private homes are shown together before any switch.")


class InstallerCheck(unittest.TestCase):
    full = False

    def exercise_entry(self, entry):
        if "JOBBER_TEST_MANAGED" in os.environ:
            root = Path(os.environ["JOBBER_TEST_MANAGED"]).resolve() / entry
            root.mkdir(mode=0o700)
            exercise(root, entry, full=self.full)
        else:
            with tempfile.TemporaryDirectory() as tmp:
                exercise(Path(tmp).resolve(), entry, full=self.full)


class Full(InstallerCheck):
    full = True

    def test_checkout(self):
        self.exercise_entry("checkout")

    def test_pipe(self):
        self.exercise_entry("pipe")


class Install(InstallerCheck):
    @unittest.skipIf("JOBBER_TEST_MANAGED" in os.environ, "Use two stopped homes.")
    def test_checkout_preinstalled(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            first, second = root / "first", root / "second"
            app = root / "preinstalled"
            first.mkdir()
            second.mkdir()
            env = dict(HOME=str(first), PATH=os.environ["PATH"], GIT_ALLOW_PROTOCOL="file",
                       GIT_CONFIG_NOSYSTEM="1", npm_config_cache=cache, npm_config_offline="true",
                       EVE_TELEMETRY_DISABLED="1", JOBBER_HINDSIGHT_MODE="external", NODE_USE_ENV_PROXY="1",
                       HTTPS_PROXY="http://127.0.0.1:1", HTTP_PROXY="http://127.0.0.1:1")
            subprocess.run(["git", "clone", "-q", "--depth=1", candidate.as_uri(), app], check=True, env=env)
            subprocess.run(["npm", "ci", "--include=dev", "--no-audit", "--no-fund"],
                           check=True, cwd=app, capture_output=True, env=env)
            command = f"cd {shlex.quote(str(app))} && bash setup.sh"
            for owner in (first, second):
                output = terminal(owner, command, [*prepare, *cancel])
                self.assertNotIn("Installing Jobber packages", output)
            launcher = first / ".local/bin/jobber"
            subprocess.run([launcher, "setup", "--provider", "openai", "--model", "gpt-5.4"],
                           check=True, cwd=first, capture_output=True, env=env)
            subprocess.run(["npm", "run", "build"], check=True, cwd=app, capture_output=True, env=env)
            for owner in (first, second):
                preview = shlex.quote(str(owner / ".local/bin/jobber")) + " uninstall --full --dry-run"
                output = shell(owner, preview, path=env["PATH"]).stdout
                self.assertNotIn("Generated build", output)
                self.assertNotIn("Installed packages", output)
            terminal(first, shlex.quote(str(launcher)) + " uninstall --full",
                     [(("Delete these files permanently?",), "y\r")], code=0)
            self.assertFalse(launcher.exists())
            for name in ("node_modules/eve", ".jobber-build/config.json", ".output/jobber-config.json"):
                self.assertTrue((app / name).exists(), name)
            print("A second selection before the first build protected reused dependencies and new build output.")

    def test_checkout_cancel(self):
        with tempfile.TemporaryDirectory() as tmp:
            owner = Path(tmp).resolve()
            profile = owner / ".bash_profile"
            profile.write_text("# Keep my shell settings")
            before = baseline(owner)
            command = f"cd {shlex.quote(str(candidate))} && bash setup.sh"
            output = terminal(owner, command, cancel_install, SHELL="/bin/bash")
            self.assertEqual(before, set(owner.rglob("*")))
            self.assertEqual(profile.read_text(), "# Keep my shell settings")
            self.assertIn("── Install Jobber ".ljust(55, "─") + "\n\n", output)
            self.assertIn(str(candidate), output)
            self.assertIn("Skip adding the jobber command", output)
            self.assertNotIn("download the app", output)
            self.assertGreaterEqual(output.count("Choose a number:"), 2)

    def test_checkout(self):
        self.exercise_entry("checkout")

    def test_pipe_interrupted(self):
        self.exercise_entry("interrupted")

    def test_pipe_history(self):
        self.exercise_entry("history")

    def test_pipe_retained(self):
        self.exercise_entry("retained")

    def test_pipe(self):
        self.exercise_entry("pipe")


class AccountHelp(unittest.TestCase):
    # Use the preinstalled development checkout so this independent help
    # check needs no second package installation. See docs/install-checks.md.
    @unittest.skipUnless((candidate / "node_modules/eve").is_dir(), "Run npm ci in the test checkout first.")
    @unittest.skipIf("JOBBER_TEST_MANAGED" in os.environ, "Separate from managed service checks.")
    def test_checkout_chatgpt(self):
        with tempfile.TemporaryDirectory() as tmp:
            owner = Path(tmp).resolve()
            full = owner / ".local/bin/jobber"
            fresh_path = str(full.parent) + ":/usr/bin:/bin:/usr/sbin:/sbin"
            terminal(owner, "bash " + shlex.quote(str(candidate / "setup.sh")), [*prepare, *cancel],
                     JOBBER_HOME=str(owner / "private data"))
            # A passive ChatGPT review can run away from the checkout. Closed
            # input refuses sign-in before Eve starts any account operation.
            for entry, path, expected in [("jobber", fresh_path, "jobber"),
                                          (shlex.quote(str(full)), "/usr/bin:/bin", "'" + str(full) + "'")]:
                for extra in ["", " --model gpt-4.1 --channel terminal"]:
                    review = shell(owner, entry + " setup --json --provider chatgpt --memory external" + extra, path=path)
                    notices = " ".join(json.loads(review.stdout)["notices"])
                    assert expected + " models login" in notices and "npm run" not in notices
                    assert expected + " models list --provider chatgpt" in notices
                closed = shell(owner, expected + " models login", path=path, code=1)
                assert not closed.stdout and "private terminal" in closed.stderr and expected + " models login" in closed.stderr
            assert not (owner / "private data/config.json").exists()


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without Python optimization so assertions remain active.")
    if "JOBBER_TEST_MANAGED" in os.environ and not Path(os.environ["JOBBER_TEST_MANAGED"]).is_absolute():
        raise SystemExit("Set JOBBER_TEST_MANAGED to an absolute test directory outside the checkout.")
    host = os.uname()
    print(time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), host.sysname, host.release, host.machine)
    if host.sysname == "Darwin":
        print("macOS", subprocess.check_output(["sw_vers", "-productVersion"], text=True).strip())
    else:
        print(subprocess.check_output(["getconf", "GNU_LIBC_VERSION"], text=True).strip())
    for tool in ["python3", "git", "bash", "curl", "node", "npm"]:
        print(tool, subprocess.check_output([tool, "--version"], text=True).splitlines()[0])
    if "JOBBER_TEST_MANAGED" in os.environ:
        print("Isolated managed services with cached assets. No live account or delivery checks.")
    else:
        print("Offline npm cache. Services, live accounts and delivery require separate verification.")
    unittest.main(verbosity=2)
