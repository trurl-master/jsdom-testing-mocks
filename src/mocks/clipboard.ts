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

function mockClipboard(): MockClipboard {
  if (!isJsdomEnv()) {
    throw new WrongEnvironmentError();
  }

  const state: State = { text: '', denied: false };

  let savedDescriptor: PropertyDescriptor | undefined;
  let installed = false;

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

  const install = () => {
    savedDescriptor = Object.getOwnPropertyDescriptor(
      window.navigator,
      'clipboard'
    );

    Object.defineProperty(window.navigator, 'clipboard', {
      writable: true,
      configurable: true,
      value: clipboard,
    });

    installed = true;
  };

  const resetState = () => {
    state.text = '';
    state.denied = false;
  };

  const restore = () => {
    if (!installed) return;

    installed = false;

    if (savedDescriptor) {
      Object.defineProperty(window.navigator, 'clipboard', savedDescriptor);
    } else {
      Reflect.deleteProperty(window.navigator, 'clipboard');
    }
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
