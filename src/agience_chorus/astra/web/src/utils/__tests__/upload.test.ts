// Tests for upload utility functions
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.mock('../../auth/mantleToken', () => ({ mantleTokenFor: vi.fn(async () => 'for-mantle') }));
import { markUploadFailed, uploadErrorText, uploadWithProgress, withUploadProgress, UPLOAD_ANSWER_MS, UPLOAD_STALL_MS } from '../upload';
import * as workspacesApi from '../../api/workspaces';

// Mock the API
vi.mock('../../api/workspaces', () => ({
  updateUploadStatus: vi.fn(),
}));

interface MockXHR {
  open: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  setRequestHeader: ReturnType<typeof vi.fn>;
  getResponseHeader: ReturnType<typeof vi.fn>;
  upload: {
    onprogress?: (e: ProgressEvent) => void;
  };
  status: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort?: (() => void) | null;
  abort?: ReturnType<typeof vi.fn>;
}

describe('uploadWithProgress', () => {
  let mockXHR: MockXHR;
  
  beforeEach(() => {
    vi.useFakeTimers();
    mockXHR = {
      open: vi.fn(),
      send: vi.fn(),
      setRequestHeader: vi.fn(),
      getResponseHeader: vi.fn(),
      upload: {},
      status: 0,
      onload: null,
      onerror: null,
      abort: vi.fn(),
    };
    
    globalThis.XMLHttpRequest = vi.fn(function() {
      return mockXHR;
    }) as unknown as typeof XMLHttpRequest;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should upload file with progress tracking', async () => {
    const file = new File(['test content'], 'test.txt', { type: 'text/plain' });
    const workspaceId = 'workspace-1';
    const uploadId = 'upload-1';
    const url = 'https://example.com/upload';
    const onProgress = vi.fn();
    
    vi.mocked(workspacesApi.updateUploadStatus).mockResolvedValue({
      id: uploadId,
      context: { upload: { status: 'uploading', progress: 0.5 } }
    } as never);
    mockXHR.status = 200;
    
    const promise = uploadWithProgress(workspaceId, uploadId, url, file, onProgress);
    
    // Simulate progress
    mockXHR.upload.onprogress?.(new ProgressEvent('progress', {
      lengthComputable: true,
      loaded: 50,
      total: 100,
    }));
    
    // Flush any scheduled progress/status work deterministically
    await vi.advanceTimersByTimeAsync(20);
    
    // Complete upload
    if (mockXHR.onload) mockXHR.onload();
    await promise;
    
    expect(onProgress).toHaveBeenCalledWith(0.5);
    expect(workspacesApi.updateUploadStatus).toHaveBeenCalledWith(
      workspaceId,
      uploadId,
      { status: 'uploading', progress: 0.5 }
    );
    expect(mockXHR.setRequestHeader).toHaveBeenCalledWith('Content-Type', 'text/plain');
    expect(mockXHR.setRequestHeader).toHaveBeenCalledWith('Cache-Control', 'private, max-age=31536000, immutable');
  });

  it('should handle upload without progress callback', async () => {
    const file = new File(['test'], 'test.txt');
    const workspaceId = 'workspace-1';
    const uploadId = 'upload-1';
    const url = 'https://example.com/upload';
    
    vi.mocked(workspacesApi.updateUploadStatus).mockResolvedValue({
      id: uploadId,
      context: { upload: { status: 'uploading', progress: 1.0 } }
    } as never);
    mockXHR.status = 201;
    
    const promise = uploadWithProgress(workspaceId, uploadId, url, file);
    
    // Simulate progress
    mockXHR.upload.onprogress?.(new ProgressEvent('progress', {
      lengthComputable: true,
      loaded: 100,
      total: 100,
    }));
    
    // Flush any scheduled progress/status work deterministically
    await vi.advanceTimersByTimeAsync(20);
    
    if (mockXHR.onload) mockXHR.onload();
    await promise;
    
    expect(workspacesApi.updateUploadStatus).toHaveBeenCalled();
  });

  it('should reject on upload failure', async () => {
    const file = new File(['test'], 'test.txt');
    const workspaceId = 'workspace-1';
    const uploadId = 'upload-1';
    const url = 'https://example.com/upload';
    
    mockXHR.status = 403;
    
    const promise = uploadWithProgress(workspaceId, uploadId, url, file);
    
    if (mockXHR.onload) mockXHR.onload();
    
    await expect(promise).rejects.toThrow('PUT 403');
  });

  // ── the bearer ────────────────────────────────────────────────────────────────────────────
  //
  // ⛔ WITHOUT THIS HEADER EVERY PROXIED UPLOAD IS REJECTED, AND NOTHING ELSE HERE NOTICES. The
  // URL used to be a presigned S3 link carrying its own authorization; it is a Mantle route now,
  // and Mantle answers 401 without a token. This is raw XHR, so the axios request interceptor that
  // attaches the header never sees it — measured 2026-09-13, the proxied PUT returned 401 until
  // `upload.ts` set it explicitly.
  //
  // ⚠ THE OTHER ASSERTIONS IN THIS FILE DO NOT COVER IT. They check `Content-Type` and
  // `Cache-Control`, so deleting the Authorization line leaves this suite entirely green while
  // every upload in the product fails. That is the whole reason these two exist.

  it('sends the token for Mantle, because the PUT goes to Mantle and not to a presigned link', async () => {
    localStorage.setItem('access_token', 'a-test-token');
    const file = new File(['x'], 'probe.txt', { type: 'text/plain' });
    mockXHR.status = 200;

    const promise = uploadWithProgress('workspace-1', 'upload-1', 'https://example.com/u', file);
    await vi.waitFor(() => expect(mockXHR.onload).toBeTruthy());   // after the token is issued
    if (mockXHR.onload) mockXHR.onload();
    await promise;

    // The token Origin addresses to Mantle, never the person's own (review 23).
    expect(mockXHR.setRequestHeader).toHaveBeenCalledWith('Authorization', 'Bearer for-mantle');
  });

  it('sends no Authorization header when there is no token, rather than an empty bearer', async () => {
    // `if (token)` is deliberate: `Bearer null` is a malformed credential, and a service that
    // rejects it reports an auth failure rather than the absence of one.
    localStorage.removeItem('access_token');
    const file = new File(['x'], 'probe.txt', { type: 'text/plain' });
    mockXHR.status = 200;

    const promise = uploadWithProgress('workspace-1', 'upload-1', 'https://example.com/u', file);
    if (mockXHR.onload) mockXHR.onload();
    await promise;

    const sent = mockXHR.setRequestHeader.mock.calls.map((c: unknown[]) => c[0]);
    expect(sent).not.toContain('Authorization');
  });
});

describe('withUploadProgress', () => {
  it('sets upload to uploading at the given progress and keeps every other key', () => {
    const ctx = JSON.stringify({ title: 'file.pdf', upload: { status: 'pending', bytes: 10 }, filename: 'file.pdf' });
    const next = JSON.parse(withUploadProgress(ctx, 0.4) as string);
    expect(next).toEqual({
      title: 'file.pdf',
      filename: 'file.pdf',
      upload: { status: 'uploading', bytes: 10, progress: 0.4 },
    });
  });

  it('adds upload when the context has none', () => {
    expect(JSON.parse(withUploadProgress('{"title":"x"}', 1) as string).upload).toEqual({ status: 'uploading', progress: 1 });
  });

  it('returns null for a missing or unparseable context', () => {
    expect(withUploadProgress(undefined, 0.5)).toBeNull();
    expect(withUploadProgress('not json', 0.5)).toBeNull();
    expect(withUploadProgress('[1,2]', 0.5)).toBeNull();
  });
});


// Prod 202612.02.1: an upload whose PUT never answered sat at 'Uploading 0%' for good.
describe('an upload that stops', () => {
  let xhr: MockXHR;
  beforeEach(() => {
    vi.useFakeTimers();
    xhr = {
      open: vi.fn(), send: vi.fn(), setRequestHeader: vi.fn(), getResponseHeader: vi.fn(),
      upload: {}, status: 0, onload: null, onerror: null, onabort: null,
    };
    xhr.abort = vi.fn(() => xhr.onabort?.());
    globalThis.XMLHttpRequest = vi.fn(function() { return xhr; }) as unknown as typeof XMLHttpRequest;
    vi.mocked(workspacesApi.updateUploadStatus).mockResolvedValue({} as never);
  });
  afterEach(() => vi.useRealTimers());

  // Starts the upload and lets it reach `send`; the promise it gives settles to 'resolved' or
  // the error's message.
  const start = async () => {
    const done = uploadWithProgress('w', 'u', 'https://m/artifacts/u/content', new File(['x'], 'x.png'));
    const settled = done.then(() => 'resolved', (e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(0);
    expect(xhr.send).toHaveBeenCalled();
    return { settled };
  };

  it('fails once it has sent nothing for the stall time', async () => {
    const { settled } = await start();
    await vi.advanceTimersByTimeAsync(UPLOAD_STALL_MS + 1);
    expect(await settled).toBe('the upload stopped sending');
    expect(xhr.abort).toHaveBeenCalled();
  });

  it('waits longer for the answer once every byte is sent', async () => {
    const { settled } = await start();
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 1 } as ProgressEvent);
    await vi.advanceTimersByTimeAsync(UPLOAD_STALL_MS + 1);
    expect(xhr.abort).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(UPLOAD_ANSWER_MS);
    expect(await settled).toBe('Mantle did not answer the upload');
  });

  it('an answer in time settles it and stops the watch', async () => {
    const { settled } = await start();
    xhr.status = 200;
    xhr.onload?.();
    expect(await settled).toBe('resolved');
    await vi.advanceTimersByTimeAsync(UPLOAD_ANSWER_MS * 2);
    expect(xhr.abort).not.toHaveBeenCalled();
  });
});

describe('a failed upload is shown as failed', () => {
  it("takes the server's answer when it has one", async () => {
    const patch = vi.fn();
    vi.mocked(workspacesApi.updateUploadStatus).mockResolvedValue({ id: 'u', context: '{"upload":{"status":"failed"}}' } as never);
    await markUploadFailed('w', 'u', '{"title":"t"}', patch);
    expect(patch).toHaveBeenCalledWith({ id: 'u', context: '{"upload":{"status":"failed"}}' });
  });

  it('marks the card failed itself when the server cannot be told', async () => {
    const patch = vi.fn();
    vi.mocked(workspacesApi.updateUploadStatus).mockRejectedValue(new Error('offline'));
    await markUploadFailed('w', 'u', '{"title":"t","upload":{"status":"initiated","progress":0}}', patch);
    const ctx = JSON.parse(patch.mock.calls[0][0].context);
    expect(ctx.upload.status).toBe('failed');
    expect(ctx.title).toBe('t');
  });

  it("says the server's reason in words", () => {
    expect(uploadErrorText({ response: { data: { detail: 'Upload refused: too large' } } })).toBe('Upload refused: too large');
    expect(uploadErrorText(new Error('PUT 500'))).toBe('PUT 500');
    expect(uploadErrorText(undefined)).toBe('Unknown error');
  });
});
