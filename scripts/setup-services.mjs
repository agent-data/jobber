import { generatedFiles, preparing } from './generated-files.mjs';
import { command } from './setup-commands.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { machine } from 'node:os';
import { dirname, join } from 'node:path';
import { processIdentity } from './process-identity.mjs';
import { builtInModel } from './llamacpp.mjs';
import { builtInSelection, readManagedGeneration } from './managed-memory.mjs';
import { defaults, home } from './settings.mjs';
import { platformEnvironment, uvExecutable } from './service-environment.mjs';

const versions = { 'hindsight-api': '1.3.1', 'pg0-embedded': '0.18.1' };
const localLLM = 'hindsight-api-slim[local-llm]==' + versions['hindsight-api'];
const cpuWheels = 'https://abetlen.github.io/llama-cpp-python/whl/cpu/llama-cpp-python/';
// Keep consent independent of the display text in services.install. Symbol
// keys stay out of the public JSON. https://tc39.es/ecma262/#sec-serializejsonobject
const requirements = Symbol('service requirements');
function covers(approved, next) {
  const before = approved[requirements];
  const after = next[requirements];
  return (!after.uv || before.uv) && (!after.python || before.python) &&
    (!after.environment || before.environment) && after.pins.every(pin => before.pins.includes(pin));
}

const probe = `
import json, platform, sys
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
info = dict(python=sys.version.split()[0], pythonArchitecture=platform.machine(), packages=packages, binary=binary)
# uv pip check does not check extras. Read their active requirements without
# importing llama_cpp, loading native code or touching the model.
if "llama-cpp-python" in packages:
    from packaging.requirements import Requirement
    from importlib.util import find_spec
    def ready(name, extra):
        for raw in distribution(name).requires or []:
            req = Requirement(raw)
            if req.marker and req.marker.evaluate({"extra": extra}) and not req.marker.evaluate({"extra": ""}):
                if distribution(req.name).version not in req.specifier:
                    return False
        return True
    try:
        info["localLLM"] = find_spec("llama_cpp") is not None and ready("hindsight-api-slim", "local-llm") and ready("llama-cpp-python", "server")
    except PackageNotFoundError:
        info["localLLM"] = False
print(json.dumps(info))
`;

function read(file, args, env = platformEnvironment()) {
  const result = spawnSync(file, args, { env, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

const offline = ['--offline', '--no-python-downloads', '--no-cache'];
const privatePython = () => ({ ...platformEnvironment(), UV_PYTHON_INSTALL_DIR: join(home, 'python') });

function privateUv(action) {
  return spawnSync('bash', [join(import.meta.dirname, 'setup-download.sh'), action, 'uv'], {
    env: { ...platformEnvironment(), JOBBER_HOME: home }, encoding: 'utf8',
  });
}

// File sizes are references, never a live download forecast. The review stays
// offline, including when uv has no cache. See ../docs/storage.md#installation-size.
function installationGuidance(hindsight, plan) {
  const lines = ['On first use, pg0 extracts bundled PostgreSQL locally for schedules in both memory modes.'];
  if (plan.reuse.length) lines.push('Reusing ' + plan.reuse.join(', ') + '.');
  const host = process.platform + '-' + (plan.pythonArchitecture || machine());
  if (plan.torchBackend && !plan.memoryIssue) {
    lines.push('Setup uses the PyTorch CPU index. Local memory retrieval runs on CPU by default.');
    if (host === 'darwin-arm64') {
      lines.push('On Apple silicon, Hindsight also installs MLX and Metal support.');
      lines.push('In a macOS Apple silicon installation, the Python environment retained about 2.4 GB and the uv cache about 2.3 GB. They can share disk space.');
    } else if (host === 'linux-x86_64')
      lines.push('On Linux x64, the Python packages totaled about 0.8 GB compressed in a CPU-only installation plan. Allow several GB to install and cache them.');
    else lines.push('Allow several GB for managed memory. Retained size is unmeasured on this platform.');
  }
  if (plan[requirements].pins.includes('pg0-embedded==' + versions['pg0-embedded'])) {
    const wheel = {
      'darwin-arm64': '33.4 MB for macOS 14+ on Apple silicon',
      'darwin-x86_64': '34.0 MB for macOS 15+ on Intel',
      'linux-x86_64': '37.9 MB for Linux x64 with glibc 2.35+',
      'linux-aarch64': '37.1 MB for Linux ARM64 with glibc 2.35+',
    }[host];
    if (wheel) lines.push('The pg0 package alone on PyPI is ' + wheel + '.');
  }
  if (plan.builtin?.message) lines.push(plan.builtin.message);
  if (plan[requirements].pins.includes(localLLM))
    lines.push('Built-in memory generation adds the llama.cpp CPU wheel and server dependencies. No generation model downloads during installation.');
  if (plan.install.length)
    lines.push('Download traffic and peak disk use are unknown. Cached files can reduce downloads. See docs/storage.md#installation-size.');
  if (plan.managed && !plan.memoryIssue) {
    const local = defaults().hindsight;
    const standard = ['embeddings', 'reranker'].every(role =>
      hindsight[role + 'Provider'] === 'local' && hindsight[role + 'Model'] === local[role + 'Model']);
    lines.push(standard
      ? 'First start may download local retrieval models. The default files totaled about 397 MB in two Hugging Face snapshots.'
      : 'First start requirements depend on your retrieval providers and models. Local files may need downloading.');
  }
  return lines;
}

// Apply release wheel limits to new installs only. Use the interpreter's
// target when known. A translated process may differ from the physical Mac.
// See ../docs/storage.md#private-tools for the matching release files.
function wheelIssue(plan) {
  const database = plan[requirements].pins.includes('pg0-embedded==' + versions['pg0-embedded']);
  if (!database && !plan.torchBackend) return;
  const target = plan.pythonArchitecture || machine();
  if (process.platform === 'darwin') {
    const major = Number(read('sw_vers', ['-productVersion'])?.split('.')[0]);
    if (!major) return 'Check sw_vers -productVersion before installing service packages.';
    if (database && (target === 'x86_64' ? major < 15 : major < 14))
      return 'pg0 for schedules requires macOS 14+ on Apple silicon or 15+ on Intel, even with external memory. Supply a compatible pg0 or use another host.';
    if (target === 'x86_64') {
      if (plan.torchBackend)
        return { memoryIssue: `The PyTorch required by local Hindsight has no Intel Mac build. Choose an existing Hindsight service. On Apple silicon, you can instead reopen this checkout in a native terminal with arm64 Node 24+, uv and Python 3.12, keep the same JOBBER_HOME and run ${command('setup')}.` };
      return;
    }
    if (target === 'arm64' && major >= 14) return;
  } else if (process.platform === 'linux') {
    const libc = read('getconf', ['GNU_LIBC_VERSION'])?.match(/^glibc (\d+)\.(\d+)/);
    if (!libc) return 'Check getconf GNU_LIBC_VERSION before installing Linux service packages. pg0 needs glibc 2.35+.';
    const minimum = database ? 35 : 28;
    if (+libc[1] < 2 || (+libc[1] === 2 && +libc[2] < minimum))
      return database ? 'pg0 for schedules requires glibc 2.35+, even with external memory. Use a compatible host or an existing pg0.'
        : { memoryIssue: 'CPU PyTorch needs glibc 2.28+. Choose an existing Hindsight service.' };
    if (['x86_64', 'aarch64'].includes(target)) return;
  }
  return `Check the required service wheels for ${process.platform} ${target}. Use a compatible installation or another host.`;
}

// Inspect the actual executable and installed distributions without resolving
// packages or fetching Python. https://docs.astral.sh/uv/pip/inspection/
export function servicePlan(hindsight, resolve = () => readManagedGeneration(hindsight)) {
  const managed = hindsight.mode === 'managed';
  const selection = managed ? builtInSelection(hindsight.provider) : {};
  let builtin = selection.direct;
  const binary = process.env.PG0_EXECUTABLE;
  const requested = [...(managed ? ['hindsight-api'] : []), ...(managed || !binary ? ['pg0-embedded'] : [])];
  const work = { uv: false, python: false, environment: false, pins: [] };
  const plan = { [requirements]: work, install: [], packages: {}, managed };
  if (process.getuid?.() === 0)
    plan.issue = 'Run setup as your ordinary user. PostgreSQL cannot initialize as root.';
  else {
    try { processIdentity(process.pid); }
    catch { plan.issue = 'Allow native ps to inspect Jobber processes. On Linux install procps, then rerun setup.'; }
  }
  if (requested.length) {
    const uv = uvExecutable();
    plan.uv = read(uv, ['--version']);
    if (plan.uv && !read(uv, [...offline, 'run', '--no-project', '--help'])) delete plan.uv;
    const python = hindsight.python;
    const custom = python !== defaults().hindsight.python;
    if (existsSync(python)) {
      const metadata = read(python, ['-I', '-B', '-c', probe, ...Object.keys(versions), ...(builtin || selection.indexed ? ['llama-cpp-python'] : [])]);
      if (!metadata) plan.issue ??= 'Check the selected Python executable in JOBBER_HINDSIGHT_PYTHON.';
      else Object.assign(plan, JSON.parse(metadata));
      if (plan.uv && read(uv, [...offline, 'pip', 'check', '--python', python]) === undefined)
        plan.issue ??= 'Check the selected Python environment with uv pip check --python and resolve incompatible dependencies.';
    } else if (custom || lstatSync(dirname(dirname(python)), { throwIfNoEntry: false })) {
      plan.issue ??= 'The selected environment has no usable Python. Preserve it and set JOBBER_HINDSIGHT_PYTHON to a working installation.';
    } else {
      const find = [...offline, 'python', 'find', '--no-project', 'cpython@3.12'];
      if (plan.uv) plan.basePython = read(uv, find) ?? read(uv, find, privatePython());
      if (plan.basePython)
        plan.pythonArchitecture = read(plan.basePython, ['-I', '-B', '-c', 'import platform; print(platform.machine())']);
      work.environment = true;
      work.python = !plan.basePython;
    }
    for (const name of requested) {
      if (plan.packages[name] === versions[name]) continue;
      const pin = name + '==' + versions[name];
      if (custom || plan.packages[name]) plan.issue ??= `Select an environment with ${pin}. Setup leaves the existing installation intact.`;
      else work.pins.push(pin);
    }
    if ((builtin || selection.indexed) && hindsight.provider && plan.packages['hindsight-api'] === versions['hindsight-api'])
      builtin = resolve().llamacpp;
    if (!builtin) {
      delete plan.localLLM;
      delete plan.packages['llama-cpp-python'];
    }
    if (builtin && !plan.localLLM) {
      if (custom) plan.issue ??= 'Your selected Python needs ' + localLLM + ' with llama-cpp-python[server]. Install it there yourself or choose another memory provider. Jobber leaves custom environments unchanged.';
      else {
        work.pins.push(localLLM);
        if (!plan.packages['llama-cpp-python']) work.pins.push('llama-cpp-python==0.3.38');
      }
    }
    if (work.pins.includes('hindsight-api==' + versions['hindsight-api'])) {
      plan.torchBackend = 'cpu';
      if (plan.uv && !read(uv, ['pip', 'install', '--help'])?.includes('--torch-backend')) delete plan.uv;
    }
    const problem = wheelIssue(plan);
    if (problem && !plan.issue) {
      plan.issue = problem.memoryIssue ?? problem;
      if (problem.memoryIssue) plan.memoryIssue = problem.memoryIssue;
    }
    if (!plan.uv && !plan.issue) {
      const check = privateUv('check');
      if (check.status !== 0) plan.issue = check.stderr?.trim() || 'Install Bash and uv and repeat setup.';
      else {
        work.uv = true;
        plan.install.push(check.stdout.trim());
      }
    }
    if (work.environment) plan.install.push(work.python ? 'Python 3.12 and environment' : 'Python 3.12 environment');
    plan.install.push(...work.pins);
  }
  if (binary || plan.binary) {
    plan.pg0 = read(binary ?? plan.binary, ['--version']);
    if (plan.pg0 !== 'pg0 ' + versions['pg0-embedded'] ||
        (managed && binary && plan.binary && read(plan.binary, ['--version']) !== plan.pg0))
      plan.issue ??= `Check PG0_EXECUTABLE or the selected pg0 installation. This release uses pg0 ${versions['pg0-embedded']}.`;
  }
  plan.hindsightInstalled = plan.packages['hindsight-api'] === versions['hindsight-api'];
  plan.reuse = [];
  if (!plan.issue) {
    if (plan.uv) plan.reuse.push(plan.uv.split(' (')[0]);
    if (plan.basePython) plan.reuse.push('Python 3.12 (' + plan.pythonArchitecture + ')');
    if (plan.python) plan.reuse.push('Python ' + plan.python);
    if (managed && plan.hindsightInstalled) plan.reuse.push('Hindsight ' + plan.packages['hindsight-api']);
    if (plan.localLLM) plan.reuse.push('llama-cpp-python ' + plan.packages['llama-cpp-python']);
    if (plan.pg0) plan.reuse.push(plan.pg0);
  }
  if (builtin) {
    plan.builtin = builtInModel();
    plan.issue ??= plan.builtin.issue;
  }
  plan.guidance = installationGuidance(hindsight, plan);
  return plan;
}

// User opt-in only. After any private tool install, check the remaining work again. Target only
// Jobber's venv, and leave custom Python environments intact.
// https://docs.astral.sh/uv/pip/environments/#using-arbitrary-python-environments
// https://docs.astral.sh/uv/reference/cli/#uv-venv
export function prepareEnvironment(hindsight, plan, completed, { interactive = false } = {}) {
  const python = hindsight.python;
  if (plan[requirements].uv && !plan.issue) {
    console.error('Preparing ' + plan.install[0]);
    const result = privateUv('install');
    if (result.status !== 0)
      throw new Error(interactive && result.stderr?.trim() || 'Private uv installation failed. Check the host, HTTPS access, checksum and disk space.');
    generatedFiles(home).record([join(home, 'uv')]);
    completed.push('uv');
    const next = servicePlan(hindsight);
    if (!next.uv || next.issue || !covers(plan, next))
      throw new Error(next.issue || 'The required downloads changed after installing uv. Review setup again.');
    if (!next.install.length) return;
    plan = next;
  }
  if (!plan.uv || plan.issue || python !== defaults().hindsight.python)
    throw new Error('Resolve the Python prerequisites and review setup before preparing local services.');
  if (plan.reuse.length) console.error('Reusing ' + plan.reuse.join(', ') + '.');
  const directory = dirname(dirname(python));
  const installed = preparing([directory, ...(plan[requirements].python ? [join(home, 'python')] : [])], home);
  function run(args, message, env = platformEnvironment()) {
    console.error(message);
    // uv can include entire registry URLs and transport errors. Keep its
    // diagnostics off the screen and describe the observed cause instead.
    const result = spawnSync(uvExecutable(), interactive ? ['--quiet', ...args] : args,
      { env, encoding: 'utf8', stdio: interactive || plan.builtin ? ['ignore', 'ignore', 'pipe'] : 'ignore' });
    if (result.status !== 0) {
      const detail = /connection refused/i.test(result.stderr) ? 'Connection refused. Check your network and proxy settings.'
        : /llama[-_]cpp[-_]python/i.test(result.stderr) && /no compatible wheels|no wheels|matching wheels|compatible wheel/i.test(result.stderr)
          ? 'No compatible llama.cpp CPU wheel was resolved. Check platform support and access to the wheel index, or select another memory provider.'
        : /no solution found/i.test(result.stderr) ? 'uv could not resolve the required packages. Check platform and package availability.'
        : 'Check platform compatibility, network and disk space.';
      throw new Error(message + ' failed (' + (result.error?.code ?? result.signal ?? result.status) + '). ' +
        detail + ' Review saved progress before retrying.');
    }
  }
  if (plan[requirements].environment) {
    if (lstatSync(directory, { throwIfNoEntry: false }))
      throw new Error('An environment now exists at the selected path. Review setup again.');
    // venv --python 3.12 can ignore a nearby .venv returned by python find.
    // Pass exactly the inspected interpreter or fetch the approved private base.
    run([...(plan.basePython ? offline : []), 'venv', '--no-project', '--python', plan.basePython ?? 'cpython@3.12', directory],
      'Preparing the Python 3.12 environment', privatePython());
    completed.push('python');
    console.error('Prepared Python 3.12 environment.');
    const checked = servicePlan(hindsight);
    if (checked.issue || !checked.python || !covers(plan, checked))
      throw new Error(checked.issue || 'The environment changed. Review setup again before installing packages.');
    plan = checked;
  }
  if (!lstatSync(directory).isDirectory() || !existsSync(join(directory, 'pyvenv.cfg')))
    throw new Error('Check the Jobber virtual environment before continuing. Setup only installs packages inside it.');
  const packages = plan[requirements].pins;
  if (packages.length) {
    const backend = plan.torchBackend ? ['--torch-backend=cpu', '--only-binary', 'torch', '--only-binary', 'torchvision'] : [];
    // Use the maintainer's CPU wheel listing only for this extra. Never
    // turn a missing wheel into an unreviewed native build.
    const cpu = packages.includes(localLLM) ? ['--only-binary', 'llama-cpp-python', '--find-links', cpuWheels] : [];
    run(['--no-python-downloads', 'pip', 'install', '--python', python, '--only-binary', 'pg0-embedded', ...backend, ...cpu, ...packages], 'Installing ' + packages.join(', '));
    completed.push(...packages);
    console.error('Installed ' + packages.join(', ') + '. Checking the environment…');
  }
  installed();
}
