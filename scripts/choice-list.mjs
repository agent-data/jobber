import { Writable } from 'node:stream';
import { Prompt, getRows, isAccessible, wrapTextWithPrefix } from '@clack/core';

// Clack owns the terminal, cancellation and validation. Unlike SelectPrompt,
// focus never authorizes a lookup. Filter changes discard a previous mark.
// https://bomb.sh/docs/clack/packages/core/
export function choiceList(message, choices, { input, output = process.stderr, signal,
  focus, confirm = () => 'Continue', filter, actions = [] } = {}) {
  let rows = choices;
  let query = '';
  let typing = false;
  let cursor = Math.max(0, rows.findIndex(([id]) => id === focus));
  // Core 1.6 exposes accessible to the renderer, but always sends cursor
  // motion to its output. Announce the first frame and focus changes in
  // plain text while keeping Clack's input, validation and cancellation.
  const plain = isAccessible();
  const terminal = plain ? new Writable({ write(_chunk, _encoding, done) { done(); } }) : output;
  let announced;
  const prompt = new Prompt({
    input, output: terminal, signal,
    validate: value => value === undefined ? 'Press Space to select a choice first.' : undefined,
    render() {
      function frame(text) {
        if (!plain) return text;
        if (announced !== text) output.write(text + '\n');
        announced = text;
      }
      if (this.state === 'cancel') return frame('Cancelled.');
      const selection = this.value;
      if (this.state === 'submit') return frame('✓ ' + message + '   ' + selection[1]);
      const active = rows[cursor] ?? actions[cursor - rows.length];
      const draw = (row, index) => {
        const mark = row === selection ? '●' : '○';
        const prefix = (cursor === index && !typing ? '› ' : '  ') + mark + ' ';
        return wrapTextWithPrefix(output, row[1], '    ', prefix);
      };
      const hint = typing ? 'Space types a space   ↑/↓ Move into results'
        : (filter ? 'Type to search   ' : '') + '↑/↓ Move   Space Select   Enter ' + confirm((selection ?? active)[0]);
      if (plain && announced) {
        const focus = (selection === active ? 'Selected   ' : 'Focus   ') + active[1];
        return frame(this.state === 'error' ? this.error : typing ?
          'Search   ' + query + '   ' + rows.length + ' results. Space types a space. Use arrows to select.' :
          focus + '   Enter ' + confirm((selection ?? active)[0]));
      }
      const count = filter ? Math.max(1, Math.min(7, getRows(output) - actions.length - 13)) : rows.length;
      const start = Math.max(0, Math.min(cursor - Math.floor(count / 2), rows.length - count));
      const visible = rows.slice(start, start + count).map((row, i) => draw(row, start + i));
      if (!rows.length) visible.push('  No matches. Try another search or enter a model ID.');
      if (active[2]) visible.push(wrapTextWithPrefix(output, active[2], '    '));
      if (selection && selection !== active) visible.push('Selected   ' + selection[1]);
      return frame(['\n' + message, ...(query ? ['Search   ' + query + (typing ? '▏' : '')] : []), '',
        ...visible, ...(actions.length ? ['', ...actions.map((row, i) => draw(row, rows.length + i))] : []),
        '', ...(this.state === 'error' ? [this.error] : []), wrapTextWithPrefix(output, hint, '')].join('\n'));
    },
  }, false);
  prompt.on('key', (text, key) => {
    const size = rows.length + actions.length;
    if (key.name === 'down' || key.name === 'up') {
      const down = key.name === 'down';
      cursor = typing ? (down ? 0 : size - 1) : (cursor + (down ? 1 : -1) + size) % size;
      typing = false;
    } else if (key.name === 'space' && !typing) {
      prompt.value = rows[cursor] ?? actions[cursor - rows.length];
    } else if (filter) {
      if (key.name === 'backspace') query = query.slice(0, -1);
      else if (key.ctrl && key.name === 'u') query = '';
      else if (text && !key.ctrl && !key.meta && !/\p{Cc}/u.test(text)) query += text;
      else return;
      typing = Boolean(query);
      const search = query.toLowerCase();
      rows = search ? choices.filter(row => filter(row, search)) : choices;
      prompt.value = undefined;
      cursor = 0;
    }
  });
  return prompt.prompt().then(answer => Array.isArray(answer) ? answer[0] : answer);
}
