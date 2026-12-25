"""Exercise the owner's two installation commands in disposable terminal sessions."""
import errno
import fcntl
import os
from pathlib import Path
import pty
import select
import shlex
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import time

checkout = Path(__file__).resolve().parents[1]
cache = subprocess.check_output(["npm", "config", "get", "cache"], text=True).strip()
wizard = ("Provider connection",)


def terminal(home, command, steps, **options):
    # A piped bootstrap needs a controlling terminal, not just an open descriptor.
    # https://docs.python.org/3/library/pty.html#pty.fork
    env = dict(HOME=str(home), PATH=os.environ["PATH"], TERM="xterm-256color",
               EVE_TELEMETRY_DISABLED="1", GIT_ALLOW_PROTOCOL="file",
               GIT_CONFIG_NOSYSTEM="1", npm_config_offline="true",
               npm_config_cache=cache)
    env.update(options)
    pid, fd = pty.fork()
    if not pid:
        os.chdir(home)
        os.execvpe("bash", ["bash", "-c", command], env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 48, 128, 0, 0))
    result = b""
    responses = iter(steps)
    prompt = next(responses, None)
    start = 0
    deadline = time.monotonic() + 90
    try:
        while True:
            if not select.select([fd], [], [], max(0, deadline - time.monotonic()))[0]:
                raise AssertionError(f"Timeout. Last output {result[-300:]!r}")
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
                os.write(fd, prompt[1].encode())
                start = len(result)
                prompt = next(responses, None)
    except BaseException:
        os.killpg(pid, signal.SIGKILL)
        raise
    finally:
        os.close(fd)
        status = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
    output = result.decode().replace("\r", "")
    assert not prompt, (prompt[0], output[-500:])
    assert status != 0, (status, output[-500:])
    return output


with tempfile.TemporaryDirectory() as tmp:
    owner = Path(tmp).resolve()
    manual = "bash " + shlex.quote(str(checkout / "setup.sh"))
    cancel = [(wizard, "\x1b")]
    output = terminal(owner, f"cd {shlex.quote(str(checkout))} && bash setup.sh", cancel,
                      JOBBER_HOME=str(owner / "private data"))
    assert str(checkout) in output and str(owner / "private data") in output
    assert "Setup cancelled" in output
    node = subprocess.check_output(["node", "-p", "process.execPath"], text=True).strip()
    assert node in output and "npm " in output, output[:500]
    print("Checkout opens the wizard in place with the selected private home.")

    # Reopen without the original Node, npm or uv directory in PATH.
    tools = owner / "utilities"
    tools.mkdir()
    for name in ("bash", "grep", "stat", "mkdir", "dirname", "basename", "mktemp", "mv",
                 "rm", "uname", "sw_vers", "getconf", "curl", "tar", "sha256sum", "shasum",
                 "ps", "env", "sed", "cat"):
        if shutil.which(name):
            (tools / name).symlink_to(shutil.which(name))
    clean = str(tools)
    with tempfile.TemporaryDirectory() as blank:
        fresh = Path(blank).resolve()
        output = terminal(fresh, manual, [(("Download private Node",), "n\r")], PATH=clean)
        assert not (fresh / ".jobber/node").exists() and "24.24.0" in output
        print("A missing Node/npm pair offers a private runtime. Decline installs nothing.")
    output = terminal(owner, manual, [(("Continue",), "y\r"), *cancel], PATH=clean)
    assert node in output
    assert str(owner / "private data") in output
    print("Returning without an override reuses the same private home.")

    (owner / "private data").rename(owner / "moved data")
    output = terminal(owner, manual, [])
    assert "unavailable" in output and "JOBBER_HOME" in output
    assert not (owner / "private data").exists()
    print("A missing private home must be located before continuing.")

with tempfile.TemporaryDirectory() as tmp:
    owner = Path(tmp).resolve()
    detached = subprocess.run(["bash", str(checkout / "setup.sh")], capture_output=True,
                              cwd=owner, start_new_session=True, stdin=subprocess.DEVNULL,
                              env=dict(HOME=str(owner), JOBBER_HOME="private data",
                                       EVE_TELEMETRY_DISABLED="1", PATH=os.environ["PATH"]))
    assert detached.returncode != 0 and not list(owner.iterdir()), detached.stderr
    retry = detached.stderr.decode().strip().splitlines()[-1]
    output = terminal(owner, retry, cancel)
    assert str(owner / "private data") in output
    print("Detached checkout writes nothing. Its command works in a new terminal.")

with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory(dir=checkout) as inside:
    owner = Path(tmp).resolve()
    (owner / "alias").symlink_to(inside)
    output = terminal(owner, manual, [], JOBBER_HOME="alias/private")
    assert "outside" in output and not list(Path(inside).iterdir())
    print("A private home inside the checkout is refused, even through a link.")

# Resolve exactly the local candidate as the preview. The only substitution
# in the downloaded script is the raw-file origin, served from disk here.
# https://git-scm.com/docs/git-config#Documentation/git-config.txt-urlltbasegtinsteadOf
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    owner = root / "user"
    owner.mkdir()
    source = root / "source.git"
    remote = "https://github.com/agent-data/jobber.git"
    rewrite = dict(GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0=f"url.{source.as_uri()}.insteadOf",
                   GIT_CONFIG_VALUE_0=remote)
    local = dict(HOME=str(owner), GIT_CONFIG_NOSYSTEM="1", GIT_ALLOW_PROTOCOL="file",
                 PATH=os.environ["PATH"])

    def git(directory, *args):
        return subprocess.check_output(["git", "-C", directory, *args], env=local).strip()

    revision = git(checkout, "rev-parse", "HEAD").decode()
    ref = "refs/heads/codex/apt584-preview"
    git(root, "init", "-q", "--bare", str(source))
    git(source, "fetch", "-q", "--no-tags", "--depth=1", checkout.as_uri(), f"{revision}:{ref}")
    raw = root / revision
    raw.mkdir()
    (raw / "setup.sh").write_bytes(git(source, "show", f"{revision}:setup.sh") + b"\n")
    bootstrap = root / "codex/apt584-preview/install.sh"
    bootstrap.parent.mkdir(parents=True)
    url = b"https://raw.githubusercontent.com/agent-data/jobber"
    program = git(source, "show", f"{revision}:install.sh")
    bootstrap.write_bytes(program.replace(url, root.as_uri().encode()))
    command = f"(set -o pipefail && curl -qfsS {bootstrap.as_uri()} | bash)"
    detached = subprocess.run(["bash", "-c", command], cwd=owner, capture_output=True,
                              stdin=subprocess.DEVNULL, start_new_session=True,
                              env=dict(local, JOBBER_HOME="private data", **rewrite))
    assert detached.returncode != 0 and not list(owner.iterdir()), detached.stderr
    handoff = detached.stderr.decode().strip().splitlines()[-1]
    assert str(owner) in handoff and command[1:-1] in handoff, handoff
    output = terminal(owner, handoff, [(("Application folder",), "\r"), (("Download",), "n\r")], **rewrite)
    assert str(owner / "private data") in output and not list(owner.iterdir())
    print("Detached pipe gives a usable command and decline leaves no installation.")

    # npm ci must be able to use the packages cached by the base installation.
    prepare = [(("Install base packages",), "y\r")]
    app = owner / ".jobber" / "app"
    download = [(("Application folder",), "\r"), (("Download",), "y\r")]
    output = terminal(owner, command, [*download, (("Install base packages",), "n\r")], **rewrite)
    assert not (app / "node_modules").exists()
    retry = output.strip().splitlines()[-1]
    output = terminal(owner, retry, [(("Continue",), "y\r"), *prepare, *cancel])
    assert (app / "node_modules/eve/package.json").exists()
    assert not (app / "optional/linq/node_modules").exists()
    assert "Base packages and Eve patch verified" in output
    print("Decline leaves packages absent. The printed command resumes with the real npm cache.")
    assert str(app) in output and "Setup cancelled" in output
    assert git(app, "rev-parse", "HEAD").decode() == revision
    assert (app / "setup.sh").read_bytes() == (raw / "setup.sh").read_bytes()
    print("Piped installer reaches the checkout wizard at the selected preview commit.")

    owner = root / "second user"
    owner.mkdir()
    drive = root / "external drive"
    drive.mkdir()
    app = drive / "Jobber checkout"
    destination = [(("Application folder",), str(app) + "\r"), (("Download",), "y\r")]
    # Bound the actual disposable Git transfer below its pack size.
    output = terminal(owner, "ulimit -f 64; " + command, destination, **rewrite)
    assert not list(drive.iterdir()), output
    assert "retry" in output.lower() and str(app) in output, output
    print("An interrupted Git transfer leaves no partial checkout and gives a retry command.")
    retry = output.strip().splitlines()[-1]
    assert retry == command, retry
    output = terminal(owner, retry, [(("Download",), "y\r"), *prepare, *cancel], **rewrite)
    assert str(app) in output and git(app, "rev-parse", "HEAD").decode() == revision
    print("Retry installs to the chosen external folder and opens the same wizard.")

    readme = app / "README.md"
    readme.write_text(readme.read_text() + "\nPersonal note\n")
    note = app / "notes"
    note.write_text("Keep me\n")
    resume = output.strip().splitlines()[-1]
    elsewhere = root / "elsewhere"
    elsewhere.mkdir()
    output = terminal(owner, f"cd {shlex.quote(str(elsewhere))} && {resume}",
                      [(("Continue",), "y\r"), *cancel])
    assert str(app) in output and "Setup cancelled" in output
    assert git(app, "rev-parse", "HEAD").decode() == revision
    assert readme.read_text().endswith("Personal note\n") and note.read_text() == "Keep me\n"
    print("The cancellation command works elsewhere without replacing edits or unrelated files.")

    # Reopen with the single command after a drive is removed.
    unavailable = root / "unavailable"
    drive.rename(unavailable)
    output = terminal(owner, command, [], **rewrite)
    assert str(app) in output and "bash setup.sh" in output
    assert not drive.exists() and not (owner / ".jobber/app").exists()
    unavailable.rename(drive)
    print("A missing drive never creates a second application.")

    # A previous CLI-only setup has no install record. Use its saved settings
    # and direct the installer to the existing checkout.
    old_owner = root / "before installer"
    old_owner.mkdir()
    legacy = root / "original checkout"
    git(root, "clone", "-q", "--no-local", "-b", "codex/apt584-preview", str(source), str(legacy))
    (legacy / "node_modules").symlink_to(checkout / "node_modules")
    subprocess.run(["node", "scripts/jobber.mjs", "setup", "--provider", "openai", "--model", "gpt-4.1"],
                   cwd=legacy, check=True, capture_output=True,
                   env=dict(local, HOME=str(old_owner), EVE_TELEMETRY_DISABLED="1",
                            JOBBER_HINDSIGHT_MODE="external"))
    config = old_owner / ".jobber/config.json"
    saved = config.read_bytes()
    output = terminal(old_owner, command, [(("Application folder",), "\r")],
                      **rewrite)
    assert "Download" not in output and "existing" in output

    output = terminal(old_owner, command, [(("Application folder",), str(legacy) + "\r"),
                                          (("Continue",), "y\r"), (("Choose all connections",), "\x1b")], **rewrite)
    assert config.read_bytes() == saved and not (old_owner / ".jobber/app").exists()
    print("Saved settings without a location record require selecting the existing app.")

    output = terminal(owner, command, [(("Continue",), "n\r")],
                      JOBBER_HOME="different", **rewrite)
    assert str(owner / ".jobber") in output and str(owner / "different") in output
    assert not (owner / "different").exists()
    print("Conflicting private homes are shown together before any switch.")

with tempfile.TemporaryDirectory() as tmp:
    owner = Path(tmp).resolve()
    private = owner / ".jobber"
    private.mkdir()
    private.chmod(0o755)
    output = terminal(owner, manual, [])
    assert "700" in output and not list(private.iterdir())
    print("Setup never stores paths in a shared private home.")
