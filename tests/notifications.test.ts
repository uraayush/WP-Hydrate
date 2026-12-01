import { bindEvents, notify } from '../src/notifications';

describe('notify', () => {
  it('sends via context.notifier.notify when bound', () => {
    const notifyMock = jest.fn();
    bindEvents({ notifier: { notify: notifyMock } });
    notify('success', 'Done', 'WordPress 6.8.3 installed');
    expect(notifyMock).toHaveBeenCalledWith({
      title: 'Done', message: 'WordPress 6.8.3 installed',
    });
  });

  it('falls back to the events channel when no notifier is bound', () => {
    const send = jest.fn();
    bindEvents({ events: { send } });
    notify('error', 'Fail', 'boom');
    expect(send).toHaveBeenCalledWith('showNotification', {
      type: 'error', title: 'Fail', message: 'boom',
    });
  });

  it('does not throw when no context bound', () => {
    bindEvents(undefined);
    expect(() => notify('error', 'Fail', 'boom')).not.toThrow();
  });
});
