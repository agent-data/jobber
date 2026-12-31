import { Writable } from 'node:stream';
import { GroupMultiSelectPrompt, Prompt, getColumns, getRows, isAccessible, wrapTextWithPrefix } from '@clack/core';

// Match the shell installer before Clack is available. Keep the title
// in the prompt frame so Clack removes it when it writes the result.
export function heading(title, output = process.stderr) {
  const width = Math.min(55, getColumns(output) - 1);
  return '\n' + wrapTextWithPrefix(output, ('── ' + title + ' ').padEnd(width, '─').trimEnd(), '');
}

// On submit Clack replaces the menu, including the blank line above its
// heading. Keep that line in the final frame and indent wrapped answers.
function receipt(output, label, answer) {
  const line = answer ? label + '   ' + answer : label;
  const wrapped = wrapTextWithPrefix(output, line, '  ', '✓ ');
  if (answer && wrapped.includes('\n'))
    return '\n' + wrapTextWithPrefix(output, label + '\n' + answer, '  ', '✓ ');
  return '\n' + wrapped;
}

function promptDisplay(output) {
  // Core 1.6 exposes accessible to the renderer, but always sends cursor
  // motion to its output. Announce the first frame and focus changes in
  // plain text while keeping Clack's input, validation and cancellation.
  const plain = isAccessible();
  const terminal = plain ? new Writable({ write(_chunk, _encoding, done) { done(); } }) : output;
  let announced;
  return { terminal, get announcing() { return plain && Boolean(announced); },
    frame(text) {
      if (!plain) return text;
      if (announced !== text) output.write(text + '\n');
      announced = text;
    },
  };
}

// Clack owns group navigation and marking. Keep the focused row visible
// without color and state selection separately. Empty Enter is deliberate.
// https://bomb.sh/docs/clack/packages/core/#groupmultiselectprompt
export function checklist(message, options, initialValues, output = process.stderr) {
  const display = promptDisplay(output);
  return new GroupMultiSelectPrompt({
    output: display.terminal, options, initialValues, selectableGroups: false, required: false,
    render() {
      if (this.state === 'cancel') return display.frame('Cancelled.');
      if (this.state === 'submit') return display.frame(receipt(output, this.value.length ? 'Connections selected' : 'No extra connections'));
      const current = this.options[this.cursor];
      if (display.announcing)
        return display.frame(current.group + '   ' + current.label + (this.value.includes(current.value) ? '   Selected' : '   Unselected'));
      const count = Math.max(3, getRows(output) - 7);
      const first = Math.max(0, Math.min(this.cursor - Math.floor(count / 2), this.options.length - count));
      const rows = this.options.slice(first, first + count).map(row => {
        if (row.group === true) return '  ' + row.label;
        const prefix = (row === current ? '  › ' : '    ') + (this.value.includes(row.value) ? '■ ' : '□ ');
        return wrapTextWithPrefix(output, row.label, '      ', prefix);
      });
      const frame = [heading(message, output), '', ...rows, '', wrapTextWithPrefix(output, '↑/↓ Move   Space Select   Enter Continue or skip', '')];
      // Spend only spare rows on gaps between groups. A wrapped option
      // or hint can already take two physical rows on a narrow terminal.
      const available = getRows(output) - frame.join('\n').split('\n').length;
      const groups = rows.flatMap((_, i) => i && this.options[first + i].group === true ? [i] : []);
      if (groups.length <= available) for (const i of groups.reverse()) frame.splice(i + 2, 0, '');
      return display.frame(frame.join('\n'));
    },
  }).prompt();
}

// Clack owns the terminal, cancellation and validation. Unlike SelectPrompt,
// focus never authorizes a lookup. Filter changes discard a previous mark.
// https://bomb.sh/docs/clack/packages/core/
export function choiceList(message, choices, { input, output = process.stderr, signal,
  focus, initial, confirm = () => 'Continue', filter, actions = [], empty = 'No matching models.' } = {}) {
  let rows = choices;
  let query = '';
  let typing = false;
  let cursor = Math.max(0, rows.findIndex(([id]) => id === focus));
  const display = promptDisplay(output);
  const prompt = new Prompt({
    input, output: display.terminal, signal,
    validate: value => value === undefined ? 'Press Space to select a choice first.' : undefined,
    render() {
      if (this.state === 'cancel') return display.frame('Cancelled.');
      const selection = this.value;
      if (this.state === 'submit') return display.frame(receipt(output, message, selection[1]));
      const active = rows[cursor] ?? actions[cursor - rows.length];
      const draw = (row, index) => {
        const mark = row === selection ? '●' : '○';
        const prefix = (cursor === index && !typing ? '› ' : '  ') + mark + ' ';
        return wrapTextWithPrefix(output, row[1], '    ', prefix);
      };
      const missing = empty + ' Edit your search or press Ctrl+U to clear.';
      if (!active) return display.frame([...(display.announcing ? [] : [heading(message, output)]),
        'Search   ' + query, wrapTextWithPrefix(output, missing, ''),
        ...(this.state === 'error' ? [this.error] : [])].join('\n'));
      const hint = typing ? 'Space types a space   ↑/↓ Move into results'
        : (filter ? 'Type to search\n' : '') + '↑/↓ Move   Space Select   Enter ' + confirm((selection ?? active)[0]);
      if (display.announcing) {
        const focus = (selection === active ? 'Selected   ' : 'Focus   ') + active[1];
        return display.frame(this.state === 'error' ? this.error : typing && !rows.length ? missing : typing ?
          'Search   ' + query + '   ' + rows.length + ' results. Space types a space. Use arrows to select.' :
          focus + '   Enter ' + confirm((selection ?? active)[0]));
      }
      const count = filter ? Math.max(1, Math.min(7, getRows(output) - actions.length - 13)) : Math.max(3, getRows(output) - 8);
      const start = Math.max(0, Math.min(cursor - Math.floor(count / 2), rows.length - count));
      const visible = rows.slice(start, start + count).flatMap((row, i) => {
        const title = draw(row, start + i);
        return initial && row[2] ? [title, wrapTextWithPrefix(output, row[2], '    ')] : [title];
      });
      if (!rows.length) visible.push(wrapTextWithPrefix(output, missing, '  '));
      if (!initial && active[2]) visible.push(wrapTextWithPrefix(output, active[2], '    '));
      if (selection && selection !== active) visible.push('Selected   ' + selection[1]);
      return display.frame([heading(message, output), ...(query ? ['Search   ' + query + (typing ? '▏' : '')] : []), '',
        ...visible, ...(actions.length ? ['', ...actions.map((row, i) => draw(row, rows.length + i))] : []),
        '', ...(this.state === 'error' ? [this.error] : []), wrapTextWithPrefix(output, hint, '')].join('\n'));
    },
  }, false);
  if (initial !== undefined) prompt.value = rows.find(([id]) => id === initial);
  prompt.on('key', (text, key) => {
    const size = rows.length + actions.length;
    if (key.name === 'down' || key.name === 'up') {
      if (!size) return;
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
