import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectExecutionProfile } from '../src/services/execution/orchestrator.service.js';
import { resolveParameterValues } from '../src/services/execution/parser/index.js';
import { buildJavascriptWrapper } from '../src/services/execution/wrapper/javascript.wrapper.js';
import { buildPythonWrapper } from '../src/services/execution/wrapper/python.wrapper.js';
import { buildJavaWrapper } from '../src/services/execution/wrapper/java.wrapper.js';
import { buildCppWrapper } from '../src/services/execution/wrapper/cpp.wrapper.js';

// Only these fixed, trusted fixtures may run in the test process.
const fixtures = [
  ['javascript', 'function solve(nums) { return nums.reduce((a,b)=>a+b,0); }', buildJavascriptWrapper],
  ['python', 'class Solution:\n    def solve(self, nums: list[int]) -> int:\n        return sum(nums)', buildPythonWrapper],
  ['java', 'class Solution { public int solve(int[] nums) { return nums[0]+nums[1]; } }', buildJavaWrapper],
  ['cpp', 'class Solution { public: int solve(vector<int>& nums) { return nums[0]+nums[1]; } };', buildCppWrapper],
  ['c', 'int solve(int a, int b) { return a+b; }', buildCppWrapper],
];

test.each(fixtures)('%s uses typed input and generates a runnable harness', (language, userCode, build) => {
  const metadata = detectExecutionProfile({ language, sourceCode: userCode });
  const rawInput = language === 'c' ? 'a=2, b=3' : '[2,3]';
  const inputValues = resolveParameterValues({ rawInput, parameters: metadata.parameters });
  expect(inputValues).toEqual(language === 'c' ? { a: 2, b: 3 } : { nums: [2, 3] });
  const wrapper = build({ userCode, metadata, inputValues });
  expect(wrapper.sourceCode).toContain(userCode);
  if (language !== 'javascript' && process.env.TEST_COMPILERS !== '1') return;
  const cwd = mkdtempSync(join(tmpdir(), 'careerprep-wrapper-'));
  const run = (bin, ...args) => execFileSync(bin, args, { cwd, timeout: 20000, windowsHide: true, encoding: 'utf8' });
  try {
    writeFileSync(join(cwd, wrapper.fileName), wrapper.sourceCode);
    let output;
    if (language === 'javascript') output = run(process.execPath, wrapper.fileName);
    else if (language === 'python') output = run('python', wrapper.fileName);
    else if (language === 'java') {
      run('javac', wrapper.fileName);
      output = run('java', '-cp', '.', 'Main');
    } else {
      const executable = join(cwd, 'fixture.exe');
      run('g++', wrapper.fileName, '-std=c++17', '-o', executable);
      output = run(executable);
    }
    expect(output).toBe('5');
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}, 45000);
