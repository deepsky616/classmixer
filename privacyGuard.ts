interface PrivacyGuardOptions {
  windowTarget: EventTarget;
  documentTarget: EventTarget & { readonly hidden: boolean };
  onMask: () => void;
  timeoutMs?: number;
}

// No persistence or network access. Restored pages must not restore an exposed screen.
export function installPrivacyGuard({ windowTarget, documentTarget, onMask, timeoutMs = 5 * 60 * 1000 }: PrivacyGuardOptions): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(onMask, timeoutMs);
  };
  const visibility = () => { if (documentTarget.hidden) onMask(); };
  const windowEvents = ['blur', 'pagehide', 'pageshow', 'beforeprint'];
  for (const event of windowEvents) windowTarget.addEventListener(event, onMask);
  documentTarget.addEventListener('visibilitychange', visibility);
  documentTarget.addEventListener('pointerdown', restart);
  documentTarget.addEventListener('keydown', restart);
  restart();
  return () => {
    clearTimeout(timer);
    for (const event of windowEvents) windowTarget.removeEventListener(event, onMask);
    documentTarget.removeEventListener('visibilitychange', visibility);
    documentTarget.removeEventListener('pointerdown', restart);
    documentTarget.removeEventListener('keydown', restart);
  };
}
