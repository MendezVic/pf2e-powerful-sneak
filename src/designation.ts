import { MODULE_ID } from './constants';

export interface Designation {
  targetActorUuid: string;
  targetName: string;
  expiresAfterRound: number | null;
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

export async function designate(actor: Actor, target: Actor): Promise<void> {
  if (!hasPowerfulSneak(actor)) throw new Error(game.i18n.localize(`${MODULE_ID}.error.noFeat`));
  const designation: Designation = {
    targetActorUuid: target.uuid,
    targetName: target.name,
    expiresAfterRound: expiryRound(),
  };
  await actor.setFlag(MODULE_ID, FLAG, designation);
}

export async function clearDesignation(actor: Actor): Promise<void> {
  await actor.unsetFlag(MODULE_ID, FLAG);
}

export function getDesignation(actor: Actor): Designation | null {
  const designation = actor.getFlag(MODULE_ID, FLAG);
  if (!designation || typeof designation !== 'object') return null;
  return designation as Designation;
}

export async function designateFromTokens(): Promise<void> {
  const actor = canvas.tokens.controlled[0]?.actor;
  const target = Array.from(game.user.targets)[0]?.actor;
  if (!actor || !target) throw new Error(game.i18n.localize(`${MODULE_ID}.error.selectTokens`));
  await designate(actor, target);
  ui.notifications.info(game.i18n.format(`${MODULE_ID}.notice.designated`, { target: target.name }));
}
