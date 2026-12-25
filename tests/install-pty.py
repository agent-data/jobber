"""Exercise the owner's two installation commands in disposable terminal sessions."""
import errno
import fcntl
import os
from pathlib import Path
import pty
import select
import shlex
import signal
import struct
import subprocess
import tempfile
import termios
import time

checkout = Path(__file__).resolve().parents[1]
wizard = ("Set up Jobber", "Provider connection")


def terminal(home, command, steps, **options):
    # A piped bootstrap needs a controlling terminal, not just an open descriptor.
    # https://docs.python.org/3/library/pty.html#pty.fork
    env = dict(HOME=str(home), PATH=os.environ["PATH"], TERM="xterm-256color",
               EVE_TELEMETRY_DISABLED="1", GIT_ALLOW_PROTOCOL="file",
               GIT_CONFIG_NOSYSTEM="1", **options)
    pid, fd = pty.fork()
    if not pid:
        os.chdir(home)
        os.execvpe("bash", ["bash", "-c", command], env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 48, 128, 0, 0))
    result = b""
    responses = iter(steps)
    prompt = next(responses, None)
    start = 0
    deadline = time.monotonic() + 20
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
    assert status == 1, (status, output[-500:])
    return output


with tempfile.TemporaryDirectory() as tmp:
    owner = Path(tmp).resolve()
    manual = "bash " + shlex.quote(str(checkout / "setup.sh"))
    cancel = [(wizard, "\x1b")]
    output = terminal(owner, manual, cancel, JOBBER_HOME="private data")
    assert str(checkout) in output and str(owner / "private data") in output
    assert "Setup cancelled" in output
    print("Checkout opens the wizard in place with the selected private home.")

    output = terminal(owner, manual, [(("Continue",), "y\r"), *cancel])
    assert str(owner / "private data") in output
    print("Returning without an override reuses the same private home.")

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
