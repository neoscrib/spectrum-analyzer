import {ookDefaults, type OokCapture, type OokOptions} from "./model";

export const capture: OokCapture = {
  id: 1,
  frequency: 433920000,
  bandwidth: 50000,
  test: true,
  receivedAt: "2026-11-20T12:00:00Z",
  options: ookDefaults,
  startSeconds: 0.1,
  endSeconds: 0.11,
  gapLowerBound: true,
  durations: [
    1000, 500, 500, 500, 1000, 500, 500, 500, 500, 500, 1000, 500, 1000, 500,
    500, 5000
  ]
};
export const pwm: OokOptions = {...ookDefaults, encoding: "pwm"};
