import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { machine } from 'node:os';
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

// File sizes are references, never a live download forecast. The review stays
// offline, including when uv has no cache. See ../docs/storage.md#installation-size.
function installationGuidance(hindsight, plan) {
  const lines = ['On first use, pg0 extracts bundled PostgreSQL locally for schedules in both memory modes.'];
  if (plan.reuse.length) lines.push('Reusing ' + plan.reuse.join(', ') + '.');
  const host = process.platform + '-' + machine();
  if (plan.torchBackend) {
    lines.push('Setup installs CPU-only PyTorch packages for local Hindsight.');
    if (host === 'darwin-arm64')
      lines.push('In a macOS Apple silicon installation, the Python environment retained about 2.4 GB and the uv cache about 2.3 GB. They can share disk space.');
    else if (host === 'linux-x86_64')
      lines.push('On Linux x64, the Python packages totaled about 0.8 GB compressed in a CPU-only installation plan. Allow several GB to install and cache them.');
    else lines.push('Allow several GB for managed memory. Retained size is unmeasured on this platform.');
  }
  if (plan.install.includes('pg0-embedded==' + versions['pg0-embedded'])) {
    const wheel = {
      'darwin-arm64': '33.4 MB for macOS 14+ on Apple silicon',
      'darwin-x86_64': '34.0 MB for macOS 15+ on Intel',
      'linux-x86_64': '37.9 MB for Linux x64 with glibc 2.35+',
      'linux-aarch64': '37.1 MB for Linux ARM64 with glibc 2.35+',
    }[host];
    if (wheel) lines.push('The pg0 package alone on PyPI is ' + wheel + '.');
  }
  if (plan.install.length)
    lines.push('Download traffic and peak disk use are unknown. Cached files can reduce downloads. See docs/storage.md#installation-size.');
  if (plan.managed) {
    const local = defaults().hindsight;
    const standard = ['embeddings', 'reranker'].every(role =>
      hindsight[role + 'Provider'] === 'local' && hindsight[role + 'Model'] === local[role + 'Model']);
    lines.push(standard
      ? 'First start may download local retrieval models. The default files totaled about 397 MB in two Hugging Face snapshots.'
      : 'First start requirements depend on your retrieval providers and models. Local files may need downloading.');
  }
  return lines;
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
  plan.reuse = [];
  if (!plan.issue) {
    if (plan.python) plan.reuse.push('Python ' + plan.python);
    if (managed && plan.hindsightInstalled) plan.reuse.push('Hindsight ' + plan.packages['hindsight-api']);
    if (plan.pg0) plan.reuse.push(plan.pg0);
  }
  // Hindsight's CPU settings take effect after installation. Select the CPU
  // index for both Torch and TorchVision here. See docs/storage.md#installation-size.
  if (install.includes('hindsight-api==' + versions['hindsight-api'])) plan.torchBackend = 'cpu';
  plan.guidance = installationGuidance(hindsight, plan);
  return plan;
}

// User opt-in only. Use the owner's installed uv without a shell, target only
// Jobber's venv, and leave custom Python environments intact.
// https://docs.astral.sh/uv/pip/environments/#using-arbitrary-python-environments
// https://docs.astral.sh/uv/reference/cli/#uv-venv
export function prepareEnvironment(hindsight, plan, completed, { interactive = false } = {}) {
  const python = hindsight.python;
  if (!plan.uv || plan.issue || python !== defaults().hindsight.python)
    throw new Error('Resolve the Python prerequisites and review setup before preparing local services.');
  if (plan.reuse.length) console.error('Reusing ' + plan.reuse.join(', ') + '.');
  const directory = dirname(dirname(python));
  function run(args, message) {
    console.error(message);
    // Native uv progress can include private diagnostics. Only the owner's
    // terminal wizard inherits that stream. Keep the assistant review clean.
    const stdio = interactive ? ['ignore', 'ignore', 'inherit'] : 'ignore';
    const result = spawnSync(uvExecutable(), args, { env: platformEnvironment(), stdio });
    if (result.status !== 0)
      throw new Error(`${message} failed (${result.error?.code ?? result.signal ?? result.status}). Check platform compatibility, network and disk space. Review saved progress before retrying.`);
  }
  if (!plan.python) {
    if (lstatSync(directory, { throwIfNoEntry: false }))
      throw new Error('An environment now exists at the selected path. Review setup again.');
    run(['venv', '--python', '3.12', directory], 'Preparing the Python 3.12 environment');
    completed.push('python');
    console.error('Prepared Python 3.12 environment.');
  }
  if (!lstatSync(directory).isDirectory() || !existsSync(join(directory, 'pyvenv.cfg')))
    throw new Error('Check the Jobber virtual environment before continuing. Setup only installs packages inside it.');
  const packages = plan.install.filter(name => name.includes('=='));
  if (packages.length) {
    const backend = plan.torchBackend ? ['--torch-backend=' + plan.torchBackend] : [];
    run(['pip', 'install', '--python', python, ...backend, ...packages], 'Installing ' + packages.join(', '));
    completed.push(...packages);
    console.error('Installed ' + packages.join(', ') + '. Checking the environment…');
  }
}
