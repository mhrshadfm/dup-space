// Runs every test file at the same time and prints each one's output when it finishes.
const { spawn } = require('child_process');
const path = require('path');
const electron = require('electron');

const suites = [
  ['engine', process.execPath, 'test-engine.js'],
  ['ui', electron, 'test-ui.js'],
  ['app', electron, 'test-app.js']
];

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

Promise.all(
  suites.map(([name, runner, file]) => new Promise(resolve => {
    const child = spawn(runner, [path.join(__dirname, file)], { env });
    let output = '';
    child.stdout.on('data', data => (output += data));
    child.stderr.on('data', data => (output += data));
    const timer = setTimeout(() => child.kill(), 60000);
    child.on('close', code => {
      clearTimeout(timer);
      const ok = code === 0;
      const lines = output.split(/\r?\n/).filter(line => line.trim() && (!ok || !/^\[\d+:/.test(line)));
      console.log(`\n=== ${name}: ${ok ? 'PASSED' : `FAILED (exit ${code})`} ===\n${lines.join('\n')}`);
      resolve(ok);
    });
  }))
).then(results => process.exit(results.every(Boolean) ? 0 : 1));
