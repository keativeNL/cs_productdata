import { describe, expect, it } from 'vitest';
import { STATUSES, statusOf } from '../ui/state';
import type { Proposal } from '../fix/rules';

const accepted = [{ status: 'geaccepteerd' }] as Proposal[];

describe('status per Model', () => {
  it('Aangepast in PIM gaat voor alle andere statussen', () => {
    expect(statusOf(undefined, [])).toBe('open');
    expect(statusOf({ decisions: {} }, accepted)).toBe('voorstel geaccepteerd');
    expect(statusOf({ decisions: {}, exported: true }, accepted)).toBe('geëxporteerd');
    expect(statusOf({ decisions: {}, exported: true, pimAangepast: '2026-12-14T15:00:00Z' }, accepted)).toBe('aangepast in PIM');
    expect(statusOf({ decisions: {}, pimAangepast: '2026-12-14T15:00:00Z' }, [])).toBe('aangepast in PIM');
    expect(STATUSES).toContain('aangepast in PIM');
  });
});
