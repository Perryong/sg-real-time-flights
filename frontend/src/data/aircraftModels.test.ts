import {expect, it} from 'vitest';
import {reportedAircraftName} from './aircraftModels';

it.each([
  [' a359 ', 'Airbus A350-900'],
  ['B77W', 'Boeing 777-300ER'],
  ['C172', 'C172'],
  ['A320', 'Airbus A320-200'],
  [null, 'Unknown type'],
  ['', 'Unknown type'],
])('preserves the reported identity for %s', (code, expected) => {
  expect(reportedAircraftName(code)).toBe(expected);
});
