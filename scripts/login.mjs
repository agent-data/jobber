// Only the signed-in owner can opt in. See docs/storage.md#starting-at-login.
import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { homedir, release, userInfo } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { checkPrivate, replacePrivate } from '../models/private-files.mjs';

const app = resolve(import.meta.dirname, '..');
const xml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const unit = value => JSON.stringify(value.replaceAll('%', '%%'));

// A directory inode is unique only within its filesystem. Check the
// mounted volume's identity too, including on a later login after remount.
function volume(path) {
  if (process.platform === 'darwin') {
    const device = call('/bin/df', ['-P', path])?.split('\n').at(-1).split(/\s+/)[0];
    if (!device?.startsWith('/dev/disk')) return;
    const plist = call('/usr/sbin/diskutil', ['info', '-plist', device]);
    if (plist) return call('/usr/bin/plutil', ['-extract', 'VolumeUUID', 'raw', '-o', '-', '-'], { input: plist });
  } else return call('/usr/bin/findmnt', ['--noheadings', '--raw', '--output', 'UUID', '--target', path]);
}

// Installer verification runs before Node is available. setup.sh uses the
// same native UUID + inode pair, falling back to the device on UUID-less hosts.
export function locationIdentity(path, volumes) {
  const info = statSync(path, { bigint: true });
  if (!volumes.has(info.dev)) volumes.set(info.dev, volume(path));
  return [volumes.get(info.dev), String(info.ino)];
}

export function installationIdentity(home, mode) {
  const record = join(homedir(), '.jobber', 'installation');
  let selected = false;
  if (mode !== 'checkout' && existsSync(record)) {
    checkPrivate(record);
    const [selectedApp, selectedHome, state] = readFileSync(record, 'utf8').split('\n');
    selected = selectedApp === app && selectedHome === home && state === 'installed';
  }
  if (mode === 'launcher' && !selected) throw new Error('This is no longer the selected Jobber installation. Reopen setup.');
  const volumes = new Map();
  const pair = [app, home].map(path => {
    const pair = locationIdentity(path, volumes);
    if (!pair[0]) throw new Error('Cannot verify the mounted installation volume. Use manual startup.');
    return pair;
  });
  return [selected ? 'launcher' : 'checkout', hash('sha256', JSON.stringify(pair))];
}

const serviceLabel = (platform, home) =>
  'dev.jobber.' + hash('sha256', home).slice(0, 20) + (platform === 'darwin' ? '' : '.service');

export function loginDefinition(platform, home, mode = 'checkout') {
  const label = serviceLabel(platform, home);
  const argv = [process.execPath, join(app, 'scripts', 'service.mjs'), home,
    ...installationIdentity(home, mode)];
  if (argv.some(arg => /[\x00-\x1f]/.test(arg))) throw new Error('The login manager cannot use these installation paths.');
  if (platform === 'darwin') return { label, argv, contents: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${argv.map(arg => '<string>' + xml(arg) + '</string>').join('')}</array>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>30</integer>
<key>ExitTimeOut</key><integer>600</integer>
</dict></plist>
` };
  return { label, argv, contents: `[Unit]
Description=Jobber personal job search
[Service]
Type=exec
ExecStart=:${argv.map(unit).join(' ')}
Restart=on-failure
RestartSec=30s
KillMode=mixed
TimeoutStopSec=600s
[Install]
WantedBy=default.target
` };
}

function call(file, args, { input, discard = false, timeout = 5000 } = {}) {
  const env = { HOME: homedir(), PATH: '/usr/bin:/bin:/usr/sbin', LC_ALL: 'C' };
  for (const name of ['XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'DBUS_SESSION_BUS_ADDRESS'])
    if (process.env[name]) env[name] = process.env[name];
  const result = spawnSync(file, args, { env, input, encoding: 'utf8', timeout,
    stdio: [input ? 'pipe' : 'ignore', discard ? 'ignore' : 'pipe', 'ignore'] });
  return result.status === 0 ? result.stdout?.trim() ?? '' : undefined;
}
const manual = reason => ({ supported: false, reason, next: 'Start Jobber manually after you log in.' });

export class LoginRemovalIssue extends Error {}

// Keep the native definition as the authority for registration. A saved Yes
// alone cannot tell us that an OS manager has accepted this installation.
export function loginManager(home, { removal = false } = {}) {
  const user = userInfo();
  if (!user.uid || user.homedir !== homedir() || !isAbsolute(home))
    return manual('Login startup needs a normal account in its own home directory.');
  const mac = process.platform === 'darwin';
  if (!mac && (process.platform !== 'linux' || process.env.WSL_DISTRO_NAME || /microsoft|wsl/i.test(release())))
    return manual('Automatic startup is unavailable for this host. In WSL, keep the distribution running.');
  const domain = 'gui/' + user.uid;
  const ctl = (...args) => call(mac ? '/bin/launchctl' : '/usr/bin/systemctl', mac ? args : ['--user', ...args],
    { discard: args[0] === 'print', timeout: ['stop', 'bootout'].includes(args[0]) ? 610_000 : 5000 });
  const available = mac ? ctl('print', domain) !== undefined :
    Boolean(ctl('show', '--property=Version', '--value')) &&
    call('/usr/bin/loginctl', ['show-user', String(user.uid), '--property=Linger', '--value']) === 'no';
  const directory = mac ? join(user.homedir, 'Library', 'LaunchAgents')
    : join(process.env.XDG_CONFIG_HOME ?? join(user.homedir, '.config'), 'systemd', 'user');
  const label = serviceLabel(process.platform, home);
  const file = join(directory, label + (mac ? '.plist' : ''));
  function unavailable(reason) {
    // A missing manager does not disprove an existing registration.
    if (removal && (!isAbsolute(directory) || lstatSync(file, { throwIfNoEntry: false })))
      throw new Error('Cannot verify startup at login. Check the user service manager.');
    return manual(reason);
  }
  if (!available) return unavailable('A login-scoped user service manager is unavailable.');
  if (!isAbsolute(directory)) return unavailable('Check the user service directory.');
  let parent = directory;
  while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
  try {
    accessSync(parent, constants.W_OK | constants.X_OK);
    const owner = statSync(parent);
    if (owner.uid !== user.uid || owner.mode & 0o022) return unavailable('Check ownership of the user service directory.');
  } catch { return unavailable('The user service directory is unavailable.'); }
  if (!existsSync(home)) {
    let ancestor = dirname(home);
    while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor);
    installationIdentity(ancestor, 'checkout');
    return { supported: true, installed: false, registered: false, loaded: false };
  }
  // A manual install can lack a volume UUID. Removal still verifies the
  // manager by label, but needs definition bytes only if a file exists.
  let contents;
  const definition = () => contents ??= loginDefinition(process.platform, home,
    process.env.JOBBER_ENTRY ? 'launcher' : 'detect').contents;
  if (!removal) definition();
  const target = domain + '/' + label;
  const check = () => {
    if (!lstatSync(file, { throwIfNoEntry: false })) return false;
    checkPrivate(file);
    if (readFileSync(file, 'utf8') !== definition())
      throw new Error('Another login definition uses this name. Check ' + file + ' before changing it.');
    return true;
  };
  function inspect() {
    const installed = check();
    let loaded, registered, pid, failed, pending = false;
    if (mac) {
      loaded = ctl('print', target) !== undefined;
      // Neither the file nor a loaded job proves permission at next login.
      registered = installed ? null : false;
      if (loaded || removal) {
        // launchctl print output is expressly unstable. The legacy list
        // command documents PID, last status and label as three columns.
        const rows = ctl('list')?.split('\n').map(line => line.trim().split(/\s+/));
        const row = rows?.find(fields => fields[2] === label);
        if (!rows || Boolean(row) !== loaded || row && !/^(?:-|[1-9]\d*)$/.test(row[0]))
          throw new Error('The login manager cannot verify the service in this session.');
        if (row) {
          pid = row[0] === '-' ? 0 : Number(row[0]);
          pending = !pid && row[1] !== '0';
        }
      }
    } else {
      const fields = '--property=FragmentPath,ActiveState,MainPID,UnitFileState,LoadState';
      const props = ctl('show', label, removal ? fields + ',DropInPaths,Job' : fields);
      if (props === undefined && (installed || removal)) throw new Error('Cannot inspect the login unit. Check the user manager.');
      const state = Object.fromEntries((props ?? '').split('\n').map(line => {
        const index = line.indexOf('=');
        return [line.slice(0, index), line.slice(index + 1)];
      }));
      // A rejected reload can leave the previous service running.
      // LoadState and FragmentPath have separate contracts in docs/storage.md.
      loaded = state.LoadState === 'loaded';
      registered = installed && state.UnitFileState === 'enabled';
      pid = Number(state.MainPID || 0);
      pending = state.ActiveState === 'activating' || state.ActiveState === 'deactivating';
      // systemctl prints a scheduled Job as its nonzero ID and an idle
      // Job as empty. A failed unit can remain loaded even after unlink.
      if (removal) {
        pending ||= Boolean(state.Job);
        failed = state.ActiveState === 'failed';
      }
      if (removal && (state.DropInPaths || !Number.isSafeInteger(pid) ||
          (installed ? !loaded || !['enabled', 'disabled'].includes(state.UnitFileState) ||
            !pid && !pending && !['failed', 'inactive'].includes(state.ActiveState)
          : state.LoadState !== 'not-found' || state.ActiveState !== 'inactive')))
        throw new Error('Cannot verify the user service definition or activity.');
      if ((state.FragmentPath || loaded || pid || pending) && (!installed || state.FragmentPath !== file))
        throw new Error('Cannot verify ownership of this systemd definition. Check the user manager.');
    }
    if (loaded && !installed) throw new Error('The login service belongs to another definition. Check your user service manager.');
    return { supported: true, installed, registered, loaded, active: Boolean(pid), pid, pending, file, ...(failed && { failed }),
      manager: mac ? 'LaunchAgent' : 'systemd user service' };
  }
  const requireSuccess = (...args) => {
    if (ctl(...args) === undefined)
      throw new Error('Login service command failed. Inspect ' + file + ' and your user service manager before retrying.');
  };
  function stop(pid) {
    const current = inspect();
    if ((current.pid || pid) && current.pid !== pid) throw new Error('Login process identity changed. Check status. No stop sent.');
    if ((mac || !removal) && current.loaded || current.active || current.pending) {
      if (mac) requireSuccess('bootout', target);
      else requireSuccess('stop', label);
    }
    return current;
  }
  return {
    ...inspect(),
    inspect,
    matches(pid) { return pid > 1 && inspect().pid === pid; },
    start() {
      if (this.active || this.pending) return;
      const installed = check();
      if (installed && !mac && !this.registered)
        throw new Error('The login unit is disabled or unverified. Check your user service manager before restarting.');
      if (!installed) {
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        replacePrivate(file, definition(), { create: true });
      }
      if (mac) {
        if (!this.loaded) requireSuccess('bootstrap', domain, file);
        else requireSuccess('kickstart', target);
      } else {
        if (!this.registered) {
          requireSuccess('enable', label);
          if (!inspect().registered) throw new Error('Login registration is unverified. Check ' + file + '.');
        }
        requireSuccess('start', label);
      }
    },
    stop,
    refresh(pid) {
      if (!this.matches(pid)) throw new Error('Cannot verify the foreground service. Check status.');
      if (mac) requireSuccess('kill', 'SIGHUP', target);
      else requireSuccess('kill', '--kill-whom=main', '--signal=HUP', label);
    },
    remove() {
      // Without a verified PID, stop refuses an active service. Cancel an
      // inactive or pending job before removing its on-disk definition.
      const current = removal ? inspect() : stop();
      if (removal && (current.active || current.pending || mac && current.loaded))
        throw new Error('The login service is still active. Check status.');
      if (!current.installed) return;
      if (current.failed)
        throw new LoginRemovalIssue('Inspect this failed user service. After resolving the failure, run\n' +
          'systemctl --user reset-failed ' + label + '\nStartup at login may still be enabled.');
      if (!mac && current.registered) requireSuccess('disable', label, ...(removal ? ['--no-reload'] : []));
      if (check()) unlinkSync(file);
      if (!mac) requireSuccess('daemon-reload');
      if (removal && inspect().installed)
        throw new Error('The login registration is still present.');
    },
  };
}

export function loginStatus(home) {
  try {
    const { supported, installed, registered, loaded, active, pending, manager, reason, next } = loginManager(home);
    return { supported, installed, registered, loaded, active, pending, manager, reason, next };
  } catch (error) { return manual(error.message); }
}
