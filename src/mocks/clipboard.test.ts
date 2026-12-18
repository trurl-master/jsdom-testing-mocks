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

  it('turns a value that is not a string into a string in writeText', async () => {
    await navigator.clipboard.writeText(42 as unknown as string);

    expect(clipboard.getText()).toBe('42');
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

const readBlob = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

// TypeScript's DOM types do not have onclipboardchange yet.
const clipboardWithHandler = () =>
  navigator.clipboard as Clipboard & {
    onclipboardchange: ((event: Event) => void) | null;
  };

const rejectionOf = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: unknown) => error
  );

describe('ClipboardItem', () => {
  mockClipboard();

  it('is a global while the mock is installed', () => {
    expect(typeof ClipboardItem).toBe('function');
  });

  it('lists the types in lower case and defaults the presentation style', () => {
    const item = new ClipboardItem({
      'Text/Plain': 'a',
      'text/html': new Blob(['<b>a</b>'], { type: 'text/html' }),
    });

    expect(item.types).toEqual(['text/plain', 'text/html']);
    expect(Object.isFrozen(item.types)).toBe(true);
    expect(item.presentationStyle).toBe('unspecified');
    expect(
      new ClipboardItem({ 'text/plain': 'a' }, { presentationStyle: 'inline' })
        .presentationStyle
    ).toBe('inline');
  });

  it('throws a TypeError for no types, a bad type, or a repeated type', () => {
    expect(() => new ClipboardItem({})).toThrow(TypeError);
    expect(() => new ClipboardItem({ plain: 'a' })).toThrow(TypeError);
    expect(() => new ClipboardItem({ '/plain': 'a' })).toThrow(TypeError);
    expect(
      () => new ClipboardItem({ 'text/plain': 'a', 'TEXT/PLAIN': 'b' })
    ).toThrow(TypeError);
  });

  it('keeps a custom "web " type apart from the same built-in type', () => {
    const item = new ClipboardItem({
      'text/html': 'a',
      'web text/html': 'b',
    });

    expect(item.types).toEqual(['text/html', 'web text/html']);
  });

  it('resolves getType with a Blob for a string, a Blob, or a promise', async () => {
    const blob = new Blob(['<b>a</b>'], { type: 'text/html' });
    const item = new ClipboardItem({
      'text/plain': 'a',
      'text/html': blob,
      'image/svg+xml': Promise.resolve('<svg/>'),
    });

    const plain = await item.getType('text/plain');

    expect(plain.type).toBe('text/plain');
    expect(await readBlob(plain)).toBe('a');
    expect(await item.getType('text/html')).toBe(blob);
    expect(await readBlob(await item.getType('image/svg+xml'))).toBe('<svg/>');
  });

  it('rejects getType with NotFoundError for a type the item lacks', async () => {
    const item = new ClipboardItem({ 'text/plain': 'a' });

    expect(await rejectionOf(item.getType('text/html'))).toMatchObject({
      name: 'NotFoundError',
    });
    expect(await rejectionOf(item.getType('web text/plain'))).toMatchObject({
      name: 'NotFoundError',
    });
    expect(await rejectionOf(item.getType('plain'))).toBeInstanceOf(TypeError);
  });

  it('reports the types ClipboardItem.supports', () => {
    expect(ClipboardItem.supports('text/plain')).toBe(true);
    expect(ClipboardItem.supports('text/html')).toBe(true);
    expect(ClipboardItem.supports('image/png')).toBe(true);
    expect(ClipboardItem.supports('image/svg+xml')).toBe(true);
    expect(ClipboardItem.supports('web application/json')).toBe(true);
    expect(ClipboardItem.supports('application/json')).toBe(false);
    expect(ClipboardItem.supports('web plain')).toBe(false);
    expect(ClipboardItem.supports('plain')).toBe(false);
  });
});

describe('navigator.clipboard.write and read', () => {
  const clipboard = mockClipboard();

  const writeHtmlAndText = () =>
    navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob(['plain'], { type: 'text/plain' }),
        'text/html': new Blob(['<b>html</b>'], { type: 'text/html' }),
      }),
    ]);

  it('reads back the items that were written', async () => {
    await writeHtmlAndText();

    const [item, ...rest] = await navigator.clipboard.read();

    expect(rest).toEqual([]);
    expect(item.types).toEqual(['text/plain', 'text/html']);
    expect(await readBlob(await item.getType('text/html'))).toBe('<b>html</b>');
  });

  it('exposes the text/plain part to readText and getText', async () => {
    await writeHtmlAndText();

    expect(await navigator.clipboard.readText()).toBe('plain');
    expect(clipboard.getText()).toBe('plain');
    expect(clipboard.getItems()).toHaveLength(1);
  });

  it('finds text/plain when it is not the first type of the item', async () => {
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/html': '<b>html</b>', 'text/plain': 'plain' }),
    ]);

    expect(clipboard.getText()).toBe('plain');
  });

  it('finds text/plain in a later item', async () => {
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/html': '<b>html</b>' }),
      new ClipboardItem({ 'text/plain': 'second' }),
    ]);

    expect(clipboard.getText()).toBe('second');
  });

  it('gives readText and getText an empty string without text/plain', async () => {
    await navigator.clipboard.writeText('before');
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/html': '<b>only html</b>' }),
    ]);

    expect(await navigator.clipboard.readText()).toBe('');
    expect(clipboard.getText()).toBe('');
  });

  it('resolves a promise value before the write finishes', async () => {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Promise<string>((resolve) =>
          setTimeout(() => resolve('late'), 5)
        ),
      }),
    ]);

    expect(clipboard.getText()).toBe('late');
  });

  it('turns writeText into a text/plain item', async () => {
    await navigator.clipboard.writeText('hello');

    const items = await navigator.clipboard.read();

    expect(items).toHaveLength(1);
    expect(items[0].types).toEqual(['text/plain']);
    expect(await readBlob(await items[0].getType('text/plain'))).toBe('hello');
  });

  it('turns setText into a text/plain item', async () => {
    clipboard.setText('from the test');

    const items = await navigator.clipboard.read();

    expect(items.map((item) => item.types)).toEqual([['text/plain']]);
  });

  it('returns a copy of the items from read', async () => {
    await writeHtmlAndText();

    (await navigator.clipboard.read()).pop();
    clipboard.getItems().pop();

    expect(await navigator.clipboard.read()).toHaveLength(1);
  });

  it('is empty at the start of each test', async () => {
    expect(await navigator.clipboard.read()).toEqual([]);
  });

  it('rejects write with a TypeError for something that is not an item', async () => {
    await navigator.clipboard.writeText('kept');

    const error = await rejectionOf(
      navigator.clipboard.write(['nope'] as unknown as ClipboardItem[])
    );

    expect(error).toBeInstanceOf(TypeError);
    expect(clipboard.getText()).toBe('kept');
  });

  it('rejects write and keeps the clipboard when a value rejects', async () => {
    await navigator.clipboard.writeText('kept');

    const error = await rejectionOf(
      navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': Promise.reject(new Error('no data')),
        }),
      ])
    );

    expect(error).toMatchObject({ message: 'no data' });
    expect(clipboard.getText()).toBe('kept');
  });

  it('rejects read, readText, write, and writeText while permission is denied', async () => {
    clipboard.denyPermission();

    const errors = await Promise.all([
      rejectionOf(navigator.clipboard.read()),
      rejectionOf(navigator.clipboard.readText()),
      rejectionOf(writeHtmlAndText()),
      rejectionOf(navigator.clipboard.writeText('x')),
    ]);

    errors.forEach((error) =>
      expect(error).toMatchObject({ name: 'NotAllowedError' })
    );
    expect(clipboard.getItems()).toEqual([]);
  });
});

describe('clipboardchange', () => {
  const clipboard = mockClipboard();

  type ChangeEvent = Event & { types: string[]; changeId: bigint };

  let events: ChangeEvent[] = [];

  const record = (event: Event) => {
    events.push(event as ChangeEvent);
  };

  beforeEach(() => {
    events = [];
    navigator.clipboard.addEventListener('clipboardchange', record);
  });

  it('fires after writeText with the plain type and a bigint changeId', async () => {
    await navigator.clipboard.writeText('a');

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('clipboardchange');
    expect(events[0].types).toEqual(['text/plain']);
    expect(typeof events[0].changeId).toBe('bigint');
    expect(events[0].bubbles).toBe(false);
    expect(events[0].cancelable).toBe(false);
  });

  it('gives each change its own, increasing changeId', async () => {
    await navigator.clipboard.writeText('a');
    await navigator.clipboard.writeText('b');

    expect(events[1].changeId > events[0].changeId).toBe(true);
  });

  it('lists only the mandatory types of a written item', async () => {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': '<b>a</b>',
        'text/plain': 'a',
        'web text/custom': 'a',
      }),
    ]);

    expect(events[0].types).toEqual(['text/plain', 'text/html']);
  });

  it('fires when the test changes the clipboard with setText', () => {
    clipboard.setText('from outside');

    expect(events).toHaveLength(1);
  });

  it('does not fire for reads, getters, or failed and denied writes', async () => {
    await navigator.clipboard.writeText('a');

    events = [];

    await navigator.clipboard.read();
    await navigator.clipboard.readText();
    clipboard.getText();
    clipboard.getItems();
    await rejectionOf(
      navigator.clipboard.write(['nope'] as unknown as ClipboardItem[])
    );
    clipboard.denyPermission();
    await rejectionOf(navigator.clipboard.writeText('b'));

    expect(events).toEqual([]);
  });

  it('calls the onclipboardchange handler, until it is set to null', async () => {
    let handled = 0;

    clipboardWithHandler().onclipboardchange = () => {
      handled += 1;
    };
    await navigator.clipboard.writeText('a');
    clipboardWithHandler().onclipboardchange = null;
    await navigator.clipboard.writeText('b');

    expect(handled).toBe(1);
  });

  describe('listeners from an earlier test', () => {
    let leaked = 0;

    it('adds a listener and a handler', () => {
      navigator.clipboard.addEventListener('clipboardchange', () => {
        leaked += 1;
      });
      navigator.clipboard.addEventListener(
        'clipboardchange',
        () => {
          leaked += 1;
        },
        { capture: true }
      );
      clipboardWithHandler().onclipboardchange = () => {
        leaked += 1;
      };

      expect(clipboardWithHandler().onclipboardchange).not.toBeNull();
    });

    it('are removed before the next test', async () => {
      await navigator.clipboard.writeText('a');

      expect(leaked).toBe(0);
      expect(clipboardWithHandler().onclipboardchange).toBeNull();
    });
  });
});

describe('navigator.clipboard', () => {
  mockClipboard();

  it('has only the Clipboard API on top of EventTarget', () => {
    expect(Object.keys(navigator.clipboard)).toEqual([]);
    expect(navigator.clipboard).toBeInstanceOf(EventTarget);
    expect('setText' in navigator.clipboard).toBe(false);
    expect('notifyChange' in navigator.clipboard).toBe(false);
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

  it('has no ClipboardItem', () => {
    expect(typeof window.ClipboardItem).toBe('undefined');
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

describe('controller outside an installed mock', () => {
  const clipboard = mockClipboard();
  const errorInDescribeBody = (() => {
    try {
      clipboard.setText('seed');

      return undefined;
    } catch (error) {
      return error;
    }
  })();

  it('throws when called in the describe body', () => {
    expect(errorInDescribeBody).toBeInstanceOf(Error);
    expect((errorInDescribeBody as Error).message).toMatch(/not installed/);
    expect(clipboard.getText()).toBe('');
  });

  it('throws after cleanup', () => {
    clipboard.cleanup();

    expect(() => clipboard.setText('x')).toThrow(/not installed/);
    expect(() => clipboard.getText()).toThrow(/not installed/);
    expect(() => clipboard.getItems()).toThrow(/not installed/);
    expect(() => clipboard.denyPermission()).toThrow(/not installed/);
    expect(() => clipboard.allowPermission()).toThrow(/not installed/);
  });
});

describe('a ClipboardItem that existed before', () => {
  class OwnClipboardItem {
    readonly types = [];
  }

  beforeAll(() => {
    Object.defineProperty(window, 'ClipboardItem', {
      writable: true,
      configurable: true,
      value: OwnClipboardItem,
    });
  });

  mockClipboard();

  afterAll(() => {
    Reflect.deleteProperty(window, 'ClipboardItem');
  });

  it('stays in place while the mock is installed', () => {
    expect(window.ClipboardItem).toBe(OwnClipboardItem);
  });
});

describe('after a block with its own ClipboardItem', () => {
  it('has no ClipboardItem left over', () => {
    expect(typeof window.ClipboardItem).toBe('undefined');
  });
});
