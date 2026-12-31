import { getColumns, isAccessible, wrapTextWithPrefix } from '@clack/core';
import { heading } from './choice-list.mjs';

// Runtime events describe observed transitions. Elapsed time comes from one
// local clock, never from polling services or estimating a percentage.
const stages = {
  build: ['Building Jobber', 'Jobber built'],
  start: ['Starting Jobber'],
  login: ['Waiting for the login service'],
  external: ['Checking Hindsight', 'Hindsight ready'],
  storage: ['Preparing local database', 'Local database ready'],
  memory: ['Starting Hindsight (memory)', 'Hindsight ready'],
  eve: ['Starting Jobber', 'Jobber online'],
  schedules: ['Checking background work'],
};

export function startupProgress(next, output = process.stderr) {
  const plain = isAccessible() || !output.isTTY || process.env.TERM === 'dumb';
  let stage;
  let timer;
  let began;
  const line = message => output.write(message + '\n');
  // clearLine() erases only the current physical row. Clear exactly
  // the rows of the last frame, including a timer on its own line.
  // https://nodejs.org/api/tty.html#writestreamclearlinedir-callback
  let extraRows = 0;
  function clearFrame() {
    output.cursorTo(0);
    output.clearLine(0);
    while (extraRows > 0) {
      output.moveCursor(0, -1);
      output.clearLine(0);
      extraRows--;
    }
  }
  function render() {
    const seconds = Math.floor((performance.now() - began) / 1000);
    const elapsed = (seconds >= 60 ? Math.floor(seconds / 60) + 'm ' : '') + seconds % 60 + 's';
    const clock = '[' + elapsed + ']';
    const value = stage[0] + '   ' + clock;
    const frame = value.length > getColumns(output)
      ? wrapTextWithPrefix(output, stage[0], '') + '\n  ' + clock : value;
    if (plain) line(frame);
    else {
      clearFrame();
      extraRows = frame.split('\n').length - 1;
      output.write(frame);
    }
  }
  function finish(success) {
    if (!stage) return;
    clearInterval(timer);
    if (!plain) clearFrame();
    if (!success) line('Stopped while ' + stage[0].toLowerCase() + '.');
    else if (stage[1]) line('✓ ' + stage[1]);
    stage = undefined;
  }
  line(heading('Starting Jobber', output) + '\n\nNext   ' + next + '\n');
  return {
    update(id) {
      if (!Object.hasOwn(stages, id) || stages[id] === stage) return;
      finish(true);
      stage = stages[id];
      began = performance.now();
      render();
      timer = setInterval(render, plain ? 10000 : 1000);
    },
    finish,
  };
}
