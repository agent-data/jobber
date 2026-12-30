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
        assert str(app) in (delete if entry == "pipe" else keep)
        assert "local input" not in preview
        assert "Sign Hindsight out" not in preview
