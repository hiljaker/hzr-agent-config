import fs from 'node:fs';
import readline from 'node:readline';
import tty from 'node:tty';

function colorEnabled() {
  return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
}

function wrap(code, text) {
  return colorEnabled() ? `\x1b[${code}m${text}\x1b[0m` : String(text);
}

export function bold(text) {
  return wrap('1', text);
}

export function dim(text) {
  return wrap('2', text);
}

export function green(text) {
  return wrap('32', text);
}

export function yellow(text) {
  return wrap('33', text);
}

export function red(text) {
  return wrap('31', text);
}

export function heading(text) {
  console.log(`\n${bold(text)}`);
}

export function info(message) {
  console.log(message);
}

export function success(message) {
  console.log(`${green('OK')} ${message}`);
}

export function warn(message) {
  console.warn(`${yellow('WARN')} ${message}`);
}

export function failure(message) {
  console.error(`${red('ERROR')} ${message}`);
}

function openInput() {
  if (process.stdin.isTTY && typeof process.stdin.setRawMode === 'function') {
    return { stream: process.stdin, owned: false };
  }
  try {
    if (process.platform === 'win32') {
      const fd = fs.openSync('CONIN$', 'r');
      const stream = new tty.ReadStream(fd);
      return { stream, owned: true };
    }
    const fd = fs.openSync('/dev/tty', 'r');
    const stream = new tty.ReadStream(fd);
    return { stream, owned: true };
  } catch {
    return null;
  }
}

function prepareStream(stream) {
  readline.emitKeypressEvents(stream);
  if (typeof stream.setRawMode === 'function') stream.setRawMode(true);
  stream.resume();
}

function cleanupStream(stream, owned) {
  try {
    if (typeof stream.setRawMode === 'function') stream.setRawMode(false);
  } catch {
    // stream may already be closed
  }
  if (owned) {
    stream.destroy();
  } else {
    stream.pause();
  }
}

/**
 * Interactive multi-select checklist. Returns an array of booleans when
 * confirmed, or null when cancelled or when no TTY is available.
 */
export async function runChecklist({ title, subtitle, items, footer }) {
  const input = openInput();
  if (!input) return null;
  const { stream, owned } = input;
  const states = items.map((item) => Boolean(item.checked));
  const disabled = items.map((item) => Boolean(item.disabled));
  const maxLabel = Math.max(...items.map((item) => item.label.length), 10);
  let cursor = items.findIndex((item) => !item.disabled);
  if (cursor < 0) cursor = 0;

  const render = () => {
    const lines = [bold(title)];
    if (subtitle) lines.push(dim(subtitle));
    lines.push('');
    items.forEach((item, index) => {
      const pointer = index === cursor ? '>' : ' ';
      const mark = states[index] ? 'x' : ' ';
      const hint = item.hint ? `  (${item.hint})` : '';
      const suffix = disabled[index] ? `${hint} ${dim('[tidak tersedia]')}` : hint;
      lines.push(`${pointer} [${mark}] ${item.label.padEnd(maxLabel)}${suffix}`);
    });
    lines.push('');
    lines.push(dim(footer || 'panah atas/bawah pindah  spasi pilih  enter lanjut  q batal'));
    process.stdout.write(`\x1b[?25l\x1b[2J\x1b[H${lines.join('\n')}\n`);
  };

  prepareStream(stream);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      process.stdout.write('\x1b[?25h\n');
      stream.removeListener('keypress', onKeypress);
      cleanupStream(stream, owned);
      resolve(result);
    };

    const move = (delta) => {
      if (items.length === 0) return;
      let next = cursor;
      for (let attempts = 0; attempts < items.length; attempts += 1) {
        next = (next + delta + items.length) % items.length;
        if (!disabled[next]) {
          cursor = next;
          return;
        }
      }
    };

    const onKeypress = (str, key) => {
      if (!key) return;
      if (key.ctrl && key.name === 'c') {
        finish(null);
        return;
      }
      if (key.name === 'escape' || key.name === 'q') {
        finish(null);
        return;
      }
      if (key.name === 'up' || key.name === 'k') {
        move(-1);
        render();
        return;
      }
      if (key.name === 'down' || key.name === 'j') {
        move(1);
        render();
        return;
      }
      if (key.name === 'space') {
        if (!disabled[cursor]) states[cursor] = !states[cursor];
        render();
        return;
      }
      if (key.name === 'return' || key.name === 'enter') {
        finish(states);
      }
    };

    stream.on('keypress', onKeypress);
    render();
  });
}

/** Single-key confirmation. Returns true for enter/y, false for q/escape. */
export async function confirmKey(prompt) {
  const input = openInput();
  if (!input) return false;
  const { stream, owned } = input;
  prepareStream(stream);
  process.stdout.write(`${prompt} `);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      process.stdout.write('\n');
      stream.removeListener('keypress', onKeypress);
      cleanupStream(stream, owned);
      resolve(result);
    };
    const onKeypress = (str, key) => {
      if (!key) return;
      if (key.ctrl && key.name === 'c') return finish(false);
      if (key.name === 'return' || key.name === 'enter' || key.name === 'y') return finish(true);
      if (key.name === 'q' || key.name === 'n' || key.name === 'escape') return finish(false);
    };
    stream.on('keypress', onKeypress);
  });
}

export function hasInteractiveTerminal() {
  if (process.stdin.isTTY) return true;
  const input = openInput();
  if (!input) return false;
  if (input.owned) {
    try {
      input.stream.destroy();
    } catch {
      // best effort
    }
  }
  return true;
}
