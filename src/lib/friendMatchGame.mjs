import { canCardOccupySlot } from "../data/cards/types.js";
import {
  addResourceWithinCap, calculateAttachedCreatureDefenseBonus, calculateRpBankCap, calculateVictoryPoints,
  conditionPreventsCardPlay, determineVictoryResult, parseLegacyAttackText, preserveDamageOnUpgrade, rollDie,
} from "../app/simulator/gameRules.mjs";
import { consumeSchoolDensityConditionDiscount, drawConditionCard, getEffectiveSchoolDensityRequirement } from "../app/simulator/conditionRules.mjs";
import { evaluateHabitatComposition, getHabitatRequirementError, resolveEndOfTurnHabitatMaintenance } from "../app/simulator/habitatRules.mjs";
import {
  canHostSpecialPlacement, getOceanicApexSacrificeChoices, getPersonalDeckType,
  getRequiredOceanicPredatorCount, resolvePlenteousDestruction,
} from "../app/simulator/zoneRules.mjs";
import { getSchoolDensityCapacity } from "../app/simulator/schoolDensityRules.mjs";
import {
  attackCanTargetCard, attackerHasDisadvantageFromMassive, beginFlashingAlarmTurn, cardHasRegenerate,
  createRegenerateDecision, endFlashingAlarmTurn, getCloakDefenseBonus, getDarknessShroudDefenseBonus,
  getFlashingAlarmAttackBonus, getKingOfCamouflageDefenseBonus, getNightVisionAttackBonus,
  ignoresEffectWhileAttacking, resolveDefenseRoll, resolveRegenerateDecision, resolveToxicConsumption,
  shouldSelfDiscardAfterConsume, triggerFlashingAlarm,
} from "../app/simulator/combatRules.mjs";
import { getNeurotoxicDefenseFlips } from "../app/simulator/reefAbilityRules.mjs";
import { queueCardEffects, effectChoices, resolveCardEffect, canPlayFriendSupport, privateDeckPeek } from "./friendMatchEffects.mjs";

const personalDecks = ["foundation", "pals"];
const foundation = card => getPersonalDeckType(card) === "foundation";
const base = card => foundation(card) && Number(card.stage ?? 0) === 0;
const effects = ability => ability?.effects ?? (ability?.effect ? [ability.effect] : []);
const textOf = rule => typeof rule === "string" ? rule : rule?.text ?? "";
const nameOf = (catalog, id) => catalog[id]?.name ?? id;
const boardCards = (player, catalog) => player.board.map(entry => catalog[entry.cardId]);
const habitats = (player, catalog) => boardCards(player, catalog).filter(card => card.kind === "habitat").map(card => card.id);

function randomFraction() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
}

function shuffled(cards, random) {
  const next = [...cards];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function deal(deck, catalog, random) {
  const piles = { foundation: [], pals: [] };
  for (const { cardId, quantity } of deck.cards) {
    const card = catalog[cardId];
    if (!card || card.kind === "condition" || !Number.isInteger(quantity) || quantity < 1 || quantity > 4) throw new Error("Invalid deck entry.");
    piles[getPersonalDeckType(card)].push(...Array(quantity).fill(cardId));
  }
  const canStart = id => base(catalog[id]) && (catalog[id].cost?.rp ?? 0) <= 3;
  if (!piles.foundation.some(canStart)) throw new Error("This deck needs a starting Foundation playable for 3 RP.");
  const foundations = shuffled(piles.foundation, random);
  if (!foundations.slice(0, 4).some(canStart)) {
    const eligible = foundations.map((id, i) => canStart(id) ? i : -1).filter(i => i >= 0);
    const from = eligible[Math.floor(random() * eligible.length)];
    const to = Math.floor(random() * 4);
    [foundations[from], foundations[to]] = [foundations[to], foundations[from]];
  }
  const pals = shuffled(piles.pals, random);
  return { foundation: foundations.slice(4), pals: pals.slice(4),
    hand: shuffled([...foundations.slice(0, 4), ...pals.slice(0, 4)], random),
    board: [], discard: [], lost: [], rp: 3, usedDiscounts: {}, aideUsed: false };
}

export function createFriendGame(decks, catalog, random = randomFraction) {
  if (decks.length !== 2) throw new Error("A friend match requires two decks.");
  const first = random() < .5 ? 0 : 1;
  return { version: 1, first, turn: first, round: 0, phase: "Setup", target: 30, winner: null,
    players: decks.map(deck => deal(deck, catalog, random)), serial: 0, draws: 0, pending: [],
    conditions: [], persistent: [], conditionId: null, log: [`Player ${first + 1} won the opening coin toss.`] };
}

function note(game, message) {
  game.log = [...game.log.slice(-39), message];
}

function rpCap(game, player, catalog) {
  return calculateRpBankCap(boardCards(player, catalog), catalog[game.conditionId]);
}

function collect(game, catalog) {
  const player = game.players[game.turn];
  const condition = catalog[game.conditionId];
  let income = 1;
  for (const entry of player.board) {
    const card = catalog[entry.cardId];
    if (!foundation(card)) continue;
    const blocked = condition?.effects?.some(e => e.type === "preventRpGeneration"
      && e.targetKind === card.kind && e.targetWeaknesses?.some(w => card.weaknesses?.includes(w)));
    const printed = (card.passives ?? []).reduce((sum, passive) => {
      const gain = effects(passive).find(e => e.type === "gainResource" && e.resource === "rp");
      return sum + Number(gain?.amount ?? textOf(passive).match(/collect\s+(\d+)\s*rp at the start/i)?.[1] ?? 0);
    }, 0);
    if (!blocked && !entry.stunned) income += Math.max(0, printed - (entry.penalty ?? 0));
    entry.penalty = 0;
  }
  const previous = player.rp;
  player.rp = addResourceWithinCap(previous, income, rpCap(game, player, catalog));
  note(game, `Player ${game.turn + 1} collected ${Math.max(0, player.rp - previous)} RP.`);
  game.phase = "Build";
}

function beginTurn(game, catalog, random) {
  if (game.turn === game.first) {
    game.round++;
    const next = drawConditionCard({ conditionDeck: game.conditions, persistentConditionIds: game.persistent,
      conditionIds: Object.values(catalog).filter(c => c.kind === "condition").map(c => c.id), random });
    game.conditions = next.conditionDeck;
    game.conditionId = next.conditionId;
    if (["sardine-run", "krill-ball"].includes(next.conditionId)) game.persistent.push(next.conditionId);
    if (next.conditionId) note(game, `Round ${game.round} · ${nameOf(catalog, next.conditionId)}`);
    for (const p of game.players) p.rp = Math.min(p.rp, rpCap(game, p, catalog));
  }
  game.phase = "Choose";
  game.players[game.turn].aideUsed = false;
  const player = game.players[game.turn];
  player.flashingAlarm = beginFlashingAlarmTurn(player.flashingAlarm);
  game.draws = Math.max(0, 1 + (catalog[game.conditionId]?.effects ?? []).reduce((n,e) => n + (e.type === "modifyTurnDraw" ? e.amount : 0), 0));
  if (!game.draws) collect(game, catalog);
}

function plays(game, seat, catalog) {
  const player = game.players[seat], enemy = game.players[1 - seat];
  const condition = catalog[game.conditionId];
  const inPlay = boardCards(player, catalog);
  const foundations = player.board.filter(e => foundation(catalog[e.cardId]));
  const output = [];
  for (const id of new Set(player.hand)) {
    const card = catalog[id];
    if ((player.lockedCards ?? []).filter(x => x === id).length >= player.hand.filter(x => x === id).length) continue;
    if (game.phase === "Setup" && !base(card)) continue;
    if (conditionPreventsCardPlay(card, condition) || getHabitatRequirementError(card, habitats(player, catalog))) continue;
    if (card.playRequirements?.some(r => r.requiredKind === "habitat" && !inPlay.some(c => c.kind === "habitat" && (!r.cardId || c.id === r.cardId)))) continue;
    if (card.playRequirements?.some(r => r.type === "ecosystemComposition") && !evaluateHabitatComposition(card, inPlay, catalog).valid) continue;
    const predators = inPlay.filter(c => c.zone === "ocean" && c.category === "predator").length;
    if (predators < getRequiredOceanicPredatorCount(card)) continue;
    const rules = [...(card.specialRules ?? []), ...(card.playRequirements ?? [])].map(textOf).join(" ");
    const fishMinimum = Number(rules.match(/requires?\s+(\d+)\s+oceanic fish/i)?.[1] ?? 0);
    if (fishMinimum > inPlay.filter(c => c.zone === "ocean" && c.category === "fish" && !foundation(c)).length) continue;
    if (/requires? an oceanic predator or oceanic apex/i.test(rules) && !inPlay.some(c => c.zone === "ocean" && ["predator","apex"].includes(c.category))) continue;
    if (card.kind === "support" && (player.blockedSupports || !canPlayFriendSupport(game,seat,card,catalog))) continue;
    if (card.supportType === "aide" && (player.aideUsed || player.blockedAides)) continue;
    const modifiers = [...(condition?.effects ?? []), ...boardCards(enemy, catalog).flatMap(c => (c.passives ?? []).flatMap(effects)).filter(e => e.targetPlayer === "opponent")];
    const cost = Math.max(0, Number(card.cost?.rp ?? 0) + modifiers.reduce((n,e) => n + (e.type === "modifyPlayCost" && (!e.targetKind || e.targetKind === card.kind) && (!e.targetCategories?.length || e.targetCategories.includes(card.category)) ? e.amount : 0), 0));
    const offer = (detail, fields, price = cost) => {
      if (price <= player.rp) output.push({ label: `${card.name}${detail} · ${price} RP`, cardId: id, action: { type: "play", cardId: id, ...fields }, cost: price });
    };
    if (foundation(card) && !base(card)) {
      for (const from of foundations) {
        const upgrade = catalog[from.cardId].upgrade;
        if (upgrade?.nextCardId === id && from.entered < game.round && !from.stunned) offer(" · upgrade", { host: from.id }, upgrade.cost?.rp ?? cost);
      }
    } else if (card.kind !== "creature" || foundation(card)) {
      offer("", {});
    } else if (foundations.length) {
      const need = getEffectiveSchoolDensityRequirement(card, game.persistent, player.usedDiscounts).effectiveRequirement;
      const available = getSchoolDensityCapacity(foundations, catalog) - player.board.reduce((sum,e) => sum + (e.density ?? 0), 0);
      if (card.zone === "ocean" && /discard one oceanic predator or two oceanic fish/i.test(rules)) {
        const candidates = player.board.filter(e => !foundation(catalog[e.cardId])).map(e => ({instanceId:e.id, cardId:e.cardId}));
        for (const s of getOceanicApexSacrificeChoices(candidates, catalog)) {
          const freed = player.board.filter(e => s.instanceIds.includes(e.id)).reduce((n,e) => n + (e.density ?? 0), 0);
          if (need <= available + freed) offer(` · discard ${s.cardIds.map(i => nameOf(catalog,i)).join(" + ")}`, { sacrifice: s.instanceIds.join(",") });
        }
      } else if (need <= available || !need) {
        if (card.zone === "ocean") { offer("", {}); continue; }
        for (const host of player.board) {
          const children = player.board.filter(e => e.host === host.id);
          const slots = (catalog[host.cardId].slots ?? []).flatMap(slot => Array(slot.count ?? 1).fill(slot));
          const slot = slots.findIndex((s,i) => canCardOccupySlot(card,s) && !children.some(e => e.slot === i));
          if (slot >= 0) offer(` → ${nameOf(catalog,host.cardId)} #${host.id}`, { host: host.id, slot });
          else if (canHostSpecialPlacement(catalog[host.cardId],card,children.map(e => e.cardId))) offer(` → ${nameOf(catalog,host.cardId)}`, { host:host.id });
        }
      }
    }
  }
  return output;
}

function removeBoard(player, id, catalog, destination) {
  const index = player.board.findIndex(e => e.id === id);
  if (index < 0) return;
  const [entry] = player.board.splice(index, 1);
  player[destination ?? (catalog[entry.cardId].destroyedDestination === "lost-zone" ? "lost" : "discard")].push(...entry.under, entry.cardId);
  for (const child of player.board.filter(e => e.host === id)) { delete child.host; delete child.slot; }
}

function play(game, seat, option, catalog) {
  const player = game.players[seat], a = option.action, card = catalog[a.cardId];
  player.hand.splice(player.hand.indexOf(card.id),1);
  player.rp -= option.cost;
  for (const id of a.sacrifice?.split(",") ?? []) removeBoard(player,id,catalog,"discard");
  note(game, game.phase === "Setup" ? `Player ${seat + 1} chose a starting Foundation.` : `Player ${seat + 1} played ${card.name}.`);
  let instanceId;
  if (card.kind === "support") {
    player[card.id === "ocean-jake" ? "lost" : "discard"].push(card.id);
    if (card.supportType === "aide") player.aideUsed = true;
  } else if (foundation(card) && !base(card)) {
    const prev = player.board.find(e => e.id === a.host);
    prev.health = preserveDamageOnUpgrade(prev.health, catalog[prev.cardId].health, card.health);
    prev.under.push(prev.cardId);
    prev.cardId = card.id;
    prev.entered = game.round;
    instanceId = prev.id;
  } else {
    const entry = { id: String(++game.serial), cardId: card.id, entered: game.round, under: [] };
    if (card.health) entry.health = Number(card.health);
    if (card.kind === "habitat") entry.health = Number(card.health ?? 40);
    if (a.host) entry.host = a.host;
    if (a.slot != null) entry.slot = a.slot;
    if (card.kind === "creature" && !foundation(card)) {
      entry.density = getEffectiveSchoolDensityRequirement(card, game.persistent, player.usedDiscounts).effectiveRequirement;
      player.usedDiscounts = consumeSchoolDensityConditionDiscount(card,game.persistent,player.usedDiscounts).usedByCondition;
    }
    player.board.push(entry);
    instanceId = entry.id;
  }
  if (game.phase !== "Setup") queueCardEffects(game,card,instanceId);
}

function attackChoices(game, seat, source, attack, catalog) {
  if (!game.players[seat].board.some(e => e.id === source)) return [];
  return game.players[1-seat].board.filter(target => {
    const card = catalog[target.cardId];
    return card.kind === "creature" && attackCanTargetCard(card,attack);
  }).map(entry => ({ target:entry.id, label:`${nameOf(catalog,entry.cardId)} #${entry.id}` }));
}

function attacks(game, seat, catalog) {
  const player = game.players[seat], defender = game.players[1 - seat];
  const options = [];
  for (const entry of player.board) {
    if (entry.stunned || entry.attackLockedUntil >= game.round) continue;
    const source = catalog[entry.cardId];
    for (const [index, ability] of (source.actions ?? []).entries()) {
      const attack = effects(ability).find(e => e.type === "attack" && e.attackDice) ?? parseLegacyAttackText(textOf(ability));
      if (!attack) continue;
      const previous = entry.attacks?.[index];
      const already = previous?.round === game.round ? previous.targets : [];
      const cost = already.length ? 0 : Number(ability.cost?.rp ?? attack.actionCost ?? 0);
      if (cost > player.rp || already.length >= (attack.repeat ?? ability.repeat ?? 1)) continue;
      for (const target of defender.board) {
        const card = catalog[target.cardId];
        if (already.includes(target.id) || card.kind !== "creature" || !attackCanTargetCard(card, attack)) continue;
        options.push({ cardId: entry.cardId, sourceId: entry.id,
          label: `Roll ${attack.attackDice} · ${ability.name ?? attack.actionName ?? source.name} → ${card.name} #${target.id}`,
          action: { type: "attack", source: entry.id, ability: index, target: target.id }, cost, attack });
      }
    }
  }
  return options;
}

function resolveAttack(game, seat, source, target, attack, catalog, random, counterattack = false) {
  const player = game.players[seat], opponent = game.players[1-seat];
  const attacker = player.board.find(e => e.id === source), victim = opponent.board.find(e => e.id === target);
  const card = catalog[attacker.cardId], other = catalog[victim.cardId];
  const defendingCard = victim.stunned ? { ...other, passives: [] } : other;
  opponent.flashingAlarm = triggerFlashingAlarm(opponent.flashingAlarm, defendingCard);
  const immune = player.poisonImmunity === true;
  player.poisonImmunity = false;
  const summary = { attackerSeat: seat, attackerId: card.id, targetId: other.id, attackTotal: null, defenseTotal: null, outcome: "Defended" };
  if (!counterattack) game.lastRoll = summary;
  for (const passive of defendingCard.passives ?? []) {
    const text = textOf(passive);
    const avoid = text.match(/if (heads|tails)[^.]*attack fails/i);
    if (!avoid || !/flip a coin/i.test(text)) continue;
    const ability = passive.name ?? text.split(":")[0];
    if (ignoresEffectWhileAttacking(card, ability.toLowerCase())) continue;
    const coin = random() < 0.5 ? "heads" : "tails";
    note(game, other.name + " used " + ability + " and flipped " + coin + ".");
    if (coin === avoid[1].toLowerCase()) {
      summary.outcome = ability + " · " + coin + ", attack avoided";
      note(game, other.name + " avoided the attack from " + card.name + ".");
      return;
    }
  }
  const disadvantage = attackerHasDisadvantageFromMassive(defendingCard, card);
  let roll = rollDie(attack.attackDice, random);
  if (Boolean(attack.advantage) !== disadvantage) {
    const second = rollDie(attack.attackDice, random);
    if (disadvantage ? second.natural < roll.natural : second.natural > roll.natural) roll = second;
  }
  const threshold = attack.thresholdBonus;
  const strike = Math.max(0, roll.total + Number(attack.flatBonus ?? 0)
    + (threshold && roll.natural >= threshold.min ? threshold.amount : 0)
    + getNightVisionAttackBonus(card, other) + getFlashingAlarmAttackBonus(player.flashingAlarm));
  const isSchool = foundation(other);
  const activeHabitats = habitats(opponent, catalog);
  const host = opponent.board.find(e => e.id === victim.host && !e.stunned);
  const bonus = attack.ignoresDefenseBonuses ? 0 : getCloakDefenseBonus(defendingCard)
    + getKingOfCamouflageDefenseBonus(defendingCard, activeHabitats) + getDarknessShroudDefenseBonus(defendingCard, activeHabitats)
    + (host ? calculateAttachedCreatureDefenseBonus(catalog[host.cardId]) : 0);
  const defense = isSchool ? null : resolveDefenseRoll(other.defense?.dice ?? "D6", {
    targetCard: defendingCard, ignoreDefensiveBonuses: attack.ignoresDefenseBonuses,
    flatModifier: bonus + Number(attack.defenseModifier ?? 0), random,
  }).total;
  summary.attackTotal = strike;
  summary.defenseTotal = defense;
  note(game, isSchool ? `${card.name} dealt ${strike * 10} damage to ${other.name}.` : `${card.name} attacked ${other.name} · ${strike} vs ${defense}.`);
  if (isSchool) {
    victim.health = Math.max(0, victim.health - strike * 10);
    summary.outcome = `${strike * 10} damage`;
  }
  if (isSchool && victim.health > 0) return;
  if (!isSchool && strike <= defense) {
    const physical = (entry, owner) => ({
      card: catalog[entry.cardId], instanceId: entry.id, coralId: entry.host, physicalController: owner,
      location: entry.host ? "slot" : "open",
    });
    const flips = getNeurotoxicDefenseFlips({ ...physical(victim, 1-seat), card: defendingCard },
      physical(attacker, seat), opponent.board.map(entry => physical(entry, 1-seat)), random);
    for (const { target: affected, result } of flips) {
      if (result === "heads") removeBoard(game.players[affected.physicalController], affected.instanceId, catalog, "discard");
      note(game, "Neurotoxic Defense · " + affected.card.name + " · " + result + (result === "heads" ? ", discarded." : ", survived."));
    }
    const reaction = (defendingCard.passives ?? []).find(p => p.effect?.type === "counterattack" || /bite back:.*if targeted unsuccessfully/i.test(textOf(p)));
    const dice = reaction?.effect?.attackDice ?? textOf(reaction).match(/\bD\d+(?:[+-]\d+)?/i)?.[0];
    if (!counterattack && dice && opponent.board.includes(victim) && player.board.includes(attacker)) {
      note(game, other.name + " counterattacked.");
      resolveAttack(game, 1-seat, target, source, { attackDice: dice }, catalog, random, true);
    }
    return;
  }
  if (!victim.resilienceUsed && (defendingCard.passives ?? []).some(p => /ancient resilience/i.test(textOf(p)))) {
    victim.resilienceUsed = true;
    summary.outcome = "Ancient Resilience";
    note(game, other.name + " stayed in play using Ancient Resilience.");
    return;
  }
  if (!isSchool && opponent.autoRegenerate) {
    const decision = createRegenerateDecision({ defenderCard:defendingCard, defenderWasDefeated:true, controllerRp:opponent.rp });
    const regen = resolveRegenerateDecision(decision,"regenerate");
    if (regen.keepDefender) {
      opponent.rp -= regen.rpCost;
      summary.outcome = "Regenerated";
      note(game, `${other.name} used Regenerate for ${regen.rpCost} RP.`);
      return;
    }
  }
  removeBoard(opponent, target, catalog);
  summary.outcome = "Destroyed";
  note(game, `${other.name} left the ecosystem.`);
  const recycled = resolvePlenteousDestruction([defendingCard], opponent.discard, opponent.foundation, random);
  if (recycled.recycledCardIds.length) {
    opponent.discard = recycled.discardPile;
    opponent.foundation = recycled.foundationDeck;
    note(game, other.name + " was shuffled back into the Foundation deck.");
  }
  if (!isSchool) {
    const toxic = resolveToxicConsumption({ attackerCard: card, toxicSourceCard: other, consumed: true, poisonHealActive: immune }, random);
    if (toxic.discardAttacker || shouldSelfDiscardAfterConsume({ attackerCard: card, defenderCard: other, consumed: true })) {
      removeBoard(player, source, catalog);
      note(game, `${card.name} also left play.`);
    }
  }
}

function endTurn(game, catalog, random) {
  const player = game.players[game.turn];
  player.flashingAlarm = endFlashingAlarmTurn(player.flashingAlarm);
  player.lockedCards = [];
  player.blockedSupports = false;
  player.blockedAides = false;
  const environment = player.board.filter(e => catalog[e.cardId].kind === "habitat");
  const result = resolveEndOfTurnHabitatMaintenance(environment.map(e => ({ instanceId:e.id, cardId:e.cardId, currentHealth:e.health })),
    {cardsInPlay:boardCards(player,catalog),cardLookup:catalog});
  for (const event of result.events) {
    const entry = player.board.find(e => e.id === event.instanceId);
    if (event.destroyed) removeBoard(player,entry.id,catalog);
    else entry.health = event.currentHealth;
    note(game, `${nameOf(catalog,entry.cardId)} lost ${event.appliedDamage} HP during maintenance.`);
  }
  for (const entry of player.board) {
    if (entry.stunned && entry.stunnedUntil <= game.round) entry.stunned = false;
  }
  game.turn = 1 - game.turn;
  beginTurn(game,catalog,random);
}

function overflowSeat(game, catalog) {
  const limit = catalog[game.conditionId]?.effects?.find(e => e.type === "setHandLimit")?.amount;
  if (limit == null) return -1;
  return [game.turn, 1 - game.turn].find(i => game.players[i].hand.length > limit) ?? -1;
}

function optionsFor(game, seat, catalog) {
  if (game.winner !== null) return [];
  const overflow = overflowSeat(game,catalog);
  if (overflow !== -1) return seat !== overflow ? [] : [...new Set(game.players[seat].hand)].map(cardId => ({
    label: `Discard ${nameOf(catalog,cardId)} for ${nameOf(catalog,game.conditionId)}`, cardId, action:{type:"discardExcess",cardId},
  }));
  if (seat !== game.turn) return [];
  if (game.pending.length) return effectChoices(game,seat,catalog,{attackChoices});
  if (game.phase === "Setup") return plays(game,seat,catalog);
  if (game.phase === "Choose") return personalDecks.filter(p => game.players[seat][p].length).map(pile => ({
    label: pile === "foundation" ? "Draw Foundation" : "Draw Pals", action: { type:"draw", pile },
  }));
  if (game.phase === "Build") {
    const player = game.players[seat];
    const options = plays(game,seat,catalog);
    if (boardCards(player,catalog).some(cardHasRegenerate)) options.push({
      label:player.autoRegenerate ? "Stop auto-spending 1 RP on Regenerate" : "Auto-use Regenerate for 1 RP when attacked",
      action:{type:"setRegenerate",enabled:!player.autoRegenerate},
    });
    return [...options, { label:"Begin Attack", action:{type:"beginAttack"} }];
  }
  return [...attacks(game,seat,catalog), { label:"End turn", action:{type:"endTurn"} }];
}

function score(player,catalog) {
  return calculateVictoryPoints(boardCards(player,catalog));
}

function checkResult(game, catalog) {
  if (game.winner !== null || game.phase === "Setup" || game.pending.length) return;
  const result = determineVictoryResult(score(game.players[0],catalog), score(game.players[1],catalog), game.target);
  if (result) {
    game.winner = result.winner === "player" ? 0 : 1;
    note(game, `Player ${game.winner + 1} reached the victory target.`);
  } else if (game.phase === "Choose" && personalDecks.every(p => !game.players[game.turn][p].length)) {
    game.winner = 1 - game.turn;
    note(game, `Player ${game.turn + 1} could not make the required draw.`);
  }
  if (game.winner !== null) game.phase = "Finished";
}

// Only commands actually offered to this seat can alter the persisted game.
// Match by keys, independent of JSON object member order after a JSONB round-trip.
export function applyFriendAction(current, seat, command, catalog, random = randomFraction) {
  if (![0,1].includes(seat) || !command || typeof command !== "object" || Array.isArray(command)) throw new Error("Invalid move.");
  const option = optionsFor(current,seat,catalog).find(({action}) =>
    Object.keys(action).length === Object.keys(command).length && Object.entries(action).every(([key,value]) => command[key] === value));
  if (!option) throw new Error("That move is no longer available.");
  const game = structuredClone(current);
  const player = game.players[seat];
  switch (command.type) {
    case "play":
      play(game,seat,option,catalog);
      if (game.phase === "Setup") {
        game.turn = 1-seat;
        if (game.players.every(p => p.board.length)) beginTurn(game,catalog,random);
      }
      break;
    case "draw":
      player.hand.push(player[command.pile].shift());
      game.draws--;
      note(game, `Player ${seat + 1} drew from ${command.pile === "pals" ? "Pals" : "Foundation"}.`);
      if (!game.draws) collect(game,catalog);
      break;
    case "beginAttack": game.phase = "Attack"; break;
    case "endTurn": endTurn(game,catalog,random); break;
    case "discardExcess":
      player.hand.splice(player.hand.indexOf(command.cardId),1);
      player.discard.push(command.cardId);
      note(game, `Player ${seat + 1} discarded ${nameOf(catalog,command.cardId)}.`);
      break;
    case "setRegenerate": player.autoRegenerate = command.enabled; break;
    case "attack": {
      const entry = player.board.find(e => e.id === command.source);
      player.rp -= option.cost;
      entry.attacks ??= {};
      if (entry.attacks[command.ability]?.round !== game.round) entry.attacks[command.ability] = { round:game.round, targets:[] };
      entry.attacks[command.ability].targets.push(command.target);
      resolveAttack(game,seat,command.source,command.target,option.attack,catalog,random);
      break;
    }
    case "effect":
      resolveCardEffect(game,seat,command,catalog,{random,shuffle:shuffled,removeBoard,note,cap:rpCap,attackChoices,attack:resolveAttack});
      break;
    default: throw new Error("Unknown move.");
  }
  checkResult(game,catalog);
  return game;
}

export function projectFriendGame(game, seat, catalog) {
  if (![0,1].includes(seat)) throw new Error("A seat is required.");
  const overflow = overflowSeat(game,catalog);
  return {
    round:game.round, phase:game.phase, turn:overflow < 0 ? game.turn : overflow, winner:game.winner,
    target:game.target, conditionId:game.conditionId, log:[...game.log], lastRoll:game.lastRoll ?? null,
    deckPeek:privateDeckPeek(game,seat),
    players:game.players.map((player,i) => {
      const hiddenSetup = seat !== i && game.phase === "Setup";
      return { rp:hiddenSetup ? 3 : player.rp, vp:hiddenSetup ? 0 : score(player,catalog),
        handCount:player.hand.length + (hiddenSetup ? player.board.length : 0), ...(i === seat ? {hand:[...player.hand]} : {}),
        board:hiddenSetup ? [] : player.board.map(({id,cardId,health,host,slot}) => ({id,cardId,health,host,slot})),
        foundationCount:player.foundation.length, palsCount:player.pals.length, discard:[...player.discard], lost:[...player.lost] };
    }),
    actions:optionsFor(game,seat,catalog).map(({label,action,cardId,sourceId}) => ({label,action,cardId,sourceId})),
  };
}
