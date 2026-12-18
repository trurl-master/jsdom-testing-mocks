import { getConfig } from '../tools';
import { isJsdomEnv, WrongEnvironmentError } from '../helper';

const config = getConfig();

type ClipboardItemValue = string | Blob | Promise<string | Blob>;

type State = {
  text: string;
  items: ClipboardItem[];
  denied: boolean;
};

export type MockClipboard = {
  getText: () => string;
  setText: (text: string) => void;
  getItems: () => ClipboardItem[];
  denyPermission: () => void;
  allowPermission: () => void;
  cleanup: () => void;
};

const CUSTOM_PREFIX = 'web ';
const MANDATORY_TYPES = ['text/plain', 'text/html', 'image/png'];
const OPTIONAL_TYPES = ['text/uri-list', 'image/svg+xml'];

const parseMimeType = (type: string) => {
  const isCustom = type.startsWith(CUSTOM_PREFIX);
  const mimeType = (isCustom ? type.slice(CUSTOM_PREFIX.length) : type)
    .trim()
    .toLowerCase();
  const essence = mimeType.split(';')[0].trim();
  const parts = essence.split('/');
  const isValid =
    parts.length === 2 &&
    parts.every((part) => part.length > 0) &&
    !essence.includes(' ');

  return {
    isValid,
    essence,
    mimeType,
    isCustom,
    key: (isCustom ? CUSTOM_PREFIX : '') + mimeType,
  };
};

const textOfStringBlobs = new WeakMap<Blob, string>();

// jsdom has no ClipboardItem. This follows https://w3c.github.io/clipboard-apis/#clipboard-item-interface
class MockClipboardItem {
  readonly presentationStyle: PresentationStyle;
  readonly types: ReadonlyArray<string>;
  private readonly values = new Map<string, ClipboardItemValue>();

  constructor(
    items: Record<string, ClipboardItemValue>,
    options: ClipboardItemOptions = {}
  ) {
    const entries = Object.entries(items);

    if (entries.length === 0) {
      throw new TypeError(
        "Failed to construct 'ClipboardItem': At least one type must be specified"
      );
    }

    entries.forEach(([type, value]) => {
      const { isValid, key } = parseMimeType(type);

      if (!isValid) {
        throw new TypeError(
          `Failed to construct 'ClipboardItem': '${type}' is not a valid MIME type`
        );
      }

      if (this.values.has(key)) {
        throw new TypeError(
          `Failed to construct 'ClipboardItem': '${type}' is given more than once`
        );
      }

      this.values.set(key, value);
    });

    this.types = Object.freeze(Array.from(this.values.keys()));
    this.presentationStyle = options.presentationStyle ?? 'unspecified';
  }

  async getType(type: string): Promise<Blob> {
    const { isValid, key, mimeType } = parseMimeType(type);

    if (!isValid) {
      throw new TypeError(
        `Failed to execute 'getType' on 'ClipboardItem': '${type}' is not a valid MIME type`
      );
    }

    if (!this.values.has(key)) {
      throw new DOMException(
        `The type '${type}' was not found`,
        'NotFoundError'
      );
    }

    const value = await this.values.get(key);

    if (typeof value !== 'string') return value as Blob;

    const blob = new Blob([value], { type: mimeType });

    textOfStringBlobs.set(blob, value);

    return blob;
  }

  static supports(type: string): boolean {
    const { isValid, isCustom, essence } = parseMimeType(type);

    return (
      isValid &&
      (isCustom || [...MANDATORY_TYPES, ...OPTIONAL_TYPES].includes(essence))
    );
  }
}

// FileReader finishes through setImmediate, which vi.useFakeTimers() fakes, so
// a blob that the mock built from a string is read without it.
const readBlobText = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const knownText = textOfStringBlobs.get(blob);

    if (knownText !== undefined) return resolve(knownText);

    const reader = new window.FileReader();

    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

const createClipboardItem = (text: string): ClipboardItem => {
  const ItemClass = (window.ClipboardItem ??
    MockClipboardItem) as typeof MockClipboardItem;

  return new ItemClass({ 'text/plain': text }) as unknown as ClipboardItem;
};

// One clipboard is shared by every mockClipboard() call, so the original
// descriptor is saved once and restored only when the last call releases it.
const state: State = { text: '', items: [], denied: false };
let activeInstalls = 0;
let savedDescriptor: PropertyDescriptor | undefined;
let installedClipboardItem = false;
let changeCount = 0;

const rejectIfDenied = () => {
  if (state.denied) {
    throw new DOMException('Clipboard access denied', 'NotAllowedError');
  }
};

const setClipboardText = (text: string) => {
  state.text = text;
  state.items = [createClipboardItem(text)];
};

// The class extends window.EventTarget, so it can only be built once there is
// a window. The helpers stay outside the class so that navigator.clipboard
// exposes only the Clipboard API.
const createClipboard = () => {
  class ClipboardChangeEvent extends window.Event {
    readonly types: ReadonlyArray<string>;
    readonly changeId: bigint;

    constructor(types: string[], changeId: bigint) {
      super('clipboardchange');

      this.types = Object.freeze(types);
      this.changeId = changeId;
    }
  }

  let listeners: Array<
    [
      string,
      EventListenerOrEventListenerObject,
      boolean | EventListenerOptions | undefined,
    ]
  > = [];
  let handler: EventListener | null = null;

  class Clipboard extends window.EventTarget {
    get onclipboardchange() {
      return handler;
    }

    set onclipboardchange(value: EventListener | null) {
      if (handler) this.removeEventListener('clipboardchange', handler);

      handler = typeof value === 'function' ? value : null;

      if (handler) this.addEventListener('clipboardchange', handler);
    }

    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions
    ) {
      if (listener) listeners.push([type, listener, options]);

      super.addEventListener(type, listener, options);
    }

    async read(): Promise<ClipboardItem[]> {
      rejectIfDenied();

      return [...state.items];
    }

    async readText(): Promise<string> {
      rejectIfDenied();

      return state.text;
    }

    async write(data: ClipboardItem[]): Promise<void> {
      rejectIfDenied();

      const items = Array.from(data);

      if (!items.every((item) => typeof item?.getType === 'function')) {
        throw new TypeError(
          "Failed to execute 'write' on 'Clipboard': Each item must be a ClipboardItem"
        );
      }

      // Resolving every type up front lets getText() stay synchronous and
      // makes a rejected value fail the write, as it does in a browser.
      const blobsPerItem = await Promise.all(
        items.map((item) =>
          Promise.all(item.types.map((type) => item.getType(type)))
        )
      );
      const textItemIndex = items.findIndex((item) =>
        item.types.includes('text/plain')
      );

      state.text =
        textItemIndex === -1
          ? ''
          : await readBlobText(
              blobsPerItem[textItemIndex][
                items[textItemIndex].types.indexOf('text/plain')
              ]
            );
      state.items = items;

      notifyChange();
    }

    async writeText(text: string): Promise<void> {
      rejectIfDenied();

      setClipboardText(String(text));

      notifyChange();
    }
  }

  const instance = new Clipboard();

  const notifyChange = () => {
    const types = MANDATORY_TYPES.filter((type) =>
      state.items.some((item) => item.types.includes(type))
    );

    instance.dispatchEvent(
      new ClipboardChangeEvent(types, BigInt(++changeCount))
    );
  };

  const resetListeners = () => {
    listeners.forEach(([type, listener, options]) =>
      instance.removeEventListener(type, listener, options)
    );

    listeners = [];
    handler = null;
  };

  return { instance, notifyChange, resetListeners };
};

let mock: ReturnType<typeof createClipboard> | undefined;

const defineClipboard = () => {
  Object.defineProperty(window.navigator, 'clipboard', {
    writable: true,
    configurable: true,
    value: mock?.instance,
  });
};

const acquire = () => {
  if (activeInstalls++ > 0) return;

  savedDescriptor = Object.getOwnPropertyDescriptor(
    window.navigator,
    'clipboard'
  );
  mock = createClipboard();

  defineClipboard();

  if (typeof window.ClipboardItem === 'undefined') {
    Object.defineProperty(window, 'ClipboardItem', {
      writable: true,
      configurable: true,
      value: MockClipboardItem,
    });

    installedClipboardItem = true;
  }
};

// userEvent.setup() replaces navigator.clipboard until the end of the file,
// so put the mock back before each test.
const reinstallIfReplaced = () => {
  if (activeInstalls > 0 && window.navigator.clipboard !== mock?.instance) {
    defineClipboard();
  }
};

const release = () => {
  if (--activeInstalls > 0) return;

  if (savedDescriptor) {
    Object.defineProperty(window.navigator, 'clipboard', savedDescriptor);
  } else {
    Reflect.deleteProperty(window.navigator, 'clipboard');
  }

  if (installedClipboardItem) {
    Reflect.deleteProperty(window, 'ClipboardItem');

    installedClipboardItem = false;
  }

  mock = undefined;
};

const resetState = () => {
  state.text = '';
  state.items = [];
  state.denied = false;

  mock?.resetListeners();
};

function mockClipboard(): MockClipboard {
  if (!isJsdomEnv()) {
    throw new WrongEnvironmentError();
  }

  let installed = false;

  const install = () => {
    acquire();

    installed = true;
  };

  const restore = () => {
    if (!installed) return;

    installed = false;

    release();
  };

  const assertOwnsClipboard = () => {
    if (!installed) {
      throw new Error(
        'jsdom-testing-mocks: mockClipboard is not installed. Call this from a test or a hook, because the clipboard installs in a beforeAll hook and cleanup() removes it'
      );
    }

    if (window.navigator.clipboard !== mock?.instance) {
      throw new Error(
        'jsdom-testing-mocks: navigator.clipboard is not the mockClipboard clipboard. Another library, such as userEvent.setup(), replaced it in this test, so this call would not reach the mock'
      );
    }
  };

  config.beforeAll(install);
  config.beforeEach(reinstallIfReplaced);
  config.afterEach(resetState);
  config.afterAll(restore);

  return {
    getText: () => {
      assertOwnsClipboard();

      return state.text;
    },
    setText: (text: string) => {
      assertOwnsClipboard();

      setClipboardText(text);

      mock?.notifyChange();
    },
    getItems: () => {
      assertOwnsClipboard();

      return [...state.items];
    },
    denyPermission: () => {
      assertOwnsClipboard();

      state.denied = true;
    },
    allowPermission: () => {
      assertOwnsClipboard();

      state.denied = false;
    },
    cleanup: restore,
  };
}

export { mockClipboard };
