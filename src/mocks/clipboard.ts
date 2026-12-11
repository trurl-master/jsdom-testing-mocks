import { getConfig } from '../tools';
import { isJsdomEnv, WrongEnvironmentError } from '../helper';

const config = getConfig();

type State = {
  text: string;
  denied: boolean;
};

export type MockClipboard = {
  getText: () => string;
  setText: (text: string) => void;
  denyPermission: () => void;
  allowPermission: () => void;
  cleanup: () => void;
};

// One clipboard is shared by every mockClipboard() call, so the original
// descriptor is saved once and restored only when the last call releases it.
const state: State = { text: '', denied: false };
let activeInstalls = 0;
let savedDescriptor: PropertyDescriptor | undefined;

const rejectIfDenied = () =>
  state.denied
    ? Promise.reject(
        new DOMException('Clipboard access denied', 'NotAllowedError')
      )
    : undefined;

const clipboard = {
  writeText: (text: string) => {
    const rejection = rejectIfDenied();

    if (rejection) return rejection;

    state.text = String(text);

    return Promise.resolve();
  },
  readText: () => rejectIfDenied() ?? Promise.resolve(state.text),
};

const acquire = () => {
  if (activeInstalls++ > 0) return;

  savedDescriptor = Object.getOwnPropertyDescriptor(
    window.navigator,
    'clipboard'
  );

  Object.defineProperty(window.navigator, 'clipboard', {
    writable: true,
    configurable: true,
    value: clipboard,
  });
};

const release = () => {
  if (--activeInstalls > 0) return;

  if (savedDescriptor) {
    Object.defineProperty(window.navigator, 'clipboard', savedDescriptor);
  } else {
    Reflect.deleteProperty(window.navigator, 'clipboard');
  }
};

const resetState = () => {
  state.text = '';
  state.denied = false;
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

  config.beforeAll(install);
  config.afterEach(resetState);
  config.afterAll(restore);

  return {
    getText: () => state.text,
    setText: (text: string) => {
      state.text = text;
    },
    denyPermission: () => {
      state.denied = true;
    },
    allowPermission: () => {
      state.denied = false;
    },
    cleanup: restore,
  };
}

export { mockClipboard };
