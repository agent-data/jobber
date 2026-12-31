"""Inspect removal through the installed launchers on a disposable account."""
import json
import os
import shutil
from pathlib import Path
import shlex
import subprocess


def check_confirmation(result, full):
    # Keep the decision visible after a long list of protected paths scrolls by.
    message = result.split("Delete these files permanently? [y/N]", 1)[0]
    action = "Remove Jobber and its data" if full else "Remove Jobber and keep my data"
    lines = message.splitlines()[-6:]
    assert any(line.startswith("── " + action + " ") for line in lines)
    assert "Only items under “Delete permanently” will be deleted." in lines


def check_preview(owner, app, entry, shell, terminal):
    private = owner / ".jobber"
    launcher = owner / ".local/bin/jobber"
    path = str(launcher.parent) + os.pathsep + os.environ["PATH"]
    command = shlex.quote(str(app / "scripts/jobber")) + " uninstall"

    def snapshot():
        paths = [launcher, private, *private.rglob("*")]
        if not app.is_relative_to(private):
            paths.extend([app, *app.rglob("*")])
        return {path: (info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
                for path in paths for info in [path.lstat()]}

    before = snapshot()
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
            assert "Start fresh next time." in result and "Remove Jobber." in result
        else:
            check_confirmation(result, choice)
            assert ("remove the Jobber MCP server" in result) == choice
    assert snapshot() == before
    print("Preview, Esc and declining either decision kept the installed files unchanged.")


def check_busy_repair(owner, app, terminal):
    # The checkout has a real missing dependency. Accept replacement while
    # another process holds the same reservation used during final removal.
    other = app / "node_modules/ai/package.json"
    before = other.stat()
    with subprocess.Popen(["node", "--input-type=module", "-e", """
        import { reserveWriter, identity, inspect, app } from './scripts/generated-files.mjs';
        const reservation = reserveWriter(identity(inspect(app)));
        console.log('ready');
        try { for await (const _ of process.stdin) {} }
        finally { reservation.release(); }
    """], cwd=app, env=dict(HOME=str(owner), PATH=os.environ["PATH"]),
         stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as writer:
        assert writer.stdout.readline().strip() == "ready"
        setup = shlex.quote(str(owner / ".local/bin/jobber")) + " setup"
        result = terminal(owner, setup, [(("Replace the existing packages?",), "y\r")])
        assert not (app / "node_modules/eve").exists()
        assert other.stat().st_ctime_ns == before.st_ctime_ns
        assert "Installing Jobber packages" not in result and "Model provider" not in result
        assert ".jobber-generated.json.lock" in result and "Setup unfinished" in result
    assert writer.returncode == 0
    print("An approved package repair left dependencies untouched during a concurrent removal.")


def check_ownership(owner, app, shell):
    private = owner / ".jobber"
    path = str(owner / ".local/bin") + os.pathsep + os.environ["PATH"]

    def forecast():
        return shell(owner, "jobber uninstall --full --dry-run", path=path).stdout

    def protected():
        decision = forecast()
        assert "Downloaded application" not in decision and str(app) in decision.split("── Keep", 1)[1]

    assert "Downloaded application" in forecast()
    # Hold a real application writer while the public launcher inspects it.
    # An independently selected checkout cannot retire these files mid-write.
    result = subprocess.run(["node", "--input-type=module", "-e", """
        import { removalPlan, recheckRemoval, reserveApplication } from './scripts/uninstall-plan.mjs';
        import { execFileSync } from 'node:child_process';
        const plan = await removalPlan({full:false});
        const reservation = reserveApplication(plan);
        try {
          await recheckRemoval(plan, {stopped:true, reservation});
          process.stdout.write(execFileSync(process.argv[1], ['uninstall', '--dry-run']));
        } finally { reservation.release(); }
    """, str(owner / ".local/bin/jobber")], cwd=app, text=True, capture_output=True,
        env=dict(HOME=str(owner), PATH=path), check=True)
    assert "Application update in progress" in result.stdout
    assert "Installed packages" not in result.stdout and "Downloaded application" not in result.stdout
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
    hook = app / ".git/hooks/pre-commit"
    hook.write_text("# My private Git hook")
    protected()
    hook.unlink()
    assert "Downloaded application" in forecast()
    print("Tracked files, ignored owner work and a Git hook each protected the application.")


def check_running(owner, app, terminal, env):
    import json

    launcher = owner / ".local/bin/jobber"
    private = owner / ".jobber"

    def state():
        info = json.loads(subprocess.check_output([launcher, "status"], env=env, cwd=owner))
        assert info["state"] == "ready"
        return (info["login"], [info[name]["process"] for name in ("eve", "scheduler", "postgres", "hindsight")],
                [(private / name).read_bytes() for name in ("config.json", ".env", "connection.json", "installation", "runtime.json")])

    before = state()
    for args in [[], ["--full"]]:
        text = subprocess.check_output([launcher, "uninstall", "--dry-run", *args], text=True, env=env, cwd=owner)
        assert all(label in text for label in ["Eve", "Scheduler", "PostgreSQL", "Managed Hindsight"])
        assert "Sign Hindsight out" not in text
        assert str(private / "workflow") in text and str(private / "hindsight/pg0") in text
        assert (app / ".eve/.workflow-data").is_symlink()
        instance = private / "hindsight/pg0/instances/jobber"
        delete, keep = text.split("Delete permanently", 1)[1].split("── Keep", 1)
        assert any(line.endswith(str(instance)) for line in (delete if args else keep).splitlines())
        assert not any(line.endswith(str(instance.parent.parent)) for line in delete.splitlines())
        if "PG0_INSTALLATION_DIR" in env:
            assert env["PG0_INSTALLATION_DIR"] in keep
        else:
            assert str(instance.parent.parent / "installation") in delete
        assert env["HF_HOME"] in keep and env["JOBBER_HINDSIGHT_PYTHON"] in keep
        if "JOBBER_TEST_CATALOG" not in os.environ:
            assert "Downloaded application" in text or "Existing checkout" in text
        steps = [] if args else [(("Enter Review",), "\r")]
        result = terminal(owner, shlex.quote(str(launcher)) + " uninstall" + (" --full" if args else ""),
                          [*steps, (("Delete these files permanently?",), "\r")], code=0, **env)
        check_confirmation(result, bool(args))
    assert before == state()
    print("Both previews and declining removal preserved four processes, login, credentials and settings.")


def check_protection(owner, app, shell):
    private = owner / ".jobber"
    launcher = owner / ".local/bin/jobber"
    path = str(launcher.parent) + os.pathsep + os.environ["PATH"]
    cmd = shlex.quote(str(app / "scripts/jobber")) + " uninstall --full --dry-run"

    def preview(code=0, prefix=""):
        result = shell(owner, prefix + cmd, path=path, code=code)
        if code:
            assert not result.stdout and "private" in result.stderr.lower()
        return result.stdout

    grant = preview(prefix="JOBBER_HINDSIGHT_MODE=managed HINDSIGHT_API_LLM_PROVIDER=chatgpt ")
    assert "Sign Hindsight out" not in grant and "Hindsight sign-in unverified" in grant
    record = private / "installation"
    saved = record.read_bytes()
    record.chmod(0o644)
    preview(code=1)
    record.chmod(0o600)
    record.write_bytes(b"".join(saved.splitlines(True)[:3]))
    assert "Unverified application" in preview()
    record.write_bytes(saved)
    tool = launcher.read_bytes()
    launcher.write_bytes(tool + b"\n# keep this edit\n")
    assert "Changed or unverified command" in preview()
    launcher.write_bytes(tool)

    external = owner / "private documents"
    external.mkdir()
    note = external / "notes"
    note.write_text("My private notes")
    link = private / "workflow"
    link.symlink_to(external)
    assert str(link) in preview().split("── Keep", 1)[1]
    link.unlink()
    assert note.read_text() == "My private notes"
    redirected = preview(prefix="WORKFLOW_LOCAL_DATA_DIR=" + shlex.quote(str(external)) + " ")
    assert str(external) in redirected.split("── Keep", 1)[1]

    workspace = private / "workspace"
    workspace.mkdir(exist_ok=True)
    # A custom HF_HOME may contain credentials shared with other tools.
    alternate = preview(prefix="HF_HOME=" + shlex.quote(str(workspace)) + " ")
    delete, keep = alternate.split("Delete permanently", 1)[1].split("── Keep", 1)
    assert str(workspace) in keep and str(workspace) not in delete
    nested = workspace / "source"
    subprocess.run(["git", "init", "-q", nested], check=True, env=dict(HOME=str(owner), PATH=path))
    assert str(workspace) in preview().split("── Keep", 1)[1]

    alias = private / "installation-tools"
    alias.chmod(0o644)
    preview(code=1)
    alias.chmod(0o600)
    assert "Downloaded application" in preview()
    exclude = app / ".git/info/exclude"
    with exclude.open("a") as stream:
        stream.write("\n# My personal ignores\n")
    assert "Downloaded application" not in preview()
    print("Legacy provenance, edited exclude file, changed command, linked data and nested repository protected.")


def check_git_history(owner, app, shell, *, stash):
    path = str(owner / ".local/bin") + os.pathsep + os.environ["PATH"]

    def preview():
        return shell(owner, "jobber uninstall --dry-run", path=path).stdout

    def git(*args):
        subprocess.run(["git", "-C", app, "-c", "user.name=Owner", "-c", "user.email=owner@localhost", *args],
                       check=True, capture_output=True, env=dict(HOME=str(owner), PATH=path))

    # Each case starts in its own unmodified download. Restoring a file
    # cannot restore Git's prior administration history.
    assert "Downloaded application" in preview()
    with (app / "README.md").open("a") as stream:
        stream.write("Personal checkout notes\n")
    if stash:
        git("stash", "push", "-q")
    else:
        git("commit", "-qam", "docs: personal notes")
    git("diff", "--exit-code")
    assert "Downloaded application" not in preview()
    if not stash:
        git("checkout", "-q", "--detach", "HEAD^")
        assert "Downloaded application" not in preview()
    print("Uninstall protected " + ("a stash." if stash else "a local commit even after returning to the downloaded revision."))


def prepare_events(owner, app):
    # Private, user-authored destination names. The public preparation
    # command writes the real file, without starting or registering a host.
    private = owner / ".jobber"
    config = private / "config.json"
    settings = json.loads(config.read_bytes())
    settings["notifications"]["destination"] = {"kind": "mcp-events", "destinationId": "local-updates"}
    settings["notifications"]["destinations"] = [{"kind": "mcp-events", "destinationId": "other-updates"}]
    config.write_text(json.dumps(settings))
    env = dict(HOME=str(owner), PATH=os.environ["PATH"], npm_config_offline="true", EVE_TELEMETRY_DISABLED="1")
    result = subprocess.check_output([owner / ".local/bin/jobber", "setup", "--json"], cwd=owner, env=env)
    selected = json.loads(result)["destinations"][1]["destination_ref"]
    for args in [[], ["--", "--destination", selected]]:
        subprocess.run(["npm", "run", "setup:events", *args], check=True, capture_output=True, env=env, cwd=app)
    default = private / "mcp-events.json"
    extra = private / ("mcp-events-" + selected.split(":")[1] + ".json")
    assert default.is_file() and extra.is_file()
    return default, extra


def shared_model_paths(owner, launcher):
    """Check path ownership through the real preview without opening any credentials."""
    private = owner / ".jobber"
    workspace = private / "workspace"
    note = workspace / "notification-preferences.md"
    original = note.read_bytes()
    alias = owner / "shared folder"
    if not alias.exists():
        alias.symlink_to(workspace)
    target = alias / note.name
    saved = private / ".env"
    before = saved.read_bytes()

    def preview(**settings):
        result = subprocess.check_output([launcher, "uninstall", "--full", "--dry-run"], cwd=owner,
            env=dict(HOME=str(owner), PATH=os.environ["PATH"], EVE_TELEMETRY_DISABLED="1", **settings), text=True)
        assert str(target) not in result and note.read_bytes() == original
        return result.split("Delete permanently", 1)[1].split("── Keep", 1)

    # An unrelated sibling must leave the normal removal decision intact.
    delete, _ = preview(AWS_CONFIG_FILE=str(owner / "workspace.conf"))
    assert str(workspace) in delete
    for name in ("AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "AWS_LOGIN_CACHE_DIRECTORY",
                 "AWS_WEB_IDENTITY_TOKEN_FILE", "google_application_credentials",
                 "GOOGLE_APPLICATION_CREDENTIALS", "CLOUDSDK_CONFIG", "AZURE_CONFIG_DIR",
                 "JOBBER_MEMORY_AWS_CONFIG_FILE", "JOBBER_MEMORY_AWS_SHARED_CREDENTIALS_FILE",
                 "JOBBER_MEMORY_AWS_LOGIN_CACHE_DIRECTORY", "JOBBER_MEMORY_GOOGLE_APPLICATION_CREDENTIALS",
                 "JOBBER_MEMORY_CLOUDSDK_CONFIG",
                 "HINDSIGHT_API_LLM_VERTEXAI_SERVICE_ACCOUNT_KEY", "ANTHROPIC_IDENTITY_TOKEN_FILE",
                 "HINDSIGHT_API_LLAMACPP_MODEL_PATH", "HINDSIGHT_API_XAI_OAUTH_TOKEN_PATH",
                 "HINDSIGHT_API_LLM_CLAUDE_CODE_SETTINGS", "HINDSIGHT_API_LLM_CODEX_HOME"):
        path = alias if name.endswith(("_DIR", "_DIRECTORY", "_CONFIG", "_HOME")) else target
        delete, keep = preview(**{name: str(path)})
        assert str(workspace) in keep and str(workspace) not in delete, name

    # Neither a different saved path nor a higher-precedence value may
    # hide the other location from the removal preview.
    try:
        for stored, shell in [(target, saved), (saved, target)]:
            saved.write_bytes(before + f'\nGOOGLE_APPLICATION_CREDENTIALS="{stored}"\n'.encode())
            delete, keep = preview(GOOGLE_APPLICATION_CREDENTIALS=str(shell))
            assert str(workspace) in keep and str(workspace) not in delete
        other = owner / "different"
        for stored, shell in [(alias, other), (other, alias)]:
            saved.write_bytes(before + f'\nHINDSIGHT_API_LLM_CHATGPT_HOME="{stored}"\n'.encode())
            delete, keep = preview(HINDSIGHT_API_LLM_CHATGPT_HOME=str(shell),
                                   JOBBER_HINDSIGHT_MODE="managed", HINDSIGHT_API_LLM_PROVIDER="chatgpt")
            assert str(workspace) in keep and str(workspace) not in delete
            assert "Hindsight sign-in paths differ" in keep and "Sign Hindsight out" not in keep
    finally:
        saved.write_bytes(before)
    print("Provider references protected both saved and terminal paths in full previews.")


def shared_paths(owner, launcher):
    """Review one real workspace under independent selections, then retain it through Full."""
    private = owner / ".jobber"
    workspace = private / "workspace"
    store = workspace / "personal"
    store.mkdir()
    note = store / "notes"
    note.write_text("My own notes")
    alias = owner / "preferred location"
    alias.symlink_to(store)
    env = dict(HOME=str(owner), PATH=os.environ["PATH"], EVE_TELEMETRY_DISABLED="1")

    def retained(**settings):
        output = subprocess.check_output([launcher, "uninstall", "--full", "--dry-run"],
                                         cwd=owner, env={**env, **settings}, text=True)
        delete, keep = output.split("Delete permanently", 1)[1].split("── Keep", 1)
        assert str(workspace) in keep and str(workspace) not in delete, settings.keys()
        assert "Sign Hindsight out" not in output
        assert note.read_text() == "My own notes"
        return output

    for name in ("HF_HOME", "HF_TOKEN_PATH", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "XDG_CONFIG_HOME"):
        retained(**{name: str(alias / "notes" if name == "HF_TOKEN_PATH" else alias)})
    # The shell can mask a custom directory saved in either private file.
    for path in (private / "config.json", private / ".env"):
        original = path.read_bytes()
        if path.suffix == ".json":
            config = json.loads(original)
            config.setdefault("runtime", {})["workflowData"] = "workspace/personal"
            path.write_text(json.dumps(config))
        else:
            with path.open("a") as stream:
                stream.write(f'\nWORKFLOW_LOCAL_DATA_DIR="{alias}"\n')
        retained(WORKFLOW_LOCAL_DATA_DIR=str(private / "workflow"))
        path.write_bytes(original)

    blocked = subprocess.run([launcher, "uninstall", "--full", "--dry-run"], cwd=owner,
                             env=dict(env, HINDSIGHT_API_LLM_CHATGPT_HOME="~private-name/private-folder"),
                             text=True, capture_output=True)
    assert blocked.returncode == 1 and not blocked.stdout
    assert "absolute" in blocked.stderr and "HINDSIGHT_API_LLM_CHATGPT_HOME" in blocked.stderr
    assert "private-name" not in blocked.stderr and "private-folder" not in blocked.stderr

    retained(HINDSIGHT_API_LLM_CHATGPT_HOME="  ~/.jobber/workspace/personal  ")
    default = owner / ".hindsight/chatgpt"
    default.parent.mkdir(exist_ok=True)
    default.symlink_to(store)
    retained()
    default.unlink()
    with (private / ".env").open("a") as stream:
        stream.write('\nHINDSIGHT_API_LLM_CHATGPT_HOME="preferred"\n')
    (private / "preferred").symlink_to(store)
    conflict = retained(HINDSIGHT_API_LLM_CHATGPT_HOME=str(owner / "different"),
                        JOBBER_HINDSIGHT_MODE="managed", HINDSIGHT_API_LLM_PROVIDER="chatgpt")
    assert "Hindsight sign-in paths differ" in conflict
    print("Direct, aliased, default and saved shared paths protected the selected workspace.")
    return note


def check_unavailable_login(owner, launcher, terminal):
    # The disposable HOME has no user manager. A saved startup choice
    # must block removal with restart advice even for a specific error.
    config = owner / ".jobber/config.json"
    original = config.read_bytes()
    try:
        config.write_text(json.dumps(dict(json.loads(original), login=True)))
        output = terminal(owner, shlex.quote(str(launcher)) + " uninstall --full",
                          [(("Delete these files permanently? [y/N]",), "y\r")], code=1)
        assert "Cannot verify startup at login" in output
        assert "Jobber may restart at login" in output and "Manual startup" not in output
        assert "✓ Jobber stopped" not in output and "Kept the installation and data" in output
        assert str(launcher) + "' uninstall --full" in output
    finally:
        config.write_bytes(original)


def check_full(owner, app, install, options, terminal, env=None):
    """Exercise direct and interactive full removal against an installed copy."""
    home = owner / ".jobber"
    launcher = owner / ".local/bin/jobber"
    downloaded = app.is_relative_to(home)
    sources = [app / name for name in ("setup.sh", "README.md", "scripts/jobber")]
    saved = {path: path.read_bytes() for path in sources}
    files = [home / name for name in ("config.json", ".env", "installation", "installation-tools",
                                      "workspace/notification-preferences.md")]
    if env:
        status = json.loads(subprocess.check_output([launcher, "status"], cwd=owner, env=env))
        assert status["state"] == "ready" and status["dailyWakeUp"]["status"] == "active"
        pids = [status[name]["process"]["pid"] for name in ("eve", "scheduler", "hindsight", "postgres")]
        files.extend(home / name for name in ("runtime.json", "connection.json", "workflow/world.db",
                     "logs/scheduler.log", "hindsight/pg0/instances/jobber/bootstrap.password"))
        receipts = list(home.glob("scheduler-worker.*.json"))
        assert receipts and "scheduler.delivery.started" not in (home / "logs/scheduler.log").read_text()
        files.extend(receipts)
        assert (app / ".eve/.workflow-data").is_symlink()
        if "JOBBER_TEST_CATALOG" in os.environ:
            catalog = app / ".eve/cache/model-catalog.json"
            saved[catalog] = catalog.read_bytes()
        assert all((app / name).is_dir() for name in (".output", ".jobber-build"))
    else:
        original, additional = prepare_events(owner, app)
        copy = owner / "assistant" / "skill"
        shutil.copytree(app / "skills/jobber", copy)
        registration = Path(shutil.copy(original, copy.parent))
        protected = {path: path.read_bytes() for path in (registration, copy / "SKILL.md")}
        (home / "workspace/assistant").symlink_to(copy.parent)
        files.extend([original, additional])
        if not downloaded:
            check_unavailable_login(owner, launcher, terminal)
            shared_model_paths(owner, launcher)
            note = shared_paths(owner, launcher)
            preference = home / "workspace/notification-preferences.md"
            files.remove(preference)
            protected.update({path: path.read_bytes() for path in (note, preference)})
    assert all(path.is_file() for path in files)
    locks = {path: path.stat().st_ino for path in home.glob("*.lock")}
    assert (home / ".env").stat().st_size and locks
    if downloaded:
        command = shlex.quote(str(launcher)) + " uninstall --full"
        steps = []
    else:
        command = shlex.quote(str(app / "scripts/jobber")) + " uninstall"
        steps = [(("Enter Review",), "\x1b[B \r")]
    result = terminal(owner, command, [*steps, (("Delete these files permanently? [y/N]",), "y\r")],
                      code=0, **(env or {}))
    check_confirmation(result, True)
    assert "local input" not in result and "Sign Hindsight out" not in result
    assert "Jobber stopped" in result
    assert "remove the Jobber MCP server" in result.split("Jobber stopped", 1)[1]
    if env or downloaded:
        files.append(home / "workspace")
    assert not any(path.exists() for path in [*files, launcher, app / "node_modules"])
    assert all(path.stat().st_ino == inode and path.stat().st_size == 0 for path, inode in locks.items())
    if env:
        for pid in pids:
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                continue
            raise AssertionError("An original service process is still alive")
        assert not any((home / name).exists() for name in ("workflow", "logs", "hindsight/pg0/instances/jobber"))
        assert not (app / ".eve/.workflow-data").is_symlink()
        assert not any((app / name).exists() for name in (".output", ".jobber-build"))
        assert Path(env["HF_HOME"]).is_dir() and Path(env["JOBBER_HINDSIGHT_PYTHON"]).is_file()
        if "PG0_INSTALLATION_DIR" in env:
            assert Path(env["PG0_INSTALLATION_DIR"]).is_dir()
        else:
            assert not (home / "hindsight/pg0/installation").exists()
        print("Four processes exited. Local conversations, logs, build settings and database were removed.")
    else:
        assert all(path.read_bytes() == before for path, before in protected.items())
        assert "local-updates" not in result and "other-updates" not in result
        print("Both generated Events commands were removed. An external copy and skill survived unchanged.")
    if downloaded and not (env and "JOBBER_TEST_CATALOG" in os.environ):
        assert not app.exists()
    else:
        assert all(path.read_bytes() == before for path, before in saved.items())
    print("Full removal cleared the selected files and launcher and respected application ownership.")
    output = terminal(owner, install, [(("Choose a number:",), "1\r"), (("Model provider",), "\x1b")], **options)
    assert "Install Jobber with saved data" not in output and "Setup cancelled" in output
    assert str(app) in output and str(home) in output and launcher.is_file()
    assert not (home / "config.json").exists() and not (home / ".env").exists()
    print("The same installation command reached the first model question with no previous settings.")
