/**
 * "Which would you rather play?"
 *
 * The recommender learns fastest from comparisons. A thumbs-up on one game
 * says you liked it and leaves open why; picking it over another game, with
 * both covers side by side, says which of the two you wanted, and if the
 * pair was chosen so that they differ in one named way, it says that too.
 *
 * So a duel is built around a feature rather than assembled and interpreted
 * afterwards. One game has the pixel-art look and the other does not, both
 * are well regarded, both are the same kind of game, and neither is one you
 * have already told the app about. Then the tap means exactly one thing, and
 * it can be written into the same answers the guided questions write into
 * instead of inventing a second, weaker channel beside them.
 *
 * Deliberately not about genre. Two games of different genres differ in
 * every way at once, so picking one teaches nothing about the single thing
 * the pair was supposed to be testing. The guided questions can ask about
 * genre in words, where there is no second game muddying it.
 */

/** Feature namespaces a duel is allowed to be about. */
export const DUEL_KINDS = new Set(['art', 'lead', 'tag']);

/** Below this many games on either side, a feature is too rare to pair on. */
export const MIN_SIDE = 4;

/**
 * How well regarded a game is, from whatever the catalogue happens to know.
 *
 * Only used to keep both halves of a pair respectable. A duel between a
 * loved game and an unloved one measures which is better, not which the
 * reader would rather play, and the answer teaches the model nothing it
 * wanted to learn.
 *
 * Unknown scores in the middle rather than at zero: a game nobody has rated
 * is not a bad game, and treating it as one would quietly restrict duels to
 * the famous.
 */
export function standingOf(game) {
  const critic = Number(game?.ratings?.critic);
  if (Number.isFinite(critic)) return Math.max(0, Math.min(1, critic / 100));
  const positive = Number(game?.ratings?.user?.percentPositive);
  if (Number.isFinite(positive)) return Math.max(0, Math.min(1, positive / 100));
  const stars = Number(game?.storeStars);
  if (Number.isFinite(stars)) return Math.max(0, Math.min(1, stars / 5));
  return 0.5;
}

/** The features of one game, in the namespaces a duel can be about. */
export function duelFeatures(game) {
  const out = new Set();
  if (!game) return out;
  if (game.artStyle) out.add(`art:${game.artStyle}`);
  if (game.protagonist) out.add(`lead:${game.protagonist}`);
  for (const tag of game.tags ?? []) out.add(`tag:${tag}`);
  return out;
}

/**
 * Pairs worth putting in front of somebody, best first.
 *
 * `asked` is what they have already answered, in duels or in words, and is
 * never asked again. `skip` is the games they have an opinion about: a duel
 * between two games you have already rated is a memory test.
 *
 * Ordered by how little the model knows about the feature, because the whole
 * point is to spend the reader's attention where it buys the most. Ties
 * break on how many games the answer would affect, then on the feature name
 * so the order is stable enough to test.
 */
export function duelsFor(catalog = [], taste = null, { asked = new Set(), skip = new Set(), limit = 12 } = {}) {
  const usable = catalog.filter((game) => game && game.id && !skip.has(game.id));
  const withFeature = new Map();
  for (const game of usable) {
    for (const feature of duelFeatures(game)) {
      if (!DUEL_KINDS.has(feature.slice(0, feature.indexOf(':')))) continue;
      if (!withFeature.has(feature)) withFeature.set(feature, []);
      withFeature.get(feature).push(game);
    }
  }

  const seen = taste?.seen ?? new Map();
  const ranked = [...withFeature.entries()]
    .filter(([feature, games]) => !asked.has(feature) && games.length >= MIN_SIDE)
    .map(([feature, games]) => ({
      feature,
      games,
      evidence: seen.get(feature) ?? 0,
      reach: games.length,
    }))
    .sort(
      (a, b) => a.evidence - b.evidence || b.reach - a.reach || a.feature.localeCompare(b.feature),
    );

  const pairs = [];
  const used = new Set();
  for (const { feature, games } of ranked) {
    if (pairs.length >= limit) break;
    const has = games
      .filter((game) => !used.has(game.id))
      .sort((x, y) => standingOf(y) - standingOf(x) || String(x.id).localeCompare(String(y.id)));
    if (has.length === 0) continue;

    for (const a of has) {
      /*
       * The other half shares a genre wherever possible.
       *
       * Without it the pair drifts into being about the genre instead: asked
       * to choose between a pixel-art platformer and a photorealistic racer,
       * nobody is answering a question about pixel art.
       */
      const lacks = usable.filter(
        (game) =>
          game.id !== a.id &&
          !used.has(game.id) &&
          !duelFeatures(game).has(feature) &&
          game.genre === a.genre,
      );
      const b = lacks.sort(
        (x, y) => standingOf(y) - standingOf(x) || String(x.id).localeCompare(String(y.id)),
      )[0];
      if (!b) continue;
      pairs.push({ feature, a, b });
      used.add(a.id);
      used.add(b.id);
      break;
    }
  }
  return pairs;
}

/**
 * What one tap meant.
 *
 * Picking the game that has the feature is a yes to the feature; picking the
 * one without it is a no. That is the whole of it, and it is why the pair had
 * to be built around a single feature for the tap to be readable at all.
 */
export function verdictFrom(pair, pickedId) {
  if (!pair || pickedId == null) return null;
  if (pickedId === pair.a?.id) return { feature: pair.feature, verdict: 'yes' };
  if (pickedId === pair.b?.id) return { feature: pair.feature, verdict: 'no' };
  return null;
}

/**
 * What a round of duels came to, in the reader's own terms.
 *
 * `describe` is passed in rather than imported so this file stays about
 * duels and the wording stays in one place.
 */
export function tallyFrom(rounds = [], describe = (feature) => feature) {
  const lines = [];
  for (const { feature, verdict } of rounds) {
    if (verdict !== 'yes' && verdict !== 'no') continue;
    lines.push({
      feature,
      verdict,
      words:
        verdict === 'yes'
          ? `You went for ${describe(feature)}`
          : `You passed on ${describe(feature)}`,
    });
  }
  return lines;
}
