import userEvent from '@testing-library/user-event';
import { mockClipboard } from './clipboard';

describe('mockClipboard after userEvent.setup()', () => {
  const clipboard = mockClipboard();

  it('calls setup', () => {
    const mocked = navigator.clipboard;

    userEvent.setup();

    expect(navigator.clipboard).not.toBe(mocked);
  });

  it('still uses the mock in later tests', async () => {
    await navigator.clipboard.writeText('hello');

    expect(clipboard.getText()).toBe('hello');
  });

  it('still denies permission in later tests', async () => {
    clipboard.denyPermission();

    await expect(navigator.clipboard.readText()).rejects.toMatchObject({
      name: 'NotAllowedError',
    });
  });
});

describe('mockClipboard in the test that calls userEvent.setup()', () => {
  const clipboard = mockClipboard();

  it('throws instead of reading an unrelated clipboard', async () => {
    userEvent.setup();

    await navigator.clipboard.writeText('to the user-event clipboard');

    expect(() => clipboard.getText()).toThrow(/replaced it in this test/);
    expect(() => clipboard.setText('x')).toThrow(/replaced it in this test/);
    expect(() => clipboard.denyPermission()).toThrow(
      /replaced it in this test/
    );
    expect(() => clipboard.allowPermission()).toThrow(
      /replaced it in this test/
    );
  });

  it('does not throw in the next test', () => {
    expect(clipboard.getText()).toBe('');
  });
});

describe('userEvent.setup() in the last test of a block', () => {
  mockClipboard();

  it('calls setup', () => {
    const mocked = navigator.clipboard;

    userEvent.setup();

    expect(navigator.clipboard).not.toBe(mocked);
  });
});

// Runs after the block above, which ends with userEvent.setup() in its last
// test. user-event's own cleanup must not bring a clipboard back after the mock
// is released, so this block must stay outside any mockClipboard() block.
describe('after the block above that ended with userEvent.setup()', () => {
  it('has no navigator.clipboard', () => {
    expect(
      Object.getOwnPropertyDescriptor(window.navigator, 'clipboard')
    ).toBeUndefined();
  });
});
