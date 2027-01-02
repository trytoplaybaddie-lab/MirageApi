const POTS_PER_LEVEL = 5;
const MAX_PLAYER_LEVEL = 999;
const MAX_CHARACTER_LEVEL = 30;
const MAX_CHARACTER_EXP = 999999;
const DEFAULT_MATCH_EXP = 500;

function getExpRequiredForLevel(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  // Smooth curve: Lv1->2 = 1000, Lv2->3 = 1200, ... capped at 10000 per level
  return Math.min(1000 + (safeLevel - 1) * 200, 10000);
}

function buildMaxCharacterLevelData() {
  return {
    level: MAX_CHARACTER_LEVEL,
    currenctExp: 0,
    totalExp: MAX_CHARACTER_EXP,
    nextLevelExp: 0
  };
}

function getNormalizedPlayerLevel(playerDoc) {
  const rawLevel = Number(playerDoc && (playerDoc.level ?? playerDoc.Level));
  const rawExp = Number(playerDoc && (playerDoc.exp ?? playerDoc.Exp));
  const level = Number.isFinite(rawLevel) && rawLevel >= 1 ? Math.min(Math.floor(rawLevel), MAX_PLAYER_LEVEL) : 1;
  const exp = Number.isFinite(rawExp) && rawExp >= 0 ? Math.floor(rawExp) : 0;
  return {
    level,
    exp,
    nextLevelExp: level >= MAX_PLAYER_LEVEL ? 0 : getExpRequiredForLevel(level),
    potsPerLevel: POTS_PER_LEVEL
  };
}

/**
 * Computes new player level/exp and Greedy Pot rewards (5 pots per level gained).
 * Returns `{ level, exp, nextLevelExp, levelsGained, potsAwarded, updateSet, updateInc }`.
 */
function calculateLevelUp(playerDoc, expGained) {
  const gain = Math.max(0, Math.floor(Number(expGained) || 0));
  const current = getNormalizedPlayerLevel(playerDoc);
  let level = current.level;
  let exp = current.exp + gain;
  let levelsGained = 0;

  while (level < MAX_PLAYER_LEVEL) {
    const req = getExpRequiredForLevel(level);
    if (exp >= req) {
      exp -= req;
      level += 1;
      levelsGained += 1;
    } else {
      break;
    }
  }

  if (level >= MAX_PLAYER_LEVEL) {
    exp = 0;
  }

  const potsAwarded = levelsGained * POTS_PER_LEVEL;
  const updateSet = {
    level,
    exp,
    nextLevelExp: level >= MAX_PLAYER_LEVEL ? 0 : getExpRequiredForLevel(level)
  };
  const updateInc = {};
  if (potsAwarded > 0) {
    updateInc['inventory.lootBoxAmount'] = potsAwarded;
    updateInc.totalLevelUpPots = potsAwarded;
  }

  return {
    previousLevel: current.level,
    level,
    exp,
    expGained: gain,
    nextLevelExp: updateSet.nextLevelExp,
    levelsGained,
    potsAwarded,
    potsPerLevel: POTS_PER_LEVEL,
    updateSet,
    updateInc
  };
}

module.exports = {
  POTS_PER_LEVEL,
  MAX_PLAYER_LEVEL,
  MAX_CHARACTER_LEVEL,
  MAX_CHARACTER_EXP,
  DEFAULT_MATCH_EXP,
  getExpRequiredForLevel,
  buildMaxCharacterLevelData,
  getNormalizedPlayerLevel,
  calculateLevelUp
};
