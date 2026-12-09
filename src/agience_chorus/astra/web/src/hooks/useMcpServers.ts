import { useCallback, useSyncExternalStore } from 'react';
import { listAllMCPServers, type MCPServerInfo } from '@/api/mcp';

/** The MCP servers the signed-in person can use, keyed by server, and why they could not load. */
export interface McpServers {
  infos: Record<string, MCPServerInfo>;
  /** Set when the list could not be loaded; an empty `infos` with no error means none exist. */
  error: Error | null;
  loading: boolean;
  /** Load the list again, for a retry after an error. */
  reload: () => void;
}

interface Snapshot {
  infos: Record<string, MCPServerInfo>;
  error: Error | null;
  loading: boolean;
  loaded: boolean;
}

const EMPTY: Snapshot = { infos: {}, error: null, loading: false, loaded: false };

// One list for the whole page: every reader shares the one request and the one answer. Access is
// decided by the person's token on each source, not by the workspace, so a workspace change does
// not load it again.
let snapshot: Snapshot = EMPTY;
let inFlight: Promise<void> | null = null;
const listeners = new Map<number, () => void>();
let nextListener = 0;

function publish(next: Snapshot) {
  snapshot = next;
  listeners.forEach((notify) => notify());
}

function load(): Promise<void> {
  if (inFlight) return inFlight;
  publish({ ...snapshot, loading: true });
  inFlight = listAllMCPServers()
    .then((list) => {
      const infos: Record<string, MCPServerInfo> = {};
      list.forEach((info) => {
        infos[info.server] = info;
      });
      publish({ infos, error: null, loading: false, loaded: true });
    })
    .catch((err: unknown) => {
      const error = err instanceof Error ? err : new Error(String(err));
      publish({ infos: {}, error, loading: false, loaded: true });
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function subscribe(notify: () => void) {
  const id = nextListener++;
  listeners.set(id, notify);
  if (!snapshot.loaded && !inFlight) void load();
  return () => {
    listeners.delete(id);
  };
}

const read = () => snapshot;

/** Drops the held list, so the next reader loads it again; tests call it between cases. */
export function forgetMcpServers() {
  inFlight = null;
  snapshot = EMPTY;
}

/** The MCP server list, loaded once for the page and shared by every caller. */
export function useMcpServers(): McpServers {
  const { infos, error, loading } = useSyncExternalStore(subscribe, read, read);
  const reload = useCallback(() => {
    void load();
  }, []);
  return { infos, error, loading, reload };
}
