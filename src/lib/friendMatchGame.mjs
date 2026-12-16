import { canCardOccupySlot } from "../data/cards/types.js";
import {
  addResourceWithinCap, calculateAttachedCardRpBonus, calculateAttachedCreatureDefenseBonus,
  calculateAttachedHostHealthBonus, calculateRpBankCap, calculateVictoryPoints, DEFAULT_RP_BANK_CAP,
  conditionPreventsCardPlay, determineVictoryResult, preserveDamageOnUpgrade,
  reconcileContinuousHealth, redistributeOrphans, resolveBlueCrabRecycle, rollDie,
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
import { normalizeOpenWaterPlacementPosition } from "../app/simulator/openWaterPlacementRules.mjs";
import { OpeningPlayer, resolveOpeningCoinFlip } from "../app/simulator/openingCoinFlip.mjs";
import { resolveParasiteCollection } from "../app/simulator/specialCardRules.mjs";
import {
  queueCardEffects, effectChoices, resolveCardEffect, canPlayFriendSupport, privateDeckPeek,
  privateCardSearch, matchesSearchSelection,
  attackModifiers, printedAttack, utilityChoices,
} from "./friendMatchEffects.mjs";

const personalDecks = ["foundation", "pals"];
const foundation = card => getPersonalDeckType(card) === "foundation";
const base = card => foundation(card) && Number(card.stage ?? 0) === 0;
// V2 starts each player's turn counter at 1 during setup. Online saves use
// round 0 for setup, which must not count as a full turn of growth.
const enteredTurn = entered => entered === 0 ? 1 : entered;
const effects = ability => ability?.effects ?? (ability?.effect ? [ability.effect] : []);
const textOf = rule => typeof rule === "string" ? rule : rule?.text ?? "";
const nameOf = (catalog, id) => catalog[id]?.name ?? id;
const boardCards = (player, catalog) => player.board.map(entry => catalog[entry.cardId]);
const habitats = (player, catalog) => boardCards(player, catalog).filter(card => card.kind === "habitat").map(card => card.id);
const printedSlots = card => (card.slots ?? []).flatMap(slot => Array(slot.count ?? 1).fill(slot));
const slotType = slot => `${slot.zone ?? "reef"}:${slot.slotClass ?? slot.slotType ?? slot.class ?? "any"}`;

// Match the simulator's slot identity across an upgrade rather than treating
// an invertebrate at index 2 as a predator when new slots appear before it.
function upgradeSlots(player, host, nextCard, catalog) {
  const children = player.board.filter(e => e.host === host.id && e.slot != null);
  const existing = printedSlots(catalog[host.cardId]).map((descriptor, i) =>
    ({ descriptor, child:children.find(e => e.slot === i) }));
  for (const child of children.filter(e => e.slot >= existing.length && e.slotDescriptor).sort((a,b) => a.slot - b.slot)) {
    existing.push({ descriptor:child.slotDescriptor, child });
  }
  const slots = printedSlots(nextCard);
  slots.forEach((descriptor, slot) => {
    const index = existing.findIndex(entry => slotType(entry.descriptor) === slotType(descriptor));
    if (index < 0) return;
    const [{ child }] = existing.splice(index,1);
    if (child) {
      child.slot = slot;
      delete child.slotDescriptor;
    }
  });
  // The simulator retains occupied slots that disappear on the upgraded card.
  let slot = slots.length;
  for (const { child, descriptor } of existing) if (child) {
    child.slot = slot++;
    child.slotDescriptor = { ...descriptor, count:1 };
  }
}

function rehomeCreatures(player, catalog) {
  const orphans = player.board.filter(e => !e.host && catalog[e.cardId].kind === "creature"
    && !foundation(catalog[e.cardId]) && catalog[e.cardId].zone !== "ocean");
  if (!orphans.length) return;
  const hosts = player.board.filter(e => foundation(catalog[e.cardId])).map(host => ({
    id:host.id, slots:printedSlots(catalog[host.cardId]).map((descriptor, index) => ({
      ...descriptor, cardId:player.board.find(child => child.host === host.id && child.slot === index)?.cardId,
    })),
  }));
  const { corals } = redistributeOrphans(hosts, orphans.map(e => ({cardId:e.cardId,instanceId:e.id})),
    (cardId,slot) => canCardOccupySlot(catalog[cardId],slot));
  for (const host of corals) host.slots.forEach((slot,index) => {
    const child = orphans.find(e => e.id === slot.cardInstanceId);
    if (child) Object.assign(child,{ host:host.id, slot:index });
  });
}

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
  // One persisted toss per match. Both clients reveal the same side, with
  // Reef Fish assigned to seat 0 and blank assigned to seat 1.
  const first = resolveOpeningCoinFlip({ random }).winner === OpeningPlayer.PLAYER ? 0 : 1;
  return { version: 1, first, turn: first, round: 0, phase: "Setup", setupDone: [false, false], target: 30, winner: null,
    players: decks.map(deck => deal(deck, catalog, random)), serial: 0, draws: 0, pending: [],
    conditions: [], persistent: [], conditionId: null, log: [`Player ${first + 1} won the opening coin toss.`] };
}

// Sequential saves only passed the turn after the opening player finished.
// A board with cards alone does not mean its owner has finished placing.
export function setupProgress(game) {
  if (game.setupDone) return [...game.setupDone];
  const done = [false, false];
  if (game.turn !== game.first) done[game.first] = true;
  return done;
}

function note(game, message) {
  game.log = [...game.log.slice(-39), message];
}

function rpCap(game, player, catalog) {
  const opponent = game.players.find(other => other !== player);
  return calculateRpBankCap(player.board.filter(e => !e.stunned).map(e => catalog[e.cardId]),
    catalog[game.conditionId], DEFAULT_RP_BANK_CAP, {
      cardIdsInPlay: player.board.map(e => e.cardId),
      opposingCardIdsInPlay: game.phase === "Setup" ? [] : habitats(opponent, catalog),
    });
}

function collect(game, catalog) {
  const player = game.players[game.turn];
  const opponent = game.players[1 - game.turn];
  const condition = catalog[game.conditionId];
  if (player.board.some(entry => entry.cardId === "cookie-cutter-shark" && !entry.stunned)) {
    const requested = opponent.board.filter(e => ["predator","apex"].includes(catalog[e.cardId].category)).length;
    const transfer = resolveParasiteCollection({ requested, opposingRp: opponent.rp, recipientRp: player.rp,
      recipientCap: rpCap(game, player, catalog) });
    player.rp = transfer.recipientAfter;
    opponent.rp = transfer.sourceAfter;
    if (transfer.collected) note(game, `Cookie Cutter collected ${transfer.collected} RP including ${transfer.transferred} from the opponent.`);
  }
  const rpSources = [{ key: "round-supply", amount: 1 }];
  for (const entry of player.board) {
    const card = catalog[entry.cardId];
    if (!foundation(card)) continue;
    const blocked = condition?.effects?.some(e => e.type === "preventRpGeneration"
      && e.targetKind === card.kind && e.targetWeaknesses?.some(w => card.weaknesses?.includes(w)));
    const printed = (card.passives ?? []).reduce((sum, passive) => {
      const gain = effects(passive).find(e => e.type === "gainResource" && e.resource === "rp");
      return sum + Number(gain?.amount ?? textOf(passive).match(/collect\s+(\d+)\s*rp at the start/i)?.[1] ?? 0);
    }, 0);
    let amount = blocked || entry.stunned ? 0 : Math.max(0, printed - (entry.penalty ?? 0));
    if (!entry.stunned) {
      const slots = player.board.filter(e => e.host === entry.id).map(e => ({
        cardId: e.cardId, hostedCardIds: player.board.filter(child => child.host === e.id).map(child => child.cardId),
      }));
      amount += calculateAttachedCardRpBonus({ cardId:entry.cardId, slots }, catalog);
    }
    if (amount > 0) rpSources.push({ key: `foundation:${entry.id}`, amount });
    entry.penalty = 0;
  }
  const income = rpSources.reduce((total, source) => total + source.amount, 0);
  const rpBefore = player.rp;
  player.rp = addResourceWithinCap(rpBefore, income, rpCap(game, player, catalog));
  const collectedRp = Math.max(0, player.rp - rpBefore);
  note(game, `Player ${game.turn + 1} collected ${collectedRp} RP.`);
  game.incomeCollected = true;
  return { rpBefore, rpAfter: player.rp, collectedRp, cappedRp: income - collectedRp, rpSources };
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
  for (const entry of player.board) {
    delete entry.defenseAdvantage;
    delete entry.defenseBonusDie;
  }
  game.draws = Math.max(0, 1 + (catalog[game.conditionId]?.effects ?? []).reduce((n,e) => n + (e.type === "modifyTurnDraw" ? e.amount : 0), 0));
  // As in the simulator, income is in the bank when the draw tray opens.
  game.turnIncome = collect(game, catalog);
  if (!game.draws) game.phase = "Build";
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
    const opposingCards = game.phase === "Setup" ? [] : boardCards(enemy,catalog);
    const modifiers = [...(condition?.effects ?? []), ...opposingCards.flatMap(c => (c.passives ?? []).flatMap(effects)).filter(e => e.targetPlayer === "opponent")];
    const cost = Math.max(0, Number(card.cost?.rp ?? 0) + modifiers.reduce((n,e) => n + (e.type === "modifyPlayCost" && (!e.targetKind || e.targetKind === card.kind) && (!e.targetCategories?.length || e.targetCategories.includes(card.category)) ? e.amount : 0), 0));
    const offer = (detail, fields, price = cost) => {
      if (price <= player.rp) output.push({ label: `${card.name}${detail} · ${price} RP`, cardId: id, action: { type: "play", cardId: id, ...fields }, cost: price });
    };
    if (foundation(card) && !base(card)) {
      for (const from of foundations) {
        const upgrade = catalog[from.cardId].upgrade;
        if (upgrade?.canUpgrade && upgrade.nextCardId === id && !from.stunned && enteredTurn(from.entered) < game.round) {
          offer(" · upgrade", { host: from.id }, upgrade.cost?.rp ?? cost);
        }
      }
    } else if (card.kind !== "creature" || foundation(card)) {
      offer("", {});
    } else if (foundations.length || card.zone === "ocean") {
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
          const slots = printedSlots(catalog[host.cardId]);
          for (const [slot, descriptor] of slots.entries()) {
            if (canCardOccupySlot(card,descriptor) && !children.some(e => e.slot === slot)) {
              offer(` → ${nameOf(catalog,host.cardId)} #${host.id}, slot ${slot + 1}`, { host:host.id, slot });
            }
          }
          if (canHostSpecialPlacement(catalog[host.cardId],card,children.map(e => e.cardId))) offer(` → ${nameOf(catalog,host.cardId)}`, { host:host.id });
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
  for (const child of player.board.filter(e => e.host === id)) {
    delete child.host;
    delete child.slot;
    delete child.slotDescriptor;
  }
}

function play(game, seat, option, catalog, position) {
  const player = game.players[seat], a = option.action, card = catalog[a.cardId];
  player.hand.splice(player.hand.indexOf(card.id),1);
  player.rp -= option.cost;
  for (const id of a.sacrifice?.split(",") ?? []) removeBoard(player,id,catalog,"discard");
  // Per-card setup logs would disclose how many Foundations are face down.
  if (game.phase !== "Setup") note(game, `Player ${seat + 1} played ${card.name}.`);
  let instanceId;
  if (card.kind === "support") {
    player[card.id === "ocean-jake" ? "lost" : "discard"].push(card.id);
    if (card.supportType === "aide") player.aideUsed = true;
  } else if (foundation(card) && !base(card)) {
    const prev = player.board.find(e => e.id === a.host);
    upgradeSlots(player,prev,card,catalog);
    const printed = catalog[prev.cardId].health;
    const bonus = (prev.maxHealth ?? printed) - printed;
    prev.health = preserveDamageOnUpgrade(prev.health, printed + bonus, card.health + bonus);
    prev.maxHealth = card.health + bonus;
    prev.under.push(prev.cardId);
    prev.cardId = card.id;
    prev.entered = game.round;
    prev.upgradeCost = option.cost;
    instanceId = prev.id;
  } else {
    // Interleave the two setup ID sequences. The second player's first ID
    // cannot disclose how many cards their opponent placed. Older saves
    // already assigned ID 1 to the first player's only setup card.
    const serial = game.phase === "Setup"
      ? player.board.length * 2 + (seat === game.first ? 1 : 2)
      : game.serial + 1;
    game.serial = Math.max(game.serial, serial);
    const entry = { id: String(serial), cardId: card.id, entered: game.round, under: [] };
    if (position) entry.position = position;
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
  if (foundation(card)) rehomeCreatures(player,catalog);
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
      const attack = printedAttack(ability);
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
  const isSchool = foundation(other);
  const summary = {
    sequence:(game.lastRoll?.sequence ?? 0) + 1, successful:false,
    attackerSeat:seat, attackerId:card.id, targetId:other.id, attackerInstanceId:source, targetInstanceId:target,
    attackDice:attack.attackDice, defenseDice:isSchool ? null : other.defense?.dice ?? "D6",
    attackNatural:null, defenseNatural:null, attackTotal:null, defenseTotal:null, outcome:"Defended",
  };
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
  const activeHabitats = habitats(opponent, catalog);
  const host = opponent.board.find(e => e.id === victim.host && !e.stunned);
  const bonus = attack.ignoresDefenseBonuses ? 0 : getCloakDefenseBonus(defendingCard)
    + getKingOfCamouflageDefenseBonus(defendingCard, activeHabitats) + getDarknessShroudDefenseBonus(defendingCard, activeHabitats)
    + (host ? calculateAttachedCreatureDefenseBonus(catalog[host.cardId]) : 0);
  const defenseRoll = isSchool ? null : resolveDefenseRoll(summary.defenseDice, {
    targetCard: defendingCard, ignoreDefensiveBonuses: attack.ignoresDefenseBonuses,
    statuses: victim.defenseAdvantage ? [{type:"defenseAdvantage"}] : [],
    flatModifier: bonus + Number(attack.defenseModifier ?? 0)
      + (!attack.ignoresDefenseBonuses && victim.defenseBonusDie ? rollDie(victim.defenseBonusDie,random).total : 0), random,
  });
  const defense = defenseRoll?.total ?? null;
  summary.attackNatural = roll.natural;
  const keptDefense = defenseRoll?.rolls.reduce((best,die) => !best || die.total > best.total ? die : best, null);
  summary.defenseNatural = keptDefense?.natural ?? null;
  summary.attackTotal = strike;
  summary.defenseTotal = defense;
  note(game, isSchool ? `${card.name} dealt ${strike * 10} damage to ${other.name}.` : `${card.name} attacked ${other.name} · ${strike} vs ${defense}.`);
  if (isSchool) {
    summary.successful = strike > 0;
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
  summary.successful = true;
  summary.outcome = "Destroyed";
  note(game, `${other.name} left the ecosystem.`);
  const recycle = resolveBlueCrabRecycle({
    defeatedCardIsFish: other.category === "fish", defeatedCardIsCreatureSchool: isSchool,
    defeatedCardRpCost: other.cost?.rp, controllerHasBlueCrab: opponent.board.some(e => e.cardId === "blue-crab" && !e.stunned),
    recycleUsedTurn: opponent.recycleUsedTurn, currentTurn: game.round * 2 + game.turn,
    currentRp: opponent.rp, rpCap: rpCap(game, opponent, catalog),
  });
  if (recycle.triggered) {
    opponent.rp = recycle.rpAfter;
    opponent.recycleUsedTurn = recycle.recycleUsedTurnAfter;
    note(game, `Blue Crab recovered ${recycle.recoveredRp} RP.`);
  }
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
  delete player.nextOnPlayBonus;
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
  if (game.phase === "Setup") {
    if (setupProgress(game)[seat]) return [];
    const options = plays(game,seat,catalog);
    if (game.players[seat].board.some(entry => base(catalog[entry.cardId]))) {
      options.push({ label:"Finish setup", action:{ type:"finishSetup" } });
    }
    return options;
  }
  const overflow = overflowSeat(game,catalog);
  if (overflow !== -1) return seat !== overflow ? [] : [...new Set(game.players[seat].hand)].map(cardId => ({
    label: `Discard ${nameOf(catalog,cardId)} for ${nameOf(catalog,game.conditionId)}`, cardId, action:{type:"discardExcess",cardId},
  }));
  if (seat !== game.turn) return [];
  if (game.pending.length) return effectChoices(game,seat,catalog,{attackChoices});
  if (game.phase === "Choose") {
    const player = game.players[seat];
    const options = personalDecks.filter(p => player[p].length).map(pile => ({
      label: pile === "foundation" ? "Draw Foundation" : "Draw Pals", action: { type:"draw", pile },
    }));
    if (game.draws > 1) {
      const total = Math.min(game.draws, player.foundation.length + player.pals.length);
      for (let count = Math.max(0,total-player.pals.length); count <= Math.min(total,player.foundation.length); count++) {
        options.push({ label: `Draw ${count} Foundation and ${total - count} Pals`,
          action: { type:"drawCards", foundation:count, pals:total-count } });
      }
    }
    return options;
  }
  if (game.phase === "Build") {
    const player = game.players[seat];
    const options = plays(game,seat,catalog);
    if (boardCards(player,catalog).some(cardHasRegenerate)) options.push({
      label:player.autoRegenerate ? "Stop auto-spending 1 RP on Regenerate" : "Auto-use Regenerate for 1 RP when attacked",
      action:{type:"setRegenerate",enabled:!player.autoRegenerate},
    });
    return [...options, ...attacks(game,seat,catalog), ...utilityChoices(game,seat,catalog,{ attackChoices }),
      { label:"End turn", action:{type:"endTurn"} },
      { label:"Begin Attack", action:{type:"beginAttack"} }];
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

function isDirectSearch(card) {
  return card?.kind === "support" && card.id !== "scientist-jes" && card.effects?.[0]?.type === "searchDeck";
}

// V2 lets the player inspect a Support's eligible cards and close the
// picker without spending the card. Only the acting seat sees this offer.
function previewSearch(game, seat, card, catalog) {
  const preview = { ...game, pending: [] };
  queueCardEffects(preview, card);
  return privateCardSearch(preview, seat, catalog);
}

function privateDeckOrder(game, catalog, peek) {
  const entry = game.pending[0];
  if (!peek?.cardIds.length || entry.order?.length
      || !["peekAndReorderDeck", "reorderTopDeck"].includes(entry.effect.type)) return null;
  const ability = catalog[entry.cardId]?.actions?.[entry.ability];
  const actionName = entry.effect.abilityName ?? (typeof ability === "string" ? ability.split(":")[0] : ability?.name)
    ?? (entry.cardId === "robotic-survey" ? "Survey" : "Reorder");
  return { sourceCardId:entry.cardId, actionName, ...peek };
}

// Only commands actually offered to this seat can alter the persisted game.
// Match by keys, independent of JSON object member order after a JSONB round-trip.
export function applyFriendAction(current, seat, command, catalog, random = randomFraction) {
  if (![0,1].includes(seat) || !command || typeof command !== "object" || Array.isArray(command)) throw new Error("Invalid move.");
  let orderedPicks;
  if (command.type === "effect" && command.option === "reorder") {
    const order = privateDeckOrder(current, catalog, privateDeckPeek(current, seat));
    if (!order || overflowSeat(current, catalog) >= 0 || Object.keys(command).length !== 3
        || !Array.isArray(command.cardIds) || command.cardIds.length !== order.cardIds.length) {
      throw new Error("Choose a legal deck order.");
    }
    // The existing resolver consumes one physical copy per pick, checking it
    // against the remaining visible cards. All picks run on the same clone.
    orderedPicks = command.cardIds.map(cardId => ({ type:"effect", cardId }));
    command = orderedPicks[0];
  }
  let selection;
  if (Object.hasOwn(command, "searchCardIds")) {
    const { searchCardIds, ...play } = command;
    if (play.type !== "play" || !isDirectSearch(catalog[play.cardId]) || !Array.isArray(searchCardIds)) {
      throw new Error("Choose a legal search.");
    }
    selection = { type:"effect", option:"select", cardIds:searchCardIds };
    command = play;
  }
  // Only free placements carry coordinates. Every rule-bearing field must
  // still match an offered command exactly, including host and slot.
  let position;
  if (command.type === "play" && Object.hasOwn(command, "position")) {
    const { position: point, ...action } = command;
    const card = catalog[action.cardId];
    if (!card || action.host != null || !(base(card) || (card.kind === "creature" && card.zone === "ocean"))
      || !point || Object.keys(point).length !== 2 || ![point.x,point.y].every(n => Number.isFinite(n) && Math.abs(n) <= 10000)) {
      throw new Error("Choose a legal placement on your board.");
    }
    position = normalizeOpenWaterPlacementPosition(point);
    command = action;
  }
  const option = optionsFor(current,seat,catalog).find(({action}) => matchesSearchSelection(action, command)
    || (Object.keys(action).length === Object.keys(command).length && Object.entries(action).every(([key,value]) => command[key] === value)));
  if (!option) throw new Error("That move is no longer available.");
  const game = structuredClone(current);
  // Keep opening income through a mandatory hand-limit interruption. Once
  // play proceeds, a later poll must not replay the start-of-turn RP bank.
  if (command.type !== "discardExcess") delete game.turnIncome;
  if (game.phase === "Setup" && !game.setupDone) game.setupDone = setupProgress(current);
  const player = game.players[seat];
  const helpers = {random,shuffle:shuffled,removeBoard,note,cap:rpCap,attackChoices,attack:resolveAttack};
  switch (command.type) {
    case "play":
      play(game,seat,option,catalog,position);
      // The ordinary pending-effect resolver validates the entire selection.
      // A failed selection discards this clone before the play can be saved.
      if (selection) resolveCardEffect(game,seat,selection,catalog,helpers);
      break;
    case "finishSetup":
      game.setupDone[seat] = true;
      note(game, `Player ${seat + 1} finished setup.`);
      if (game.setupDone[1-seat]) {
        game.turn = game.first;
        beginTurn(game,catalog,random);
      } else {
        game.turn = 1 - seat;
      }
      break;
    case "draw":
    case "drawCards":
      for (const pile of personalDecks) {
        const count = command.type === "draw" ? Number(command.pile === pile) : command[pile];
        if (!count) continue;
        player.hand.push(...player[pile].splice(0,count));
        game.draws -= count;
        note(game, `Player ${seat + 1} drew ${count} from ${pile === "pals" ? "Pals" : "Foundation"}.`);
      }
      if (!game.draws) {
        // Older saved Choose turns collected their income after drawing.
        if (!game.incomeCollected) collect(game,catalog);
        game.phase = "Build";
      }
      break;
    case "beginAttack": game.phase = "Attack"; break;
    case "endTurn": endTurn(game,catalog,random); break;
    case "discardExcess":
      player.hand.splice(player.hand.indexOf(command.cardId),1);
      player.discard.push(command.cardId);
      note(game, `Player ${seat + 1} discarded ${nameOf(catalog,command.cardId)}.`);
      break;
    case "setRegenerate": player.autoRegenerate = command.enabled; break;
    case "ability": {
      const entry = player.board.find(e => e.id === command.source);
      player.rp -= option.cost;
      (entry.utilityUses ??= {})[command.ability] = game.round;
      game.pending.push(option.pending);
      note(game, `Player ${seat + 1} used ${nameOf(catalog,entry.cardId)} · ${option.label}.`);
      break;
    }
    case "attack": {
      const entry = player.board.find(e => e.id === command.source);
      player.rp -= option.cost;
      entry.attacks ??= {};
      if (entry.attacks[command.ability]?.round !== game.round) entry.attacks[command.ability] = { round:game.round, targets:[] };
      entry.attacks[command.ability].targets.push(command.target);
      if (option.attack.skipNextTurn) entry.attackLockedUntil = game.round + 1;
      const attack = attackModifiers(game,seat,{ effect:option.attack,cardId:entry.cardId },command.target,catalog,random);
      resolveAttack(game,seat,command.source,command.target,attack,catalog,random);
      break;
    }
    case "effect":
      for (const pick of orderedPicks ?? [command]) resolveCardEffect(game,seat,pick,catalog,helpers);
      break;
    default: throw new Error("Unknown move.");
  }
  for (const owner of game.players) {
    for (const entry of [...owner.board]) {
      const card = catalog[entry.cardId];
      if (card.kind !== "coral" || !Number.isFinite(entry.health)) continue;
      const attached = owner.board.filter(e => e.host === entry.id && !e.stunned).map(e => catalog[e.cardId]);
      const health = reconcileContinuousHealth(entry.health, entry.maxHealth ?? card.health, card.health,
        calculateAttachedHostHealthBonus(attached));
      entry.health = health.health;
      entry.maxHealth = health.maxHealth;
      if (health.destroyed) removeBoard(owner,entry.id,catalog);
    }
    owner.rp = Math.min(owner.rp, rpCap(game,owner,catalog));
  }
  checkResult(game,catalog);
  return game;
}

export function projectFriendGame(game, seat, catalog) {
  if (![0,1].includes(seat)) throw new Error("A seat is required.");
  const setupDone = game.phase === "Setup" ? setupProgress(game) : null;
  const overflow = overflowSeat(game,catalog);
  const deckPeek = overflow < 0 ? privateDeckPeek(game,seat) : null;
  // During setup both unfinished seats can act. The persisted turn is only
  // used to track the remaining player and the first ordinary turn.
  const turn = setupDone ? (setupDone[seat] ? 1 - seat : seat) : (overflow < 0 ? game.turn : overflow);
  return {
    round:game.round, phase:game.phase, turn, winner:game.winner,
    ...(setupDone && { setupDone }),
    // A condition can require the other player to act during the owner's turn.
    ...(game.round > 0 && { turnOwner: game.turn }),
    ...(game.turnIncome && (game.phase === "Choose" || game.phase === "Build")
      && { turnIncome: structuredClone(game.turnIncome) }),
    first:game.first, draws:game.draws, persistent:[...game.persistent],
    conditionCount:game.phase === "Setup" ? Object.values(catalog).filter(c => c.kind === "condition").length : game.conditions.length,
    target:game.target, conditionId:game.conditionId, log:[...game.log], lastRoll:game.lastRoll ?? null,
    deckPeek, deckOrder:privateDeckOrder(game,catalog,deckPeek),
    search:overflow < 0 ? privateCardSearch(game,seat,catalog) : null,
    players:game.players.map((player,i) => {
      const hiddenSetup = seat !== i && (game.phase === "Setup" || (game.phase === "Finished" && game.round === 0));
      return { rp:hiddenSetup ? 3 : player.rp, vp:hiddenSetup ? 0 : score(player,catalog),
        rpCap:hiddenSetup ? DEFAULT_RP_BANK_CAP : rpCap(game,player,catalog),
        ...(!hiddenSetup && { usedDiscounts:{ ...player.usedDiscounts }, aideUsed:!!player.aideUsed,
          flashingAlarm:player.flashingAlarm ?? null }),
        handCount:player.hand.length + (hiddenSetup ? player.board.length : 0), ...(i === seat ? {hand:[...player.hand]} : {}),
        board:hiddenSetup ? [] : player.board.map(({id,cardId,health,maxHealth,host,slot,slotDescriptor,entered,upgradeCost,density,
          stunned,penalty,position,attackLockedUntil,defenseAdvantage,defenseBonusDie}) => ({id,cardId,health,maxHealth,host,slot,slotDescriptor,entered:enteredTurn(entered),density,
          ...(upgradeCost != null && { upgradeCost }),
          stunned,penalty,position,attackLockedUntil,defenseAdvantage,defenseBonusDie})),
        foundationCount:player.foundation.length, palsCount:player.pals.length,
        discard:hiddenSetup ? [] : [...player.discard], lost:hiddenSetup ? [] : [...player.lost] };
    }),
    actions:optionsFor(game,seat,catalog).map(({label,action,cardId,sourceId,cost,attackDice,drawCount}) => ({
      label,action,cardId,sourceId,cost,...(attackDice && { attackDice }),...(drawCount && { drawCount }),
      ...(action.type === "play" && isDirectSearch(catalog[cardId]) && { search:previewSearch(game,seat,catalog[cardId],catalog) }),
    })),
  };
}
