import { INSTALL_REQUEST_CHANNEL, PLUGINS_REQUEST_CHANNEL, PROGRESS_CHANNEL } from '../src/channels';
import mainEntry from '../src/main';
import rendererEntry from '../src/renderer';
import { getVersions, readCurrentVersion } from '../src/versions';
import { installVersion } from '../src/installer';
import { notify } from '../src/notifications';
import { installPlugins } from '../src/plugins';
import { readPluginManifest } from '../src/plugin-manifest';

jest.mock('../src/versions', () => ({
  getVersions: jest.fn(),
  readCurrentVersion: jest.fn(),
}));
jest.mock('../src/installer', () => {
  const actual = jest.requireActual('../src/installer');
  return {
    ...actual,
    installVersion: jest.fn(),
  };
});
jest.mock('../src/notifications', () => ({
  bindEvents: jest.fn(),
  notify: jest.fn(),
}));
jest.mock('../src/plugins', () => ({
  installPlugins: jest.fn(),
}));
jest.mock('../src/plugin-manifest', () => ({
  readPluginManifest: jest.fn(),
  ManifestError: class ManifestError extends Error {},
}));

const mockGetVersions = getVersions as jest.Mock;
const mockReadCurrentVersion = readCurrentVersion as jest.Mock;
const mockInstall = installVersion as jest.Mock;
const mockNotify = notify as jest.Mock;
const mockInstallPlugins = installPlugins as jest.Mock;
const mockReadPluginManifest = readPluginManifest as jest.Mock;

interface Element {
  type: string;
  props: Record<string, unknown>;
  children: unknown[];
}

function makeReact(): { React: Record<string, jest.Mock>; elements: Element[] } {
  const elements: Element[] = [];
  const useState = jest.fn((initial: unknown) => [initial, jest.fn()]);
  const useEffect = jest.fn((fn: () => void) => { fn(); });
  const createElement = jest.fn((type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => {
    // Simulate a function component so nested elements are recorded for assertions.
    if (typeof type === 'function') return (type as (p: unknown) => unknown)(props ?? {});
    const el: Element = { type: type as string, props: props ?? {}, children };
    elements.push(el);
    return el;
  });
  return { React: { createElement, useState, useEffect }, elements };
}

describe('add-on wiring: renderer click -> main install', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetVersions.mockResolvedValue([
      { version: '6.9.1', channel: 'stable' },
      { version: '6.8.3', channel: 'stable' },
    ]);
    mockReadCurrentVersion.mockResolvedValue('6.8.3');
    mockInstall.mockResolvedValue({ filesExtracted: 42 });
    mockReadPluginManifest.mockResolvedValue({
      source: 'wordpress-plugins.json',
      slugs: ['contact-form-7'],
      premium: [],
    });
    mockInstallPlugins.mockResolvedValue({
      installed: ['contact-form-7'],
      skipped: [],
      filesExtracted: 3,
    });
  });

  it('sends only primitive site fields and runs the chooser + confirm + install in main', async () => {
    const showMessageBox = jest
      .fn()
      .mockResolvedValueOnce({ response: 1 }) // version chooser: pick 6.8.3 (index 1)
      .mockResolvedValueOnce({ response: 0 }); // confirm: Install

    let mainHandler: ((event: unknown, payload: unknown) => Promise<void>) | null = null;
    const mainContext = {
      notifier: { notify: jest.fn() },
      events: { send: jest.fn() },
      storage: { get: jest.fn(), set: jest.fn() },
      hooks: { addFilter: jest.fn() },
      electron: {
        dialog: { showMessageBox },
        ipcMain: { on: jest.fn((channel: string, handler: typeof mainHandler) => {
          if (channel === INSTALL_REQUEST_CHANNEL) mainHandler = handler;
        }) },
      },
    };
    mainEntry(mainContext as never);
    expect(mainHandler).not.toBeNull();

    const sent: Array<{ channel: string; payload: unknown }> = [];
    const { React, elements } = makeReact();
    const notifier = { notify: jest.fn() };
    const rendererContext = {
      React,
      notifier,
      hooks: {
        addFilter: jest.fn((name: string, callback: (menu: unknown[]) => unknown[]) => {
          expect(name).toBe('siteInfoToolsItem');
          filterCallback = callback;
        }),
      },
      electron: {
        ipcRenderer: {
          send: jest.fn((channel: string, payload: unknown) => {
            sent.push({ channel, payload });
          }),
          on: jest.fn(),
          removeListener: jest.fn(),
        },
      },
    };
    let filterCallback: (menu: unknown[]) => unknown[] = () => [];
    rendererEntry(rendererContext as never);

    const menu = (filterCallback([]) as Array<{ render: (p: unknown) => Element }>);
    const panel = menu[0].render({ site: {
      id: 'abc123',
      name: 'Test Site',
      path: '/sites/test',
      status: 'running',
      paths: { webRoot: '/sites/test/app/public' },
      // A MobX-like method that would break structured cloning if sent whole.
      updateSite: () => undefined,
    } });
    const button = elements.find((el) => el.type === 'button');
    expect(button).toBeDefined();

    (button!.props.onClick as () => void)();

    expect(sent).toHaveLength(1);
    expect(sent[0].channel).toBe(INSTALL_REQUEST_CHANNEL);
    expect(sent[0].payload).toEqual({
      id: 'abc123',
      name: 'Test Site',
      path: '/sites/test',
      webRoot: '/sites/test/app/public',
      status: 'running',
    });

    // Now deliver the IPC message to the main handler, as Electron would,
    // including the sender used to reply with progress to this renderer.
    const progressSender = { send: jest.fn() };
    await (mainHandler as unknown as (e: unknown, p: unknown) => Promise<void>)(
      { sender: progressSender },
      sent[0].payload,
    );

    expect(showMessageBox).toHaveBeenCalledTimes(2);
    expect(mockGetVersions).toHaveBeenCalledTimes(1);
    expect(mockReadCurrentVersion).toHaveBeenCalledWith('/sites/test/app/public', expect.any(Function));
    expect(mockInstall).toHaveBeenCalledWith(
      '/sites/test/app/public',
      '6.8.3',
      expect.objectContaining({ onProgress: expect.any(Function) }),
    );
    expect(mockNotify).toHaveBeenCalled();
    // In-panel progress is replied directly to the requesting renderer via
    // Electron's IPC sender — Local's events bus does not reach ipcRenderer.on.
    expect(progressSender.send).toHaveBeenCalledWith(
      PROGRESS_CHANNEL,
      expect.objectContaining({ phase: 'working' }),
    );
    expect(progressSender.send).toHaveBeenCalledWith(
      PROGRESS_CHANNEL,
      expect.objectContaining({ phase: 'done' }),
    );
    expect(mainContext.events.send).not.toHaveBeenCalledWith(
      PROGRESS_CHANNEL,
      expect.anything(),
    );
  });

  it('derives the web root from a tilde-form site path using Local’s webRoot formula', async () => {
    let mainHandler: ((event: unknown, payload: unknown) => Promise<void>) | null = null;
    const showMessageBox = jest
      .fn()
      .mockResolvedValueOnce({ response: 0 })
      .mockResolvedValueOnce({ response: 0 });
    mainEntry({
      notifier: { notify: jest.fn() },
      events: { send: jest.fn() },
      storage: { get: jest.fn(), set: jest.fn() },
      hooks: { addFilter: jest.fn() },
      electron: {
        dialog: { showMessageBox },
        ipcMain: { on: jest.fn((channel: string, h: typeof mainHandler) => {
          if (channel === INSTALL_REQUEST_CHANNEL) mainHandler = h;
        }) },
      },
    } as never);

    await (mainHandler as unknown as (e: unknown, p: unknown) => Promise<void>)({}, {
      id: 'xyz',
      path: '~/Local Sites/my-site',
    });

    const os = require('os') as typeof import('os');
    const path = require('path') as typeof import('path');
    const expected = path.join(os.homedir(), 'Local Sites/my-site/app/public');
    expect(mockReadCurrentVersion).toHaveBeenCalledWith(expected, expect.any(Function));
    expect(mockInstall).toHaveBeenCalledWith(expected, '6.9.1', expect.any(Object));
  });

  it('shows an error notification when the web root is missing', async () => {
    let mainHandler: ((event: unknown, payload: unknown) => Promise<void>) | null = null;
    mainEntry({
      notifier: { notify: jest.fn() },
      events: { send: jest.fn() },
      storage: { get: jest.fn(), set: jest.fn() },
      hooks: { addFilter: jest.fn() },
      electron: {
        dialog: { showMessageBox: jest.fn() },
        ipcMain: { on: jest.fn((channel: string, h: typeof mainHandler) => {
          if (channel === INSTALL_REQUEST_CHANNEL) mainHandler = h;
        }) },
      },
    } as never);

    await (mainHandler as unknown as (e: unknown, p: unknown) => Promise<void>)({}, { id: 'x', webRoot: '' });

    expect(mockInstall).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith('error', 'WordPress install', expect.stringContaining('web root'));
  });

  it('reads the manifest and installs plugins with progress on the IPC sender', async () => {
    const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<void>>();
    mainEntry({
      notifier: { notify: jest.fn() },
      events: { send: jest.fn() },
      storage: { get: jest.fn(), set: jest.fn() },
      hooks: { addFilter: jest.fn() },
      electron: {
        dialog: { showMessageBox: jest.fn() },
        ipcMain: { on: jest.fn((channel: string, h: (event: unknown, payload: unknown) => Promise<void>) => {
          handlers.set(channel, h);
        }) },
      },
    } as never);
    const handler = handlers.get(PLUGINS_REQUEST_CHANNEL);
    expect(handler).toBeDefined();

    const progressSender = { send: jest.fn() };
    await handler!({ sender: progressSender }, {
      id: 'abc123',
      name: 'Test Site',
      path: '/sites/test',
    });

    expect(mockReadPluginManifest).toHaveBeenCalledWith('/sites/test/app/public');
    expect(mockInstallPlugins).toHaveBeenCalledWith(
      '/sites/test/app/public',
      ['contact-form-7'],
      expect.objectContaining({ onProgress: expect.any(Function) }),
    );
    expect(progressSender.send).toHaveBeenCalledWith(
      PROGRESS_CHANNEL,
      expect.objectContaining({ phase: 'working' }),
    );
    expect(progressSender.send).toHaveBeenCalledWith(
      PROGRESS_CHANNEL,
      expect.objectContaining({ phase: 'done', message: expect.stringContaining('Installed 1 plugin') }),
    );
  });

  it('acknowledges premium entries in progress but does not pass them to the installer', async () => {
    mockReadPluginManifest.mockResolvedValueOnce({
      source: 'wordpress-plugins.json',
      slugs: ['contact-form-7'],
      premium: ['My Premium Plugin', 'https://vendor.example/plugin.zip'],
    });
    const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<void>>();
    mainEntry({
      notifier: { notify: jest.fn() },
      events: { send: jest.fn() },
      storage: { get: jest.fn(), set: jest.fn() },
      hooks: { addFilter: jest.fn() },
      electron: {
        dialog: { showMessageBox: jest.fn() },
        ipcMain: { on: jest.fn((channel: string, h: (event: unknown, payload: unknown) => Promise<void>) => {
          handlers.set(channel, h);
        }) },
      },
    } as never);

    const progressSender = { send: jest.fn() };
    await handlers.get(PLUGINS_REQUEST_CHANNEL)!({ sender: progressSender }, {
      id: 'abc123',
      path: '/sites/test',
    });

    expect(progressSender.send).toHaveBeenCalledWith(
      PROGRESS_CHANNEL,
      expect.objectContaining({ phase: 'working', message: expect.stringContaining('2 premium') }),
    );
    expect(mockInstallPlugins).toHaveBeenCalledWith(
      '/sites/test/app/public',
      ['contact-form-7'],
      expect.any(Object),
    );
  });

  it('reports a manifest error as progress without starting an install', async () => {
    mockReadPluginManifest.mockRejectedValueOnce(new Error('No plugin manifest found'));
    const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<void>>();
    mainEntry({
      notifier: { notify: jest.fn() },
      events: { send: jest.fn() },
      storage: { get: jest.fn(), set: jest.fn() },
      hooks: { addFilter: jest.fn() },
      electron: {
        dialog: { showMessageBox: jest.fn() },
        ipcMain: { on: jest.fn((channel: string, h: (event: unknown, payload: unknown) => Promise<void>) => {
          handlers.set(channel, h);
        }) },
      },
    } as never);

    const progressSender = { send: jest.fn() };
    await handlers.get(PLUGINS_REQUEST_CHANNEL)!({ sender: progressSender }, {
      id: 'abc123',
      path: '/sites/test',
    });

    expect(mockInstallPlugins).not.toHaveBeenCalled();
    expect(progressSender.send).toHaveBeenCalledWith(
      PROGRESS_CHANNEL,
      expect.objectContaining({ phase: 'error', message: expect.stringContaining('No plugin manifest') }),
    );
  });

  it('offers a separate Install plugins button that sends the plugin IPC channel', () => {
    const sent: Array<{ channel: string; payload: unknown }> = [];
    const { React, elements } = makeReact();
    let filterCallback: (menu: unknown[]) => unknown[] = () => [];
    rendererEntry({
      React,
      notifier: { notify: jest.fn() },
      hooks: { addFilter: jest.fn((_name: string, callback: (menu: unknown[]) => unknown[]) => {
        filterCallback = callback;
      }) },
      electron: {
        ipcRenderer: {
          send: jest.fn((channel: string, payload: unknown) => { sent.push({ channel, payload }); }),
          on: jest.fn(),
          removeListener: jest.fn(),
        },
      },
    } as never);

    const menu = filterCallback([]) as Array<{ render: (p: unknown) => Element }>;
    menu[0].render({ site: { id: 'abc123', path: '/sites/test', status: 'running' } });
    const buttons = elements.filter((el) => el.type === 'button');
    expect(buttons).toHaveLength(2);
    const pluginButton = buttons.find((el) => (el.children[0] as string) === 'Install plugins');
    expect(pluginButton).toBeDefined();

    (pluginButton!.props.onClick as () => void)();
    expect(sent).toHaveLength(1);
    expect(sent[0].channel).toBe(PLUGINS_REQUEST_CHANNEL);
    expect(sent[0].payload).toEqual({
      id: 'abc123',
      name: '',
      path: '/sites/test',
      webRoot: '',
      status: 'running',
    });
  });
});
