/**
 * Create on the phone: Camera, Paste, File and Voice make an artifact from what the phone holds, and
 * below them the types the person can make here, from the content type registry. Every one lands in
 * the open workspace through the same path as the browser's upload and New, and opens full screen.
 */
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { useWorkspace } from '../hooks/useWorkspace';
import { useWorkspaces } from '../hooks/useWorkspaces';
import { useUploadFiles } from '../hooks/useUploadFiles';
import { getCreatableTypes } from '../registry/content-types';
import type { Artifact } from '../context/workspace/workspace.types';
import { PHONE } from './TabBar';

/** What the clipboard holds, as files: its images and files as they are, else its text. */
async function clipboardFiles(): Promise<File[]> {
  const clip = navigator.clipboard;
  if (clip?.read) {
    try {
      const files: File[] = [];
      for (const item of await clip.read()) {
        const type = item.types.find((t) => t !== 'text/html');
        if (!type) continue;
        const blob = await item.getType(type);
        const ext = type.split('/')[1]?.split(/[+;]/)[0] || 'bin';
        files.push(new File([blob], `Pasted.${type === 'text/plain' ? 'txt' : ext}`, { type }));
      }
      if (files.length) return files;
    } catch { /* a browser that will not read items still reads text */ }
  }
  const text = clip?.readText ? await clip.readText() : '';
  return text ? [new File([text], 'Pasted text.txt', { type: 'text/plain' })] : [];
}

function Operator({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed}
            className="flex min-h-[76px] flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl text-[13px] font-medium"
            style={{ background: pressed ? '#EDE4FF' : PHONE.wash, color: PHONE.ink }}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={PHONE.accent} strokeWidth="1.8"
           strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
      {label}
    </button>
  );
}

export default function CreateTab({ onOpen }: { onOpen: (a: Artifact) => void }) {
  const { activeWorkspace, activeWorkspaceId } = useWorkspaces();
  const { artifacts, createArtifact } = useWorkspace();
  const upload = useUploadFiles(activeWorkspaceId);
  const camera = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const latest = useRef(artifacts);
  latest.current = artifacts;
  const name = activeWorkspace?.name || 'Workspace';

  const add = async (files: File[]) => {
    if (!files.length) return;
    const ids = await upload(files, latest.current.length);
    const made = ids[0] ? latest.current.find((a) => a.id === ids[0]) : undefined;
    if (made) onOpen(made);
  };

  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    void add(files);
  };

  const paste = async () => {
    try {
      const files = await clipboardFiles();
      if (files.length) await add(files);
      else toast.message('The clipboard is empty.');
    } catch {
      toast.error('This browser would not share the clipboard.');
    }
  };

  const voice = async () => {
    if (recorder.current) { recorder.current.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        setRecording(false);
        const type = rec.mimeType || 'audio/webm';
        void add([new File(parts, `Voice note.${type.split('/')[1]?.split(';')[0] || 'webm'}`, { type })]);
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      toast.error('This browser would not share the microphone.');
    }
  };

  const make = async (contentType: string) => {
    // Sent untitled: Mantle names it after its type, numbered against the others beside it.
    const made = await createArtifact({ content_type: contentType, content: '' });
    if (made) onOpen(made);
  };

  return (
    <>
      <header className="px-4 pb-3.5 pt-5 text-[22px] font-bold" style={{ color: PHONE.ink }}>Create in {name}</header>
      <div className="flex gap-2.5 px-4 pb-3.5">
        <Operator label="Camera" onClick={() => camera.current?.click()}>
          <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
        </Operator>
        <Operator label="Paste" onClick={() => void paste()}>
          <rect x="6" y="4" width="12" height="17" rx="2" /><path d="M9 4h6v3H9z" />
        </Operator>
        <Operator label="File" onClick={() => file.current?.click()}>
          <path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" />
        </Operator>
        <Operator label={recording ? 'Stop' : 'Voice'} pressed={recording} onClick={() => void voice()}>
          <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </Operator>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={picked} data-testid="camera-input" />
      <input ref={file} type="file" multiple hidden onChange={picked} data-testid="file-input" />
      <div className="px-4 pb-1 pt-1 text-[13px] font-semibold" style={{ color: PHONE.muted }}>Types you can make here</div>
      <main className="flex flex-col px-4 pb-4">
        {getCreatableTypes().map((t) => (
          <button key={t.id} type="button" onClick={() => void make(t.content_type)}
                  className="flex min-h-[56px] w-full items-center gap-3.5 text-left text-base font-medium" style={{ color: PHONE.ink }}>
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl" style={{ background: `${t.color}22` }} aria-hidden="true">
              <t.icon style={{ color: t.color }} size={20} />
            </span>
            {t.label}
          </button>
        ))}
      </main>
    </>
  );
}
