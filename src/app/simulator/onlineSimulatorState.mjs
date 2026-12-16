import { calculateRpBankCap } from "./gameRules.mjs";
import { createAttackSequence } from "./combatRules.mjs";
import { createHabitatInstance } from "./habitatRules.mjs";
import { normalizeOpenWaterPlacementPosition } from "./openWaterPlacementRules.mjs";
import { stunCreatureAbilities } from "./reefAbilityRules.mjs";
import { getEcosystemSchoolDensityCommitted, getSchoolDensityCapacity } from "./schoolDensityRules.mjs";
import { createStunnedStatus } from "./specialCardRules.mjs";
import { getPreparedTutorialFoundationPlacement } from "./tutorialLayoutLesson.mjs";
import { createCreatureInstance, getPersonalDeckType } from "./zoneRules.mjs";

// Only counts cross the wire for face-down cards. Never generate a local deck
// or derive a hidden card ID from the catalog, even during the initial deal.
function faceDown(count) {
  return Array(Number.isSafeInteger(count) && count > 0 ? count : 0).fill(null);
}

// A revision is a move, not necessarily a new turn. Hand-limit decisions can
// even change the acting seat while the same player's turn is in progress.
export function onlineTurnPresentation(match, cards, seen) {
  const { game, seat } = match;
  if (match.status !== "playing" || game.winner != null || !game.round || game.phase === "Setup") return null;
  const owner = (game.turnOwner ?? game.turn) === seat ? "player" : "opponent";
  if (seen?.round === game.round && seen.owner === owner) return null;
  const condition = cards[game.conditionId] ?? null;
  return {
    owner,
    turnLabel: owner === "player" ? "Your Turn" : "Opponent's Turn",
    roundNumber: game.round,
    condition,
    includeCondition: Boolean(condition && seen?.round !== game.round),
    includeRp: Boolean(game.turnIncome),
    ...game.turnIncome,
  };
}

function emptySlot(descriptor, id) {
  return {
    ...descriptor, count: 1, id, cardId: null, cardInstanceId: null,
    hostedCardIds: [], hostedCardInstanceIds: [], position: null,
  };
}

// V2's search screens need eligible copies, never the order of the hidden
// decks. Only a direct Support preview can be closed before committing play.
export function onlineSearchContext(search, cards, play = null) {
  const { sourceCardId, cardIds, actionName, effect, max, effectType } = search;
  const candidates = [...new Set(cardIds)];
  const context = {
    mode: "deck", sourceCardId, supportCardId: sourceCardId, actionName, effect,
    candidates, selected: [], max, maxSelect: max, onlineSearch: search, play,
  };
  if (effectType === "chooseFromTopDeck") {
    return { ...context, event: "choose-explorer-card", candidates: cardIds, mode: "explorer-top-five" };
  }
  if (cards[sourceCardId]?.kind === "support" || effectType !== "searchDeck") return context;
  if (actionName === "Momentum") return { ...context, event: "choose-school-momentum" };
  if (max > 1 && search.min === 0) return { ...context, event: "choose-onplay-multi-search", mode: "onplay-multi-search" };
  if (max > 1) return context;
  if (!Object.keys(effect).length) return { ...context, event: "choose-action-search-card", searchCandidates: candidates };
  return { ...context, event: "choose-creature-action-search" };
}

function createFoundation(entry, card, index, count) {
  const placement = normalizeOpenWaterPlacementPosition(entry.position)
    ?? getPreparedTutorialFoundationPlacement(index, count);
  return {
    id: entry.id, cardId: entry.cardId, name: card.name, image: card.image,
    ...placement,
    health: entry.health ?? card.health ?? 0, maxHealth: entry.maxHealth ?? card.health ?? 0,
    playedTurn: Math.max(1, entry.entered ?? 1), stageEnteredTurn: Math.max(1, entry.entered ?? 1),
    upgradeCost: entry.upgradeCost,
    statuses: entry.stunned ? [createStunnedStatus()] : [],
    rpPenaltyNextTurn: entry.penalty ?? 0,
    // The server's slot number indexes the expanded, printed slot sequence.
    slots: (card.slots ?? []).flatMap((slot, group) =>
      Array.from({ length: slot.count ?? 1 }, (_, repeat) => emptySlot(slot, `${entry.id}-${group}-${repeat}`))),
  };
}

function seatState(player, cards, condition, mine, hidden) {
  const board = hidden ? [] : player.board;
  const foundations = board.filter(entry => getPersonalDeckType(cards[entry.cardId]) === "foundation");
  const corals = foundations.map((entry, index) => createFoundation(entry, cards[entry.cardId], index, foundations.length));
  const byFoundation = new Map(corals.map(coral => [coral.id, coral]));
  const habitatInstances = [];
  const reefCreatureInstances = [];
  const orphanCreatures = [];
  const schoolDensityCommitmentsByInstanceId = {};
  let creatureStatuses = {};
  const creatures = board.filter(entry => cards[entry.cardId]?.kind === "creature" && !byFoundation.has(entry.id));
  const creatureIds = new Set(creatures.map(entry => entry.id));
  const hosted = new Map();
  for (const entry of creatures) {
    if (entry.stunned) creatureStatuses = stunCreatureAbilities(creatureStatuses, entry.id, null);
    if (entry.density != null) schoolDensityCommitmentsByInstanceId[entry.id] = entry.density;
    if (!creatureIds.has(entry.host)) continue;
    if (!hosted.has(entry.host)) hosted.set(entry.host, []);
    hosted.get(entry.host).push(entry);
  }

  for (const entry of board) {
    const card = cards[entry.cardId];
    if (card?.kind !== "habitat") continue;
    const habitat = createHabitatInstance(card, entry.id, cards);
    habitat.maxHealth = entry.maxHealth ?? card.health ?? 40;
    habitat.currentHealth = entry.health ?? habitat.maxHealth;
    habitat.position = normalizeOpenWaterPlacementPosition(entry.position);
    habitatInstances.push(habitat);
  }
  for (const entry of creatures) {
    if (creatureIds.has(entry.host)) continue;
    const children = hosted.get(entry.id) ?? [];
    const extras = {
      hostedCardIds: children.map(child => child.cardId),
      hostedCardInstanceIds: children.map(child => child.id),
      hostedSchoolDensityRequirements: children.map(child => child.density ?? null),
      ...(entry.density != null && { schoolDensityRequirementAtPlay: entry.density }),
      ...(entry.attackLockedUntil != null && { attackLockedUntil: entry.attackLockedUntil }),
    };
    const host = byFoundation.get(entry.host);
    // An upgraded Foundation can carry forward an occupied slot that no
    // longer appears on the new card. Keep its authoritative index.
    if (host && Number.isInteger(entry.slot) && entry.slotDescriptor) {
      host.slots[entry.slot] = emptySlot(entry.slotDescriptor, `${host.id}-extra-${entry.slot}`);
    }
    const slot = host?.slots[entry.slot];
    if (slot && !slot.cardId) {
      Object.assign(slot, extras, { cardId: entry.cardId, cardInstanceId: entry.id });
      continue;
    }
    // Removing a Foundation detaches its occupants. Their hosted cards still
    // belong to the same physical creature, even when several copies exist.
    const zone = cards[entry.cardId].zone === "ocean" ? reefCreatureInstances : orphanCreatures;
    zone.push(createCreatureInstance(entry.cardId, entry.id, {
      ...extras, position: normalizeOpenWaterPlacementPosition(entry.position),
    }));
  }
  // Earlier overflow occupants can leave between upgrades. Fill any gap so
  // printed slot indexes and target anchors still match the server.
  for (const host of corals) {
    host.slots = Array.from(host.slots, (slot, index) => slot ?? emptySlot({}, `${host.id}-extra-${index}`));
  }

  return {
    foundationDeck: faceDown(player.foundationCount),
    palsDeck: faceDown(player.palsCount),
    hand: mine ? [...player.hand] : faceDown(player.handCount),
    corals, habitatInstances, habitats: habitatInstances.map(entry => entry.cardId),
    reefCreatureInstances, reefCreatures: reefCreatureInstances.map(entry => entry.cardId), orphanCreatures,
    discardPile: [...(player.discard ?? [])], lostZone: [...(player.lost ?? [])],
    rp: hidden ? 3 : player.rp, vp: hidden ? 0 : player.vp,
    rpCap: (!hidden ? player.rpCap : null) ?? calculateRpBankCap(board.map(entry => cards[entry.cardId]), condition),
    conditionDensityUses: hidden ? {} : { ...player.usedDiscounts },
    schoolDensityCommitmentsByInstanceId,
    aideUsed: !hidden && !!player.aideUsed,
    flashingAlarmAttackBonus: !hidden && player.flashingAlarm ? { ...player.flashingAlarm } : null,
    blueCrabRecycleUsedTurn: null, supportBlockedUntilRound: 0, resilienceUsedCardIds: [],
    actionCooldowns: {}, actionUses: {}, creatureStatuses,
  };
}

/** Convert a seat-scoped projectFriendGame response to the simulator's board
 * shape. The server continues to own legal actions, rolls, scoring and turns. */
export function onlineSimulatorState(match, cardsById) {
  if (!match?.game) return null;
  const { game, seat } = match;
  if (seat !== 0 && seat !== 1) throw new TypeError("An online player seat is required.");
  const condition = cardsById[game.conditionId];
  const setup = game.phase === "Setup";
  const finished = match.status === "finished" || match.status === "closed" || game.winner != null;
  const isPlayerTurn = !finished && game.turn === seat;
  const effectDraw = game.actions?.find(({ action, drawCount }) => action.type === "effect" && drawCount > 0);
  const drawing = isPlayerTurn && (effectDraw || (game.phase === "Choose" &&
    game.actions?.some(({ action }) => action.type === "draw" || action.type === "drawCards")));
  const gamePhase = finished ? "finished" : setup ? "setup" : !isPlayerTurn ? "opponent" : drawing ? "draw" : "main";
  const own = seatState(game.players[seat], cardsById, condition, true, false);
  const opponent = seatState(game.players[1 - seat], cardsById, condition, false, setup);
  const draws = effectDraw?.drawCount ?? game.draws ?? 1;
  const target = Math.min(draws, own.palsDeck.length + own.foundationDeck.length);
  const log = game.log ?? [];
  return {
    scriptedTutorialScenario: null,
    revision: match.revision,
    hand: own.hand, foundationDeck: own.foundationDeck, palsDeck: own.palsDeck,
    playerCorals: own.corals, playerHabitatInstances: own.habitatInstances,
    playerReefCreatureInstances: own.reefCreatureInstances, playerOrphanCreatureInstances: own.orphanCreatures,
    discardPile: own.discardPile, lostZone: own.lostZone, rp: own.rp, vp: own.vp, rpCap: own.rpCap,
    conditionDensityUses: own.conditionDensityUses, schoolDensityCommitmentsByInstanceId: own.schoolDensityCommitmentsByInstanceId,
    flashingAlarmAttackBonus: own.flashingAlarmAttackBonus, aideUsed: own.aideUsed, creatureStatuses: own.creatureStatuses,
    opponent, victoryTarget: game.target, activeConditionId: game.conditionId ?? null,
    conditionDeck: faceDown(game.conditionCount), persistentConditionIds: [...(game.persistent ?? [])],
    startingPlayer: game.first == null ? null : game.first === seat ? "player" : "opponent",
    round: game.round, turn: Math.max(1, game.round), gamePhase, remotePhase: game.phase, isPlayerTurn,
    openingOpponentTurn: false, hasDrawnThisTurn: !setup && !drawing && game.phase !== "Choose",
    turnDrawSelection: drawing ? { requested: draws, target, shortfall: draws - target, foundation: 0, pals: 0 } : null,
    log: [...log].reverse(), turnLog: log.slice(-12),
  };
}

function* hostedReferences(entry, coralId, prefix) {
  for (const [index, instanceId] of (entry.hostedCardInstanceIds ?? []).entries()) {
    yield { cardId: entry.hostedCardIds[index], coralId, slotId: `${prefix}:${index}`, instanceId };
  }
}

// The rendered board uses location-specific target IDs. Keep these translations
// separate from the server's canonical identity for duplicate and hosted cards.
function* references(state, owner) {
  if (!state || (owner !== "player" && owner !== "opponent")) return;
  const opponent = owner === "opponent";
  const side = opponent ? state.opponent : state;
  for (const coral of (opponent ? side.corals : side.playerCorals)) {
    yield { cardId: coral.cardId, coralId: coral.id, slotId: "__foundation__", instanceId: coral.id };
    for (const slot of coral.slots) {
      if (!slot.cardInstanceId) continue;
      yield { cardId: slot.cardId, coralId: coral.id, slotId: slot.id, instanceId: slot.cardInstanceId };
      yield* hostedReferences(slot, coral.id, `hosted:${slot.id}`);
    }
  }
  for (const entry of (opponent ? side.reefCreatureInstances : side.playerReefCreatureInstances)) {
    yield { cardId: entry.cardId, coralId: "__reef__", slotId: `reef-${entry.instanceId}`, instanceId: entry.instanceId };
  }
  for (const entry of (opponent ? side.orphanCreatures : side.playerOrphanCreatureInstances)) {
    yield { cardId: entry.cardId, coralId: "__orphan__", slotId: `orphan-${entry.instanceId}`, instanceId: entry.instanceId };
    yield* hostedReferences(entry, "__orphan__", `orphan-hosted:${entry.instanceId}`);
  }
  for (const entry of (opponent ? side.habitatInstances : side.playerHabitatInstances)) {
    yield { cardId: entry.cardId, coralId: "__habitat__", slotId: `habitat-${entry.instanceId}`, instanceId: entry.instanceId };
  }
}

export function onlineInstance(state, owner, id) {
  for (const ref of references(state, owner)) if (ref.instanceId === id) return ref;
  return null;
}

// A queued On Play or copied attack is already committed. Reconstruct its
// reticles from the legal targets so rejoining the match resumes targeting.
export function pendingOnlineAttack(state, options) {
  const first = options?.[0];
  if (!first?.attackDice || first.action.type !== "effect") return null;
  const source = onlineInstance(state, "player", first.sourceId);
  if (!source) return null;
  const targets = [];
  for (const item of options) {
    if (item.sourceId !== first.sourceId || !item.attackDice || item.action.ensnare) continue;
    const ref = onlineInstance(state, "opponent", item.action.target);
    if (!ref) continue;
    const alternatives = options.filter(option => option.action.target === ref.instanceId);
    targets.push({ ...ref, onlineMove: item.action, alternatives });
  }
  if (!targets.length) return null;
  return {
    attackerCoralId: source.coralId, attackerSlotId: source.slotId, attackerCardId: source.cardId,
    attackerInstanceId: source.instanceId, attackerActionKey: source.instanceId,
    attackOverride: { attackDice: first.attackDice }, sequence: createAttackSequence(),
    onPlay: true, costCommitted: true, targets, allTargets: targets,
  };
}

// Dragging cards around the reef only changes this player's view. Retain that
// layout across polls, but take the identities and contents from the server.
export function applyOnlineLayout(state, layout, cards) {
  if (!state || !layout) return state;
  return { ...state, playerCorals: state.playerCorals.map(coral => {
    const entry = layout[coral.id];
    if (!entry || (entry.cardId !== coral.cardId && !isLaterStage(cards, entry.cardId, coral.cardId))) return coral;
    return {
      ...coral, x: entry.x, y: entry.y,
      slots: coral.slots.map(slot => entry.positions[slot.id]
        ? { ...slot, position: entry.positions[slot.id] } : slot),
    };
  }) };
}

function isLaterStage(cards, from, to) {
  const seen = new Set();
  while (cards?.[from]?.upgrade?.canUpgrade && !seen.has(from)) {
    seen.add(from);
    from = cards[from].upgrade.nextCardId;
    if (from === to) return true;
  }
  return false;
}

function boardStats(state, owner, cards) {
  const mine = owner === "player";
  const foundations = mine ? state.playerCorals : state.opponent.corals;
  const committed = getEcosystemSchoolDensityCommitted({
    foundations,
    reefCreatureInstances: mine ? state.playerReefCreatureInstances : state.opponent.reefCreatureInstances,
    orphanCreatureInstances: mine ? state.playerOrphanCreatureInstances : state.opponent.orphanCreatures,
    commitmentsByInstanceId: (mine ? state : state.opponent).schoolDensityCommitmentsByInstanceId,
  }, cards, owner);
  return { committed, capacity: getSchoolDensityCapacity(foundations, cards), vp: (mine ? state : state.opponent).vp };
}

// Only a change of stage on the same physical Foundation is an upgrade.
export function onlineUpgrades(before, after, cards) {
  if (!before?.round || !after?.round) return [];
  const events = [];
  for (const owner of ["player", "opponent"]) {
    const corals = state => owner === "player" ? state.playerCorals : state.opponent.corals;
    const previous = new Map(corals(before).map(coral => [coral.id, coral.cardId]));
    for (const coral of corals(after)) {
      const fromCardId = previous.get(coral.id);
      if (fromCardId === coral.cardId || !isLaterStage(cards, fromCardId, coral.cardId)) continue;
      events.push({
        owner, coralId: coral.id, cardInstanceId: `foundation:${coral.id}`,
        fromCardId, toCardId: coral.cardId, cardName: coral.name, cost: coral.upgradeCost,
        transactionId: `upgrade:${owner}:${coral.id}:${coral.cardId}`,
        before: boardStats(before, owner, cards), after: boardStats(after, owner, cards),
      });
    }
  }
  return events;
}

export function onlineInspectionId(state, inspection) {
  if (!inspection) return null;
  const { owner, coralId, cardId, habitatInstanceId } = inspection;
  let slotId = inspection.slotId?.replace(/^(?:opponent|player)-/, "");
  if (habitatInstanceId) slotId = `habitat-${habitatInstanceId}`;
  else if (inspection.foundation && coralId) slotId = "__foundation__";
  else slotId = slotId?.replace(/^(.+):hosted:(\d+)$/, "hosted:$1:$2");
  for (const ref of references(state, owner)) {
    if (cardId && ref.cardId !== cardId) continue;
    if (coralId && ref.coralId !== coralId) continue;
    if (ref.slotId === slotId && (slotId !== "__foundation__" || coralId)) return ref.instanceId;
  }
  return null;
}
