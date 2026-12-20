/**
 * Arming a timer: the one way every surface arms one (a timer artifact's own view through its host,
 * a source connected from the app). A timer runs on a job grant the person approves at Origin, over
 * what the timer reaches and nothing else, never its workspace. Lumen names what it needs to read,
 * this reads it in the person's own session, Lumen answers what the timer reaches, the person
 * confirms those items and approves the grant at Origin, and Lumen is handed the grant's id. No key
 * is issued and none passes through here.
 */
import type { Artifact } from '@/context/workspace/workspace.types';
import { getArtifact, listLinks } from '@/api/artifacts';
import { reachTitles } from '@/api/itemTitles';
import { proxyToolCall } from '@/api/mcp';
import { notIn, textEntries } from '@/display-state/lists';
import { safeParseArtifactContext } from '@/utils/artifactContext';
import { keepJobKey } from '@/auth/custody';

/** The person did not confirm arming the timer; nothing was granted. */
export class TimerNotArmed extends Error {
  constructor() { super('You did not arm the timer'); }
}

/** Arm `timer`, titled `title`, once `confirm` agrees to the titles of what it reaches. Answers the
 *  grant's id and what it reaches; throws `TimerNotArmed` when the person does not confirm, and an
 *  error saying why when Lumen cannot say what the timer reaches, the approval fails, the person
 *  does not let the operator's hosted node hold the timer's key (`allowHosted`, asked only there) or
 *  Lumen does not arm it. */
export async function armTimer(
  timer: Artifact,
  title: string,
  confirm: (titles: string[]) => Promise<boolean>,
  allowHosted: () => Promise<boolean> = async () => false,
): Promise<{ grantId: string; resources: string[] }> {
  // Only the timer's own chain is read (the timer, its target, the transforms its steps name),
  // each found here from what was read before, and only the field Lumen parses (`timer`, `run`):
  // a need for anything else reads nothing and arms nothing.
  const timerKey = String(timer.id ?? '');
  const contexts: Record<string, Record<string, unknown>> = {};
  const chain = (): Set<string> => {
    const ids = new Set<string>([timerKey]);
    const spec = (contexts[timerKey]?.timer ?? {}) as { target?: { artifact_id?: unknown } };
    const target = spec.target?.artifact_id;
    if (typeof target === 'string' && target) {
      ids.add(target);
      const steps = ((contexts[target]?.run ?? {}) as { steps?: unknown }).steps;
      for (const step of Array.isArray(steps) ? steps : []) {
        const s = (step ?? {}) as { transform_id?: unknown; operator_id?: unknown };
        if (typeof s.transform_id === 'string' && s.transform_id && !s.operator_id) ids.add(s.transform_id);
      }
    }
    return ids;
  };
  let reach: { resources?: unknown; error?: unknown; need?: unknown } = {};
  for (let round = 0; round < 4; round++) {
    const target = ((contexts[timerKey]?.timer ?? {}) as { target?: { artifact_id?: unknown } }).target?.artifact_id;
    const links = typeof target === 'string' && target ? await listLinks(target).catch(() => ({})) : {};
    const answer = await proxyToolCall('timer_reach', { timer_id: timer.id, contexts, links }, 'lumen');
    reach = JSON.parse(answer.content?.[0]?.text ?? '{}') as typeof reach;
    const need = notIn(textEntries(reach.need), Object.keys(contexts));
    if (need.length === 0) break;
    const allowed = chain();
    const outside = need.find((id) => !allowed.has(id));
    if (outside) {
      reach = { error: `Lumen asked to read ${outside}, which this timer does not run; nothing was granted` };
      break;
    }
    for (const id of need) {
      const doc = id === timerKey ? timer : await getArtifact(id);
      const ctxOf = safeParseArtifactContext(doc.context) as Record<string, unknown>;
      // A run block where the runner finds it: on the card, or under `transform` or `order`.
      const nested = (k: string) => ((ctxOf[k] ?? {}) as { run?: unknown }).run;
      contexts[id] = id === timerKey ? { timer: ctxOf.timer }
        : { run: ctxOf.run ?? nested('transform') ?? nested('order') };
    }
  }
  const resources = textEntries(reach.resources);
  if (!timerKey || !resources.includes(timerKey)) {
    throw new Error(typeof reach.error === 'string' ? reach.error : 'Lumen could not say what this timer reaches');
  }
  if (!await confirm(await reachTitles(resources, { [timerKey]: title }))) throw new TimerNotArmed();
  const { approveTimerAtOrigin } = await import('@/api/jobGrants');
  const grantId = await approveTimerAtOrigin(timerKey, resources, title);
  if (!await keepJobKey(grantId, allowHosted)) {
    throw new Error('You did not allow the server to hold the timer\'s key, so it is not armed. The job '
      + 'grant you approved can be stopped from Origin\'s Passkeys page.');
  }
  const armedAnswer = await proxyToolCall('arm_timer', { timer_id: timerKey, job_grant: grantId }, 'lumen');
  const armed = JSON.parse(armedAnswer.content?.[0]?.text ?? '{}') as { armed?: boolean; error?: string };
  if (!armed.armed) {
    throw new Error(`${armed.error ?? 'Lumen did not arm it'}. The job grant you approved can be stopped `
      + 'from Origin\'s Passkeys page.');
  }
  return { grantId, resources };
}
