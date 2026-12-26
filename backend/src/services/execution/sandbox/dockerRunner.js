import { randomUUID } from 'node:crypto';
import { spawn } from 'child_process';

import { env } from '../../../config/env.js';

const imageByLanguage = {
  java: env.judgeImageJava,
  python: env.judgeImagePython,
  c: env.judgeImageCpp,
  cpp: env.judgeImageCpp,
  javascript: env.judgeImageJavascript,
};

const trimOutput = (value = '', maxSize = 64 * 1024) => {
  if (value.length <= maxSize) return value;
  return `${value.slice(0, maxSize)}\n\n[output truncated]`;
};

export const runInDocker = ({ language, sourcePath, fileName, compileCommand = '', runCommand, timeoutMs = env.judgeTimeoutMs }) => new Promise((resolve) => {
  const image = imageByLanguage[language];
  if (!image) {
    resolve({ code: 1, stdout: '', stderr: `No Docker image configured for language: ${language}`, durationMs: null, timedOut: false, memoryMb: null });
    return;
  }

  const name = 'judge-' + randomUUID();
  // Keep compilation and container startup out of the solution's time budget.
  const timed = (command, ms) => `timeout -k 1s ${ms / 1000}s ${command}`;
  const compileMs = compileCommand ? env.judgeCompileTimeoutMs : 0;
  const measuredRun = `(start_ns=$(date +%s%N); if [ -x /usr/bin/time ]; then /usr/bin/time -f '__CPH_MEMORY_KB__%M' ${timed(runCommand, timeoutMs)}; else ${timed(runCommand, timeoutMs)}; fi; exit_code=$?; end_ns=$(date +%s%N); echo "__CPH_RUNTIME_NS__$((end_ns-start_ns))" >&2; exit "$exit_code")`;
  const shellCommand = [
    'cp /source/* .',
    compileCommand && timed(compileCommand, compileMs),
    measuredRun,
  ].filter(Boolean).join(' && ');
  const args = [
    'run', '--rm', '--name', name, '--pull', 'never',
    '--network', 'none',
    '--cpus', env.judgeCpuCount,
    '--memory', `${env.judgeMemoryMb}m`,
    '--pids-limit', '64',
    '--read-only',
    '--tmpfs', `/tmp:rw,noexec,nosuid,size=${env.judgeTmpFsMb}m`,
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--user', '10001:10001',
    '-v', `${sourcePath}:/source/${fileName}:ro`,
    '--tmpfs', `/workspace:rw,exec,nosuid,size=${env.judgeTmpFsMb}m,mode=1777`,
    '-w', '/workspace',
    image,
    'sh', '-lc', `${shellCommand}`,
  ];

  const child = spawn('docker', args, {
    shell: false,
    windowsHide: true,
  });

  let stdout = '';
  let stderr = '';
  let settled = false;
  let timedOut = false;

  const finalize = (payload) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolve({
      ...payload,
      stdout: trimOutput(payload.stdout || ''),
      stderr: trimOutput(payload.stderr || ''),
      durationMs: payload.durationMs ?? null,
      memoryMb: payload.memoryMb ?? null,
    });
  };

  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
    spawn('docker', ['rm', '-f', name], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  }, compileMs + timeoutMs + 5000);

  child.stdout.on('data', (chunk) => {
    if (stdout.length < 65536) stdout += chunk.toString();
  });

  child.stderr.on('data', (chunk) => {
    if (stderr.length < 65536) stderr += chunk.toString();
  });

  child.on('error', (error) => {
    finalize({ infrastructureError: true, code: 1, stdout, stderr: `${stderr}${stderr ? '\n' : ''}${error.message}`, timedOut: false });
  });

  child.on('close', (code) => {
    if (timedOut || code === 124) {
      finalize({ code: 124, stdout, stderr: `${stderr}${stderr ? '\n' : ''}Execution timed out after ${timeoutMs}ms.`, timedOut: true });
      return;
    }

    const runtimeMatch = stderr.match(/__CPH_RUNTIME_NS__(\d+)/);
    const memoryMatch = stderr.match(/__CPH_MEMORY_KB__(\d+)/);
    const durationMs = runtimeMatch ? Math.round(Number(runtimeMatch[1]) / 1e6) : null;
    const memoryMb = memoryMatch ? Math.round(Number(memoryMatch[1]) / 1024 * 100) / 100 : null;
    stderr = stderr.replace(/^__CPH_(?:RUNTIME_NS__|MEMORY_KB__)\d+\r?\n?/gm, '');
    finalize({ infrastructureError: code === 125, code: code ?? 1, stdout, stderr, timedOut: false, durationMs, memoryMb });
  });
});
