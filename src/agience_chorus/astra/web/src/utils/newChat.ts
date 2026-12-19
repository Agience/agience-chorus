import { CHAT_CONTENT_TYPE } from './content-type';

/** A question as a new chat artifact in a workspace: what the header's and the phone's Ask make. */
export function newChat(question: string, workspaceId: string) {
  const text = question.trim();
  return {
    content: text,
    content_type: CHAT_CONTENT_TYPE,
    context: JSON.stringify({
      type: 'chat',
      title: text.length > 60 ? text.slice(0, 57) + '...' : text,
      content_type: CHAT_CONTENT_TYPE,
      chat: { workspace_id: workspaceId, messages: [{ role: 'user', content: text }] },
    }),
  };
}
