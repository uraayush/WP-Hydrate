import { withSiteLock, InstallInProgressError } from '../src/site-lock';

describe('withSiteLock', () => {
  it('allows sequential operations on the same webroot', async () => {
    const first = jest.fn().mockResolvedValue(1);
    const second = jest.fn().mockResolvedValue(2);

    await expect(withSiteLock('/sites/a', first)).resolves.toBe(1);
    await expect(withSiteLock('/sites/a', second)).resolves.toBe(2);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('rejects a concurrent operation for the same normalized webroot', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const first = withSiteLock('/sites/a/', () => gate.then(() => 'first'));

    await expect(withSiteLock('/sites/a', async () => 'second'))
      .rejects.toBeInstanceOf(InstallInProgressError);

    release();
    await expect(first).resolves.toBe('first');

    // lock is released again after the winner finishes
    await expect(withSiteLock('/sites/a', async () => 'third')).resolves.toBe('third');
  });

  it('releases the lock when the operation throws', async () => {
    await expect(withSiteLock('/sites/b', async () => {
      throw new Error('boom');
    })).rejects.toThrow('boom');

    await expect(withSiteLock('/sites/b', async () => 'ok')).resolves.toBe('ok');
  });

  it('allows concurrent operations on different webroots', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const first = withSiteLock('/sites/a', () => gate.then(() => 'a'));
    const second = withSiteLock('/sites/b', async () => 'b');

    await expect(second).resolves.toBe('b');
    release();
    await expect(first).resolves.toBe('a');
  });
});
