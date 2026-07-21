import './styles.css';
import { MODULE_ID } from './constants';
import { clearDesignation, designate, designateFromTokens, getDesignation, registerDesignationSocket } from './designation';
import { registerDamageHook } from './damage';

export interface PowerfulSneakApi {
  version: string;
  /** Opens the system's Sneak action. The player chooses the feat's designated target afterwards. */
  sneak: () => Promise<unknown>;
  designate: typeof designate;
  designateFromTokens: typeof designateFromTokens;
  clearDesignation: typeof clearDesignation;
  getDesignation: typeof getDesignation;
}

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | init`);
  registerDamageHook();
});

Hooks.once('ready', () => {
  registerDesignationSocket();
  const module = game.modules.get(MODULE_ID);
  const version = module?.version ?? '0.0.0';
  const api: PowerfulSneakApi = {
    version,
    sneak: () => game.pf2e.actions.sneak({ event: new Event('powerful-sneak') }),
    designate,
    designateFromTokens,
    clearDesignation,
    getDesignation,
  };
  // `api` is the Foundry convention for a public API, but isn't a typed field on Module.
  if (module) (module as { api?: PowerfulSneakApi }).api = api;
  console.log(`${MODULE_ID} | ready (v${version})`);
});
