/**
 * More on the phone: a sheet of the artifact's actions, one column, every target 44 px or more. The
 * list is the one the desktop's menu draws (`api/artifactActions`), held to what the phone carries out,
 * then the artifact's operators (`api/drops`), each run on it as a drop.
 */
import type { CardAction } from '@/api/artifactActions';
import type { Operator } from '@/api/drops';
import { PHONE } from './TabBar';

export default function MoreSheet({ title, actions, operators, onAction, onOperator, onClose }: {
  title: string;
  actions: CardAction[];
  operators: Operator[];
  onAction: (id: string) => void;
  onOperator: (operator: Operator) => void;
  onClose: () => void;
}) {
  return (
    <div role="dialog" aria-label={`More for ${title}`} className="fixed inset-0 z-[60] flex flex-col justify-end bg-black/30">
      <div className="max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-t-2xl bg-white px-5 pt-3"
           style={{ color: PHONE.ink, paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between">
          <h2 className="min-w-0 truncate text-[20px] font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl px-4 text-[15px] font-semibold"
                  style={{ color: PHONE.accent }}>Done</button>
        </div>
        <ul className="mt-2 divide-y" style={{ borderColor: PHONE.line }}>
          {actions.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => onAction(String(a.id))}
                      className="flex min-h-[48px] w-full flex-col items-start justify-center py-2 text-left text-base"
                      style={{ color: a.destructive ? '#dc2626' : PHONE.ink }}>
                <span>{a.label}</span>
                {a.hint && <span className="text-[13px]" style={{ color: PHONE.muted }}>{a.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
        {operators.length > 0 && (
          <>
            <h3 className="mt-4 text-[13px] font-semibold uppercase" style={{ color: PHONE.muted }}>Run with</h3>
            <ul className="divide-y" style={{ borderColor: PHONE.line }}>
              {operators.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => onOperator(o)}
                          className="flex min-h-[48px] w-full flex-col items-start justify-center py-2 text-left text-base">
                    <span>{o.title || 'Untitled'}</span>
                    {o.label && <span className="text-[13px]" style={{ color: PHONE.muted }}>{o.label}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
