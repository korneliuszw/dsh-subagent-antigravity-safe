/**
 * Self-contained unit tests for the provider's pure functions. Run with:
 *
 *     node test.js
 *
 * They pin the seam contract mappings that matter for correct delegation:
 * task validation, headless argv construction, structured-result parsing,
 * CLI-status mapping, and diagnostic trimming.
 *
 * @module dsh-subagent-antigravity-safe/test
 */

import assert from 'node:assert/strict'
import {
  ANTIGRAVITY_EFFORTS,
  ANTIGRAVITY_MODES,
  PREFIX,
  buildArgv,
  diagnosticTail,
  mapStopReason,
  parseResult,
  textTask,
} from './run.js'

let passed = 0
function check(name, fn) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

check('textTask accepts text blocks and returns them verbatim', () => {
  assert.deepEqual(textTask([{ type: 'text', text: 'do a thing' }]), ['do a thing'])
  assert.deepEqual(
    textTask([{ type: 'text', text: 'first' }, { type: 'text', text: 'second' }]),
    ['first', 'second'],
  )
})

check('textTask rejects an empty block list', () => {
  assert.throws(() => textTask([]), new RegExp(`${PREFIX}: the one-shot task must not be empty`))
})

check('textTask rejects non-text blocks', () => {
  assert.throws(
    () => textTask([{ type: 'image', data: 'x' }]),
    new RegExp(`${PREFIX}: the one-shot task must contain only text blocks`),
  )
})

check('textTask rejects whitespace-only tasks', () => {
  assert.throws(
    () => textTask([{ type: 'text', text: '   ' }]),
    new RegExp(`${PREFIX}: the one-shot task must not be empty`),
  )
})

check('buildArgv emits the minimal headless invocation', () => {
  assert.deepEqual(buildArgv({ command: 'agy', printTimeoutSeconds: 0 }, 'do it'), [
    'agy',
    '--output-format',
    'json',
    '--print',
    'do it',
  ])
})

check('buildArgv appends every configured flag in order', () => {
  assert.deepEqual(
    buildArgv(
      {
        command: '/usr/local/bin/agy',
        model: 'gemini-4-neon-high',
        effort: 'high',
        agent: 'reviewer',
        mode: 'plan',
        skipPermissions: true,
        printTimeoutSeconds: 90,
      },
      'task',
    ),
    [
      '/usr/local/bin/agy',
      '--model', 'gemini-4-neon-high',
      '--effort', 'high',
      '--agent', 'reviewer',
      '--mode', 'plan',
      '--dangerously-skip-permissions',
      '--print-timeout', '90s',
      '--output-format', 'json',
      '--print',
      'task',
    ],
  )
})

check('buildArgv keeps the prompt intact as one positional argument', () => {
  const prompt = 'line one\n\n-line two with $pecials'
  const argv = buildArgv({ command: 'agy', printTimeoutSeconds: 0 }, prompt)
  assert.equal(argv[argv.length - 1], prompt)
  assert.equal(argv[argv.length - 2], '--print')
})

check('buildArgv omits the timeout when zero', () => {
  const argv = buildArgv({ command: 'agy', printTimeoutSeconds: 0 }, 'x')
  assert.ok(!argv.includes('--print-timeout'))
})

check('buildArgv formats the timeout as CLI seconds', () => {
  const argv = buildArgv({ command: 'agy', printTimeoutSeconds: 3600 }, 'x')
  const index = argv.indexOf('--print-timeout')
  assert.equal(argv[index + 1], '3600s')
})

check('parseResult parses a pure JSON result', () => {
  const parsed = parseResult('{"status":"SUCCESS","response":"PONG"}')
  assert.equal(parsed.status, 'SUCCESS')
  assert.equal(parsed.response, 'PONG')
})

check('parseResult finds the result after stray leading lines', () => {
  const stdout = 'warning: something\n{"status":"ERROR","response":""}\n'
  const parsed = parseResult(stdout)
  assert.equal(parsed.status, 'ERROR')
})

check('parseResult prefers the last JSON object line', () => {
  const stdout = '{"status":"OLD"}\nnoise\n{"status":"SUCCESS","response":"new"}'
  const parsed = parseResult(stdout)
  assert.equal(parsed.status, 'SUCCESS')
  assert.equal(parsed.response, 'new')
})

check('parseResult returns undefined without an object', () => {
  assert.equal(parseResult(''), undefined)
  assert.equal(parseResult('   \n  '), undefined)
  assert.equal(parseResult('just text'), undefined)
  assert.equal(parseResult('"a string"'), undefined)
})

check('mapStopReason maps the CLI vocabulary onto the seam', () => {
  assert.equal(mapStopReason('SUCCESS'), 'completed')
  assert.equal(mapStopReason('ABORTED'), 'aborted')
  assert.equal(mapStopReason('CANCELLED'), 'aborted')
  assert.equal(mapStopReason('MAX_TOKENS'), 'max-tokens')
  assert.equal(mapStopReason('ERROR'), 'error')
  assert.equal(mapStopReason('TIMEOUT'), 'error')
  assert.equal(mapStopReason(undefined), 'error')
})

check('diagnosticTail trims and bounds the stderr tail', () => {
  assert.equal(diagnosticTail(''), undefined)
  assert.equal(diagnosticTail('  \n '), undefined)
  assert.equal(diagnosticTail('  boom  '), 'boom')
  const long = 'x'.repeat(5_000)
  const tail = diagnosticTail(long)
  assert.equal(tail.length, 2_048)
  assert.equal(tail, long.slice(-2_048))
})

check('effort and mode enums match the CLI help', () => {
  assert.deepEqual(ANTIGRAVITY_EFFORTS, ['none', 'low', 'medium', 'high', 'xhigh', 'max'])
  assert.deepEqual(ANTIGRAVITY_MODES, ['accept-edits', 'auto', 'plan'])
})

console.log(`\n${passed} checks passed`)