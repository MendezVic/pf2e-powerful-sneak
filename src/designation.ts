import { MODULE_ID } from './constants';

export interface Designation {
  targetActorId: string;
  targetActorUuid: string;
  targetTokenId?: string;
  targetTokenUuid?: string;
  targetName: string;
  expiresAfterRound: number | null;
  effectId?: string;
}

const FLAG = 'designation';

function hasPowerfulSneak(actor: Actor): boolean {
  return actor.items.some(
    (item) => item.type === 'feat' && (item.system as { slug?: string }).slug === 'powerful-sneak',
  );
}

function expiryRound(): number | null {
  // A designation made during this turn lasts through the rogue's next turn.
  return game.combat?.round ? game.combat.round + 1 : null;
}

export async function designate(
  actor: Actor,
  target: Actor,
  token?: { document: { id: string; uuid: string } },
): Promise<void> {
  if (!hasPowerfulSneak(actor)) throw new Error(game.i18n.localize(`${MODULE_ID}.error.noFeat`));
  const prior = getDesignation(actor);
  if (prior?.targetActorUuid) {
    const priorTarget = await foundry.utils.fromUuid(prior.targetActorUuid);
    if (priorTarget instanceof Actor && prior.effectId) await priorTarget.deleteEmbeddedDocuments('Item', [prior.effectId]);
  }
  const designation: Designation = {
    targetActorId: target.id,
    targetActorUuid: target.uuid,
    targetTokenId: token?.document.id,
    targetTokenUuid: token?.document.uuid,
    targetName: target.name,
    expiresAfterRound: expiryRound(),
  };
  await actor.setFlag(MODULE_ID, FLAG, designation);
  try {
    const [effect] = await target.createEmbeddedDocuments('Item', [{
      name: 'Powerful Sneak: Designated', type: 'effect',
      img: 'systems/pf2e/icons/features/classes/sneak-attack.webp',
      system: { duration: { value: 1, unit: 'rounds', expiry: 'turn-end' }, rules: [], tokenIcon: { show: true } },
      flags: { [MODULE_ID]: { designation: true, rogue: actor.uuid } },
    }]);
    if (effect) await actor.setFlag(MODULE_ID, FLAG, { ...designation, effectId: effect.id });
  } catch (error) {
    console.warn(`${MODULE_ID} | unable to create target marker`, error);
  }
}

export async function clearDesignation(actor: Actor): Promise<void> {
  const designation = getDesignation(actor);
  if (designation?.targetActorUuid && designation.effectId) {
    const target = await foundry.utils.fromUuid(designation.targetActorUuid);
    if (target instanceof Actor) await target.deleteEmbeddedDocuments('Item', [designation.effectId]);
  }
  await actor.unsetFlag(MODULE_ID, FLAG);
}

export function getDesignation(actor: Actor): Designation | null {
  const designation = actor.getFlag(MODULE_ID, FLAG);
  if (!designation || typeof designation !== 'object') return null;
  return designation as Designation;
}

export async function designateFromTokens(): Promise<void> {
  const actor = canvas.tokens.controlled[0]?.actor;
  const targetToken = Array.from(game.user.targets)[0];
  const target = targetToken?.actor;
  if (!actor || !target || !targetToken) throw new Error(game.i18n.localize(`${MODULE_ID}.error.selectTokens`));
  await designate(actor, target, targetToken);
  ui.notifications.info(game.i18n.format(`${MODULE_ID}.notice.designated`, { target: target.name }));
}
