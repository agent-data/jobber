import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Run before build. Exercise the documented npm entry for automation and recovery.
function installation(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'jobber-entry-'));
  const home = join(root, 'state');
  const env = { HOME: root, PATH: process.env.PATH, TMPDIR: tmpdir(), JOBBER_HOME: home,
    EVE_TELEMETRY_DISABLED: '1', npm_config_offline: 'true', ...overrides };
  const run = (...args) => spawnSync('npm', args, { env, encoding: 'utf8' });
  const setup = (...args) => run('run', '--silent', 'setup', '--', ...args);
  return { home, setup, run, env };
}

test('help precedes settings and actions in both output formats', () => {
  const { home, setup } = installation({ JOBBER_HOME: '' });
  const help = setup('-h', '--apply', '--install');
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /npm run --silent setup -- --json/);
  assert.match(help.stdout, /--channel.*repeat/i);
  assert.match(help.stdout, /--start.*scheduled/i);
  const machine = setup('--json', '--help', '--start');
  assert.equal(machine.status, 0, machine.stderr);
  const result = JSON.parse(machine.stdout);
  assert.equal(result.status, 'help');
  for (const text of [help.stdout, result.notes.join('\n')]) {
    assert.match(text, /choose.*app by name/i);
    assert.match(text, /--channel.*does not register/i);
    assert.match(text, /checklist.*--channel terminal/i);
  }
  assert.ok(result.options['--apply']);
  assert.ok(result.options['--credential']);
  assert.equal(existsSync(home), false);
});

function walkthrough(t, env, ...args) {
  const result = spawnSync('python3', ['tests/wizard-pty.py', ...args], { env, encoding: 'utf8' });
  if (result.error?.code === 'ENOENT') return t.skip('Python 3 required for terminal input');
  assert.equal(result.status, 0, result.stderr);
}

test('cloud setup offers SDK recovery and preserves only the selected profile and region', t => {
  const { env } = installation({ TERM: 'xterm-256color' });
  walkthrough(t, env, 'cloud');
});

test('the setup wizard handles provider choice, discovery, memory and connection edits', t => {
  const { home, env } = installation({ TERM: 'xterm-256color' });
  walkthrough(t, env, 'provider');
  walkthrough(t, env, 'models');
  walkthrough(t, env);
  assert.equal(existsSync(home), false);
});

test('server setup supports offline entry, retry, cancellation and a private keyless choice', t => {
  const { env } = installation({ TERM: 'xterm-256color', NO_COLOR: '1' });
  walkthrough(t, env, 'servers');
});

test('an incompatible installed default opens the memory picker and honours an explicit ID', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with Hindsight installed');
  const { env, setup } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_PYTHON: python });
  const flags = ['--json', '--provider', 'minimax', '--model', 'MiniMax-M3', '--channel', 'terminal', '--apply'];
  const draft = installation({ JOBBER_HINDSIGHT_PYTHON: python, MINIMAX_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const implicit = JSON.parse(draft.setup(...flags).stdout);
  assert.equal(implicit.memory.defaultModel, 'MiniMax-M3');
  assert.deepEqual(implicit.missing, ['memory-model']);
  assert.equal(existsSync(join(draft.home, 'config.json')), false);
  walkthrough(t, env, 'memory-default');
  const review = JSON.parse(setup('--json').stdout);
  assert.equal(review.memory.model, 'MiniMax-M3');
  assert.deepEqual(review.missing, []);
});

test('Back restores the key shared by chat and managed memory', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with Hindsight installed');
  const { env } = installation({ TERM: 'xterm-256color', NO_COLOR: '1', JOBBER_HINDSIGHT_PYTHON: python });
  walkthrough(t, env, 'key-back');
});

test('a chat-only server edit preserves the managed memory credential and address at relaunch', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with Hindsight installed');
  const { env } = installation({ TERM: 'xterm-256color', NO_COLOR: '1', JOBBER_HINDSIGHT_PYTHON: python });
  walkthrough(t, env, 'server-edit');
});

test('the client exercise rejects a user profile outside its disposable home', () => {
  const qa = mkdtempSync(join(tmpdir(), 'jobber-qa-'));
  const other = mkdtempSync(join(tmpdir(), 'jobber-external-'));
  for (const key of ['CODEX_HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME',
    'OPENCLAW_HOME', 'OPENCLAW_CONFIG_PATH', 'OPENCLAW_STATE_DIR', 'HERMES_HOME', 'HERMES_REAL_HOME']) {
    const result = spawnSync('python3', ['tests/wizard-pty.py', 'client-scope'], {
      env: { PATH: process.env.PATH, HOME: join(qa, 'home'), JOBBER_HOME: join(qa, 'jobber'),
        CLAUDE_CONFIG_DIR: join(qa, 'claude'), JOBBER_TEST_ASSISTANTS: qa, [key]: other },
      encoding: 'utf8',
    });
    assert.match(result.stderr, /outside JOBBER_TEST_ASSISTANTS/);
  }
});

test('bare Enter cannot repeat the account check or authorize a phone lookup', t => {
  const { env } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_MODE: 'external', NO_COLOR: '1' });
  walkthrough(t, env, 'phone-reuse');
});

test('a mixed checklist finishes messaging in display order before asking for assistant access', t => {
  const { env } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_MODE: 'external', NO_COLOR: '1' });
  walkthrough(t, env, 'mixed-defer');
});

test('Claude access needs an explicit mark and deferral leaves the client alone', t => {
  const { env } = installation({ TERM: 'xterm-256color', COLUMNS: '60', NO_COLOR: '1' });
  walkthrough(t, env, 'assistant-defer');
  assert.equal(existsSync(join(env.HOME, '.claude.json')), false);
  assert.equal(existsSync(join(env.HOME, '.claude', 'skills', 'jobber')), false);
});

test('a missing GGUF and unavailable size check let the owner return to the original chat connection', t => {
  const { env, setup } = installation({ TERM: 'xterm-256color' });
  const { services } = JSON.parse(setup('--json').stdout);
  if (services.memoryIssue) return t.skip(services.memoryIssue);
  walkthrough(t, env, 'memory-builtin');
});

test('a separate memory account offers terminal key consent before and after installation', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with Hindsight installed');
  const { env } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_PYTHON: python });
  walkthrough(t, env, 'memory-key');
  walkthrough(t, { ...env, JOBBER_HOME: join(env.HOME, 'consent') }, 'memory-consent');
  walkthrough(t, { ...env, JOBBER_HOME: join(env.HOME, 'manual') }, 'memory-manual');
  walkthrough(t, { ...env, JOBBER_HOME: join(env.HOME, 'checklist') }, 'memory-checklist');
  walkthrough(t, { ...env, JOBBER_HOME: join(env.HOME, 'absent-grant') }, 'memory-plan');
});

test('saving a chat key cannot displace an independent memory account on return', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with Hindsight installed');
  const { env } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_PYTHON: python });
  walkthrough(t, env, 'memory-conflict');
});

test('deferring a bot or its repair saves the preference without a credential', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with pg0 installed');
  const { env } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_PYTHON: python,
    JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  walkthrough(t, env, 'deferred-telegram');
});

test('interrupted preparation returns from another folder to the same saved choices', t => {
  const { env } = installation({ TERM: 'xterm-256color' });
  walkthrough(t, env, 'resume');
  const home = join(env.HOME, "owner's private folder");
  assert.ok(existsSync(join(home, 'config.json')));
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('a failed workspace step reports saved settings and recovers from the printed command', t => {
  const { home, env } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_MODE: 'external',
    OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  walkthrough(t, env, 'partial');
  assert.ok(existsSync(join(home, 'workspace', 'notification-preferences.md')));
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('prepared settings survive cancellation and deferral without starting', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with pg0 installed');
  const { home, setup, env } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_PYTHON: python,
    OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const report = JSON.parse(setup('--json', '--provider', 'openai', '--model', 'gpt-4.1', '--memory', 'external',
    '--channel', 'terminal', '--channel', 'mcp:work', '--apply').stdout);
  assert.equal(report.status, 'prepared', report.next);
  walkthrough(t, env, 'prepared');
  assert.deepEqual(JSON.parse(setup('--json').stdout).connections.map(item => item.id), ['terminal', 'mcp:work']);
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('deferring Linq keeps Terminal usable without the CLI on first setup and return', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with pg0 installed');
  const { home, env, setup } = installation({ TERM: 'xterm-256color', JOBBER_HINDSIGHT_PYTHON: python,
    JOBBER_HINDSIGHT_MODE: 'external', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  walkthrough(t, env, 'deferred-linq');
  const view = JSON.parse(setup('--json').stdout);
  assert.deepEqual(view.connections.map(item => item.id), ['terminal', 'linq']);
  assert.deepEqual(view.software, []);
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('replacing an unsaved Linq line drops only its draft withdrawal', t => {
  if (spawnSync('uv', ['--version']).status !== 0) return t.skip('uv required for this local save');
  const { home, env, setup } = installation({ TERM: 'xterm-256color', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const initial = setup('--json', '--provider', 'openai', '--model', 'gpt-4.1', '--channel', 'terminal', '--apply');
  assert.equal(initial.status, 0, initial.stderr);
  walkthrough(t, env, 'replace-draft-line');
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'config.json'))).connections,
    [{ id: 'terminal', channel: 'terminal' }, { id: 'telegram', channel: 'telegram', deferred: true }]);
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('turning off Linq updates supports cancel, undo, save and explicit restoration', t => {
  if (spawnSync('uv', ['--version']).status !== 0) return t.skip('uv required for this local save');
  const { home, env, setup } = installation({ TERM: 'xterm-256color', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const initial = setup('--json', '--provider', 'openai', '--model', 'gpt-4.1',
    '--channel', 'linq:work', '--channel', 'linq:home', '--apply');
  assert.equal(initial.status, 0, initial.stderr);
  // A separately configured host receiver shares this checklist.
  const path = join(home, 'config.json');
  const config = JSON.parse(readFileSync(path));
  config.notifications.destinations.push({ kind: 'mcp-events', destinationId: 'private-events-name' });
  writeFileSync(path, JSON.stringify(config));
  walkthrough(t, env, 'linq-withdraw');
  assert.equal(existsSync(join(home, 'runtime.json')), false);
});

test('returning to setup keeps named accounts, explicit removals and blank guidance', t => {
  if (spawnSync('uv', ['--version']).status !== 0) return t.skip('uv required for this local save');
  const { home, setup, env } = installation({ TERM: 'xterm-256color', OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  function apply(...args) {
    const ids = result => {
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout).connections.map(item => item.id);
    };
    const reviewed = ids(setup('--json', ...args));
    assert.deepEqual(ids(setup('--json', ...args, '--apply')), reviewed);
    assert.deepEqual(ids(setup('--json')), reviewed);
    return reviewed;
  }
  assert.deepEqual(apply('--provider', 'openai', '--model', 'gpt-4.1', '--memory', 'external',
    '--channel', 'mcp:work', '--channel', 'a2a:home'), ['mcp:work', 'a2a:home']);
  const config = join(home, 'config.json');
  const saved = readFileSync(config);
  walkthrough(t, env, 'saved');
  assert.deepEqual(readFileSync(config), saved);
  const guidance = join(home, 'workspace', 'notification-preferences.md');
  writeFileSync(guidance, '');
  assert.deepEqual(apply('--remove', 'mcp:work', '--remove', 'a2a:home'), []);
  walkthrough(t, env, 'empty');
  assert.equal(readFileSync(guidance, 'utf8'), '');
});

test('closed setup points to one read-only review, even after a partial save', () => {
  const { home, setup, run } = installation();
  const recover = () => {
    const bare = setup();
    assert.notEqual(bare.status, 0);
    assert.equal(bare.stdout, '');
    const lines = bare.stderr.trim().split('\n');
    assert.match(lines[0], /terminal/i);
    const command = lines.at(-1);
    assert.equal(command, 'npm run --silent setup -- --json');
    const reviewed = run(...command.split(' ').slice(1));
    assert.equal(reviewed.status, 0, reviewed.stderr);
    return JSON.parse(reviewed.stdout);
  };
  assert.deepEqual(recover().missing, ['provider', 'model']);
  assert.equal(existsSync(home), false);
  const save = installation({ JOBBER_HOME: home, JOBBER_HINDSIGHT_MODE: 'external' });
  assert.equal(save.setup('--provider', 'openai', '--model', 'gpt-4.1-mini').status, 0);
  const otherWorkspace = join(home, 'other');
  const partial = installation({ JOBBER_HOME: home, JOBBER_WORKDIR: otherWorkspace });
  assert.notEqual(partial.setup().status, 0);
  assert.equal(JSON.parse(partial.setup('--json').stdout).models.main.model, 'gpt-4.1-mini');
  assert.equal(existsSync(otherWorkspace), false);
});

test('usage errors and broken settings have one safe result without echoing input', () => {
  const { setup } = installation({ JOBBER_HOME: '' });
  for (const flags of [['--unknown=private-input'], ['--apply', '--start'], ['--install'], ['--replace'],
    ['--credential', 'OPENAI_API_KEY', '--apply'], ['--provider'], ['--feature', 'private-input'],
    ['--software-only'], ['--software-only', '--feature', 'linq-contacts', '--apply'],
    ['--software-only', '--feature', 'linq-listener', '--channel', 'linq'],
    ['--software-only', '--feature', 'linq-contacts', '--start']]) {
    const invalid = setup('--json', ...flags);
    assert.equal(invalid.status, 1);
    assert.doesNotMatch(invalid.stderr + invalid.stdout, /private-input|JOBBER_HOME|file:\/\//);
    const error = JSON.parse(invalid.stdout);
    assert.equal(error.operation, 'usage');
    assert.deepEqual(error.completed, []);
    assert.match(error.next, /\nnpm run --silent setup -- --help$/);
  }
  const broken = setup('--json');
  assert.equal(broken.status, 1);
  assert.match(JSON.parse(broken.stdout).next, /JOBBER_HOME/);
  assert.doesNotMatch(broken.stderr, /file:\/\//);
});

test('review shows the local host, access, costs and downloads before any selection or credential', () => {
  const { home, setup } = installation({ JOBBER_TIMEZONE: 'America/Chicago' });
  const first = setup('--json');
  assert.equal(first.status, 0, first.stderr);
  const view = JSON.parse(first.stdout);
  assert.equal(view.host.home, home);
  assert.equal(view.host.workspace, join(home, 'workspace'));
  assert.equal(view.host.platform, process.platform);
  assert.equal(view.host.nodeArchitecture, process.arch);
  assert.ok(view.host.machine && view.host.release && view.host.name);
  assert.equal(view.timezone, 'America/Chicago');
  assert.equal(view.memory.mode, 'managed');
  assert.ok(view.services.install.some(item => item.startsWith('hindsight-api')));
  assert.equal(view.credentials.AGENT_DATA_API_KEY, 'missing');
  const guidance = view.guidance.join('\n');
  for (const topic of [/four hours/, /quiet/i, /pause/i, /workspace/, /network/, /billing/, /ChatGPT/,
    /agent-data\.motie\.dev/, /platform\.openai\.com\/api-keys/, /platform\.claude\.com/, /vercel\.com/,
    /linqapp\.com/, /telegram\.org/, /Hindsight/, /PostgreSQL/, /plaintext/]) assert.match(guidance, topic);
  const remote = JSON.parse(setup('--json', '--memory', 'external', '--channel', 'terminal', '--channel', 'mcp:work').stdout);
  assert.equal(remote.memory.mode, 'external');
  assert.equal(remote.services.install.some(item => item.startsWith('hindsight-api')), false);
  assert.equal(remote.services.install.some(item => item.startsWith('pg0-embedded')), true);
  assert.deepEqual(remote.connections.map(item => item.id), ['terminal', 'mcp:work']);
  assert.equal(existsSync(home), false);
});

// Python can target a different architecture from Node under translation.
// https://docs.python.org/3/library/platform.html#platform.machine
function target({ host, services }) {
  return host.platform + '-' + (services.pythonArchitecture || host.machine);
}

test('before credential entry the review separates retained software from later model downloads', () => {
  const { home, setup } = installation();
  const review = JSON.parse(setup('--json').stdout);
  const guide = review.guidance.join('\n');
  assert.equal(review.services.torchBackend, 'cpu');
  if (target(review) === 'darwin-x86_64') {
    assert.match(review.services.memoryIssue, /no Intel Mac build.*existing Hindsight service/);
    assert.doesNotMatch(guide, /CPU index|397 MB|MLX.*Metal/i);
  } else {
    assert.match(guide, /PyTorch.*CPU index/i);
    assert.match(guide, /retrieval.*CPU by default/i);
    assert.match(guide, /first start.*397 MB.*Hugging Face/i);
  }
  assert.doesNotMatch(guide, /6\.9 GB/);
  assert.match(guide, /[Pp]eak disk/);
  assert.match(guide, /[Dd]ownload traffic/);
  if (target(review) === 'darwin-arm64') {
    assert.match(guide, /MLX.*Metal/);
    assert.match(guide, /macOS.*2\.4 GB.*uv cache.*2\.3 GB/i);
  }
  if (target(review) === 'linux-x86_64') assert.match(guide, /Linux.*0\.8 GB.*compressed/i);
  assert.match(guide, /docs\/storage.md/);
  assert.equal(existsSync(home), false);
});

test('external memory needs a Cloud key only for Hindsight Cloud', () => {
  const { home, setup } = installation({ OPENAI_API_KEY: 'local input', AGENT_DATA_API_KEY: 'local input' });
  const review = url => JSON.parse(setup('--json', '--provider', 'openai', '--model', 'gpt-4.1',
    '--channel', 'terminal', '--memory', 'external', '--memory-url', url).stdout);
  const cloud = review('https://api.hindsight.vectorize.io');
  assert.deepEqual(cloud.missing, ['HINDSIGHT_API_KEY']);
  assert.equal(cloud.credentials.HINDSIGHT_API_KEY, 'missing');
  assert.deepEqual(cloud.endpoints, ['HINDSIGHT_API_URL']);
  assert.deepEqual(review('http://localhost:8888').missing, []);
  assert.equal(existsSync(home), false);
});

test('external memory keeps local schedule storage without charging it for managed memory files', () => {
  const { setup } = installation();
  const review = JSON.parse(setup('--json', '--memory', 'external', '--provider', 'openai', '--model', 'gpt-4.1-mini').stdout);
  const guide = [...review.guidance, ...review.notices].join('\n');
  assert.equal(review.services.torchBackend, undefined);
  assert.doesNotMatch(guide, /PyTorch|MLX|Metal/i);
  assert.match(guide, /pg0.*extract.*PostgreSQL.*schedule/i);
  assert.doesNotMatch(guide, /download PostgreSQL|397 MB|2\.4 GB|6\.9 GB/i);
  if (target(review) === 'darwin-x86_64') {
    assert.equal(review.services.issue, undefined);
    assert.match(guide, /PyPI.*34\.0 MB.*macOS 15/);
  }
  if (target(review) === 'darwin-arm64')
    assert.match(guide, /PyPI.*33\.4 MB.*macOS 14/);
  if (target(review) === 'linux-x86_64')
    assert.match(guide, /PyPI.*37\.9 MB.*glibc 2\.35/);
});

test('a different retrieval choice leaves the default model pair estimate out of the review', () => {
  const { setup } = installation({ HINDSIGHT_API_RERANKER_PROVIDER: 'rrf' });
  const review = JSON.parse(setup('--json', '--provider', 'openai', '--model', 'gpt-4.1-mini').stdout);
  const guide = [...review.guidance, ...review.notices].join('\n');
  assert.doesNotMatch(guide, /397 MB|runs locally with CPU retrieval/);
  if (target(review) === 'darwin-x86_64') {
    assert.match(review.services.memoryIssue, /no Intel Mac build/);
    assert.doesNotMatch(guide, /first start.*retrieval/i);
  } else assert.match(guide, /first start.*retrieval/i);
});

test('copying the credential recovery command only requests private input and leaves review passive', () => {
  const { home, setup, run } = installation();
  const flags = ['--json', '--provider', 'openai', '--model', 'gpt-4.1-mini', '--channel', 'terminal'];
  const first = JSON.parse(setup(...flags).stdout);
  if (!first.services.issue) {
    const command = first.next.split('\n').at(-1);
    assert.equal(command, 'npm run setup -- --credential OPENAI_API_KEY');
    const entry = run(...command.split(' ').slice(1));
    assert.equal(entry.status, 1);
    assert.match(entry.stderr, /private terminal/);
    assert.deepEqual(JSON.parse(setup(...flags).stdout).missing, first.missing);
  }
  const save = setup(...flags.slice(1, 5));
  assert.equal(save.status, 1);
  assert.match(save.stderr, /managed Hindsight/i);
  assert.match(save.stderr, /\nnpm run --silent setup -- --json\n$/);
  assert.equal(existsSync(home), false);
});

test('a missing host time zone can be supplied during review without choosing a model', () => {
  const { home, setup } = installation({ TZ: 'Invalid/Zone' });
  const first = setup('--json');
  assert.equal(first.status, 0, first.stderr || first.stdout);
  const review = JSON.parse(first.stdout);
  assert.ok(review.missing.includes('timezone'));
  assert.match(review.next, /--timezone/);
  const repaired = JSON.parse(setup('--json', '--timezone', 'America/New_York').stdout);
  assert.equal(repaired.timezone, 'America/New_York');
  assert.equal(repaired.missing.includes('timezone'), false);
  assert.equal(existsSync(home), false);
});

test('review names the files a save would touch and separates prepared settings from proof of service', () => {
  const { home, setup } = installation();
  const review = JSON.parse(setup('--json', '--channel', 'mcp:work').stdout);
  assert.match(review.guidance.join('\n'), /config\.json/);
  assert.match(review.guidance.join('\n'), /notification-preferences\.md/);
  assert.match(review.guidance.join('\n'), /verify.*conversation.*visible update/i);
  assert.equal(review.connections[0].delivery, 'not established');
  assert.equal(existsSync(home), false);
});

test('before Hindsight installation review explains separate plan consent and leaves login to a private terminal', () => {
  const { home, setup } = installation();
  const flags = ['--json', '--provider', 'openai', '--model', 'gpt-4.1-mini', '--memory-provider', 'chatgpt'];
  const review = JSON.parse(setup(...flags).stdout);
  assert.match(review.memory.message, /ChatGPT sign-in and plan permission/);
  assert.match(review.memory.message, /npm run setup -- --memory-login/);
  assert.equal(review.memory.provider, 'chatgpt');
  assert.ok(!review.memory.model);
  const remote = JSON.parse(setup(...flags, '--memory', 'external').stdout);
  assert.doesNotMatch(remote.memory.message, /--memory-login/);
  const closed = setup('--memory-login');
  assert.equal(closed.status, 1);
  assert.match(closed.stderr, /private terminal/);
  assert.equal(closed.stdout, '');
  assert.equal(JSON.parse(setup('--json', '--memory-login').stdout).operation, 'usage');
  assert.equal(existsSync(home), false);
});

test('line names and callers need no software until the owner chooses a listener', () => {
  const { home, setup } = installation({ LINQ_WEBHOOK_SECRET: 'local input' });
  const review = (...args) => JSON.parse(setup('--json', '--channel', 'linq', '--channel', 'mcp:opencode', ...args).stdout);
  const manual = review();
  assert.equal(manual.choices.length, 5);
  assert.deepEqual(manual.software, []);
  assert.deepEqual(manual.downloads, manual.services.install);
  const local = review('--channel', 'linq:work', '--channel', 'linq:home');
  assert.deepEqual(local.missing, ['provider', 'model']);
  assert.deepEqual(local.software, []);
  const requested = review('--channel', 'linq:work', '--feature', 'linq-listener');
  const [tool] = requested.software;
  assert.equal(tool.features[0].id, 'linq-listener');
  assert.match(tool.features[0].next, /private/i);
  assert.equal(requested.downloads.includes('Linq CLI'), !tool.ready);
  assert.ok(!local.services.install.includes('Linq CLI'));
  assert.equal(existsSync(home), false);
});

test('a private check can review selected features alone before any settings, model or credential', () => {
  const { setup } = installation({ JOBBER_HOME: '' });
  const args = ['--json', '--software-only', '--feature', 'linq-contacts',
    '--feature', 'linq-listener', '--feature', 'linq-contacts'];
  const result = setup(...args);
  assert.equal(result.status, 0, result.stdout);
  const review = JSON.parse(result.stdout);
  assert.deepEqual(review.software.map(item => item.id), ['linq']);
  assert.deepEqual(review.software[0].features.map(item => item.id), ['linq-contacts', 'linq-listener']);
  assert.deepEqual(review.featureChoices.map(item => item.id), ['linq-contacts', 'linq-listener']);
  assert.match(review.software[0].features[0].next, /contact/i);
  assert.equal(review.credentials, undefined);
  assert.equal(review.services, undefined);
  assert.deepEqual(review.completed, []);
  if (review.downloads.length) assert.match(review.next, /--software-only .*--install$/);
  const help = JSON.parse(setup('--json', '--help').stdout);
  for (const feature of review.featureChoices) assert.ok(help.options['--feature'].includes(feature.id));
  assert.ok(help.options['--software-only']);
});

test('a saved standard connection survives a different key and server in the next shell', () => {
  const { home, setup } = installation();
  const names = ['OPENAI_API_KEY', 'AGENT_DATA_API_KEY'];
  for (const name of names) {
    const entry = spawnSync(process.execPath, ['scripts/jobber.mjs', 'setup', '--credential', name, '--stdin'],
      { input: 'local input', env: { HOME: home, PATH: process.env.PATH, JOBBER_HOME: home } });
    assert.equal(entry.status, 0);
  }
  const conflict = installation({ JOBBER_HOME: home, OPENAI_API_KEY: 'other input', OPENAI_BASE_URL: 'http://127.0.0.1:1',
    AGENT_DATA_API_KEY: 'other input', AGENT_DATA_BASE_URL: 'http://127.0.0.1:1' });
  for (const check of [setup, conflict.setup]) {
    const result = check('--json', '--provider', 'openai', '--model', 'gpt-4.1');
    assert.equal(result.status, 0, result.stderr);
    const review = JSON.parse(result.stdout);
    for (const name of names) assert.equal(review.credentials[name], 'file');
    assert.deepEqual(review.endpoints, []);
    assert.doesNotMatch(result.stdout + result.stderr, /local input|other input/);
  }
});

test('fresh setup can defer memory before search and resume the pending checklist', t => {
  const { env, home, setup } = installation({ TERM: 'xterm-256color' });
  const initial = JSON.parse(setup('--json').stdout);
  if (initial.services.memoryIssue) return t.skip(initial.services.memoryIssue);
  walkthrough(t, env, 'first');
  const review = JSON.parse(setup('--json').stdout);
  assert.deepEqual(review.missing, ['AGENT_DATA_API_KEY']);
  assert.equal(review.checklistPending, true);
  assert.equal(review.nextAction, 'input');
  for (const name of ['runtime.json', 'connection.json', 'hindsight']) assert.equal(existsSync(join(home, name)), false);
});

test('custom model and search endpoints get private guidance without a public lookup', t => {
  const { env, home } = installation({ TERM: 'xterm-256color', OPENAI_API_KEY: 'local input',
    OPENAI_BASE_URL: 'http://127.0.0.1:1', AGENT_DATA_BASE_URL: 'http://127.0.0.1:1', JOBBER_HINDSIGHT_MODE: 'external' });
  walkthrough(t, env, 'custom');
  assert.equal(existsSync(home), false);
});

test('the installed memory model can be deferred, changed and saved before launch', t => {
  const python = process.env.JOBBER_HINDSIGHT_PYTHON;
  if (!python) return t.skip('Requires Python with Hindsight installed');
  const { env, home, setup } = installation({ TERM: 'xterm-256color' });
  walkthrough(t, env, 'first');
  const prepared = installation({ JOBBER_HOME: home, JOBBER_HINDSIGHT_PYTHON: python, TERM: env.TERM });
  assert.deepEqual(JSON.parse(prepared.setup('--json').stdout).missing, ['AGENT_DATA_API_KEY']);
  walkthrough(t, prepared.env, 'memory');
  const resumed = JSON.parse(prepared.setup('--json').stdout);
  assert.equal(resumed.nextAction, 'start');
  assert.equal(resumed.memory.model, 'gpt-4.1-mini');
  assert.equal(existsSync(join(home, 'runtime.json')), false);
  // The same saved settings on a host in need of package repair must make
  // startup explicit. Only a known model can share this decision.
  const repair = JSON.parse(setup('--json').stdout);
  assert.equal(repair.memory.model, resumed.memory.model);
  assert.equal(repair.nextAction, 'install-start');
  walkthrough(t, prepared.env, 'withdraw');
  const withdrawn = JSON.parse(prepared.setup('--json').stdout);
  assert.equal(withdrawn.terminalUpdates, false);
  assert.deepEqual(withdrawn.connections, []);
  assert.deepEqual(withdrawn.destinations, []);
  assert.equal(withdrawn.nextAction, 'start');
});
