import { MODULE_ID } from './constants';
import { clearDesignation, getDesignation } from './designation';

type RollData = { terms?: RollTermData[]; options?: { bypass?: Bypass } };
type RollTermData = { class?: string; flavor?: string; results?: DieResult[]; terms?: RollTermData[] };
type DieResult = { result: number; active?: boolean };
type Bypass = { immunity?: { ignore?: string[] }; resistance?: { ignore?: { type: string; max: number }[] } };

function raisePrecisionDice(term: RollTermData, precision = false): boolean {
  const isPrecision = precision || term.flavor === 'precision';
  let changed = false;
  if (isPrecision && term.class === 'Die') {
    for (const result of term.results ?? []) {
      if (result.active !== false && result.result < 3) { result.result = 3; changed = true; }
    }
  }
  for (const child of term.terms ?? []) changed = raisePrecisionDice(child, isPrecision) || changed;
  return changed;
}

function bypassPrecision(roll: RollData): void {
  const bypass = (roll.options ??= {}).bypass ??= {};
  (bypass.immunity ??= {}).ignore = [...new Set([...(bypass.immunity.ignore ?? []), 'precision'])];
  (bypass.resistance ??= {}).ignore = [...(bypass.resistance.ignore ?? []).filter((entry) => entry.type !== 'precision'), { type: 'precision', max: Infinity }];
}

export function adjustPowerfulSneakRoll(roll: RollData): boolean {
  bypassPrecision(roll);
  return (roll.terms ?? []).reduce((changed, term) => raisePrecisionDice(term) || changed, false);
}

export function registerDamageHook(): void {
  Hooks.on('preCreateChatMessage', (message, data: { flags?: Record<string, unknown>; rolls?: string[] }) => {
    const context = (data.flags?.pf2e as { context?: { type?: string; actor?: string; target?: { actor?: string | null } } } | undefined)?.context;
    if (context?.type !== 'damage-roll' || !context.actor || !context.target?.actor) return;
    const actor = game.actors.get(context.actor);
    if (!actor || getDesignation(actor)?.targetActorUuid !== context.target.actor) return;
    data.rolls = (data.rolls ?? []).map((serialized) => {
      const roll = JSON.parse(serialized) as RollData;
      adjustPowerfulSneakRoll(roll);
      return JSON.stringify(roll);
    });
    void clearDesignation(actor);
  });
}
