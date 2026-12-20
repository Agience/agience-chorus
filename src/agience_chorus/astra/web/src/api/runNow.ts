/**
 * A workflow's Run now, the one way every surface runs one (a workflow artifact's own view through
 * its host, the phone's action bar): Lumen says what the run reaches, the person confirms those
 * items, approves this one run at Origin, and Lumen runs it through the gateway on that approval.
 * No surface can run a workflow without the approval at Origin, since this is the only path.
 */
import { listLinks } from '@/api/artifacts';
import { proxyToolCall } from '@/api/mcp';
import { reachTitles } from '@/api/itemTitles';
import { keepJobKey } from '@/auth/custody';

/** The person did not confirm the run; nothing ran. */
export class RunNotConfirmed extends Error {
  constructor() { super('You did not run the workflow'); }
}

/** Run workflow `workflowId` now, with `context` its context, once `confirm` agrees to the titles of
 *  what it reaches. Answers the run's MCP result; throws when it cannot say what the run reaches, when
 *  the person does not confirm (`RunNotConfirmed`), when they do not let the operator's hosted node
 *  hold the run's key (`allowHosted`, asked only there), or when the approval or the run fails. */
export async function runWorkflowNow(
  workflowId: string,
  context: Record<string, unknown>,
  confirm: (titles: string[]) => Promise<boolean>,
  allowHosted: () => Promise<boolean> = async () => false,
): Promise<{ content?: Array<{ type: string; text?: string }>; isError?: boolean }> {
  const links = await listLinks(workflowId).catch(() => ({}));
  const answer = await proxyToolCall('workflow_reach', { workflow_id: workflowId, context, links }, 'lumen');
  const reach = JSON.parse(answer.content?.[0]?.text ?? '{}') as { resources?: unknown; error?: unknown };
  const resources = Array.isArray(reach.resources) ? reach.resources.map(String) : [];
  if (!resources.includes(workflowId)) {
    throw new Error(typeof reach.error === 'string' ? reach.error : 'Lumen could not say what this run reaches');
  }
  const title = String(context.title || 'Workflow');
  if (!await confirm(await reachTitles(resources, { [workflowId]: title }))) throw new RunNotConfirmed();
  const { approveRunAtOrigin } = await import('@/api/jobGrants');
  const { job, grantId } = await approveRunAtOrigin(workflowId, resources, title);
  if (!await keepJobKey(grantId, allowHosted)) {
    throw new Error('You did not allow the server to hold the run\'s key, so it did not run.');
  }
  return proxyToolCall('run_workflow_now', { workflow_id: workflowId, job, job_grant: grantId, context }, 'lumen');
}
