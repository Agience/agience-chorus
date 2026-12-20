/**
 * A job approved at Origin gets its own key at Mantle (architecture §61, Unattended work): right
 * after the approval the app sends the grant's id to `/custody/job`. A node whose keys are not in the
 * person's custody, or whose person's key is not open, answers 409 and the job goes on as before. The
 * operator's hosted node answers 403 until the person allows it to hold the job's key: the app asks
 * once, and a job the person does not allow there is neither armed nor run.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';

const proxyToolCall = vi.fn();
vi.mock('../mcp', () => ({ proxyToolCall: (...a: unknown[]) => proxyToolCall(...a) }));
vi.mock('../artifacts', () => ({ listLinks: async () => ({}), getArtifact: async (id: string) => ({ id, context: '{}' }) }));
vi.mock('../itemTitles', () => ({ reachTitles: async (ids: string[]) => ids }));
vi.mock('../jobGrants', () => ({
  approveTimerAtOrigin: async () => 'jg-1',
  approveRunAtOrigin: async () => ({ job: 'lumen.run.wf-1.ab', grantId: 'jg-2' }),
}));
const posted: Array<[string, unknown]> = [];
let answers: Array<() => unknown> = [];
vi.mock('../api', () => ({
  post: async (url: string, body: unknown) => {
    posted.push([url, body]);
    return (answers.shift() ?? (() => ({})))();
  },
}));

import { armTimer } from '../armTimer';
import { runWorkflowNow } from '../runNow';

const said = (answer: object) => ({ content: [{ type: 'text', text: JSON.stringify(answer) }] });
const refuse = (status: number, detail: string) => () => {
  throw new axios.AxiosError(detail, String(status), undefined, undefined,
    { status, data: { detail }, statusText: '', headers: {}, config: {} as never });
};
const HOSTED = "this is the operator's hosted node: a job's key is held here only with your approval";
const timer = { id: 't1', context: '{}' } as never;
const yes = async () => true;

beforeEach(() => {
  posted.length = 0;
  answers = [];
  proxyToolCall.mockReset();
});

function arming() {
  proxyToolCall
    .mockResolvedValueOnce(said({ resources: ['t1', 'wf-1'], need: [] }))
    .mockResolvedValueOnce(said({ armed: true }));
}

describe('an approved job gets its own key', () => {
  it("sends the grant's id to Mantle right after the approval, before Lumen arms it", async () => {
    arming();
    await expect(armTimer(timer, 'Digest', yes, yes)).resolves.toEqual({ grantId: 'jg-1', resources: ['t1', 'wf-1'] });
    expect(posted).toEqual([['/custody/job', { job_grant: 'jg-1', approve_hosted: false }]]);
    expect(proxyToolCall.mock.calls[1][0]).toBe('arm_timer');
  });

  it('a 409 changes nothing: the timer is armed as before', async () => {
    arming();
    answers = [refuse(409, 'your key is not open here')];
    const allow = vi.fn(yes);
    await expect(armTimer(timer, 'Digest', yes, allow)).resolves.toMatchObject({ grantId: 'jg-1' });
    expect(allow).not.toHaveBeenCalled();
    expect(posted).toHaveLength(1);
  });

  it('on the hosted node it asks once, and with the person allowing it asks Mantle again', async () => {
    arming();
    answers = [refuse(403, HOSTED)];
    const allow = vi.fn(yes);
    await armTimer(timer, 'Digest', yes, allow);
    expect(allow).toHaveBeenCalledTimes(1);
    expect(posted.map(([, body]) => body)).toEqual([
      { job_grant: 'jg-1', approve_hosted: false }, { job_grant: 'jg-1', approve_hosted: true }]);
    expect(proxyToolCall.mock.calls[1][0]).toBe('arm_timer');
  });

  it("on the hosted node with the person's key not open, the 409 after their answer changes nothing", async () => {
    arming();
    answers = [refuse(403, HOSTED), refuse(409, 'your key is not open here')];
    await expect(armTimer(timer, 'Digest', yes, yes)).resolves.toMatchObject({ grantId: 'jg-1' });
    expect(posted).toHaveLength(2);
  });

  it('a person who does not allow it there: the timer is not armed and the workflow does not run', async () => {
    arming();
    answers = [refuse(403, HOSTED)];
    await expect(armTimer(timer, 'Digest', yes, async () => false)).rejects.toThrow(/You did not allow the server .* so it is not armed/);
    expect(proxyToolCall).toHaveBeenCalledTimes(1);
    expect(posted).toHaveLength(1);

    proxyToolCall.mockReset();
    proxyToolCall.mockResolvedValueOnce(said({ resources: ['wf-1'] }));
    answers = [refuse(403, HOSTED)];
    await expect(runWorkflowNow('wf-1', { title: 'Flow' }, yes, async () => false)).rejects.toThrow(/You did not allow the server .* so it did not run/);
    expect(proxyToolCall).toHaveBeenCalledTimes(1);
  });

  it("a run sends its one-run grant's id, then runs", async () => {
    proxyToolCall.mockResolvedValueOnce(said({ resources: ['wf-1'] })).mockResolvedValueOnce(said({ ran: true }));
    await runWorkflowNow('wf-1', { title: 'Flow' }, yes, yes);
    expect(posted).toEqual([['/custody/job', { job_grant: 'jg-2', approve_hosted: false }]]);
    expect(proxyToolCall.mock.calls[1][0]).toBe('run_workflow_now');
  });

  it('another refusal stops the job, saying why', async () => {
    arming();
    answers = [refuse(403, 'the job grant is not yours')];
    await expect(armTimer(timer, 'Digest', yes, yes)).rejects.toThrow();
    expect(proxyToolCall).toHaveBeenCalledTimes(1);
  });
});
