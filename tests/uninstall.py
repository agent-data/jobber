"""Inspect removal through the installed launchers on a disposable account."""
import os
import shlex


def check_preview(owner, app, entry, shell, terminal):
    private = owner / ".jobber"
    launcher = owner / ".local/bin/jobber"
    path = str(launcher.parent) + os.pathsep + os.environ["PATH"]
    command = shlex.quote(str(app / "scripts/jobber")) + " uninstall"
    help_text = shell(owner, "jobber uninstall --help", path=path).stdout
    assert "--dry-run" in help_text and "--full" in help_text
    for full, run in [(False, "jobber uninstall"), (True, command + " --full")]:
        preview = shell(owner, run + " --dry-run", path=path).stdout
        assert "Delete permanently" in preview and "Keep" in preview
        delete, keep = preview.split("Delete permanently", 1)[1].split("── Keep", 1)
        assert str(launcher) in delete
        assert str(private / "config.json") in (delete if full else keep)
        assert any(line.endswith(str(app)) for line in (delete if entry == "pipe" else keep).splitlines())
        assert "local input" not in preview
        assert "Sign Hindsight out" not in preview
    def snapshot():
        paths = [launcher, private, *private.rglob("*")]
        return {path: (info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
                for path in paths for info in [path.lstat()]}

    before = snapshot()
    prompt = "Delete these files permanently? [y/N]"
    choose = "Enter Review"
    for args, steps, choice in [
        ("", [((choose,), "\x1b")], None),
        ("", [((choose,), "\r"), ((prompt,), "\r")], False),
        ("", [((choose,), "\x1b[B \r"), ((prompt,), "n")], True),
        (" --full", [((prompt,), "\r")], True),
    ]:
        result = terminal(owner, command + args, steps, code=0)
        assert "cancel" in result.lower() and "local input" not in result
        if choice is None:
            assert prompt not in result and "● Keep my data" in result
        else:
            assert ("remove the Jobber MCP server" in result) == choice
    assert snapshot() == before
    print("Preview, Esc and declining either decision kept the installed files unchanged.")


def check_ownership(owner, app, shell):
    private = owner / ".jobber"
    path = str(owner / ".local/bin") + os.pathsep + os.environ["PATH"]

    def forecast():
        return shell(owner, "jobber uninstall --full --dry-run", path=path).stdout

    def protected():
        decision = forecast()
        assert "Downloaded application" not in decision and str(app) in decision.split("── Keep", 1)[1]

    assert "Downloaded application" in forecast()
    for note in [app / ".env.local", app / "node_modules/owner-note"]:
        note.write_text("My own notes")
        protected()
        assert note.read_text() == "My own notes"
        note.unlink()

    readme = app / "README.md"
    original = readme.read_bytes()
    readme.write_bytes(original + b"\nPersonal note\n")
    protected()
    readme.write_bytes(original)
    assert "Downloaded application" in forecast()
    print("Tracked and ignored owner work each protected the application.")
