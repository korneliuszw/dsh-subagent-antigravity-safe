/**
 * One-shot Antigravity child lifecycle: spawn the official Antigravity CLI in
 * headless print mode through the subprocess seam, parse its structured JSON
 * result, flatten post-publication failures, and dispose to quiescence.
 *
 * The CLI runs unmodified through its supported headless interface, called as
 * a subagent from another harness — the integration shape the Google
 * Antigravity Additional Terms of Service permit.
 *
 * @module dsh-subagent-antigravity-safe/run
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  settleRunResult,
  subprocessRunHandle,
} from '@deepseek-ai/dsh-subagent'

/** Diagnostic prefix for every failure this backend authors. */
export const PREFIX = 'subagent-antigravity-safe'

/** Default POSIX grace between subprocess termination tiers. */
export const DEFAULT_DISPOSE_GRACE_MS = 3_000

/** Native reasoning efforts the CLI accepts for `--effort`. */
export const ANTIGRAVITY_EFFORTS = [
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]

/** Native execution modes the CLI accepts for `--mode`. */
export const ANTIGRAVITY_MODES = ['accept-edits', 'auto', 'plan']

/** In-memory stdout cap: the structured result carries the final response. */
const STDOUT_CAP_BYTES = 8 * 1024 * 1024

/** In-memory stderr cap: a diagnostic tail, not a transcript. */
const STDERR_CAP_BYTES = 64 * 1024

/** How much of a non-success CLI response reaches the diagnostic. */
const DIAGNOSTIC_RESPONSE_CHARS = 512

/** How much of a non-success CLI error field reaches the diagnostic. */
const DIAGNOSTIC_ERROR_CHARS = 512

/** How much of collected stderr reaches the diagnostic. */
const DIAGNOSTIC_STDERR_CHARS = 2_048

/**
 * Validate and preserve the one-shot task before crossing the process boundary.
 * @param prompt - task content accepted from the shared subagent service.
 * @returns the exact non-empty text block sequence.
 */
export function textTask(prompt) {
  if (prompt.length === 0) {
    throw new Error(`${PREFIX}: the one-shot task must not be empty`)
  }
  const texts = []
  for (const block of prompt) {
    if (block.type !== 'text') {
      throw new Error(
        `${PREFIX}: the one-shot task must contain only text blocks`,
      )
    }
    texts.push(block.text)
  }
  if (texts.every((text) => text.trim().length === 0)) {
    throw new Error(`${PREFIX}: the one-shot task must not be empty`)
  }
  return texts
}

/**
 * Build the official headless argv. The task is the single positional prompt
 * of `--print`; every other flag is deployment-owned configuration.
 * @param spec - resolved provider configuration and task.
 * @param prompt - the joined task text.
 * @returns the argv passed to the subprocess seam.
 */
export function buildArgv(spec, prompt) {
  const argv = [spec.command]
  if (spec.model !== undefined) argv.push('--model', spec.model)
  if (spec.effort !== undefined) argv.push('--effort', spec.effort)
  if (spec.agent !== undefined) argv.push('--agent', spec.agent)
  if (spec.mode !== undefined) argv.push('--mode', spec.mode)
  if (spec.skipPermissions) argv.push('--dangerously-skip-permissions')
  if (spec.printTimeoutSeconds > 0) {
    argv.push('--print-timeout', `${spec.printTimeoutSeconds}s`)
  }
  argv.push('--output-format', 'json', '--print', prompt)
  return argv
}

/**
 * Parse the CLI's structured JSON result from collected stdout. The result is
 * one JSON object; line scanning is a defensive fallback for stray leading
 * lines.
 * @param stdout - collected stdout text.
 * @returns the parsed object, or `undefined` when none is found.
 */
export function parseResult(stdout) {
  const trimmed = stdout.trim()
  if (trimmed.length === 0) return undefined
  try {
    const value = JSON.parse(trimmed)
    return value !== null && typeof value === 'object' ? value : undefined
  } catch {
    // Fall through to line scanning.
  }
  const lines = trimmed.split('\n')
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim()
    if (!line.startsWith('{')) continue
    try {
      const value = JSON.parse(line)
      if (value !== null && typeof value === 'object') return value
    } catch {
      // Keep scanning earlier lines.
    }
  }
  return undefined
}

/**
 * Map a CLI status onto the seam stop-reason vocabulary.
 * @param status - the `status` field of the structured CLI result.
 * @returns the seam stop reason.
 */
export function mapStopReason(status) {
  switch (status) {
    case 'SUCCESS':
      return 'completed'
    case 'ABORTED':
    case 'CANCELLED':
      return 'aborted'
    case 'MAX_TOKENS':
      return 'max-tokens'
    default:
      return 'error'
  }
}

/**
 * Trim collected stderr to a bounded diagnostic tail.
 * @param text - collected stderr text.
 * @returns the trimmed tail, or `undefined` when empty.
 */
export function diagnosticTail(text) {
  const trimmed = text.trim()
  if (trimmed.length === 0) return undefined
  return trimmed.slice(-DIAGNOSTIC_STDERR_CHARS)
}

/**
 * Start the official Antigravity CLI child and publish its one-shot run.
 * @param request - resolved shared subagent request.
 * @param spec - Workspace, command, flags, environment, process service, and diagnostic policy.
 * @returns the published run after spawn.
 */
export async function startAntigravityRun(request, spec) {
  const texts = textTask(request.prompt)
  if (request.signal.aborted) {
    throw new Error(
      `${PREFIX}: request was aborted before CLI startup`,
    )
  }
  const prompt = texts.join('\n\n')

  let child
  try {
    child = spec.spawn({
      argv: buildArgv(spec, prompt),
      cwd: spec.cwd,
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: STDOUT_CAP_BYTES },
        stderr: { maxBytes: STDERR_CAP_BYTES },
      },
      graceMs: spec.disposeGraceMs,
      env: spec.env,
    })
  } catch (error) {
    throw new Error(
      `${PREFIX}: failed to start "${spec.command}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
  }

  let lastOutput = []
  let diagnostic

  const attempt = async () => {
    const outcome = await child.done
    const stdout = child.collected.stdout?.readFrom(0).text ?? ''
    const stderr = child.collected.stderr?.readFrom(0).text ?? ''
    const parsed = parseResult(stdout)
    if (parsed === undefined) {
      const tail = diagnosticTail(stderr)
      diagnostic =
        `${PREFIX}: the CLI produced no structured result (exit code ${
          outcome.exitCode === null ? `signal ${String(outcome.signal)}` : String(outcome.exitCode)
        })${tail === undefined ? '' : `; stderr: ${tail}`}`
      throw new Error(diagnostic)
    }
    const stopReason = mapStopReason(parsed.status)
    const response =
      typeof parsed.response === 'string' ? parsed.response : ''
    const output =
      response.trim().length === 0
        ? []
        : [{ type: 'text', text: response }]
    lastOutput = output
    if (stopReason === 'completed') {
      return { output, stopReason }
    }
    const facts = [
      `status: ${String(parsed.status)}`,
      outcome.exitCode === null
        ? `signal: ${String(outcome.signal)}`
        : `exit code: ${String(outcome.exitCode)}`,
    ]
    const errorField =
      typeof parsed.error === 'string' ? parsed.error.trim() : ''
    if (errorField.length > 0) {
      facts.push(
        `error: ${errorField.slice(0, DIAGNOSTIC_ERROR_CHARS)}`,
      )
    }
    if (response.trim().length > 0) {
      facts.push(
        `response: ${response.trim().slice(0, DIAGNOSTIC_RESPONSE_CHARS)}`,
      )
    }
    const tail = diagnosticTail(stderr)
    if (tail !== undefined) facts.push(`stderr: ${tail}`)
    diagnostic = `${PREFIX}: Antigravity run did not complete (${facts.join('; ')})`
    return { output, stopReason, diagnostic }
  }

  const runAbort = new AbortController()
  const requestCancel = () => {
    if (runAbort.signal.aborted) return
    runAbort.abort(new Error(`${PREFIX}: run cancelled locally`))
    child.terminate()
  }
  const onAbort = () => {
    requestCancel()
  }
  request.signal.addEventListener('abort', onAbort, { once: true })

  const disposeProcess = async () => {
    child.terminate()
    try {
      await child.waitForExit()
    } catch (error) {
      throw new Error(
        `${PREFIX}: teardown failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
    await child.done.catch(() => {})
  }

  const result = settleRunResult({
    attempt,
    collectOutput: () => lastOutput,
    collectDiagnostic: () => diagnostic,
    cancelled: () => runAbort.signal.aborted,
    onError: spec.onError,
    signal: request.signal,
    onAbort,
  })

  return subprocessRunHandle({
    id: brandString(randomUUID()),
    result,
    signal: request.signal,
    onAbort,
    requestCancel,
    teardown: disposeProcess,
  })
}
