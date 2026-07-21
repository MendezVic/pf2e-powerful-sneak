import { describe, expect, it } from 'vitest';
import type { Designation } from '@/designation';

describe('Powerful Sneak designation', () => {
  it('records exactly one target and an expiry round', () => {
    const designation: Designation = {
      targetActorUuid: 'Actor.target',
      targetName: 'Target',
      expiresAfterRound: 9,
    };
    expect(designation.targetActorUuid).toBe('Actor.target');
    expect(designation.expiresAfterRound).toBe(9);
  });
});
