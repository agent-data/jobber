import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaults } from './settings.mjs';
import { platformEnvironment, uvExecutable } from './service-environment.mjs';

const versions = { 'hindsight-api': '1.3.1', 'pg0-embedded': '0.18.1' };
const probe = `
import json, sys
from importlib.metadata import PackageNotFoundError, distribution
packages = {}
binary = None
for name in sys.argv[1:]:
    try:
        dist = distribution(name)
    except PackageNotFoundError:
        continue
    packages[name] = dist.version
    if name == "pg0-embedded":
        binary = str(dist.locate_file("pg0/bin/pg0"))
print(json.dumps(dict(python=sys.version.split()[0], packages=packages, binary=binary)))
`;

function read(file, args) {
  const result = spawnSync(file, args, { env: platformEnvironment(), encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

// Inspect the actual executable and installed distributions without resolving
// packages or fetching Python. https://docs.astral.sh/uv/pip/inspection/
export function servicePlan(hindsight) {
  const managed = hindsight.mode === 'managed';
  const binary = process.env.PG0_EXECUTABLE;
  const requested = [...(managed ? ['hindsight-api'] : []), ...(!binary ? ['pg0-embedded'] : [])];
  const install = [];
  const plan = { install, packages: {}, managed };
  if (requested.length) {
    const uv = uvExecutable();
    plan.uv = read(uv, ['--version']);
    if (!plan.uv) plan.issue = 'Install uv from https://docs.astral.sh/uv/getting-started/installation/ and reopen your terminal. Check uv --version, then rerun setup.';
    const python = hindsight.python;
    const custom = python !== defaults().hindsight.python;
    if (existsSync(python)) {
      const metadata = read(python, ['-I', '-B', '-c', probe, ...Object.keys(versions)]);
      if (!metadata) throw new Error('Check the selected Python executable in JOBBER_HINDSIGHT_PYTHON.');
      Object.assign(plan, JSON.parse(metadata));
      if (plan.uv && read(uv, ['--offline', '--no-python-downloads', '--no-cache', 'pip', 'check', '--python', python]) === undefined)
        plan.issue = 'Check the selected Python environment with uv pip check --python and resolve incompatible dependencies.';
    } else if (custom || lstatSync(dirname(dirname(python)), { throwIfNoEntry: false })) {
      plan.issue = 'The selected environment has no usable Python. Preserve it and set JOBBER_HINDSIGHT_PYTHON to a working installation.';
    } else {
      const available = plan.uv && read(uv, ['--offline', '--no-python-downloads', '--no-cache', 'python', 'find', '--no-project', '3.12']);
      install.push(available ? 'Python 3.12 environment' : 'Python 3.12 and environment');
    }
    for (const name of requested) {
      if (plan.packages[name] === versions[name]) continue;
      const pin = name + '==' + versions[name];
      if (custom || plan.packages[name]) plan.issue = `Select an environment with ${pin}. Setup leaves the existing installation intact.`;
      else install.push(pin);
    }
  }
  if (binary || plan.binary) {
    plan.pg0 = read(binary ?? plan.binary, ['--version']);
    if (plan.pg0 !== 'pg0 ' + versions['pg0-embedded'])
      plan.issue = `Check PG0_EXECUTABLE or the selected pg0 installation. This release uses pg0 ${versions['pg0-embedded']}.`;
  }
  plan.hindsightInstalled = plan.packages['hindsight-api'] === versions['hindsight-api'];
  return plan;
}

// User opt-in only. Use the owner's installed uv without a shell, target only
// Jobber's venv, and leave custom Python environments intact.
// https://docs.astral.sh/uv/pip/environments/#using-arbitrary-python-environments
// https://docs.astral.sh/uv/reference/cli/#uv-venv
export function prepareEnvironment(hindsight, plan, completed) {
  const python = hindsight.python;
  if (!plan.uv || plan.issue || python !== defaults().hindsight.python)
    throw new Error('Resolve the Python prerequisites and review setup before preparing local services.');
  const directory = dirname(dirname(python));
  function run(args, message) {
    console.error(message);
    const result = spawnSync(uvExecutable(), args, { env: platformEnvironment(), stdio: 'ignore' });
    if (result.status !== 0)
      throw new Error(`${message} failed (${result.error?.code ?? result.signal ?? result.status}). Check platform compatibility, network and disk space. Rerun setup to resume.`);
  }
  if (!plan.python) {
    if (lstatSync(directory, { throwIfNoEntry: false }))
      throw new Error('An environment now exists at the selected path. Review setup again.');
    run(['venv', '--python', '3.12', directory], 'Preparing the Python 3.12 environment');
    completed.push('python');
  }
  if (!lstatSync(directory).isDirectory() || !existsSync(join(directory, 'pyvenv.cfg')))
    throw new Error('Check the Jobber virtual environment before continuing. Setup only installs packages inside it.');
  const packages = plan.install.filter(name => name.includes('=='));
  if (packages.length) {
    run(['pip', 'install', '--python', python, ...packages], 'Installing ' + packages.join(', '));
    completed.push(...packages);
  }
}
