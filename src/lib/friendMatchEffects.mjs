import { addResourceWithinCap, isEcosystemConditionMet, parseLegacyAttackText, parseLegacyUtilityText, rollDie } from "../app/simulator/gameRules.mjs";
import { cardMatchesSearchCriteria, getPersonalDeckType } from "../app/simulator/zoneRules.mjs";
import { resolveEnsnareForAttack } from "../app/simulator/specialCardRules.mjs";
import { canTargetInAttackSequence, createAttackSequence, recordAttackResolution } from "../app/simulator/combatRules.mjs";

const piles = ["foundation", "pals"];
const pileName = pile => pile === "foundation" ? "Foundation" : "Pals";
const deckCards = player => [...player.foundation, ...player.pals];
const hasBoardCard = (player, id) => player.board.some(entry => entry.cardId === id);
const name = (catalog, id) => catalog[id]?.name ?? id;
const choice = (label, fields) => ({ label, action: { type: "effect", ...fields } });
const countWords = { one: 1, two: 2, three: 3, four: 4 };
const supported = new Set([
  "chooseJes", "moveCard", "drawCards", "searchDeck", "recoverCardFromDiscard", "recoverCardFromLostZone",
  "peekAndReorderDeck", "reorderTopDeck", "chooseFromTopDeck", "attack", "conditionalAttack",
  "gainResource", "modifyHealth", "heal", "damage", "damageFoundation", "modifyRpGeneration",
  "removeStatusEffects", "discardRandomCard", "mill", "grantCondition", "blockOpponentAides",
  "blockOpponentSupports", "attachToCard",
]);

function legacyEffect(text) {
  if (/momentum:.*search your deck for a creature school/i.test(text)) {
    return { type: "searchDeck", targetTags: ["creature-school"], amount: 1, revealToOpponent: true, shuffleAfterwards: true };
  }
  const discard = text.match(/discard(?:s)?\s+(?:(?:the\s+)?next\s+)?(\d+|one|two|three|four)\s+cards?[^.]*deck/i);
  if (discard) return { type: "mill", amount: Number(discard[1]) || countWords[discard[1].toLowerCase()] };
  if (/opponent cannot play support/i.test(text)) return { type: "blockOpponentSupports" };
  const ensnare = text.match(/Ensnare:.*gets\s*-(\d+)\s*defense/i);
  if (ensnare) return { type: "ensnare", amount: Number(ensnare[1]) };
  const attack = parseLegacyAttackText(text);
  if (attack) return { ...attack, type: "attack" };
  const utility = parseLegacyUtilityText(text);
  if (utility?.type === "searchDeck") return { ...utility, revealToOpponent: /show|reveal/i.test(text), shuffleAfterwards: true };
  return utility;
}

function authoredEffects(card) {
  if (card.id === "scientist-jes") return [{ type: "chooseJes", alternatives: card.effects }];
  if (card.kind === "support") return card.effects ?? [];
  return (card.onPlay ?? []).flatMap(ability => {
    if (typeof ability === "string") return [legacyEffect(ability) ?? { type: "unsupported", text: ability }];
    return (ability.effects ?? []).map(effect => ({
      ...effect, abilityName: ability.name, text: ability.text,
      conditionalModifiers: effect.conditionalModifiers ?? ability.conditionalModifiers,
    }));
  });
}

function repeatCount(effect, player) {
  let repeat = Number(effect.repeat ?? 1);
  const bonus = effect.bonusRepeats;
  if (bonus && (!bonus.requires?.cardId || hasBoardCard(player, bonus.requires.cardId))) {
    const count = player.board.filter(entry => entry.cardId === bonus.cardId).length;
    repeat = bonus.type === "cardInPlay" ? repeat + (count ? bonus.amount : 0) : Math.min(bonus.maxBonus ?? Infinity, repeat + count);
  }
  if (/group hunt:/i.test(effect.text)) repeat += Math.min(2, player.board.filter(entry => entry.cardId.includes("tuna")).length);
  if (/frenzied attack:/i.test(effect.text) && hasBoardCard(player, "open-ocean")) repeat += player.board.filter(entry => entry.cardId.includes("shark")).length;
  return repeat;
}

export function queueCardEffects(game, card, sourceId) {
  const player = game.players[game.turn];
  const effects = authoredEffects(card);
  const ensnare = effects.find(effect => effect.type === "ensnare");
  for (const effect of effects) {
    if (effect.type === "grantAdvantage" || effect.type === "ensnare") continue;
    if (effect.type === "conditionalAttack" && !hasBoardCard(player, effect.requiredHabitatId)) continue;
    if (!supported.has(effect.type)) {
      game.log = [...game.log.slice(-39), card.name + ": this printed effect is unavailable in friend matches. " + (effect.text ?? effect.type)];
      continue;
    }
    const attacks = ["attack", "conditionalAttack"].includes(effect.type);
    game.pending.push({
      cardId: card.id, sourceId: sourceId ?? null,
      effect: attacks && ensnare ? { ...effect, ensnare: { penalty: ensnare.amount } } : effect,
      remaining: attacks ? repeatCount(effect, player) : Number(effect.amount) || 1,
    });
  }
}

function eligibleCards(ids, effect, catalog) {
  return [...new Set(ids.filter(id => cardMatchesSearchCriteria(catalog[id], effect)))].sort((a, b) =>
    name(catalog, a).localeCompare(name(catalog, b)) || a.localeCompare(b));
}

function legalBoardTargets(game, seat, effect, catalog) {
  const friendly = ["heal", "modifyHealth", "removeStatusEffects", "moveCard"].includes(effect.type);
  return game.players[friendly ? seat : 1 - seat].board.filter(entry => {
    const card = catalog[entry.cardId];
    if (effect.type === "damageFoundation") return effect.targetType === "coral" ? card.kind === "coral" : card.tags?.includes("creature-school");
    if (effect.target?.kind && card.kind !== effect.target.kind) return false;
    if (effect.target?.categories && !effect.target.categories.includes(card.category)) return false;
    if (effect.type === "removeStatusEffects") return entry.stunned || entry.penalty > 0;
    if (effect.type === "heal" || effect.type === "modifyHealth") return entry.health < (entry.maxHealth ?? card.health);
    return true;
  });
}

function zoneCards(player, entry) {
  if (entry.effect.type === "searchDeck") return deckCards(player);
  const pile = entry.effect.type === "recoverCardFromLostZone" ? "lost" : "discard";
  const ids = [...player[pile]];
  // Support being resolved is set aside until resolution. The game already
  // put it at the end of its destination, so exclude only that physical copy.
  if ((entry.cardId === "recovery" || entry.cardId === "ocean-jake") && ids.at(-1) === entry.cardId) ids.pop();
  return ids;
}

function canSearch(player, effect, catalog, ids = deckCards(player)) {
  return ids.some(id => cardMatchesSearchCriteria(catalog[id], effect));
}

export function canPlayFriendSupport(game, seat, card, catalog) {
  if (card.kind !== "support") return true;
  const player = game.players[seat];
  const effect = card.effects?.[0];
  if (!effect) return false;
  if (["scientist-jes", "dr-evans", "robotic-survey", "explorer-jordan"].includes(card.id)) return piles.some(pile => player[pile].length);
  if (effect.type === "searchDeck") return canSearch(player, effect, catalog);
  if (effect.type === "recoverCardFromDiscard") return canSearch(player, effect, catalog, player.discard);
  if (effect.type === "recoverCardFromLostZone") return player.lost.length > 0;
  if (effect.type === "grantCondition") return !player.poisonImmunity;
  return legalBoardTargets(game, seat, effect, catalog).length > 0;
}

function choicesFor(game, seat, entry, catalog, helpers) {
  const { effect } = entry;
  const player = game.players[seat];
  switch (effect.type) {
    case "chooseJes": {
      const available = [];
      if (canSearch(player, effect.alternatives[0], catalog)) available.push(choice("Search for a Habitat", { option: "search" }));
      if (piles.some(pile => player[pile].length)) available.push(choice("Draw 2 cards", { option: "draw" }));
      return available;
    }
    case "drawCards": {
      const total = Math.min(entry.remaining, player.foundation.length + player.pals.length);
      const options = [];
      for (let foundation = Math.max(0, total - player.pals.length); foundation <= Math.min(total, player.foundation.length); foundation++) {
        options.push(choice("Draw " + foundation + " Foundation · " + (total - foundation) + " Pals", { foundation }));
      }
      return options;
    }
    case "searchDeck":
    case "recoverCardFromLostZone":
    case "recoverCardFromDiscard": {
      const options = eligibleCards(zoneCards(player, entry), effect, catalog).map(cardId => choice(name(catalog, cardId), { cardId }));
      if (options.length && (entry.cardId === "restocking" || entry.cardId === "crab-trap" || entry.cardId === "bluestriped-grunt")) {
        options.push(choice("Finish selection", { option: "finish" }));
      }
      return options;
    }
    case "peekAndReorderDeck":
    case "reorderTopDeck":
    case "chooseFromTopDeck": {
      if (!entry.pile) return piles.filter(pile => player[pile].length).map(pile => choice("Look at " + pileName(pile), { pile }));
      const cards = player[entry.pile].slice(0, effect.amount);
      if (effect.type === "chooseFromTopDeck") {
        return [...eligibleCards(cards, effect, catalog).map(cardId => choice("Reveal " + name(catalog, cardId), { cardId })),
          choice("Leave all cards", { option: "finish" })];
      }
      for (const id of entry.order ?? []) cards.splice(cards.indexOf(id), 1);
      return [...new Set(cards)].map(cardId => choice("Place " + name(catalog, cardId) + " at #" + ((entry.order?.length ?? 0) + 1), { cardId }));
    }
    case "attack":
    case "conditionalAttack":
      return helpers.attackChoices(game, seat, entry.sourceId, effect, catalog).filter(({ target }) =>
        canTargetInAttackSequence(entry.sequence, target)).flatMap(({ target, label }) => {
        const caption = "Roll " + effect.attackDice + " · " + (effect.abilityName ?? effect.actionName ?? "Attack") + " → " + label;
        const roll = choice(caption, { target });
        return effect.ensnare ? [choice("Use Ensnare + " + caption, { target, ensnare: true }), roll] : [roll];
      });
    case "moveCard":
      if (effect.from === "hand") return [choice("Discard hand", { option: "apply" })];
      // Spearfishing chooses one creature on the player's reef.
      return legalBoardTargets(game, seat, effect, catalog).map(target => choice(name(catalog, target.cardId) + " #" + target.id, { target: target.id }));
    case "heal":
    case "damage":
    case "damageFoundation":
    case "modifyHealth":
    case "modifyRpGeneration":
    case "removeStatusEffects":
      return legalBoardTargets(game, seat, effect, catalog).map(target => choice(name(catalog, target.cardId) + " #" + target.id, { target: target.id }));
    case "attachToCard": {
      const host = player.board.find(e => e.id === entry.sourceId);
      if (!host || player.board.filter(e => e.host === host.id).length >= 2) return [];
      return [...new Set(player.hand.filter(id => effect.targetCardTags.every(tag => catalog[id].tags?.includes(tag))))]
        .map(cardId => choice("Attach " + name(catalog, cardId), { cardId }));
    }
    default:
      return [choice(effect.abilityName ?? name(catalog, entry.cardId), { option: "apply" })];
  }
}

export function effectChoices(game, seat, catalog, helpers = {}) {
  if (game.turn !== seat || !game.pending.length || game.winner != null) return [];
  const entry = game.pending[0];
  const options = choicesFor(game, seat, entry, catalog, helpers);
  if (!options.length) options.push(choice(name(catalog, entry.cardId) + " · No eligible target", { option: "unavailable" }));
  return options.map(option => ({ ...option, cardId: entry.cardId, sourceId: entry.sourceId ?? undefined }));
}

export function privateDeckPeek(game, seat) {
  const entry = game.pending[0];
  if (game.winner != null || seat !== game.turn || !piles.includes(entry?.pile)
    || !["peekAndReorderDeck", "reorderTopDeck", "chooseFromTopDeck"].includes(entry.effect.type)) return null;
  const remaining = game.players[seat][entry.pile].slice(0, entry.effect.amount);
  const placed = entry.order ?? [];
  for (const id of placed) remaining.splice(remaining.indexOf(id), 1);
  return { pile: entry.pile, cardIds: [...placed, ...remaining] };
}

function transferOne(from, to, id) {
  const index = from.indexOf(id);
  if (index < 0) throw new Error("That card is no longer available.");
  to.push(...from.splice(index, 1));
}

function targetAmount(effect, player, random) {
  if (effect.amount?.type !== "dice") return Number(effect.amount?.value ?? effect.amount);
  const condition = effect.conditionalModifiers?.find(modifier => modifier.modifier?.type === "useDiceDamage")?.condition;
  if (condition?.cardId && !hasBoardCard(player, condition.cardId)) return effect.amount.fallbackAmount ?? 0;
  return rollDie(effect.amount.dice, random).total * (effect.amount.multiplier ?? 1);
}

function attackModifiers(game, seat, entry, targetId, catalog, random) {
  const attack = { ...entry.effect };
  const text = attack.text ?? "";
  const player = game.players[seat];
  const cards = player.board.filter(e => !e.stunned).map(e => catalog[e.cardId]);
  const habitats = cards.filter(c => c.kind === "habitat").map(c => c.id);
  const target = game.players[1 - seat].board.find(e => e.id === targetId);
  const victim = catalog[target.cardId];
  const school = victim.tags?.includes("creature-school");
  let bonus = 0;
  if (attack.ecosystemBonus) bonus += cards.filter(c => c.tags?.includes(attack.ecosystemBonus.tag)).length * attack.ecosystemBonus.amount;
  for (const { condition, modifier } of attack.conditionalModifiers ?? []) {
    if (!isEcosystemConditionMet(condition, habitats, cards)) continue;
    if (modifier.type === "fixed") bonus += Number(modifier.amount);
    if (modifier.type === "addDiceToAttackRoll") bonus += rollDie(modifier.dice, random).total;
  }
  if (/if open ocean[^.]*add 1?d4/i.test(text) && habitats.includes("open-ocean")) bonus += rollDie("D4", random).total;
  if (/if abyss[^.]*add \+2/i.test(text) && habitats.includes("abyss")) bonus += 2;
  if (school && /add \+2 if targeting a creature school/i.test(text)) bonus += 2;
  if (school && target.health < victim.health && /damaged creature school, add \+2/i.test(text)) bonus += 2;
  if (/if you roll a 4 or higher, add \+2/i.test(text)) attack.thresholdBonus = { min: 4, amount: 2 };
  if (/ignore defensive bonuses/i.test(text)) attack.ignoresDefenseBonuses = true;
  if (victim.category === "fish" && /defending fish have -1 defense/i.test(text)) attack.defenseModifier = (attack.defenseModifier ?? 0) - 1;
  attack.flatBonus = (attack.flatBonus ?? 0) + bonus;
  attack.advantage ||= /attacks have advantage/i.test(text) || (/abyss[^.]*gain advantage/i.test(text) && habitats.includes("abyss"));
  if (!attack.advantage) {
    attack.advantage = (catalog[entry.cardId].onPlay ?? []).some(ability => ability.effects?.some(e => e.type === "grantAdvantage"
      && (!e.targetCategories?.length || e.targetCategories.includes(victim.category))
      && (!e.requires?.cardId || habitats.includes(e.requires.cardId))));
  }
  return attack;
}

export function resolveCardEffect(game, seat, action, catalog, helpers) {
  const valid = effectChoices(game, seat, catalog, helpers).some(({ action: allowed }) =>
    Object.keys(action).length === Object.keys(allowed).length && Object.entries(allowed).every(([key, value]) => action[key] === value));
  if (!valid) throw new Error("That card effect choice is no longer available.");
  const entry = game.pending[0];
  const { effect } = entry;
  const source = name(catalog, entry.cardId);
  const player = game.players[seat], opponent = game.players[1 - seat];
  const { shuffle, random, note, removeBoard, cap } = helpers;
  const message = text => note(game, source + " · " + text);
  const friendlyTarget = player.board.find(e => e.id === action.target);
  const enemyTarget = opponent.board.find(e => e.id === action.target);
  const grant = amount => { player.rp = addResourceWithinCap(player.rp, amount, cap(game, player, catalog)); };
  if (action.option === "unavailable") {
    message("No eligible target.");
    game.pending.shift();
    return;
  }
  switch (effect.type) {
    case "chooseJes":
      entry.effect = effect.alternatives[action.option === "search" ? 0 : 1];
      entry.remaining = entry.effect.amount;
      return;
    case "moveCard":
      if (effect.from === "hand") {
        player.discard.push(...player.hand.splice(0));
        message("Discarded the hand.");
      } else {
        removeBoard(player, friendlyTarget.id, catalog, "discard");
        const amount = catalog[friendlyTarget.cardId].cost?.rp ?? 0;
        if (effect.then?.type === "gainResource") grant(amount);
        message("Discarded " + name(catalog, friendlyTarget.cardId) + ".");
      }
      break;
    case "drawCards": {
      const amount = Math.min(entry.remaining, deckCards(player).length);
      player.hand.push(...player.foundation.splice(0, action.foundation), ...player.pals.splice(0, amount - action.foundation));
      message("Drew " + amount + " cards.");
      if (amount < entry.remaining) {
        game.winner = 1 - seat;
        game.phase = "Finished";
        message("Player " + (seat + 1) + " could not complete the required draw.");
      }
      break;
    }
    case "searchDeck":
    case "recoverCardFromDiscard":
    case "recoverCardFromLostZone": {
      if (action.cardId) {
        const pile = getPersonalDeckType(catalog[action.cardId]);
        const from = effect.type === "searchDeck" ? pile : effect.type === "recoverCardFromLostZone" ? "lost" : "discard";
        transferOne(player[from], player[effect.destination === "deck" ? pile : "hand"], action.cardId);
        if (effect.cannotPlayThisTurn) (player.lockedCards ??= []).push(action.cardId);
        message(effect.revealToOpponent || from === "lost" || from === "discard"
          ? "Selected " + name(catalog, action.cardId) + "." : "Found a card.");
        if (--entry.remaining > 0 && eligibleCards(zoneCards(player, entry), effect, catalog).length) return;
      }
      if (effect.shuffleAfterwards) for (const pile of piles) player[pile] = shuffle(player[pile], random);
      break;
    }
    case "peekAndReorderDeck":
    case "reorderTopDeck":
    case "chooseFromTopDeck": {
      if (action.pile) {
        entry.pile = action.pile;
        return;
      }
      const pile = player[entry.pile];
      const size = Math.min(pile.length, effect.amount);
      if (effect.type === "chooseFromTopDeck") {
        const top = pile.splice(0, size);
        if (action.cardId) {
          transferOne(top, player.hand, action.cardId);
          message("Revealed " + name(catalog, action.cardId) + ".");
        }
        pile.unshift(...shuffle(top, random));
      } else {
        (entry.order ??= []).push(action.cardId);
        if (entry.order.length < size) return;
        pile.splice(0, size, ...entry.order);
        message("Reordered " + size + " cards.");
      }
      break;
    }
    case "attack":
    case "conditionalAttack": {
      const attack = attackModifiers(game, seat, entry, action.target, catalog, random);
      if (action.ensnare) {
        const flip = resolveEnsnareForAttack(attack, random);
        attack.defenseModifier = (attack.defenseModifier ?? 0) - flip.penalty;
        message("Ensnare flipped " + flip.coinResult + ".");
      }
      helpers.attack(game, seat, entry.sourceId, action.target, attack, catalog, random);
      entry.sequence = recordAttackResolution(entry.sequence ?? createAttackSequence(entry.remaining),
        { targetInstanceId: action.target, resolution: game.lastRoll?.outcome ?? "Resolved" }).sequence;
      if (--entry.remaining > 0 && player.board.some(e => e.id === entry.sourceId) && choicesFor(game, seat, entry, catalog, helpers).length) return;
      break;
    }
    case "gainResource": grant(effect.amount); message("Gained RP."); break;
    case "modifyHealth":
    case "heal":
      friendlyTarget.health = Math.min(friendlyTarget.maxHealth ?? catalog[friendlyTarget.cardId].health,
        friendlyTarget.health + targetAmount(effect, player, random));
      message(name(catalog, friendlyTarget.cardId) + " now has " + friendlyTarget.health + " HP.");
      break;
    case "damage":
    case "damageFoundation": {
      const amount = targetAmount(effect, player, random);
      enemyTarget.health = Math.max(0, enemyTarget.health - amount);
      if (!enemyTarget.health) removeBoard(opponent, enemyTarget.id, catalog);
      message("Dealt " + amount + " damage to " + name(catalog, enemyTarget.cardId) + ".");
      break;
    }
    case "modifyRpGeneration":
      enemyTarget.penalty = (enemyTarget.penalty ?? 0) + Math.abs(effect.amount);
      message(name(catalog, enemyTarget.cardId) + " will produce less RP next round.");
      break;
    case "removeStatusEffects":
      friendlyTarget.stunned = false;
      friendlyTarget.penalty = 0;
      delete friendlyTarget.stunnedUntil;
      message("Cleared effects from " + name(catalog, friendlyTarget.cardId) + ".");
      break;
    case "discardRandomCard": {
      if (opponent.hand.length) {
        const [id] = opponent.hand.splice(Math.floor(random() * opponent.hand.length), 1);
        opponent.discard.push(id);
        message("Discarded " + name(catalog, id) + ".");
      }
      break;
    }
    case "mill": {
      const discarded = opponent.pals.splice(0, effect.amount);
      discarded.push(...opponent.foundation.splice(0, effect.amount - discarded.length));
      opponent.discard.push(...discarded);
      message("Discarded " + discarded.length + " opposing deck cards.");
      break;
    }
    case "grantCondition": player.poisonImmunity = true; message("Your next attack ignores Toxic."); break;
    case "blockOpponentAides": opponent.blockedAides = true; message("Aides are blocked for the opponent’s next turn."); break;
    case "blockOpponentSupports": opponent.blockedSupports = true; message("Support is blocked for the opponent’s next turn."); break;
    case "attachToCard":
      player.hand.splice(player.hand.indexOf(action.cardId), 1);
      player.board.push({ id: String(++game.serial), cardId: action.cardId, entered: game.round, under: [], host: entry.sourceId });
      message("Attached " + name(catalog, action.cardId) + ".");
      break;
    default: message("This printed effect is unavailable in friend matches."); break;
  }
  game.pending.shift();
}
