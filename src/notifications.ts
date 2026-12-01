type NotifyType = 'info' | 'success' | 'error';

interface NotifierInput {
  title: string;
  message: string;
  open?: string;
}

type EventsSend = (channel: string, payload: unknown) => void;

let notifier: ((input: NotifierInput) => void) | null = null;
let eventsSend: EventsSend | null = null;

export interface BindEventsContext {
  notifier?: { notify?: (input: NotifierInput) => void };
  events?: { send?: EventsSend };
}

export function bindEvents(context?: BindEventsContext | null): void {
  notifier = context?.notifier?.notify ?? null;
  eventsSend = context?.events?.send ?? null;
}

export function notify(type: NotifyType, title: string, message: string): void {
  const payload = { type, title, message };
  try {
    if (notifier) {
      // Grounded call: context.notifier.notify({ title, message }) — the shipped
      // @getflywheel/local notify input is { title?, message?, open? }; no `type` field exists on it.
      notifier({ title, message });
    } else if (eventsSend) {
      // Fallback: Local events channel shape (context.events.send(channel, payload)).
      eventsSend('showNotification', payload);
    }
    // No channel bound → console-only fallback (never throws).
  } catch {
    // never let notification failure break an install
  }
  // eslint-disable-next-line no-console
  console.log(`[wp-hydrate][${type}] ${title}: ${message}`);
}
