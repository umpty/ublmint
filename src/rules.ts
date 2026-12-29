export type Release = { readonly version: string; readonly from: string };

/** Releases of the Peppol BIS Billing rules that the tests run, oldest first. */
export const releases: readonly Release[] = [
  { version: '3.0.22', from: '2026-11-04' },
  { version: '3.1.0', from: '2027-02-22' },
];

/** New rules come about twice a year. This long after the last start, the page says it may be out of date. */
const staleAfterDays = 180;

function dayNumber(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

export type RuleState = {
  readonly version: string;
  readonly text: string;
  readonly stale: boolean;
};

/** What the page can say about the rule release on a day, in the form year-month-day. */
export function ruleState(today: string): RuleState {
  const latest = releases[releases.length - 1];
  const before = releases[releases.length - 2];
  if (latest === undefined || before === undefined) {
    throw new Error('the page knows no rule releases');
  }
  if (today < latest.from) {
    return {
      version: before.version,
      text: `Peppol rules ${latest.version} from ${latest.from}`,
      stale: false,
    };
  }
  if (dayNumber(today) - dayNumber(latest.from) > staleAfterDays) {
    return {
      version: latest.version,
      text: `Newer Peppol rules may apply. This page has ${latest.version}`,
      stale: true,
    };
  }
  return { version: latest.version, text: `Peppol rules ${latest.version} in force`, stale: false };
}

export function localDay(date: Date): string {
  const part = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`;
}
