import { expect, test } from 'vitest';
import { localDay, releases, ruleState } from '../../src/rules.ts';

test('before the new rules the page names the date they start', () => {
  const state = ruleState('2027-02-21');
  expect(state.text).toBe('Peppol rules 3.1.0 from 2027-02-22');
  expect(state.version).toBe('3.0.22');
  expect(state.stale).toBe(false);
});

test('on the day the new rules become mandatory the page says they are in force', () => {
  const state = ruleState('2027-02-22');
  expect(state.text).toBe('Peppol rules 3.1.0 in force');
  expect(state.version).toBe('3.1.0');
});

test('half a year later the page says it may be out of date', () => {
  expect(ruleState('2027-08-20').stale).toBe(false);
  expect(ruleState('2027-08-21').stale).toBe(false);
  expect(ruleState('2027-08-22').stale).toBe(true);
  expect(ruleState('2028-01-01').text).toBe('Newer Peppol rules may apply. This page has 3.1.0');
});

test('every release the page knows is in order', () => {
  const days = releases.map((release) => release.from);
  expect([...days].sort()).toEqual(days);
});

test('a local day is year, month and day with zeros', () => {
  expect(localDay(new Date(2027, 1, 2, 23, 59))).toBe('2027-02-02');
  expect(localDay(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
});
