import { mockClipboard } from './clipboard';

declare const vi: typeof import('vitest').vi;

// Only Vitest fakes setImmediate, which jsdom's FileReader needs.
const describeInVitest = runner.name === 'vi' ? describe : describe.skip;

describeInVitest('write with every Vitest fake timer on', () => {
  const clipboard = mockClipboard();

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('settles a write with a string text/plain value', async () => {
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/plain': 'copied' }),
    ]);

    expect(clipboard.getText()).toBe('copied');
  });
});
