import { mockClipboard } from './clipboard';

const clipboardBeforeMock = Object.getOwnPropertyDescriptor(
  window.navigator,
  'clipboard'
);

describe('without mockClipboard', () => {
  it('jsdom has no navigator.clipboard', () => {
    expect(clipboardBeforeMock).toBeUndefined();
  });
});

describe('mockClipboard', () => {
  const clipboard = mockClipboard();

  it('stores written text and reads it back', async () => {
    await navigator.clipboard.writeText('hello');

    expect(clipboard.getText()).toBe('hello');
    expect(await navigator.clipboard.readText()).toBe('hello');
  });

  it('reads text set by the test', async () => {
    clipboard.setText('from the test');

    expect(await navigator.clipboard.readText()).toBe('from the test');
  });

  it('empties the clipboard after each test', () => {
    expect(clipboard.getText()).toBe('');
  });

  it('allows calls again after allowPermission', async () => {
    clipboard.denyPermission();
    clipboard.allowPermission();

    await navigator.clipboard.writeText('ok');

    expect(clipboard.getText()).toBe('ok');
  });

  it('rejects with NotAllowedError while permission is denied', async () => {
    clipboard.setText('kept');
    clipboard.denyPermission();

    const writeError = await navigator.clipboard
      .writeText('lost')
      .catch((error: unknown) => error);
    const readError = await navigator.clipboard
      .readText()
      .catch((error: unknown) => error);

    expect(writeError).toBeInstanceOf(DOMException);
    expect((writeError as DOMException).name).toBe('NotAllowedError');
    expect(readError).toBeInstanceOf(DOMException);
    expect((readError as DOMException).name).toBe('NotAllowedError');
    expect(clipboard.getText()).toBe('kept');
  });

  it('allows calls again in the test after a denied one', async () => {
    await expect(navigator.clipboard.writeText('ok')).resolves.toBeUndefined();
  });
});

describe('mockClipboard in sibling describe blocks', () => {
  describe('first block', () => {
    const clipboard = mockClipboard();

    it('sees its own writes', async () => {
      await navigator.clipboard.writeText('first');

      expect(clipboard.getText()).toBe('first');
    });
  });

  describe('second block', () => {
    const clipboard = mockClipboard();

    it('has a clipboard and sees its own writes', async () => {
      await navigator.clipboard.writeText('second');

      expect(clipboard.getText()).toBe('second');
    });
  });
});

describe('mockClipboard called twice in one block', () => {
  mockClipboard();
  mockClipboard();

  it('has a clipboard', () => {
    expect(navigator.clipboard).toBeDefined();
  });
});

describe('mockClipboard in nested describe blocks', () => {
  const outer = mockClipboard();

  describe('inner block', () => {
    const inner = mockClipboard();

    it('shares the clipboard with the outer mock', async () => {
      await navigator.clipboard.writeText('shared');

      expect(outer.getText()).toBe('shared');
      expect(inner.getText()).toBe('shared');
    });

    it('keeps the clipboard when the inner mock cleans up twice', () => {
      const installed = navigator.clipboard;

      inner.cleanup();
      inner.cleanup();

      expect(navigator.clipboard).toBe(installed);
    });
  });
});

describe('after the last test of a mocked block', () => {
  it('has no navigator.clipboard', () => {
    expect(
      Object.getOwnPropertyDescriptor(window.navigator, 'clipboard')
    ).toBeUndefined();
  });
});

describe('cleanup', () => {
  const clipboard = mockClipboard();

  it('removes navigator.clipboard', () => {
    expect(navigator.clipboard).toBeDefined();

    clipboard.cleanup();

    expect(
      Object.getOwnPropertyDescriptor(window.navigator, 'clipboard')
    ).toBeUndefined();
    expect(navigator.clipboard).toBeUndefined();
    expect(() => navigator.clipboard.writeText('x')).toThrow(TypeError);
  });
});

describe('cleanup with a navigator.clipboard that existed before', () => {
  const original = { writeText: () => Promise.resolve() };

  beforeAll(() => {
    Object.defineProperty(window.navigator, 'clipboard', {
      writable: true,
      configurable: true,
      value: original,
    });
  });

  const clipboard = mockClipboard();

  afterAll(() => {
    Reflect.deleteProperty(window.navigator, 'clipboard');
  });

  it('brings the original back', () => {
    expect(navigator.clipboard).not.toBe(original);

    clipboard.cleanup();

    expect(navigator.clipboard).toBe(original);
  });
});
