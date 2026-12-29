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

export function loginDefinition(platform, home) {
  const label = 'dev.jobber.' + hash('sha256', home).slice(0, 20);
  const argv = [process.execPath, join(app, 'scripts', 'service.mjs'), home,
    String(statSync(home, { bigint: true }).ino), String(statSync(app, { bigint: true }).ino)];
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
  return { label: label + '.service', argv, contents: `[Unit]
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

function call(file, args, timeout = 5000) {
  const result = spawnSync(file, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] });
  return result.status === 0 ? result.stdout.trim() : undefined;
}
const manual = reason => ({ supported: false, reason, next: 'Start Jobber manually after you log in.' });

// Keep the native definition as the authority for registration. A saved Yes
// alone cannot tell us that an OS manager has accepted this installation.
export function loginManager(home) {
  const user = userInfo();
  if (!user.uid || user.homedir !== homedir() || !isAbsolute(home))
    return manual('Login startup needs a normal account in its own home directory.');
  const mac = process.platform === 'darwin';
  if (!mac && (process.platform !== 'linux' || process.env.WSL_DISTRO_NAME || /microsoft|wsl/i.test(release())))
    return manual('Automatic startup is unavailable for this host. In WSL, keep the distribution running.');
  const domain = 'gui/' + user.uid;
  const ctl = (...args) => call(mac ? '/bin/launchctl' : '/usr/bin/systemctl', mac ? args : ['--user', ...args],
    ['stop', 'bootout'].includes(args[0]) ? 610_000 : 5000);
  const available = mac ? ctl('print', domain) !== undefined :
    Boolean(ctl('show', '--property=Version', '--value')) &&
    call('/usr/bin/loginctl', ['show-user', String(user.uid), '--property=Linger', '--value']) === 'no';
  if (!available) return manual('A login-scoped user service manager is unavailable.');
  const directory = mac ? join(user.homedir, 'Library', 'LaunchAgents')
    : join(process.env.XDG_CONFIG_HOME ?? join(user.homedir, '.config'), 'systemd', 'user');
  if (!isAbsolute(directory)) return manual('Check the user service directory.');
  let parent = directory;
  while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
  try {
    accessSync(parent, constants.W_OK | constants.X_OK);
    const owner = statSync(parent);
    if (owner.uid !== user.uid || owner.mode & 0o022) return manual('Check ownership of the user service directory.');
  } catch { return manual('The user service directory is unavailable.'); }
  if (!existsSync(home)) return { supported: true, registered: false, loaded: false };
  const { label, contents } = loginDefinition(process.platform, home);
  const file = join(directory, mac ? label + '.plist' : label);
  const target = domain + '/' + label;
  const check = () => {
    if (!lstatSync(file, { throwIfNoEntry: false })) return false;
    checkPrivate(file);
    if (readFileSync(file, 'utf8') !== contents)
      throw new Error('Another login definition uses this name. Check ' + file + ' before changing it.');
    return true;
  };
  const show = property => ctl('show', label, '--property=' + property, '--value');
  function inspect() {
    const installed = check();
    const fragment = mac ? undefined : show('FragmentPath');
    const loaded = mac ? ctl('print', target) !== undefined : Boolean(fragment);
    if (loaded && (!installed || !mac && fragment !== file))
      throw new Error('The login service belongs to another definition. Check the user service manager.');
    const registered = installed && (mac || ctl('is-enabled', label) === 'enabled');
    const active = loaded && (mac || ctl('is-active', label) === 'active');
    return { supported: true, registered, loaded, active, file,
      manager: mac ? 'LaunchAgent' : 'systemd user service' };
  }
  const requireSuccess = (...args) => {
    if (ctl(...args) === undefined)
      throw new Error('Login service command failed. Inspect ' + file + ' and your user service manager before retrying.');
  };
  return {
    ...inspect(),
    matches(pid) { return inspect().active && (mac || Number(show('MainPID')) === pid); },
    start() {
      if (!check()) {
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        replacePrivate(file, contents, { create: true });
      }
      if (mac) {
        if (ctl('print', target) === undefined) requireSuccess('bootstrap', domain, file);
        else requireSuccess('kickstart', target);
      } else {
        requireSuccess('daemon-reload');
        requireSuccess('enable', label);
        if (ctl('is-enabled', label) !== 'enabled' || show('FragmentPath') !== file)
          throw new Error('Login registration is unverified. Check ' + file + '.');
        requireSuccess('start', label);
      }
      if (!inspect().registered) throw new Error('Login registration is unverified. Check ' + file + '.');
    },
    stop() {
      if (!inspect().loaded) return;
      if (mac) requireSuccess('bootout', target);
      else requireSuccess('stop', label);
    },
    refresh(pid) {
      if (!this.matches(pid)) throw new Error('Cannot verify the foreground service. Check status.');
      if (mac) requireSuccess('kill', 'SIGHUP', target);
      else requireSuccess('kill', '--kill-whom=main', '--signal=HUP', label);
    },
    remove() {
      if (!check()) return;
      if (inspect().active) throw new Error('Stop the login service before removing its registration.');
      if (!mac) requireSuccess('disable', label);
      if (check()) unlinkSync(file);
      if (!mac) requireSuccess('daemon-reload');
    },
  };
}

export function loginStatus(home) {
  try {
    const { supported, registered, loaded, active, manager, reason, next } = loginManager(home);
    return { supported, registered, loaded, active: process.platform === 'darwin' ? undefined : active, manager, reason, next };
  } catch (error) { return manual(error.message); }
}
