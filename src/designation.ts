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
const SOCKET_CHANNEL = `module.${MODULE_ID}`;
type MarkerAction = 'create-marker' | 'remove-marker';
type SocketRequest = { kind: 'request'; action: MarkerAction; requestId: string; senderId: string; actorUuid: string; targetActorUuid: string; designation: Designation };
type SocketResult = { kind: 'result' | 'error'; requestId: string; targetId: string; message?: string };
const pendingRequests = new Map<string, { resolve: () => void; reject: (error: Error) => void; timeout: number }>();

function hasPowerfulSneak(actor: Actor): boolean {
  return actor.items.some(
    (item) => item.type === 'feat' && (item.system as { slug?: string }).slug === 'powerful-sneak',
  );
}

function expiryRound(): number | null {
  // A designation made during this turn lasts through the rogue's next turn.
  return game.combat?.round ? game.combat.round + 1 : null;
}

function markerData(actor: Actor): Record<string, unknown> {
  return {
    name: 'Powerful Sneak: Designated', type: 'effect',
    img: 'systems/pf2e/icons/features/classes/sneak-attack.webp',
    system: { duration: { value: 1, unit: 'rounds', expiry: 'turn-end' }, rules: [], tokenIcon: { show: true } },
    flags: { [MODULE_ID]: { designation: true, rogue: actor.uuid } },
  };
}

async function createMarker(actor: Actor, target: Actor, designation: Designation): Promise<void> {
  const [effect] = await target.createEmbeddedDocuments('Item', [markerData(actor)]);
  if (effect) await actor.setFlag(MODULE_ID, FLAG, { ...designation, effectId: effect.id });
}

async function removeMarker(target: Actor, effectId: string): Promise<void> {
  await target.deleteEmbeddedDocuments('Item', [effectId]);
}

function requestGm(action: MarkerAction, actor: Actor, target: Actor, designation: Designation): Promise<void> {
  if (game.user.isGM) return action === 'create-marker'
    ? createMarker(actor, target, designation)
    : designation.effectId ? removeMarker(target, designation.effectId) : Promise.resolve();
  const requestId = foundry.utils.randomID();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error('No GM responded to the Powerful Sneak marker request.'));
    }, 10_000);
    pendingRequests.set(requestId, { resolve, reject, timeout });
    const request: SocketRequest = { kind: 'request', action, requestId, senderId: game.user.id, actorUuid: actor.uuid, targetActorUuid: target.uuid, designation };
    game.socket.emit(SOCKET_CHANNEL, request);
  });
}

async function handleRequest(request: SocketRequest): Promise<void> {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  try {
    const [actor, target] = await Promise.all([foundry.utils.fromUuid(request.actorUuid), foundry.utils.fromUuid(request.targetActorUuid)]);
    const requester = game.users.get(request.senderId);
    if (!(actor instanceof Actor) || !(target instanceof Actor) || !requester || !actor.testUserPermission(requester, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
      throw new Error('The requester is not allowed to manage this designation.');
    }
    if (request.action === 'create-marker') {
      if (!hasPowerfulSneak(actor)) throw new Error('The actor does not have Powerful Sneak.');
      const current = getDesignation(actor);
      if (!current || current.targetActorUuid !== request.designation.targetActorUuid) throw new Error('The designation is no longer current.');
      await createMarker(actor, target, request.designation);
    } else if (request.designation.effectId) {
      await removeMarker(target, request.designation.effectId);
    }
    game.socket.emit(SOCKET_CHANNEL, { kind: 'result', requestId: request.requestId, targetId: request.senderId } satisfies SocketResult);
  } catch (error) {
    game.socket.emit(SOCKET_CHANNEL, { kind: 'error', requestId: request.requestId, targetId: request.senderId, message: error instanceof Error ? error.message : String(error) } satisfies SocketResult);
  }
}

export function registerDesignationSocket(): void {
  game.socket.on(SOCKET_CHANNEL, (message: SocketRequest | SocketResult) => {
    if (message.kind === 'request') { void handleRequest(message); return; }
    if (message.targetId !== game.user.id) return;
    const pending = pendingRequests.get(message.requestId);
    if (!pending) return;
    window.clearTimeout(pending.timeout);
    pendingRequests.delete(message.requestId);
    if (message.kind === 'error') pending.reject(new Error(message.message ?? 'The GM could not update the designation marker.'));
    else pending.resolve();
  });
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
    if (priorTarget instanceof Actor && prior.effectId) await requestGm('remove-marker', actor, priorTarget, prior);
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
  await requestGm('create-marker', actor, target, designation);
}

export async function clearDesignation(actor: Actor): Promise<void> {
  const designation = getDesignation(actor);
  if (designation?.targetActorUuid && designation.effectId) {
    const target = await foundry.utils.fromUuid(designation.targetActorUuid);
    if (target instanceof Actor) await requestGm('remove-marker', actor, target, designation);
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
