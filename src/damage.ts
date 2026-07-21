import { MODULE_ID } from './constants';
import { clearDesignation, getDesignation } from './designation';

type RollData = { terms?: RollTermData[]; options?: { bypass?: Bypass } };
type RollTermData = { class?: string; flavor?: string; options?: { flavor?: string }; results?: DieResult[]; terms?: RollTermData[]; total?: number; [key: string]: unknown };
type DieResult = { result: number; active?: boolean };
type Bypass = { immunity?: { ignore?: string[] }; resistance?: { ignore?: { type: string; max: number }[] } };
type PrecisionAdjustment = { raised: number; totalDelta: number };

function raisePrecisionDice(term: unknown, precision = false): PrecisionAdjustment {
  if (!term || typeof term !== 'object') return { raised: 0, totalDelta: 0 };
  const node = term as RollTermData;
  // Damage grouping labels live in `options.flavor` in PF2e's serialized rolls.
  const isPrecision = precision || node.flavor === 'precision' || node.options?.flavor === 'precision';
  let raised = 0;
  let totalDelta = 0;
  if (isPrecision && node.class === 'Die') {
    for (const result of node.results ?? []) {
      if (result.active !== false && result.result < 3) {
        totalDelta += 3 - result.result;
        result.result = 3;
        raised += 1;
      }
    }
  }
  // PF2e DamageRoll serializes component dice under several nested term shapes
  // (including InstancePool rolls), not only `terms`.
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const child of value) {
      const adjustment = raisePrecisionDice(child, isPrecision);
      raised += adjustment.raised;
      totalDelta += adjustment.totalDelta;
    } else if (value && typeof value === 'object' && value !== node.results) {
      const adjustment = raisePrecisionDice(value, isPrecision);
      raised += adjustment.raised;
      totalDelta += adjustment.totalDelta;
    }
  }
  // Foundry serializes evaluated totals. Keep every affected parent (including
  // the DamageRoll total rendered on the card) in sync with the changed dice.
  if (totalDelta && typeof node.total === 'number') node.total += totalDelta;
  return { raised, totalDelta };
}

function bypassPrecision(roll: RollData): void {
  const bypass = (roll.options ??= {}).bypass ??= {};
  (bypass.immunity ??= {}).ignore = [...new Set([...(bypass.immunity.ignore ?? []), 'precision'])];
  (bypass.resistance ??= {}).ignore = [...(bypass.resistance.ignore ?? []).filter((entry) => entry.type !== 'precision'), { type: 'precision', max: Infinity }];
}

export function adjustPowerfulSneakRoll(roll: RollData): number {
  bypassPrecision(roll);
  return raisePrecisionDice(roll).raised;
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
    console.debug(`${MODULE_ID} | damage check`, {
      actorId: context.actor,
      targetRef,
      designation,
      matchesTarget,
    });
    if (!actor || !matchesTarget) return;
    let raisedDice = 0;
    const rolls = (data.rolls ?? []).map((serialized) => {
      const roll = JSON.parse(serialized) as RollData;
      raisedDice += adjustPowerfulSneakRoll(roll);
      return JSON.stringify(roll);
    });
    const dieLabel = raisedDice === 1 ? 'die was' : 'dice were';
    const flavor = `${data.flavor ?? ''}<p class="pf2e-powerful-sneak-note"><strong>Powerful Sneak</strong>: ${raisedDice} precision ${dieLabel} raised to 3.</p>`;

    // In v14 the pre-create data object is not the pending document source. Update
    // that source explicitly so PF2e's already-prepared DamageRoll is persisted.
    message.updateSource({ rolls, flavor });
    void clearDesignation(actor);
  });
}
