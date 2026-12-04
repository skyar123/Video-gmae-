/**
 * The Goss, ordered by what this reader actually opens.
 *
 * Top ranks by heat and Latest by clock, and both are the same feed for
 * everybody. The thing a recommendation feed does that neither of those does
 * is notice: you keep opening one writer, so you see more of that writer; you
 * wishlisted a game, so news about that game comes to the top.
 *
 * Three rules this follows that a recommendation feed usually does not.
 *
 *   It says why. Every pick can name the reason it is where it is, in the
 *   reader's own terms, because a feed that cannot explain itself is one you
 *   cannot correct. The app already does this for game picks.
 *
 *   It learns only from what it can see. Opening a story is the signal, and
 *   that is all there is: nothing here measures dwell time, scroll depth or
 *   anything else the app has no honest way to observe.
 *
 *   It will not let one voice take the feed. The trending shelf had to learn
 *   this the hard way, where vote counts alone put Call of Duty in the first
 *   slot every single day. A reader who opens PlayStation's channel twice
 *   does not want a wall of nothing but PlayStation.
 */

/**
 * Who said it, at the grain a reader would recognise.
 *
 * Bluesky files every post under the one source name, so the source is
 * useless there and the person is the voice: following Jason Schreier is a
 * real preference, following "Bluesky" is not. Everywhere else the source is
 * the outlet or the channel, which is what somebody would name.
 */
export function voiceOf(burst) {
  if (!burst) return null;
  if (burst.channel === 'bluesky') {
    return burst.author ? `bluesky:${burst.author}` : null;
  }
  const source = burst.source ?? null;
  return source ? `${burst.channel ?? 'press'}:${source}` : null;
}

/** What a voice is called when the reason has to say it out loud. */
export function voiceName(burst) {
  if (!burst) return null;
  if (burst.channel === 'bluesky') return burst.authorName ?? burst.author ?? null;
  return burst.source ?? null;
}

/**
 * What the reader has said about a game, and what that is worth.
 *
 * Wishlisting is the strongest because it is the one signal that is entirely
 * about the future: it means "tell me about this". Owning is weaker than it
 * looks, since a library is full of things bought years ago and finished.
 *
 * The two negatives matter as much as the positives. A game somebody thumbed
 * down or bounced off is one they have actively told the app to stop
 * suggesting, and letting news about it back in through a different door
 * would be the app not listening.
 */
export const INTEREST = {
  wishlisted: 3,
  playing: 2.6,
  liked: 2.2,
  owned: 1.4,
  finished: 1,
  bounced: -1.6,
  disliked: -2.6,
};

/** How much the voice you keep opening is worth at full affinity. */
export const VOICE_WEIGHT = 2;

/**
 * And how much the sort of thing you open is worth.
 *
 * Lower than the voice on purpose. There are five kinds and dozens of
 * voices, so a kind is a much coarser statement about somebody: more than
 * half the feed is chatter, and "you read chatter" is close to saying
 * nothing. Who you read is the sharper signal and should stay the louder one.
 */
export const KIND_WEIGHT = 1.2;

/** The kinds, said the way the chips above the feed say them. */
const KIND_WORDS = {
  beef: 'industry beef',
  trailer: 'trailers',
  review: 'reviews',
  pod: 'podcasts',
  buzz: 'chatter',
};

/** How much a taste match on the game's own features is worth. */
export const TASTE_WEIGHT = 1.6;

/**
 * Already read, pushed down rather than hidden.
 *
 * Hiding it outright loses the story you opened this morning and now want to
 * find again, and the feed already has an Unread chip for people who want it
 * gone. Big enough that a read story loses to anything fresh and relevant.
 */
export const READ_PENALTY = 3;

/** A day in milliseconds, which is the unit freshness is measured in. */
const DAY = 86_400_000;

/**
 * Newer is better, but gently, and never to zero.
 *
 * A straight recency sort is the Latest tab. Here it is one term among
 * several, so a two-day-old piece about a game you are playing still beats an
 * hour-old post from a voice you have never opened. Halves about every day
 * and a half.
 */
export function freshness(publishedAt, now = Date.now()) {
  const at = publishedAt ? Date.parse(publishedAt) : NaN;
  if (!Number.isFinite(at)) return 0;
  const age = Math.max(0, now - at) / DAY;
  return 2 / (1 + age / 1.5);
}

/**
 * How much this reader opens each voice, as 0 to 1.
 *
 * Divided by the busiest voice rather than the total, so the scale does not
 * collapse as the counts grow: somebody who has opened forty things still has
 * a favourite at 1 and a rarity near 0.
 *
 * The square root is deliberate. Raw counts would let the one voice somebody
 * binged one evening sit at the top for weeks; this keeps the order while
 * pulling the gap in.
 */
export function affinityFrom(opens = {}) {
  const counts = Object.entries(opens).filter(([, n]) => Number.isFinite(n) && n > 0);
  if (counts.length === 0) return new Map();
  const most = Math.max(...counts.map(([, n]) => n));
  return new Map(counts.map(([voice, n]) => [voice, Math.sqrt(n) / Math.sqrt(most)]));
}

/**
 * Everything that went into one pick, so the view can show the reason and a
 * test can assert on the parts rather than on one opaque number.
 */
export function scoreBurst(burst, context = {}) {
  const {
    now = Date.now(),
    affinity = new Map(),
    kinds = new Map(),
    read = new Set(),
    interestIn = () => null,
    tasteOf = () => 0,
  } = context;

  const interest = interestIn(burst);
  const interestScore = interest ? (INTEREST[interest] ?? 0) : 0;

  const voice = voiceOf(burst);
  const voiceScore = voice ? (affinity.get(voice) ?? 0) * VOICE_WEIGHT : 0;

  const kindScore = burst?.kind ? (kinds.get(burst.kind) ?? 0) * KIND_WEIGHT : 0;

  const taste = Number.isFinite(tasteOf(burst)) ? tasteOf(burst) : 0;
  const tasteScore = taste * TASTE_WEIGHT;

  const fresh = freshness(burst?.publishedAt, now);
  const alreadyRead = burst?.link ? read.has(burst.link) : false;

  const score =
    interestScore +
    voiceScore +
    kindScore +
    tasteScore +
    fresh -
    (alreadyRead ? READ_PENALTY : 0);

  return {
    score,
    interest,
    interestScore,
    voice,
    voiceScore,
    kindScore,
    taste: tasteScore,
    fresh,
    alreadyRead,
  };
}

/**
 * The words a reason is said in, keyed by what the reader did.
 *
 * Two phrasings each, because a reason has to read as a sentence either way.
 * One template for both gave "Dredge is you are playing", which is the sort
 * of thing that makes an explanation look generated rather than written.
 */
const INTEREST_WORDS = {
  wishlisted: { named: 'is on your wishlist', bare: 'Something on your wishlist' },
  playing: { named: 'is one you are playing', bare: 'A game you are playing' },
  liked: { named: 'is one you liked', bare: 'A game you liked' },
  owned: { named: 'is in your library', bare: 'A game in your library' },
  finished: { named: 'is one you finished', bare: 'A game you finished' },
};

/**
 * Why this is here, in one short line, or nothing at all.
 *
 * Nothing at all is a real answer: most of a feed is just what happened
 * today, and labelling every one of those "because it is recent" is noise
 * that teaches the reader to stop reading the labels on the few that matter.
 */
export function reasonFor(burst, parts, gameName = null) {
  if (!parts) return null;
  const { interest, interestScore, voiceScore } = parts;
  if (interest && interestScore > 0) {
    const words = INTEREST_WORDS[interest];
    const name = gameName ?? burst?.game?.name ?? null;
    if (words) return name ? `${name} ${words.named}` : words.bare;
  }
  if (voiceScore >= VOICE_WEIGHT * 0.5) {
    const name = voiceName(burst);
    if (name) return `You open ${name} a lot`;
  }
  if ((parts.kindScore ?? 0) >= KIND_WEIGHT * 0.6) {
    const words = KIND_WORDS[burst?.kind];
    if (words) return `You open a lot of ${words}`;
  }
  return null;
}

/**
 * At most this many from one voice in a row.
 *
 * Without it the feed is a wall of whoever posts most, which is how the
 * trending shelf used to open with Call of Duty every day. Held back rather
 * than dropped: a voice that runs out of its allowance falls to the bottom
 * instead of disappearing, so nothing is lost, only placed.
 */
export const PER_VOICE = 2;

/**
 * The feed, in the order this reader should see it.
 *
 * Scored, sorted, then spread so no voice takes a run of the top. Ties break
 * on recency, so an unopinionated feed still reads as a feed.
 */
export function rankForYou(bursts = [], context = {}) {
  /*
   * A voice turned down is gone from here and nowhere else.
   *
   * Dropped rather than sunk, because this one is not the app guessing: it
   * is somebody having said, in as many words, stop showing me this. Top and
   * Latest still carry every one of them and the muted list is visible and
   * reversible, so nothing is actually taken away. That is the difference
   * between a filter the reader set and a filter the app decided on.
   */
  const muted = context.muted ?? new Set();
  const kept = muted.size === 0 ? bursts : bursts.filter((row) => !muted.has(voiceOf(row)));
  const scored = kept.map((burst) => ({ burst, parts: scoreBurst(burst, context) }));
  scored.sort(
    (a, b) =>
      b.parts.score - a.parts.score ||
      Date.parse(b.burst?.publishedAt ?? 0) - Date.parse(a.burst?.publishedAt ?? 0),
  );

  const seen = new Map();
  const taken = [];
  const held = [];
  for (const row of scored) {
    const voice = row.parts.voice ?? 'unknown';
    const used = seen.get(voice) ?? 0;
    if (used >= PER_VOICE) {
      held.push(row);
      continue;
    }
    seen.set(voice, used + 1);
    taken.push(row);
  }

  return [...taken, ...held].map((row) => row.burst);
}

/** The same ranking, with each pick's reason, for a view that shows them. */
export function rankWithReasons(bursts = [], context = {}, nameOf = () => null) {
  const order = rankForYou(bursts, context);
  return order.map((burst) => {
    const parts = scoreBurst(burst, context);
    return { burst, reason: reasonFor(burst, parts, nameOf(burst)) };
  });
}
