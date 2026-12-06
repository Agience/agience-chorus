// api/stepGrants.ts
//
// Whichever artifact holds a step holds that step's grants (FR-007). A workflow with inline steps
// is itself the holder: it holds Invoke on each operator a step invokes and Read on each item a
// step links. The person makes those grants on their own proof when they save the
// workflow, through their Update on it; Mantle makes each by the ledger's rule. A run's token reaches
// what the workflow holds and nothing else.

import { AuthorityRefused, listGrantsAtOrigin, makeGrant } from './authority';

const LINK = '@link.';

interface Step { operator_id?: unknown; arguments?: unknown }

/** A step grant Origin refused: the item, the action the step needs on it, and why. */
export interface Refusal { id: string; action: string; reason: string }

/** One line per refusal, for the person who saved the workflow. */
export function describeRefusals(refused: Refusal[]): string {
  return refused.map((r) => `${r.id} (${r.action}): ${r.reason}`).join('\n')
}

/** What a workflow's inline steps need it to hold: each item and the one action on it. */
export function stepNeeds(run: unknown, links: Record<string, string>): Array<[string, string]> {
  const steps = ((run ?? {}) as { type?: unknown; steps?: unknown })
  if (steps.type !== 'workflow' || !Array.isArray(steps.steps)) return []
  const out = new Map<string, string>()
  for (const step of steps.steps as Step[]) {
    const op = typeof step?.operator_id === 'string' ? step.operator_id : ''
    if (op) out.set(op, 'invoke')
    for (const value of Object.values((step?.arguments ?? {}) as Record<string, unknown>)) {
      if (typeof value !== 'string' || !value.startsWith(LINK)) continue
      const target = links[value.slice(LINK.length)]
      if (target && !out.has(target)) out.set(target, 'read')
    }
  }
  return [...out.entries()]
}

/** The grants the workflow lacks for its steps, made now. Returns each one refused, with why. */
export async function holdStepGrants(workflowId: string, run: unknown,
                                     links: Record<string, string>): Promise<Refusal[]> {
  const refused: Refusal[] = []
  for (const [resourceId, action] of stepNeeds(run, links)) {
    if (resourceId === workflowId) continue
    const held = await listGrantsAtOrigin(resourceId).catch(() => [])
    if (held.some((g) => {
      const row = g as unknown as Record<string, unknown>
      return g.grantee_type === 'artifact' && g.grantee_id === workflowId && g.state === 'active'
        && row.effect !== 'deny' && Boolean(row[`can_${action}`])
    })) continue
    try {
      await makeGrant(resourceId, { grantee_type: 'artifact', grantee_id: workflowId,
                                    actions: [action] })
    } catch (e) {
      const reason = e instanceof AuthorityRefused ? e.detail
        : e instanceof Error ? e.message : String(e)
      refused.push({ id: resourceId, action, reason })
    }
  }
  return refused
}
