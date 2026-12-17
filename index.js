/**
 * Profile-named Google Antigravity one-shot subagent provider. Every accepted
 * run starts a fresh official Antigravity CLI in headless print mode inside
 * the delegating Session's workspace and returns its structured result as the
 * child's final answer.
 *
 * The integration stays inside the Google Antigravity Additional Terms of
 * Service: the unmodified Antigravity harness runs through its supported
 * headless CLI interface, called as a subagent from another harness. No
 * credential is extracted, and the harness is never repurposed as a raw model
 * proxy for the parent agent loop.
 *
 * @module dsh-subagent-antigravity-safe
 */

import z from '@deepseek-ai/schemastery'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import {
  assertPositiveFinite,
  assertUsableCwd,
  NO_START_CAPABILITIES,
} from '@deepseek-ai/dsh-subagent'
import {
  ANTIGRAVITY_EFFORTS,
  ANTIGRAVITY_MODES,
  DEFAULT_DISPOSE_GRACE_MS,
  PREFIX,
  startAntigravityRun,
} from './run.js'

export const name = 'subagent-antigravity-safe'
export const inject = ['subagents', 'subprocess']

const DEFAULT_PROVIDER_NAME = 'antigravity'
const DEFAULT_COMMAND = 'agy'

/** Deployment-owned model, effort, agent, mode, permission, timeout, environment, and process-release settings. */
export const Config = z.object({
  /** Provider name on `ctx.subagents` (default `antigravity`). */
  providerName: z.string().min(1).default(DEFAULT_PROVIDER_NAME),
  /** Antigravity CLI executable (default `agy`). */
  command: z.string().min(1).default(DEFAULT_COMMAND),
  /** Native Antigravity model fixed for this instance; omitted to inherit Antigravity settings. */
  model: z.string().min(1),
  /** Native reasoning effort fixed for this instance; omitted to inherit Antigravity settings. */
  effort: z.union([...ANTIGRAVITY_EFFORTS]),
  /** Native agent fixed for this instance; omitted to inherit Antigravity settings. */
  agent: z.string().min(1),
  /** Native execution mode fixed for this instance; omitted to inherit Antigravity settings. */
  mode: z.union([...ANTIGRAVITY_MODES]),
  /** Auto-approve native tool permission requests without prompting. */
  skipPermissions: z.boolean().default(false),
  /** Print-mode time limit in seconds; `0` waits until the turn completes. */
  printTimeoutSeconds: z.number().min(0).default(0),
  /** Explicit environment entries layered over the subprocess seam's credential-scrubbed parent environment. */
  env: z.dict(z.string()).default({}),
  /** Grace in milliseconds between CLI termination tiers. */
  disposeGraceMs: z.number().default(DEFAULT_DISPOSE_GRACE_MS),
})

class AntigravityProvider {
  capabilities = NO_START_CAPABILITIES
  inheritsParentContext = false

  constructor(name, ctx, config) {
    this.name = name
    this.ctx = ctx
    this.config = config
  }

  async start(request) {
    let cwd
    try {
      cwd = assertUsableCwd(PREFIX, 'child cwd', request.cwd)
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error(
          `${PREFIX}: request was aborted before CLI startup`,
        )
      }
      throw error
    }
    const spec = {
      cwd,
      command: this.config.command,
      ...this.config.model === undefined ? {} : { model: this.config.model },
      ...this.config.effort === undefined ? {} : { effort: this.config.effort },
      ...this.config.agent === undefined ? {} : { agent: this.config.agent },
      ...this.config.mode === undefined ? {} : { mode: this.config.mode },
      skipPermissions: this.config.skipPermissions,
      printTimeoutSeconds: this.config.printTimeoutSeconds,
      env: this.config.env,
      disposeGraceMs: this.config.disposeGraceMs,
      spawn: (spawnSpec) => this.ctx.subprocess.spawn(spawnSpec),
      onError: (error, stopReason) => {
        this.ctx.logger.warn(
          `${PREFIX} "${this.name}": child run failed (${stopReason}): ${error.message}`,
        )
      },
    }
    return startAntigravityRun(request, spec)
  }
}

/**
 * Register one Profile-named Antigravity provider.
 * @param ctx - context carrying shared subagent and subprocess services.
 * @param config - registry name, CLI command, optional model/effort/agent/mode, permission, timeout, child environment, and disposal grace.
 */
export function apply(ctx, config) {
  const resolved = {
    providerName: config.providerName ?? DEFAULT_PROVIDER_NAME,
    command: config.command ?? DEFAULT_COMMAND,
    ...config.model === undefined ? {} : { model: config.model },
    ...config.effort === undefined ? {} : { effort: config.effort },
    ...config.agent === undefined ? {} : { agent: config.agent },
    ...config.mode === undefined ? {} : { mode: config.mode },
    skipPermissions: config.skipPermissions ?? false,
    printTimeoutSeconds: config.printTimeoutSeconds ?? 0,
    env: config.env ?? {},
    disposeGraceMs: config.disposeGraceMs ?? DEFAULT_DISPOSE_GRACE_MS,
  }
  assertPositiveFinite(PREFIX, 'disposeGraceMs', resolved.disposeGraceMs)
  if (resolved.disposeGraceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `${PREFIX}: disposeGraceMs must be no greater than ${MAX_TIMER_DELAY_MS}`,
    )
  }
  ctx.subagents.registerProvider(
    new AntigravityProvider(resolved.providerName, ctx, resolved),
  )
}
