"""Inspect one owner-selected profile, then publish only an approved Basic credential.

The input and output pipes are private. No client processes are started here.
See docs/mcp.md for profile, authority, locking and recovery contracts.
"""
import base64
from contextlib import ExitStack
import fcntl
import io
import json
import os
from pathlib import Path
import re
import stat
import sys

KEY = "JOBBER_MCP_AUTHORIZATION"
FLAGS = os.O_NOFOLLOW | os.O_NONBLOCK


def require(condition):
    if not condition:
        raise ValueError()


def private(info, directory=False):
    require(info.st_uid == os.getuid() and not info.st_mode & 0o077)
    require(stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
    return [info.st_dev, info.st_ino, info.st_mtime_ns, info.st_size]


def directory(stack, path):
    require(path.is_absolute() and path.resolve(strict=True) == path)
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | FLAGS)
    stack.callback(os.close, fd)
    private(os.fstat(fd), directory=True)
    return fd


def document(fd, filename, optional=False):
    try:
        info = os.stat(filename, dir_fd=fd, follow_symlinks=False)
    except FileNotFoundError:
        if optional:
            return None, b""
        raise
    identity = private(info)
    with os.fdopen(os.open(filename, os.O_RDONLY | FLAGS, dir_fd=fd), "rb") as reader:
        require(private(os.fstat(reader.fileno())) == identity)
        return identity, reader.read()


def lock(stack, fd, name):
    # Match Hermes v1.1.2 path_write_lock on regular (never linked) files.
    # Cooperating writers lock the stable sibling, not the replaceable inode.
    filename = name + ".lock"
    handle = os.open(filename, os.O_RDWR | os.O_CREAT | FLAGS, 0o600, dir_fd=fd)
    stack.callback(os.close, handle)
    # Hermes can create the nonsecret PID lock under the owner's ordinary
    # umask. No credential is ever stored there. Require exclusive ownership.
    info = os.fstat(handle)
    require(info.st_uid == os.getuid() and stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and not info.st_mode & 0o022)
    fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    def check():
        require(os.path.samestat(os.stat(filename, dir_fd=fd, follow_symlinks=False), os.fstat(handle)))

    check()
    return check


def publish(fd, contents, replacing, validate):
    name = ".env_jobber_" + os.urandom(16).hex() + ".tmp"
    target = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | FLAGS, 0o600, dir_fd=fd)
    try:
        with os.fdopen(target, "wb") as stream:
            private(os.fstat(stream.fileno()))
            stream.write(contents)
            stream.flush()
            os.fsync(stream.fileno())
        validate()
        if replacing:
            os.replace(name, ".env", src_dir_fd=fd, dst_dir_fd=fd)
            name = None
        else:
            # link fails if another creator won. OpenClaw has no verified
            # general environment writer lock, so never replace its files.
            os.link(name, ".env", src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
    finally:
        if name:
            os.unlink(name, dir_fd=fd)
    require(document(fd, ".env")[1] == contents)


def local_hermes(home):
    # A remote plugin marks a name at the root, and the mark covers aliases
    # of the same directory. Read only marker names and directory identities.
    named = home.parent.name == "profiles"
    root = home.parent.parent if named else home
    markers = [Path("/etc/hermes"), home / ".managed", home / ".container-mode"]
    if named:
        markers.append(home.parent / ".deleted" / home.name)
    for marker in markers:
        try:
            marker.lstat()
        except FileNotFoundError:
            continue
        raise ValueError()
    folder = root / "profiles_run_elsewhere"
    try:
        names = os.listdir(folder)
    except FileNotFoundError:
        return
    for filename in names:
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}\.json", filename):
            continue
        name = filename[:-5]
        other = root if name == "default" else root / "profiles" / name
        try:
            require(not home.samefile(other))
        except FileNotFoundError:
            continue


def transfer(stack, root, home, claw, save=None, inherited=None, entry=None, write=False):
    root = Path(root)
    profile = directory(stack, root)
    config = "openclaw.json" if claw else "config.yaml"

    def check_home():
        if not claw:
            local_hermes(root)
        require(root.resolve(strict=True) == root and os.path.samestat(root.lstat(), os.fstat(profile)))
        private(root.lstat(), True)

    check_home()
    config_id, settings = document(profile, config)
    if claw:
        data = json.loads(settings)
        require(data["gateway"]["mode"] == "local" and not data["gateway"].get("remote"))
        require("$include" not in json.dumps(data))
    else:
        # Hermes parses YAML and uses python-dotenv. Never evaluate shell
        # variables or load the agent. Missing readers leave setup pending.
        import yaml
        from dotenv import dotenv_values
        data = yaml.safe_load(settings)
        require(isinstance(data, dict))
    env_id, original = document(profile, ".env", optional=True)
    raw = original.decode("utf-8-sig")
    require("\x00" not in raw)
    if claw:
        require(not re.search(r"(?im)^\s*(?:export\s+)?OPENCLAW_(?:HOME|STATE_DIR|CONFIG_PATH|PROFILE|NIX_MODE|CONFIG_READONLY|GATEWAY_URL|CONTAINER)\s*=", raw))
    else:
        values = dotenv_values(stream=io.StringIO(raw), interpolate=False)
        require((values.get("HERMES_CONFIG_BACKEND") or "").strip().lower() in ("", "file"))
        require(not values.keys() & {"HERMES_HOME", "HERMES_MANAGED", "HERMES_MANAGED_DIR", "HERMES_CONTAINER"})

    # Keep inode and nanosecond identities opaque across the JavaScript pipe.
    identity = json.dumps([private(os.fstat(profile), True)[:2], config_id, env_id])
    if not save and not entry:
        return identity

    # A post-write read observes new files. It never authorizes a transfer.
    require(save == identity or entry and not write and save is None)
    # Hermes config set prefers this literal key over a nested path.
    # Never grant access while that write could replace a different setting.
    if not claw and "mcp_servers.jobber" in data:
        return "conflict"
    jobber = directory(stack, Path(home))
    credential_id, credential = document(jobber, "connection.json")
    password = json.loads(credential)["password"]
    require(isinstance(password, str) and password.strip())
    header = "Basic " + base64.b64encode(("jobber-local:" + password).encode()).decode()
    require(inherited is None or inherited == header)
    registered = False
    if entry:
        require(entry["headers"]["Authorization"] == header)
        servers = data.get("mcp", {}).get("servers", {}) if claw else data.get("mcp_servers", {})
        require(isinstance(servers, dict))
        expected = {"url": entry["url"], "headers": {"Authorization": "${" + KEY + "}"}}
        if claw:
            expected["transport"] = "streamable-http"
        if "jobber" in servers:
            if servers["jobber"] != expected or KEY not in raw:
                return "conflict"
            registered = True
        # Do not activate a private reference in another server or setting.
        require(json.dumps(data).count(KEY) == int(registered))
    if not claw:
        require(values.get(KEY) == header if KEY in raw else KEY not in values)
    if KEY in raw:
        # Accept only an unambiguous equivalent assignment. Do not execute,
        # expand or rewrite any private file to resolve ambiguous syntax.
        require(raw.count(KEY) == 1)
        match = re.search(r"(?m)^[ \t]*(?:export[ \t]+)?" + KEY +
                          r"""[ \t]*=[ \t]*(["']?)(Basic [a-zA-Z0-9+/=]+)\1[ \t]*\r?$""", raw)
        require(match and match.group(2) == header)
        if registered:
            # Hermes can load a customized copy outside its local skills
            # directory. A local install takes precedence over both tiers.
            skills = {} if claw else data.get("skills", {})
            redirected = not isinstance(skills, dict) or skills.get("create_dir") or skills.get("external_dirs")
            return {"status": "match", "customSkills": bool(redirected)}
        return "absent" if entry and not write else "reused"

    if entry and not write:
        return "absent"

    require(not claw or not env_id)
    # Activating an existing variable reference could grant unrelated access.
    require(KEY not in settings.decode("utf-8-sig") and KEY not in json.dumps(data) and KEY.lower() not in raw.lower())

    locks = [] if claw else [lock(stack, profile, name) for name in (config, ".env")]

    def validate():
        check_home()
        for check in locks:
            check()
        require(document(profile, config) == (config_id, settings))
        require(document(profile, ".env", optional=True) == (env_id, original))
        require(private(os.stat("connection.json", dir_fd=jobber, follow_symlinks=False)) == credential_id)

    prefix = b"\n" if original and not original.endswith(b"\n") else b""
    proposed = original + prefix + f'{KEY}="{header}"\n'.encode()
    if not claw:
        parsed = dotenv_values(stream=io.StringIO(proposed.decode("utf-8-sig")), interpolate=False)
        require(parsed == {**values, KEY: header})
    publish(profile, proposed, env_id is not None, validate)
    return "saved"


try:
    with ExitStack() as files:
        request = json.load(sys.stdin)
        result = transfer(files, **request)
        if request.get("entry") and isinstance(result, str):
            result = {"status": result}
        print(json.dumps(result))
except Exception:
    # JSON and OS exceptions can include raw private input.
    sys.exit(1)
