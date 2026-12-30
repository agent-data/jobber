"""Exercise a real blocked shutdown and retry through the disposable installation."""
import json
import os
import shlex
import subprocess


def check_retained(owner, app, command, options, env, terminal, resume):
    launcher = owner / ".local/bin/jobber"
    private = owner / ".jobber"
    record = private / "runtime.json"
    pg0 = owner.parent / "pg0"
    start = json.loads(subprocess.check_output([launcher, "status"], cwd=owner, env=env))
    assert start["state"] == "ready" and not start["login"].get("installed")
    assert json.loads(record.read_bytes())["postgres"]["configuration"]["nativeBinary"] == str(pg0)
    assert not pg0.is_symlink()
    saved = {path: path.read_bytes() for path in [launcher, private / "installation", private / "config.json",
                                                private / "connection.json", private / ".env", app / "setup.sh"]}

    def uninstall(code):
        output = terminal(owner, shlex.quote(str(launcher)) + " uninstall",
                          [(("Enter Review",), "\r"), (("Delete these files permanently?",), "y\r")],
                          code=code, **env)
        assert "local input" not in output
        return output

    def alive(name):
        try:
            os.kill(start[name]["process"]["pid"], 0)
        except ProcessLookupError:
            return False
        return True

    # Only the test copy is taken offline. Leave the interpreter, original pg0
    # and the installation's own records unchanged, even on a failed assertion.
    unavailable = pg0.rename(pg0.with_suffix(".held"))
    try:
        output = uninstall(1)
    finally:
        unavailable.rename(pg0)
    failed = json.loads(record.read_bytes())
    assert failed["state"] == "incomplete", failed["state"]
    assert failed["scheduler"]["lifecycle"]["state"] == "closed"
    assert failed["scheduler"]["connectionsRemaining"] is None
    assert {error["stage"] for error in failed["shutdownErrors"]} == {
        "scheduler connection verification", "PostgreSQL shutdown"}
    assert not any(map(alive, ["eve", "scheduler", "hindsight"])) and alive("postgres")
    assert all(path.read_bytes() == before for path, before in saved.items())
    assert "PostgreSQL" in output and str(launcher) + "' uninstall" in output
    print("Unavailable pg0 kept the live database, application, launcher, credentials and two unresolved checks.")


def check_download(owner, drive, command, options, shell, terminal):
    app = drive / "Jobber"
    launcher = owner / ".local/bin/jobber"
    private = owner / ".jobber"
    record = private / "installation"
    path = str(launcher.parent) + os.pathsep + os.environ["PATH"]

    def run(steps, cmd=command):
        return terminal(owner, cmd, steps, **options)

    choose = ("Choose a number:",)
    install = (choose, "1\r")
    drive.mkdir()
    run([(choose, "2\r"), install, (("New folder or existing checkout",), str(app) + "\r"),
         install, (("Model provider",), "\x1b")])
    shell(owner, "JOBBER_HINDSIGHT_MODE=external jobber setup --provider openai --model gpt-4.1", path=path)
    config = private / "config.json"
    saved = config.read_bytes()
    for flags in ("", "--full"):
        preview = shell(owner, "jobber uninstall --dry-run " + flags, path=path).stdout
        assert "Downloaded application" in preview and str(app) in preview
    terminal(owner, "jobber uninstall", [(("Enter Review",), "\r"), (("Delete these files permanently?",), "y")],
             PATH=path, code=0)
    assert not app.exists() and not launcher.exists() and config.read_bytes() == saved
    retained = record.read_bytes()
    assert str(private) in run([(choose, "2\r")]) and record.read_bytes() == retained
    offline = drive.rename(drive.with_suffix(".offline"))
    try:
        assert "Reconnect" in run([]) and not drive.exists()
    finally:
        offline.rename(drive)
    failed = run([install], "ulimit -f 64; " + command)
    assert "Install Jobber with saved data" in failed and "Download unfinished" in failed
    assert record.read_bytes() == retained and not app.exists()
    returned = run([install, (("Memory service",), "\x1b")])
    assert "Install Jobber with saved data" in returned and str(private) in returned
    assert launcher.exists() and app.exists() and config.read_bytes() == saved
    assert json.loads(shell(owner, "jobber status", path=path).stdout)["state"] == "stopped"
    print("Kept settings through cancellation, a missing drive, an interrupted transfer and a fresh download.")
