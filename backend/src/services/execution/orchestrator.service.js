import crypto from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import CodingQuestion from '../../models/codingQuestion.model.js';
import Progress from '../../models/progress.model.js';
import Submission from '../../models/submission.model.js';
import { ApiError } from '../../middleware/error.middleware.js';
import logger from '../../logger/index.js';
import { compareOutputs } from './comparator/index.js';
import { resolveParameterValues } from './parser/index.js';
import { runInDocker } from './sandbox/dockerRunner.js';
import { buildCppWrapper } from './wrapper/cpp.wrapper.js';
import { buildJavaWrapper } from './wrapper/java.wrapper.js';
import { buildJavascriptWrapper } from './wrapper/javascript.wrapper.js';
import { buildPythonWrapper } from './wrapper/python.wrapper.js';


const wrapperBuilders = {
  java: buildJavaWrapper,
  python: buildPythonWrapper,
  c: buildCppWrapper,
  cpp: buildCppWrapper,
  javascript: buildJavascriptWrapper,
};

const methodRegexByLanguage = {
  java: /class\s+(\w+)[\s\S]*?public\s+(?:static\s+)?([\w<>\[\]]+)\s+(?!main\b)(\w+)\s*\(([^)]*)\)/m,
  python: /def\s+(\w+)\s*\(([^)]*)\)\s*(?:->[^:]+)?:/m,
  javascript: /(?:var|let|const)\s+(\w+)\s*=\s*function\s*\(([^)]*)\)|function\s+(\w+)\s*\(([^)]*)\)|(?:class\s+\w+[\s\S]*?)?(\w+)\s*\(([^)]*)\)\s*\{/m,
  c: /([\w:<>\[\]]+)\s+(\w+)\s*\(([^)]*)\)\s*\{/m,
  cpp: /([\w:<>\[\]]+)\s+(\w+)\s*\(([^)]*)\)\s*\{/m,
};

const parseParameters = (rawParams = '') => String(rawParams)
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)
  .map((entry, index) => {
    const match = entry.match(/^(.+?)\s+(\w+)$/);
    if (!match) {
      const cleanName = entry.replace(/self\s*/, '').trim() || `arg${index}`;
      let guessedType = 'String';
      const lowered = cleanName.toLowerCase();
      if (lowered === 'root' || lowered === 'p' || lowered === 'q' || lowered.includes('tree')) guessedType = 'TreeNode';
      if (lowered === 'head' || lowered === 'list') guessedType = 'ListNode';
      return { name: cleanName, type: guessedType };
    }
    return { type: match[1].trim().replace(/&$/, '').trim(), name: match[2].trim() };
  });

export const detectExecutionProfile = ({ language, sourceCode }) => {
  const code = String(sourceCode || '');
  
  if (language === 'java' || language === 'c' || language === 'cpp') {
    // For Java: find all classes, then find public methods in the right class
    if (language === 'java') {
      const helperClassNames = new Set(['TreeNode', 'ListNode', 'Node']);
      const methodRegex = /public\s+(?:static\s+)?([\w<>\[\]]+)\s+(?!main\b)(\w+)\s*\(([^)]*)\)/g;
      const classRegex = /(?:public\s+)?class\s+(\w+)/g;
      
      // Find all class positions
      const classPositions = [];
      let cm;
      while ((cm = classRegex.exec(code)) !== null) {
        classPositions.push({ name: cm[1], index: cm.index });
      }
      
      // Find the owning class for each method match
      let bestMatch = null;
      let mm;
      while ((mm = methodRegex.exec(code)) !== null) {
        // Determine which class this method is inside of
        let ownerClass = 'Solution';
        for (let i = classPositions.length - 1; i >= 0; i--) {
          if (classPositions[i].index < mm.index) {
            ownerClass = classPositions[i].name;
            break;
          }
        }
        
        // Prefer methods NOT in helper classes
        if (!helperClassNames.has(ownerClass)) {
          bestMatch = { entryClass: ownerClass, returnType: mm[1], methodName: mm[2], rawParams: mm[3] };
          break; // Found one in a non-helper class, use it
        }
        
        // Otherwise keep looking but save as fallback
        if (!bestMatch) {
          bestMatch = { entryClass: ownerClass, returnType: mm[1], methodName: mm[2], rawParams: mm[3] };
        }
      }
      
      if (!bestMatch) return null;
      
      return {
        entryClass: bestMatch.entryClass,
        methodName: bestMatch.methodName,
        returnType: bestMatch.returnType || 'object',
        parameters: parseParameters(bestMatch.rawParams),
        comparator: { mode: 'ignore_whitespace' },
      };
    }
    
    // C/C++
    const regex = methodRegexByLanguage[language];
    const match = code.match(regex);
    if (!match) return null;
    const [, returnType, methodName, rawParams] = match;
    return {
      entryClass: 'Solution',
      methodName,
      returnType: returnType || 'object',
      parameters: parseParameters(rawParams.replace(/&\s*/g, ' ')),
      freeFunction: language === 'c' || !/class\s+Solution\b/.test(code),
      comparator: { mode: 'ignore_whitespace' },
    };
  }

  if (language === 'python' || language === 'javascript') {
    const regex = methodRegexByLanguage[language];
    const match = code.match(regex);
    if (!match) return null;
    const isJS = language === 'javascript';
    let methodName, rawParams;
    if (isJS) {
      methodName = match[1] || match[3] || match[5];
      rawParams = match[2] || match[4] || match[6];
      if (['if', 'while', 'for', 'switch', 'catch', 'return'].includes(methodName)) return null;
    } else {
      methodName = match[1];
      rawParams = match[2];
    }
    
    return {
      entryClass: 'Solution',
      methodName: methodName,
      returnType: 'object',
      parameters: String(rawParams)
        .split(',')
        .map((item) => item.split(/[:=]/)[0].trim())
        .filter((item) => item && item !== 'self')
        .map((name) => {
          let guessedType = 'dynamic';
          const lowered = name.toLowerCase();
          if (lowered === 'root' || (['p', 'q'].includes(lowered) && /\broot\b/.test(rawParams)) || lowered.includes('tree')) guessedType = 'TreeNode';
          if (lowered === 'head' || lowered === 'list') guessedType = 'ListNode';
          return { name, type: guessedType };
        }),
      comparator: { mode: 'ignore_whitespace' },
    };
  }

  return null;
};

const resolveExecutionProfile = ({ question, submission }) => {
  const language = submission.language;
  const fromQuestion = question?.execution?.[language];
  if (fromQuestion?.methodName) return fromQuestion;

  const detected = detectExecutionProfile({ language, sourceCode: submission.sourceCode });
  if (detected) return detected;

  throw new Error(`Execution metadata missing for language ${language} and automatic detection failed.`);
};

const buildRunCases = ({ submission, question }) => {
  // ── Run mode: execute against sample input only ──────────────────────────
  if (submission.mode === 'run') {
    return [{
      input: submission.customInput || question?.sampleInput || '',
      output: submission.customInput && submission.customInput !== question?.sampleInput ? '' : (question?.sampleOutput || ''),
      comparison: { mode: 'ignore_whitespace' },
      isRunMode: true,
    }];
  }

  // ── Submit mode: ALWAYS execute ALL test cases (visible + hidden) ─────────
  // The isHidden flag controls UI display ONLY, not execution.
  // Hidden cases must affect the final verdict — they are never skipped.
  const allCases = question?.testCases || [];

  if (allCases.length === 0) {
    throw new Error('No test cases configured for this problem. Please contact support.');
  }

  // Return all cases; visible ones first, hidden ones last, for deterministic ordering
  const visibleCases = allCases.filter((tc) => !tc.isHidden);
  const hiddenCases  = allCases.filter((tc) =>  tc.isHidden);
  return [...visibleCases, ...hiddenCases];
};

const createWorkspace = async () => fs.mkdtemp(path.join(os.tmpdir(), 'careerprephub-judge-'));

const finalizeSubmission = async (submission, payload) => {
  submission.status = payload.status;
  submission.runtimeMs = payload.runtimeMs ?? null;
  submission.memoryMb = payload.memoryMb ?? null;
  submission.stdout = payload.stdout || '';
  submission.stderr = payload.stderr || '';
  submission.compileError = payload.compileError || '';
  submission.runtimeError = payload.runtimeError || '';
  submission.perTestResults = payload.perTestResults || [];
  
  if (payload.failedTestCase) submission.failedTestCase = payload.failedTestCase;
  if ('totalTests' in payload) submission.totalTests = payload.totalTests;
  if ('passedTests' in payload) submission.passedTests = payload.passedTests;
  
  submission.finishedAt = new Date();
  let persisted = submission;
  if (submission._id) {
    persisted = await Submission.findOneAndUpdate(
      { _id: submission._id, status: 'RUNNING' },
      { $set: {
        status: submission.status, runtimeMs: submission.runtimeMs, memoryMb: submission.memoryMb,
        stdout: submission.stdout, stderr: submission.stderr, compileError: submission.compileError,
        runtimeError: submission.runtimeError, perTestResults: submission.perTestResults,
        failedTestCase: submission.failedTestCase, totalTests: submission.totalTests,
        passedTests: submission.passedTests, finishedAt: submission.finishedAt,
      } }, { new: true }
    );
    if (!persisted) return Submission.findById(submission._id);
  } else {
    await submission.save();
  }

  // ── Sync User Coding Progress Document ────────────────────────────
  if (payload.status !== 'System Error' && submission.userId && submission.problemId && submission.mode === 'submit') {
    const isAccepted = payload.status === 'Accepted';
    try {
      const updateDoc = {
        $inc: { attempts: 1 },
        $set: { lastAttemptAt: new Date() },
      };
      if (isAccepted) {
        updateDoc.$set = { isCorrect: true, lastAttemptAt: new Date() };
      } else {
        updateDoc.$setOnInsert = { isCorrect: false };
      }

      await Progress.findOneAndUpdate(
        {
          user: submission.userId,
          questionType: 'coding',
          questionId: submission.problemId,
        },
        updateDoc,
        { upsert: true, new: true }
      );
    } catch (err) {
      if (err.code === 11000) {
        await Progress.updateOne({ user: submission.userId, questionType: 'coding', questionId: submission.problemId },
          { $inc: { attempts: 1 }, $set: isAccepted ? { isCorrect: true, lastAttemptAt: new Date() } : { lastAttemptAt: new Date() } });
      } else {
        logger.error({ message: 'Failed to update user coding progress', error: err.message });
      }
    }
  }

  return persisted;
};

export const judgeSubmissionById = async (submissionId) => {
  try {
    return await executeSubmission(submissionId);
  } catch (error) {
    logger.error({ message: 'Judging failed', submissionId, error: error.message });
    const failed = await Submission.findOneAndUpdate({ _id: submissionId, status: { $in: ['QUEUED', 'RUNNING'] } }, {
      status: 'System Error', finishedAt: new Date(),
      runtimeError: 'Unable to judge this submission. Check your function signature and try again.',
    }, { new: true });
    return failed || Submission.findById(submissionId);
  }
};

export const judgeRunPayload = async (payload) => {
  const transient = { ...payload, mode: 'run', save: async () => {} };
  return executeSubmissionRecord(transient);
};

const executeSubmission = async (submissionId) => {
  const submission = await Submission.findOneAndUpdate({ _id: submissionId, status: 'QUEUED' },
    { $set: { status: 'RUNNING', startedAt: new Date() } }, { new: true });
  if (!submission) return Submission.findById(submissionId);
  return executeSubmissionRecord(submission);
};

const executeSubmissionRecord = async (submission) => {
  if (!submission) {
    throw new Error('Submission not found');
  }

  if (process.env.VERCEL) {
    submission.status = 'System Error';
    submission.startedAt = new Date();
    submission.completedAt = new Date();
    submission.stderr = 'Code execution is temporarily unavailable in the deployed environment.';
    submission.stdout = '';
    submission.compileOutput = 'Code execution is temporarily unavailable in the deployed environment.';
    await submission.save();
    return submission.toObject ? submission.toObject() : submission;
  }

  const question = submission.problemId ? await CodingQuestion.findById(submission.problemId).lean() : null;
  const executionProfile = resolveExecutionProfile({ question, submission });
  
  const sampleOutStr = String(question?.sampleOutput || '').trim();
  const hasNodeParam = (executionProfile.parameters || []).some(p => p.type === 'TreeNode' || p.type === 'ListNode');
  const returnsNode = executionProfile.returnType === 'TreeNode' || executionProfile.returnType === 'ListNode';
  
  if ((returnsNode || hasNodeParam) && !sampleOutStr.startsWith('[')) {
    executionProfile.serializeNodeAsValue = true;
  }
  
  const wrapperBuilder = wrapperBuilders[submission.language];

  if (!wrapperBuilder) {
    return finalizeSubmission(submission, {
      status: 'System Error',
      runtimeError: `Unsupported language: ${submission.language}`,
    });
  }

  submission.status = 'RUNNING';
  submission.startedAt = new Date();
  await submission.save();

  const testCases = buildRunCases({ submission, question });
  const perTestResults = [];
  let totalRuntimeMs = 0;
  let runtimeSamples = 0;
  let peakMemoryMb = null;

  for (let index = 0; index < testCases.length; index += 1) {
    const testCase = testCases[index];
    const workspace = await createWorkspace();
    try {
      const inputValues = resolveParameterValues({
        rawInput: testCase.input,
        parameters: executionProfile.parameters || [],
      });

      const wrapper = wrapperBuilder({
        userCode: submission.sourceCode,
        metadata: executionProfile,
        inputValues,
      });

      const sourcePath = path.join(workspace, wrapper.fileName);
      await fs.writeFile(sourcePath, wrapper.sourceCode, 'utf8');
      await fs.chmod(sourcePath, 0o644);

      const runResult = await runInDocker({
        language: submission.language,
        sourcePath,
        fileName: wrapper.fileName,
        compileCommand: wrapper.compile,
        runCommand: wrapper.run,
      });

      if (runResult.durationMs != null) { totalRuntimeMs += runResult.durationMs; runtimeSamples += 1; }
      if (runResult.memoryMb != null) peakMemoryMb = Math.max(peakMemoryMb ?? 0, runResult.memoryMb);

      if (runResult.infrastructureError) {
        return finalizeSubmission(submission, { status: 'System Error', runtimeError: 'Judge container unavailable.' });
      }
      if (runResult.code !== 0) {
        const status = runResult.timedOut
          ? 'Time Limit Exceeded'
          : (runResult.code === 137 ? 'Memory Limit Exceeded'
            : (String(runResult.stderr || '').includes('error:') ? 'Compilation Error' : 'Runtime Error'));

        // Hidden test cases must affect verdict but NEVER expose their data to the client
        const isHiddenCase = Boolean(testCase.isHidden);

        perTestResults.push({
          index: index + 1,
          status,
          runtimeMs: runResult.durationMs ?? null,
          memoryMb: runResult.memoryMb ?? null,
          stdout: isHiddenCase ? '' : runResult.stdout,
          stderr: isHiddenCase ? '' : runResult.stderr,
          input: isHiddenCase ? '[hidden]' : (testCase.input || ''),
        });

        return finalizeSubmission(submission, {
          status,
          runtimeMs: runtimeSamples ? totalRuntimeMs : null,
          memoryMb: peakMemoryMb,
          stdout: isHiddenCase ? '' : runResult.stdout,
          stderr: isHiddenCase ? '' : runResult.stderr,
          compileError: !isHiddenCase && status === 'Compilation Error' ? runResult.stderr : '',
          runtimeError: !isHiddenCase && (status === 'Runtime Error' || status === 'Time Limit Exceeded' || status === 'Memory Limit Exceeded') ? runResult.stderr : '',
          perTestResults,
          failedTestCase: {
            index: index + 1,
            // Mask hidden test case details — execution is recorded, data is not exposed
            input: isHiddenCase ? '[hidden]' : (testCase.input || ''),
            expectedOutput: isHiddenCase ? '[hidden]' : (testCase.output || ''),
            actualOutput: isHiddenCase ? '[hidden]' : (runResult.stdout || ''),
          },
          totalTests: testCases.length,
          passedTests: index,
        });
      }

      if (submission.mode === 'submit') {
        const comparison = compareOutputs({
          actual: runResult.stdout,
          expected: testCase.output,
          comparison: executionProfile.comparator || testCase.comparison || { mode: 'ignore_whitespace' },
        });

        if (!comparison.passed) {
          // Hidden test cases affect the verdict but their I/O is never sent to the client
          const isHiddenCase = Boolean(testCase.isHidden);

          perTestResults.push({
            index: index + 1,
            status: 'Wrong Answer',
            runtimeMs: runResult.durationMs ?? null,
            memoryMb: runResult.memoryMb ?? null,
            stdout: isHiddenCase ? '' : runResult.stdout,
            stderr: isHiddenCase ? '' : runResult.stderr,
            input: isHiddenCase ? '[hidden]' : (testCase.input || ''),
          });

          return finalizeSubmission(submission, {
            status: 'Wrong Answer',
            runtimeMs: runtimeSamples ? totalRuntimeMs : null,
            memoryMb: peakMemoryMb,
            stdout: isHiddenCase ? '' : runResult.stdout,
            stderr: isHiddenCase ? '' : runResult.stderr,
            perTestResults,
            failedTestCase: {
              index: index + 1,
              input: isHiddenCase ? '[hidden]' : (testCase.input || ''),
              expectedOutput: isHiddenCase ? '[hidden]' : (testCase.output || ''),
              actualOutput: isHiddenCase ? '[hidden]' : (runResult.stdout || ''),
            },
            totalTests: testCases.length,
            passedTests: index,
          });
        }
      }

      // For submit mode: accepted hidden cases expose no I/O data to the client
      const isHiddenCase = Boolean(testCase.isHidden);
      perTestResults.push({
        index: index + 1,
        status: 'Accepted',
        runtimeMs: runResult.durationMs ?? null,
        memoryMb: runResult.memoryMb ?? null,
        stdout: submission.mode === 'run' ? runResult.stdout : '',
        stderr: (submission.mode === 'run' || !isHiddenCase) ? runResult.stderr : '',
        input: submission.mode === 'run' ? testCase.input : (isHiddenCase ? '[hidden]' : testCase.input),
      });
    } finally {
      await fs.rm(workspace, { recursive: true, force: true });
    }
  }

  return finalizeSubmission(submission, {
    status: 'Accepted',
    runtimeMs: runtimeSamples ? totalRuntimeMs : null,
    memoryMb: peakMemoryMb,
    stdout: perTestResults[0]?.stdout || '',
    perTestResults,
    totalTests: testCases.length,
    passedTests: testCases.length,
  });
};

export const buildSubmissionPayload = async ({ userId = null, problemId = null, language, sourceCode, mode, customInput = '', idempotencyKey, requestFingerprint, reservationId }) => {
  if (!Object.hasOwn(wrapperBuilders, language)) {
    throw new ApiError('Unsupported programming language', 400, 'INVALID_LANGUAGE');
  }
  const submission = await Submission.create({
    userId,
    problemId,
    language,
    sourceCode,
    mode,
    customInput,
    status: 'QUEUED',
    idempotencyKey,
    requestFingerprint,
    reservationId,
  });

  logger.info({
    message: 'Created submission record',
    submissionId: String(submission._id),
    problemId: problemId ? String(problemId) : '',
    language,
    mode,
    fingerprint: crypto.createHash('sha256').update(sourceCode).digest('hex').slice(0, 12),
  });

  return submission;
};
