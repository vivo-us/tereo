import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * kosmeo-ui's `SearchList` schedules a 100 ms timer on blur and never clears
 * it (kosmeo-ui#36). Await this after a blur so the timer fires inside the
 * test, not after jsdom is torn down.
 */
export const flushSearchListBlur = async (): Promise<void> => {
  await act(async () => {
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(150);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  });
};
