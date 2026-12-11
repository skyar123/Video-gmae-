/**
 * One game to play now, instead of nine thousand to browse.
 *
 * The honest limit first, because it shapes everything else: nothing in this
 * app knows how long a game takes. Not the write-ups, not the store mirror,
 * not the price service. There is no playtime field anywhere, so a picker
 * that said "about two hours" would be making it up, and making it up about
 * the one thing the reader asked.
 *
 * What the catalogue does know is what kind of game each one is. A party
 * game and a four-hundred-hour life sim are different propositions for a
 * free evening, and the genre says which is which without anybody having to
 * time it. So the question is asked in those terms and answered in those
 * terms: not "how long is this" but "is this the sort of thing you can pick
 * up for a bit, or the sort that wants a run at it".
 *
 * That mapping is a judgement, not a measurement, and the view says so.
 */

/**
 * Kinds you can pick up and put down.
 *
 * The test is whether a single sitting gets you something: a race, a run, a
 * board, a track. Not whether the game is small. Deckbuilders are here
 * because a run ends; Metroidvanias are not, because the interesting part is
 * the map you build over hours.
 */
export const SHORT_KINDS = new Set([
  'Party',
  'Puzzle',
  'Racing',
  'Rhythm',
  'Sports',
  'Platformer',
  'Deckbuilder',
  'Arcade',
  'Fighting',
  'Quiz',
  'Brain Training',
  'Music/Rhythm',
  'Driving/Racing',
  'Sport',
]);

/**
 * Kinds that want a proper run at them.
 *
 * Mysteries are here for a reason that is not length: picking one up for
 * twenty minutes means forgetting the thread by the next time, which is a
 * worse evening than not starting it.
 */
export const LONG_KINDS = new Set([
  'RPG',
  'Role Playing Games',
  'Life Sim',
  'Management',
  'Creature Collection',
  'Metroidvania',
  'Mystery',
  'Narrative',
  'Exploration',
  'Strategy',
  'Simulation',
  'Simulator',
]);

/** Which of the two a game is, or neither. */
export function shapeOf(game) {
  const kinds = [game?.genre, ...(game?.storeGenres ?? game?.genres ?? [])].filter(Boolean);
  if (kinds.some((kind) => SHORT_KINDS.has(kind))) return 'short';
  if (kinds.some((kind) => LONG_KINDS.has(kind))) return 'long';
  return 'either';
}

/** Does this game suit the sitting asked for? */
export function suitsSitting(game, sitting) {
  if (sitting !== 'short' && sitting !== 'long') return true;
  const shape = shapeOf(game);
  return shape === sitting || shape === 'either';
}

/**
 * How well a game matches what the reader already likes.
 *
 * The taste weights are the recommender's own, so this agrees with the For
 * you shelf rather than inventing a second opinion beside it. A reader with
 * no taste yet scores everything at zero, which leaves the tie-break to do
 * the work, and the tie-break is the game's standing.
 */
export function tasteScore(game, taste, featuresOf) {
  if (!taste?.weights || typeof featuresOf !== 'function') return 0;
  let total = 0;
  for (const feature of featuresOf(game)) total += taste.weights.get(feature) ?? 0;
  return total;
}

/** Well regarded, from whatever the catalogue happens to know. */
export function standingOf(game) {
  const critic = Number(game?.ratings?.critic);
  if (Number.isFinite(critic)) return critic / 100;
  const positive = Number(game?.ratings?.user?.percentPositive);
  if (Number.isFinite(positive)) return positive / 100;
  const stars = Number(game?.storeStars);
  if (Number.isFinite(stars)) return stars / 5;
  return 0.5;
}

/**
 * One pick, and the words for why it is this one.
 *
 * `exclude` is how rerolling works: each no adds the game to it, so the next
 * answer is a different game rather than the same one argued harder.
 *
 * Returns null rather than a weak pick when nothing fits. An evening picker
 * that always produces something will, on a narrow enough ask, produce
 * something nobody wants, and the reader cannot tell those apart.
 */
export function pickFor({
  games = [],
  sitting = 'any',
  mood = null,
  taste = null,
  featuresOf = null,
  exclude = new Set(),
} = {}) {
  const fit = games.filter(
    (game) =>
      game &&
      game.id &&
      !exclude.has(game.id) &&
      suitsSitting(game, sitting) &&
      (!mood || (game.tags ?? []).includes(mood)),
  );
  if (fit.length === 0) return null;

  let best = null;
  let bestScore = -Infinity;
  for (const game of fit) {
    const score = tasteScore(game, taste, featuresOf) * 2 + standingOf(game);
    if (score > bestScore || (score === bestScore && String(game.id) < String(best?.id))) {
      best = game;
      bestScore = score;
    }
  }
  if (!best) return null;

  const why = [];
  if (mood) why.push(`${mood}, which is what you asked for`);
  if (sitting === 'short') why.push('the sort of thing a single sitting finishes something in');
  if (sitting === 'long') why.push('worth a proper run at it');
  if (tasteScore(best, taste, featuresOf) > 0) why.push('close to what you have liked before');
  if (why.length === 0) why.push('one of the best regarded things here');

  return { game: best, why, shape: shapeOf(best) };
}
