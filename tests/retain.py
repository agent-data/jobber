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
    for message in ("✓ Scheduler stopped", "✓ Eve stopped", "✓ Managed Hindsight stopped",
                    "Scheduler connections unverified", "PostgreSQL shutdown unverified", "Manual startup"):
        assert message in output, message
    assert "restart at login" not in output and "✓ Jobber stopped" not in output
    assert str(launcher) + "' uninstall" in output
    print("Unavailable pg0 kept the live database, application, launcher, credentials and two unresolved checks.")

    output = uninstall(0)
    assert "Jobber stopped" in output and str(private) in output
    assert "Uninstall Jobber" in output and "project README" in output
    stopped = json.loads(record.read_bytes())
    assert stopped["state"] == "stopped" and not stopped["shutdownErrors"]
    assert stopped["scheduler"]["connectionsRemaining"] == 0
    assert stopped["scheduler"]["lifecycle"]["state"] == "closed"
    assert not any(map(alive, ["eve", "scheduler", "hindsight", "postgres"]))
    assert not launcher.exists() and not (app / "node_modules").exists()
    assert (private / "workflow/world.db").is_file()
    assert not (private / "hindsight/pg0/instances/jobber/data/postmaster.pid").exists()
    assert (private / "hindsight/pg0/instances/jobber/bootstrap.password").is_file()
    print("Approved retry closed all four processes and verified zero scheduler connections.")
    retained = (private / "installation").read_bytes()
    source = app / "setup.sh"
    assert not (app / ".jobber-generated.json.lock").exists()
    if app.is_relative_to(owner) and "JOBBER_TEST_CATALOG" not in os.environ:
        assert not app.exists()
    else:
        assert source.read_bytes() == saved[source]

    def unchanged():
        assert all(path.read_bytes() == before for path, before in saved.items()
                   if path.name in {"config.json", "connection.json", ".env"})

    choose = ("Choose a number:",)
    cancelled = terminal(owner, command, [(choose, "2\r")], **options, **env)
    assert "Install Jobber with saved data" in cancelled and str(private) in cancelled
    assert not launcher.exists() and (private / "installation").read_bytes() == retained
    unchanged()

    def approve():
        unchanged()
        assert json.loads(subprocess.check_output([launcher, "status"], cwd=owner, env=env))["state"] == "stopped"
        assert json.loads(record.read_bytes()) == stopped
        return "\r"

    output = terminal(owner, command, [(choose, "1\r"), (("Save and start Jobber",), approve)],
                      code=0, **options, **env)
    assert "local input" not in output and "Jobber session " not in output
    current = json.loads(subprocess.check_output([launcher, "status"], cwd=owner, env=env))
    assert current["state"] == "ready" and current["dailyWakeUp"]["status"] == "active"
    assert current["dailyWakeUp"]["schedule"] == start["dailyWakeUp"]["schedule"]
    assert current["postgres"]["dataDirectory"] == start["postgres"]["dataDirectory"]
    assert current["workflowData"] == start["workflowData"]
    unchanged()
    opened = terminal(owner, resume, [(("end a message",), "/exit\r")], code=0, PATH="/usr/bin:/bin:/usr/sbin:/sbin")
    assert "Jobber session " + shlex.split(resume)[-1] in opened and "No model input recorded" in opened
    assert "scheduler.delivery.started" not in (private / "logs/scheduler.log").read_text()
    print("Reinstall waited for approval and resumed the same saved settings, schedule and idle session.")


def check_download(owner, drive, command, options, shell, terminal):
    app = drive / "Jobber"
    launcher = owner / ".local/bin/jobber"
    private = owner / ".jobber"
    record = private / "installation"
    path = str(launcher.parent) + os.pathsep + os.environ["PATH"]

    def run(steps, cmd=command, code=1):
        return terminal(owner, cmd, steps, code=code, **options)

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
    def approve(answer, code):
        return terminal(owner, "jobber uninstall", [(("Enter Review",), "\r"),
                        (("Delete these files permanently?",), answer)], PATH=path, code=code)

    # The owner modifies a reviewed download before answering the final question.
    note = app / ".env.local"

    def change():
        note.write_text("My own notes")
        return "y"

    assert "review" in approve(change, 1).lower()
    assert note.read_text() == "My own notes" and launcher.exists()
    assert not (app / ".jobber-generated.json.lock").exists()
    note.unlink()
    assert "Jobber removed" in approve("y", 0)
    assert not app.exists() and not launcher.exists() and config.read_bytes() == saved
    retained = record.read_bytes()
    assert str(private) in run([(choose, "2\r")]) and record.read_bytes() == retained
    offline = drive.rename(drive.with_suffix(".offline"))
    try:
        assert "Reconnect" in run([]) and not drive.exists()
        drive.mkdir()
        assert "Reconnect" in run([]) and not list(drive.iterdir())
        drive.rmdir()
    finally:
        offline.rename(drive)
    failed = run([install], "ulimit -f 64; " + command, code=None)
    assert "Install Jobber with saved data" in failed and "Download unfinished" in failed
    assert record.read_bytes() == retained and not app.exists()
    returned = run([install, (("Memory service",), "\x1b")])
    assert "Install Jobber with saved data" in returned and str(private) in returned
    assert subprocess.check_output(["git", "-C", app, "rev-parse", "HEAD"], text=True).strip() in returned
    assert launcher.exists() and app.exists() and config.read_bytes() == saved
    assert json.loads(shell(owner, "jobber status", path=path).stdout)["state"] == "stopped"
    print("Kept settings through cancellation, a missing drive, an interrupted transfer and a fresh download.")
