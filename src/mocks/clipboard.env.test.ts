/**
 * @jest-environment node
 */

import { WrongEnvironmentError } from '../helper';
import { mockClipboard } from './clipboard';

describe('mockClipboard', () => {
  it('throws an error when used in a non jsdom environment', () => {
    expect(() => {
      mockClipboard();
    }).toThrow(WrongEnvironmentError);
  });
});
