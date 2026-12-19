import { useEffect, useMemo, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { Markdown } from 'tiptap-markdown';
import { normalizeContentType } from '@/utils/content-type';
import { mediaKindOf } from '@/registry/content-types';

/** Lightweight read-only markdown renderer via TipTap — no dark-mode CSS side-effects. */
function MarkdownRenderer({ content }: { content: string }) {
  const editor = useEditor({
    extensions: [StarterKit, TableKit.configure({ table: { resizable: false } }), Markdown],
    content,
    editable: false,
    immediatelyRender: false,
  });
  return <EditorContent editor={editor} className="prose prose-sm max-w-none text-gray-900 prose-table:block prose-table:overflow-x-auto" />;
}

interface ContentRendererProps {
  content: string;
  mime?: string;
  filename?: string;
  uri?: string;
  /** Set when the content could not be reached (its signed URL was refused): shown as an error. */
  error?: string;
}

function ContentError({ message }: { message: string }) {
  return <p role="alert" className="text-sm text-red-700">{message}</p>;
}

/**
 * ContentRenderer - Renders artifact content based on MIME type, filename
 * extension, or (as a fallback) the content's own structure.
 *
 * Media types (image/video/audio/pdf, as the type registry resolves the MIME type) with an
 * absolute http(s) or `blob:` URI render as embedded media. Everything else renders as text: JSON, JavaScript,
 * Python, XML, and YAML render as labeled code blocks, markdown renders
 * via the TipTap-based MarkdownRenderer, and unrecognized types fall back
 * to plain text. When content is empty and a URI is provided for a
 * non-media type, the text is fetched from that URI; a response that is not ok shows an error,
 * never the error page's body as the artifact's text.
 */
export function ContentRenderer({ content, mime, filename, uri, error }: ContentRendererProps) {
  const normalizedMime = useMemo(() => normalizeContentType(mime), [mime]);

  const mediaUrl = useMemo(() => {
    const candidate = typeof uri === 'string' && uri.trim() ? uri.trim() : '';
    if (!candidate) return undefined;
    // Only absolute URLs are embedded: http(s), or a `blob:` URL holding bytes already read.
    if (/^(https?:\/\/|blob:)/i.test(candidate)) return candidate;
    return undefined;
  }, [uri]);

  // The media kind the registry gives this MIME type (image/video/audio/pdf), embedded as such.
  // Everything else is treated as text and fetched from the URI when content is empty.
  const mediaKind = useMemo(() => mediaKindOf(normalizedMime), [normalizedMime]);
  const isMediaType = mediaKind !== undefined;

  // When content is empty and a URI is provided for a non-media type, fetch the text.
  const [uriFetchedContent, setUriFetchedContent] = useState<string | undefined>(undefined);
  const [fetchError, setFetchError] = useState<string | undefined>(undefined);
  useEffect(() => {
    setFetchError(undefined);
    if (!mediaUrl || isMediaType || content) {
      setUriFetchedContent(undefined);
      return;
    }
    let cancelled = false;
    fetch(mediaUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`The content could not be loaded (${r.status}).`);
        return r.text();
      })
      .then((text) => { if (!cancelled) setUriFetchedContent(text); })
      .catch((err: unknown) => {
        if (cancelled) return;
        setUriFetchedContent(undefined);
        setFetchError(err instanceof Error && err.message.startsWith('The content')
          ? err.message : 'The content could not be loaded.');
      });
    return () => { cancelled = true; };
  }, [mediaUrl, isMediaType, content]);

  const effectiveContent = uriFetchedContent ?? content;

  const mediaNode = useMemo(() => {
    if (!mediaUrl || !mediaKind) return null;

    if (mediaKind === 'pdf') {
      return (
        <div className="w-full">
          <iframe
            src={mediaUrl}
            // The URL is the artifact's, not ours: whatever it serves gets no scripts, forms,
            // popups, or top-level navigation.
            sandbox=""
            title={filename ?? 'PDF'}
            className="w-full h-[70vh] rounded border border-gray-200"
          />
        </div>
      );
    }

    if (mediaKind === 'video') {
      return (
        <video
          src={mediaUrl}
          controls
          className="w-full max-h-[70vh] rounded border border-gray-200 bg-black"
        />
      );
    }

    if (mediaKind === 'audio') {
      return (
        <audio
          src={mediaUrl}
          controls
          className="w-full"
        />
      );
    }

    if (mediaKind === 'image') {
      return (
        <img
          src={mediaUrl}
          alt={filename ?? 'Image'}
          className="max-w-full max-h-[70vh] rounded border border-gray-200 object-contain"
        />
      );
    }

    return null;
  }, [mediaUrl, mediaKind, filename]);

  const contentType = useMemo(() => {
    // Determine content type from MIME or filename.
    // Only match base MIME types (e.g. application/json), not structured
    // suffixes like +json which appear in vendor types such as
    // application/vnd.agience.agent+json — those are plain-text content
    // that should not be rendered as code blocks.
    if (normalizedMime) {
      if (normalizedMime === 'application/json' || normalizedMime === 'text/json') return 'json';
      if (normalizedMime.includes('javascript')) return 'javascript';
      if (normalizedMime.includes('python')) return 'python';
      if (normalizedMime.includes('xml') || normalizedMime.includes('html')) return 'xml';
      if (normalizedMime.includes('markdown')) return 'markdown';
    }
    
    if (filename) {
      const ext = filename.split('.').pop()?.toLowerCase();
      if (ext === 'json') return 'json';
      if (ext === 'js' || ext === 'jsx' || ext === 'ts' || ext === 'tsx') return 'javascript';
      if (ext === 'py') return 'python';
      if (ext === 'xml' || ext === 'html') return 'xml';
      if (ext === 'md' || ext === 'markdown') return 'markdown';
      if (ext === 'yaml' || ext === 'yml') return 'yaml';
    }
    
    // Try to detect JSON from content
    if (effectiveContent.trim().startsWith('{') || effectiveContent.trim().startsWith('[')) {
      try {
        JSON.parse(effectiveContent);
        return 'json';
      } catch {
        // Not JSON
      }
    }
    
    return 'text';
  }, [effectiveContent, normalizedMime, filename]);

  // Format JSON with proper indentation
  const formattedContent = useMemo(() => {
    if (contentType === 'json') {
      try {
        const parsed = JSON.parse(effectiveContent);
        return JSON.stringify(parsed, null, 2);
      } catch {
        return effectiveContent;
      }
    }
    return effectiveContent;
  }, [effectiveContent, contentType]);

  // Basic syntax highlighting via CSS classes
  const renderWithSyntax = () => {
    if (contentType === 'json') {
      return (
        <pre className="text-sm font-mono text-gray-800 whitespace-pre-wrap overflow-x-auto">
          <code className="language-json">{formattedContent}</code>
        </pre>
      );
    }

    if (contentType === 'javascript' || contentType === 'python' || contentType === 'xml' || contentType === 'yaml') {
      return (
        <pre className="text-sm font-mono text-gray-800 whitespace-pre-wrap overflow-x-auto">
          <code className={`language-${contentType}`}>{effectiveContent}</code>
        </pre>
      );
    }

    if (contentType === 'markdown') {
      return <MarkdownRenderer content={effectiveContent} />;
    }

    // Plain text
    return (
      <pre className="text-sm text-gray-800 whitespace-pre-wrap">
        {effectiveContent}
      </pre>
    );
  };

  return (
    <div className="prose prose-sm max-w-none prose-pre:bg-transparent prose-pre:p-0">
      {error || fetchError ? <ContentError message={(error || fetchError) as string} />
        : mediaNode ? mediaNode : effectiveContent ? renderWithSyntax() : (
        <p className="text-sm text-gray-400 italic">(No content)</p>
      )}
    </div>
  );
}
