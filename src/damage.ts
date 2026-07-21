import { MODULE_ID } from './constants';
import { clearDesignation, getDesignation } from './designation';

type RollData = { terms?: RollTermData[]; options?: { bypass?: Bypass } };
type RollTermData = { class?: string; flavor?: string; results?: DieResult[]; terms?: RollTermData[]; [key: string]: unknown };
type DieResult = { result: number; active?: boolean };
type Bypass = { immunity?: { ignore?: string[] }; resistance?: { ignore?: { type: string; max: number }[] } };

function raisePrecisionDice(term: unknown, precision = false): boolean {
  if (!term || typeof term !== 'object') return false;
  const node = term as RollTermData;
  const isPrecision = precision || node.flavor === 'precision';
  let changed = false;
  if (isPrecision && node.class === 'Die') {
    for (const result of node.results ?? []) {
      if (result.active !== false && result.result < 3) { result.result = 3; changed = true; }
    }
  }
  // PF2e DamageRoll serializes component dice under several nested term shapes
  // (including InstancePool rolls), not only `terms`.
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const child of value) changed = raisePrecisionDice(child, isPrecision) || changed;
    else if (value && typeof value === 'object' && value !== node.results) changed = raisePrecisionDice(value, isPrecision) || changed;
  }
  return changed;
}

function bypassPrecision(roll: RollData): void {
  const bypass = (roll.options ??= {}).bypass ??= {};
  (bypass.immunity ??= {}).ignore = [...new Set([...(bypass.immunity.ignore ?? []), 'precision'])];
  (bypass.resistance ??= {}).ignore = [...(bypass.resistance.ignore ?? []).filter((entry) => entry.type !== 'precision'), { type: 'precision', max: Infinity }];
}

export function adjustPowerfulSneakRoll(roll: RollData): boolean {
  bypassPrecision(roll);
  return raisePrecisionDice(roll);
}

export function registerDamageHook(): void {
  Hooks.on('preCreateChatMessage', (message, data: { flags?: Record<string, unknown>; rolls?: string[]; flavor?: string }) => {
    const context = (data.flags?.pf2e as { context?: { type?: string; actor?: string; target?: { actor?: string | null; token?: string | null } } } | undefined)?.context;
    if (context?.type !== 'damage-roll' || !context.actor) return;
    const actor = game.actors.get(context.actor);
    const designation = actor ? getDesignation(actor) : null;
    const targetRef = context.target?.actor ?? context.target?.token ?? '';
    const matchesTarget = Boolean(designation && targetRef && [
      designation.targetActorId,
      designation.targetActorUuid,
      designation.targetTokenId ?? '',
      designation.targetTokenUuid ?? '',
      `Actor.${designation.targetActorId}`,
    ].some((id) => id === targetRef || id.endsWith(`.${targetRef}`)));
    if (!actor || !matchesTarget) return;
    data.rolls = (data.rolls ?? []).map((serialized) => {
      const roll = JSON.parse(serialized) as RollData;
      adjustPowerfulSneakRoll(roll);
      return JSON.stringify(roll);
    });
    data.flavor = `${data.flavor ?? ''}<p class="pf2e-powerful-sneak-note"><strong>Powerful Sneak</strong>: precision Sneak Attack dice below 3 were raised to 3.</p>`;
    void clearDesignation(actor);
  });
}
