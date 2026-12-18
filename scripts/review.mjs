import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
const python = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
if (!existsSync(python)) throw new Error('See orchestra/README.md for the one-time setup');
const child = spawn(python, ['-m', 'orchestra.review'], { stdio:'inherit' });
child.on('exit',code=>process.exitCode=code ?? 1);
