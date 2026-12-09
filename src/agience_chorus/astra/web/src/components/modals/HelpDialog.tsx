import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { PRODUCT_NOUN } from '@/product/copy';
import { GLOSSARY_ENTRIES } from '@/product/help/glossary';
import { useShortcuts } from '@/context/shortcuts/useShortcuts';
import { formatShortcutCombo } from '@/context/shortcuts/shortcut-utils';
import { article, FEEDBACK_HREF, GET_STARTED_STEPS } from './helpContent';
import { keyList } from '@/display-state/lists';

type HelpDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: 'start' | 'glossary' | 'shortcuts';
};

export default function HelpDialog({ isOpen, onClose, defaultTab = 'start' }: HelpDialogProps) {
  const [tab, setTab] = useState<string>(defaultTab);
  const { groups, openDialog: openShortcutDialog, isDialogOpen: shortcutsOpen } = useShortcuts();
  // Help opens on its default tab each time, not on the tab it was closed on.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setTab(defaultTab);
  }
  // The shortcuts panel is its own dialog over Help, so its close gives focus back to the button
  // that opened it, inside Help, rather than to the page behind both.
  const panelButton = useRef<HTMLButtonElement>(null);
  const panelFromHelp = useRef(false);
  useEffect(() => {
    if (shortcutsOpen || !panelFromHelp.current) return;
    panelFromHelp.current = false;
    const t = setTimeout(() => panelButton.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [shortcutsOpen]);

  const nounLower = PRODUCT_NOUN.singular.toLowerCase();

  const shortcutHint = useMemo(() => {
    const combos = [formatShortcutCombo('?'), formatShortcutCombo('mod+/')];
    // Render as simple text: "?" or "Ctrl + /"
    const pretty = keyList(combos.map((parts) => parts.join(' + ')));
    return pretty.length ? pretty.join(' or ') : '?';
  }, []);

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Help</DialogTitle>
          <DialogDescription>
            Getting started, definitions and shortcuts for working with {PRODUCT_NOUN.plural.toLowerCase()}.{' '}
            <a href={FEEDBACK_HREF} className="font-medium text-primary hover:underline">Send feedback</a>
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="start">Get started</TabsTrigger>
            <TabsTrigger value="glossary">Glossary</TabsTrigger>
            <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
          </TabsList>

          <TabsContent value="start">
            <ol className="mt-3 space-y-3">
              {GET_STARTED_STEPS.map((step, i) => (
                <li key={step.title} className="rounded-lg border border-gray-200 p-4">
                  <h3 className="text-base font-semibold text-foreground">{i + 1}. {step.title}</h3>
                  <p className="text-sm text-muted-foreground mt-1">{step.body}</p>
                </li>
              ))}
            </ol>
          </TabsContent>

          <TabsContent value="glossary">
            <div className="mt-3">
              <p className="text-sm text-muted-foreground">
                Everything in Agience is {article(nounLower)} {nounLower}. Its type, tags and evidence say what kind it is: a decision, an action, a claim.
              </p>

              <Separator className="my-4" />

              <div className="max-h-[60vh] overflow-y-auto pr-1">
                <ul className="space-y-4">
                  {GLOSSARY_ENTRIES.map((entry) => (
                    <li key={entry.id} className="rounded-lg border border-gray-200 p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-foreground">{entry.term}</h3>
                          {entry.short ? (
                            <p className="text-sm text-muted-foreground mt-1">{entry.short}</p>
                          ) : null}
                        </div>
                        {entry.aka?.length ? (
                          <div className="text-xs text-muted-foreground text-right flex-shrink-0">
                            <div className="font-medium">AKA</div>
                            <div>{entry.aka.join(', ')}</div>
                          </div>
                        ) : null}
                      </div>
                      <p className="text-sm text-foreground mt-3 whitespace-pre-line">{entry.body}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="shortcuts">
            <div className="mt-3">
              <div className="flex items-start justify-between gap-4">
                <p className="text-sm text-muted-foreground">
                  Press {shortcutHint} any time to open the full keyboard shortcuts panel.
                </p>
                <button
                  ref={panelButton}
                  type="button"
                  onClick={() => { panelFromHelp.current = true; openShortcutDialog(); }}
                  className="text-sm font-medium text-primary hover:text-primary"
                >
                  Open shortcuts panel
                </button>
              </div>

              <Separator className="my-4" />

              <div className="max-h-[60vh] overflow-y-auto pr-1">
                {groups.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No shortcuts registered yet.</p>
                ) : (
                  <div className="space-y-5">
                    {groups.map((group) => (
                      <div key={group.id}>
                        <h3 className="text-sm font-semibold text-foreground mb-2">{group.title}</h3>
                        <ul className="space-y-2">
                          {group.shortcuts.map((shortcut) => (
                            <li
                              key={shortcut.id}
                              className="flex items-start justify-between gap-4 rounded-md border border-gray-200 p-3"
                            >
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-foreground">{shortcut.label}</p>
                                {shortcut.description ? (
                                  <p className="text-xs text-muted-foreground mt-0.5">{shortcut.description}</p>
                                ) : null}
                              </div>
                              <div className="flex flex-wrap gap-2 justify-end">
                                {shortcut.combos.map((combo) => (
                                  <span
                                    key={`${shortcut.id}-${combo}`}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-gray-100 border border-gray-300 rounded font-medium text-gray-700"
                                  >
                                    {formatShortcutCombo(combo).join(' + ')}
                                  </span>
                                ))}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
