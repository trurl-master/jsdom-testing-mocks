import { render, act, screen } from '@testing-library/react';

import {
  mockIntersectionObserver,
  mockAnimationsApi,
} from '../../../../../../dist';

import type InViewComponent from './InView';

const io = mockIntersectionObserver();
mockAnimationsApi();

let InView: typeof InViewComponent;

beforeAll(async () => {
  // motion grabs `requestAnimationFrame` when it's first imported, so fake
  // timers have to be installed before InView (and motion) is loaded.
  // Otherwise motion keeps scheduling its frames with jsdom's real
  // requestAnimationFrame and starts the animations at an unpredictable
  // point in fake time
  runner.useFakeTimers();

  ({ default: InView } = await import('./InView'));
});

afterAll(() => {
  runner.useRealTimers();
});

describe('Animations/InView', () => {
  it('works with fake timers', async () => {
    render(<InView />);

    for (const [section, text] of [
      ['section1', 'Scroll'],
      ['section2', 'to'],
      ['section3', 'trigger'],
      ['section4', 'animations!'],
    ]) {
      expect(screen.getByText(text)).not.toBeVisible();

      act(() => {
        io.enterNode(screen.getByTestId(section));
      });

      // one frame for motion to start the animation + 0.2s delay + 0.9s duration
      await runner.advanceTimersByTime(1200);

      expect(screen.getByText(text)).toBeVisible();
    }
  });
});
