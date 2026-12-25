"""Run npm setup with a real prompt stream and redirected stdout."""
import os
import pty
import select
import subprocess
import termios
import time


def cancel_at(steps):
    # Clack uses the terminal on stdin and stderr. A pipe alone bypasses setup.
    # https://docs.python.org/3/library/pty.html#pty.openpty
    master, slave = pty.openpty()
    if hasattr(termios, "tcsetwinsize"):
        termios.tcsetwinsize(slave, (48, 128))
    child = subprocess.Popen(["npm", "run", "--silent", "setup"],
                             stdin=slave, stderr=slave, stdout=subprocess.PIPE)
    try:
        for prompt, keys in steps:
            output = b""
            deadline = time.monotonic() + 10
            while prompt not in output:
                timeout = max(0, deadline - time.monotonic())
                if not select.select([master], [], [], timeout)[0]:
                    raise AssertionError(f"Expected {prompt!r}, saw {output[-200:]!r}")
                output += os.read(master, 8192)
            os.write(master, keys)
        final_prompt = output
        # Keep draining redraws and cancellation output until npm exits.
        while child.poll() is None and time.monotonic() < deadline:
            if select.select([master], [], [], 0.1)[0]:
                output += os.read(master, 8192)
        if child.poll() is None:
            raise AssertionError(f"Did not exit after cancellation: {output[-300:]!r}")
        stdout, _ = child.communicate(timeout=10)
        assert child.returncode == 1 and b"Setup cancelled" in stdout, stdout
        return final_prompt
    finally:
        os.close(slave)
        os.close(master)
        if child.poll() is None:
            child.terminate()
        child.wait(timeout=10)


down = b"\x1b[B"
setup = [(b"Set up Jobber", b"\r")]
cancel_at([(b"Set up Jobber", down + b"\r"),
           (b"Which features", b"\x1b")])
exact = setup + [(b"Provider connection", down + b"\r"),
         (b"Model ID (type to search)", b"\r"),
         (b"Exact model ID", b"gpt-4.1\r"),
         (b"Reasoning (Eve setting)", b"\r")]
cancel_at(exact + [(b"Choose all connections", b"\x1b")])
cancel_at(setup + [(b"Provider connection", down * 2 + b"\r"),
           (b"Model ID (type to search)", down + b"\r"),
           (b"ANTHROPIC_API_KEY", b"\x1b")])

# Navigate the masked prompts only. Cancel before preparing or saving anything.
os.environ["JOBBER_HINDSIGHT_MODE"] = "external"
typed = b"local input\r"
up = b"\x1b[A"
review = cancel_at(exact + [
    (b"Choose all connections", b" \r"),
    (b"OPENAI_API_KEY", typed),
    (b"AGENT_DATA_API_KEY", typed),
    (b"Review your choices", down * 4 + b"\r"),
    (b"Which features", b" " + down * 2 + b" \r"),
    (b"Review your choices", b"\x1b"),
])
assert b"Linq CLI" in review and b"OpenCode delivery client" in review
assert b"shared-line contacts" in review and b"existing session" in review

webhook = [(b"JOBBER_TELEGRAM_WEBHOOK_SECRET", typed), (b"JOBBER_TELEGRAM_WEBHOOK_URL", typed)]
for mode, extra in [(up, webhook), (up * 2, [])]:
    review = cancel_at(exact + [
        (b"Choose all connections", b" " + down * 2 + b" \r"),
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
