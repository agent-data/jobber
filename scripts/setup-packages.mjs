// This runs before node_modules exists. Keep npm's script policy and its own
// private log. See docs/storage.md#private-tools for the output contract.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { readEvePatch, verifyEvePatch } from './check-eve-patch.mjs';
import { app, generatedFiles, identity, inspect, packages, reserveWriter } from './generated-files.mjs';

const warnings = new Set();
const say = console.error;
const advice = {
  ENOTCACHED: 'npm is offline and lacks a required package. Check the cache or registry access.',
  ESTRICTALLOWSCRIPTS: 'npm blocked unreviewed install scripts. Review your script policy before retrying.',
  EACCES: 'Check write access to the application and npm cache.',
  ENOSPC: 'Free space on the application or cache drive.',
  EINTEGRITY: 'npm could not verify a package. Check your package source and lockfile.',
  EUSAGE: 'Check that package.json and package-lock.json match this release.',
};

async function npm(operation, args) {
  const child = spawn('npm', [operation, ...args, '--no-progress', '--color=false'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let code, log, problem;
  // Never replay script output, registry URLs or login notices. Keep only
  // recognized fields from the current command, even on a verbose install.
  function inspect(raw) {
    const line = stripVTControlCharacters(raw).replace(/[\p{Cc}\p{Cf}]/gu, '');
    // npm_config_loglevel=verbose requests npm's own log paths on success.
    log ??= /^npm verbose logfile (\/.{1,4095})$/.exec(line)?.[1];
    const error = /^npm (?:error|ERR!) (.*)$/i.exec(line)?.[1];
    if (error) {
      code = /^code ([A-Z0-9_]{1,40})$/.exec(error)?.[1] ?? code;
      log = /^A complete log of this run can be found in:\s+(\/.{1,4095})$/.exec(error)?.[1] ?? log;
      const dependency = /^(missing|invalid): ([@\w./-]+)@[\d.]/.exec(error);
      if (dependency) problem ??= dependency[2].slice(0, 100) + ' is ' + dependency[1] + '.';
    }
    if (/^Error: Jobber requires its maintained Eve|^.*Failed to apply patch for package eve\b/.test(line))
      problem = 'Check the maintained Eve patch and the pinned package version.';
    if (!/^npm (warn|notice)\b/i.test(line)) return;
    const deprecated = /^npm warn deprecated ([@\w./-]+)@[\d.]/i.exec(line);
    const script = /^npm warn install-scripts\s+([@\w./-]+)@[\d.]/i.exec(line);
    if (/security|vulnerab|CVE-\d/i.test(line))
      warnings.add('Security notice from npm ' + operation + '. Review before continuing.');
    if (warnings.size >= 12) warnings.add('Further notices omitted. Review npm diagnostics privately.');
    else if (deprecated) warnings.add(deprecated[1].slice(0, 100) + ' is deprecated.');
    else if (script) warnings.add(script[1].slice(0, 100) + ' has an unreviewed install script.');
    else if (!/^npm warn install-scripts\b/i.test(line))
      warnings.add('npm ' + operation + ' notice. Check this run’s log if retained.\n' +
        '    Look in _logs in the npm cache or your npm logs-dir.');
  }
  for (const input of [child.stdout, child.stderr])
    createInterface({ input, crlfDelay: Infinity }).on('line', inspect);
  child.on('error', error => { code = error.code; });
  const [status, signal] = await new Promise(resolve => child.on('close', (...result) => resolve(result)));
  if (status !== 0) {
    const step = operation === 'ci' ? 'Package installation' : 'Dependency check';
    say('× ' + step + ' failed (npm ' + operation + ', ' + (code ?? signal ?? 'exit ' + status) + ').');
    say('  ' + (problem ?? advice[code] ?? 'Check registry access, free space and npm settings.'));
  }
  if (log && existsSync(log)) say('  Private npm log   ' + log);
  return status === 0;
}

async function prepare(install) {
  let expected;
  try {
    expected = readEvePatch(process.cwd());
  } catch (error) {
    say('× Eve release check failed' + (error.cause?.code ? ' (' + error.cause.code + ')' : '') + '.');
    say('  ' + error.message);
    return 1;
  }
  if (install) {
    say('Installing Jobber packages…');
    if (!await npm('ci', ['--include=dev', '--ignore-scripts=false', '--no-audit', '--no-fund'])) return 1;
  }
  say('Checking packages and the Eve patch…');
  // Exit 2 allows setup to offer a separate repair before installation.
  const failure = install ? 1 : 2;
  if (!await npm('ls', ['--offline', '--depth=0', '--include=dev'])) return failure;
  try {
    verifyEvePatch(process.cwd(), expected);
  } catch (error) {
    const cause = error.cause ?? error;
    say('× Eve patch verification failed.');
    if (cause.code) say('  Could not read a required file (' + cause.code + ').');
    else if (cause.message.startsWith('Expected Eve ')) say('  The installed Eve version differs from the pinned release.');
    else say('  The maintained patch or installed Eve files differ from this release.');
    return failure;
  }
  say('✓ Jobber packages and Eve patch verified');
  return 0;
}

// npm ci removes existing dependencies before installation. Reserve the
// checkout after consent and hold it through verification and publication.
// https://docs.npmjs.com/cli/v11/commands/npm-ci/#description
async function installPackages() {
  let reservation;
  try {
    reservation = reserveWriter(identity(inspect('.')));
    const generated = generatedFiles(app, reservation);
    generated.select();
    const status = await prepare(true);
    if (!status) generated.record([packages]);
    return status;
  } catch (error) {
    say('× ' + error.message);
    return 1;
  } finally { reservation?.release(); }
}

process.exitCode = process.argv[2] === 'install' ? await installPackages() : await prepare(false);
if (warnings.size) {
  say('\n  npm warnings');
  for (const warning of warnings) say('  • ' + warning);
}
