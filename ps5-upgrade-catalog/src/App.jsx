import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowUpRight,
  Baby,
  Bookmark,
  BadgePercent,
  Bell,
  BellRing,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CirclePlay,
  Clapperboard,
  Clock,
  ExternalLink,
  Flame,
  Gamepad2,
  Heart,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Loader2,
  Mail,
  Mic,
  MessageCircle,
  Newspaper,
  RefreshCw,
  Play,
  Rows3,
  Search,
  SlidersHorizontal,
  Smartphone,
  Moon,
  Sparkles,
  Star,
  Sun,
  ThumbsDown,
  ThumbsUp,
  TrendingDown,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { starterPicks } from './recommend.js';
import {
  answersForClass,
  CLASSES,
  classFor,
  codexFrom,
  codexProgress,
  levelFromXp,
  statsFrom,
  TIER_ORDER,
  trophiesFrom,
  xpFrom,
} from './rpg.js';
import {
  coverageFor,
  justFinished,
  questsFor,
  questsToRemember,
  rankFor,
  statsFor,
  titleFor,
} from './progress.js';
import { foldStories } from './story-fold.js';
import { markRead, parseRead } from './read-state.js';
import { rankAcrossChannels } from './feed-rank.js';
import {
  geniusPicks as geniusPicksFor,
  featuresOf,
  unify,
  explain,
  packTaste,
  normalizeTitle,
  describeFeature,
  questionsFor,
  SIGNAL_WEIGHTS,
} from './genius.js';
import { fold, indexText, parseQuery, scoreMatch } from '../api/search.mjs';
import { conceptFor, matchesConcept } from '../api/concepts.mjs';
import { AUDIENCES, audienceFor, parentFlags, plainDescriptors, suitsAudience, whyNot } from '../api/family.mjs';
import { priceStanding } from '../api/standing.mjs';
import gamesData from './games.json';
import { playsOnPortal, PORTAL_CAVEAT } from './portal.js';
import { affinityFrom, rankForYou, rankWithReasons, voiceOf, voiceName } from './goss-rank.js';
import { duelsFor, verdictFrom, tallyFrom } from './duel.js';
import { pickFor } from './tonight.js';
import { deckFor, swipeFrom, SWIPES } from './deck.js';
import { evictStoreRows } from './store-cache.js';
import creatorsData from './creators.json';

/**
 * The catalog's searchable text, built once.
 *
 * Titles carry the match; the second line is a fallback so that typing a
 * genre or a tag finds something rather than nothing. They are kept apart
 * because a title match should always win: searching "Stray" must not be
 * outranked by a cat game whose notes mention strays.
 */
const SEARCH_ROWS = new Map(
  gamesData.map((game) => [
    game.id,
    {
      title: indexText(game.title),
      meta: indexText(
        [game.genre, game.artStyle, game.protagonist, ...(game.tags ?? [])].join(' '),
      ),
    },
  ]),
);

/* ------------------------------------------------------------------ *
 * Filter options
 *
 * Derived from the data rather than hard-coded, so adding a game with a
 * new genre or art style puts it in the dropdowns automatically.
 * ------------------------------------------------------------------ */

/*
 * The values this field actually takes, for a filter to offer.
 *
 * Nulls are dropped rather than listed. An entry built from the store mirror
 * can legitimately not know how a game is sold, because the mirror does not
 * record whether a PS4-and-PS5 listing is cross-buy, a free upgrade or a paid
 * one, and inventing an answer there is the one thing that pass of work must
 * not do. Seventy-four of the catalog's entries now say nothing, and sorting
 * the list used to call localeCompare on the first of them, which took the
 * whole app down before it drew a frame.
 */
const uniqueValues = (key) =>
  [
    'All',
    ...new Set(gamesData.map((game) => game[key]).filter((value) => value != null && value !== '')),
  ].sort((a, b) => (a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)));

const GENRES = uniqueValues('genre');
const PROTAGONISTS = uniqueValues('protagonist');
const ART_STYLES = uniqueValues('artStyle');
const UPGRADES = uniqueValues('ps5Upgrade');

/**
 * Curated views over the catalog. "Best deals" is computed live from current
 * discounts; the rest come from tags in games.json.
 */
// Two axes share one strip: the first five are places to look, the rest are
// moods. Both labels and counts are cut back hard, because eleven chips at
// their full length measured 1308px wide on a 390px phone, three and a half
// screens of sideways scrolling to reach the last one, and a collection
// nobody can see reads as a collection that does not exist. One word where
// one word will do; the blurb under the results carries the full sentence.
const COLLECTIONS = [
  // "All" is the mirror, 8,885 games, not the few hundred with write-ups. A
  // library that says "All games" and means 3% of the store is the wrong
  // answer to "what can I play", and store rows carry their own art, price
  // and rating, so a card is never empty.
  //
  // It is not literally the whole store, and the blurb no longer says it is.
  // The mirror is built by walking concept ids, and a good part of the PS4
  // back catalogue has no concept page to walk: 107 of the 306 written-up
  // games are absent from it, 101 of them PS4, Outer Wilds and No Man's Sky
  // and Firewatch and Stardew Valley among them. Searching All falls back to
  // the written-up catalog for exactly that reason.
  { value: 'all', label: 'All', tag: null },
  // What people are playing now, which is a different question from what
  // is new and from what this reader is likely to want.
  { value: 'trending', label: 'Trending', tag: null },
  // Deals come second because they are a main reason to open this at all.
  { value: 'deals', label: 'Deals', tag: null },
  // You pay for PS Plus already, so the games it covers cost nothing more.
  // The store marks them "Included" and names the tier that covers them.
  { value: 'plus', label: 'PS Plus', tag: null },
  { value: 'genius', label: 'For you', tag: null },
  // What you have actually played, which until now the app never asked.
  { value: 'backlog', label: 'Played', tag: null },
  // What used to be "All": the hand-written ones, with upgrade paths, tags,
  // representation notes and recorded price history behind them.
  { value: 'curated', label: 'Curated', tag: null },
  { value: 'soon', label: 'Soon', tag: null },
  { value: 'graphics', label: 'Graphics', tag: 'graphics', mood: true },
  { value: 'social', label: 'Social', tag: 'social', mood: true },
  { value: 'cozy', label: 'Cozy', tag: 'cozy', mood: true },
  { value: 'classic', label: 'Classics', tag: 'classic', mood: true },
  { value: 'queer', label: 'Queer', tag: 'queer', mood: true },
  { value: 'disability', label: 'Disability', tag: 'disability', mood: true },
];

const COLLECTION_BLURBS = {
  genius:
    'Worked out from what you have thumbed up and down, what you own and what you want, with the reason for each pick.',
  deals: 'Everything discounted right now, deepest cut first. Updates with the storefront.',
  plus: 'Already covered by your PlayStation Plus subscription, so there is nothing more to pay. Read from the store, which names the tier each one needs.',
  backlog:
    'Games you are playing, finished, or gave up on. Finishing one counts nearly as much as a thumbs up; giving up counts against games like it, more gently than a thumbs down.',
  graphics: 'Technical showcases and standout art direction.',
  social: 'Online play, co-op and couch multiplayer.',
  cozy: 'Low-stress games with gentle pacing and no fail state to speak of.',
  classic: 'Older PlayStation games and remasters you can play on a PS4 or PS5 today.',
  queer: 'Games with queer characters or relationships that matter to the story, not background detail.',
  disability: 'Games with disabled or neurodivergent characters, or landmark accessibility work.',
  // No count in here: the mirror grows every time the index is rebuilt, and a
  // number written into the copy goes stale silently. The line above it
  // already says how many there are, from the index itself.
  all: "Mirrored from the PlayStation Store, plus the written-up ones it has no page for. Hand-written entries are marked; the rest carry the store's own art, price and star rating.",
  curated:
    'The hand-written ones, with upgrade paths, representation notes, kid-friendly verdicts and recorded price history behind each.',
  soon: 'Out in the next few weeks, and everything from the last sixty days. Heart one and it stays on your wishlist through release.',
  // Said plainly, because "trending" usually means an algorithm nobody
  // can see. This one is just a count: how many people have rated a
  // recent release, which is the closest thing the store publishes to
  // how many are playing it.
  /*
   * Rewritten with the shelf. The old line described a vote-count ranking,
   * which is the thing that put the same blockbuster on the opening screen
   * every day, so leaving it would have been the app explaining a rule it
   * no longer follows.
   */
  trending:
    'What the press is writing about, what just landed and what is nearly here. Ranked by what is happening rather than by how many people own it, so one big release cannot sit here for a month.',
};

const SORTS = [
  { value: 'catalog', label: 'Catalog order' },
  { value: 'buy', label: 'Best time to buy' },
  { value: 'discount', label: 'Biggest discount' },
  { value: 'price', label: 'Lowest price' },
  { value: 'title', label: 'Title A-Z' },
];

/** Storefront regions. Default is the US, which covers Asheville. */
const REGIONS = [
  { value: 'US', label: 'United States' },
  { value: 'CA', label: 'Canada' },
  { value: 'GB', label: 'United Kingdom' },
  { value: 'DE', label: 'Germany' },
  { value: 'FR', label: 'France' },
  { value: 'AU', label: 'Australia' },
  { value: 'JP', label: 'Japan' },
  { value: 'BR', label: 'Brazil' },
  { value: 'MX', label: 'Mexico' },
];

const UPGRADE_STYLES = {
  'Free PS5 Upgrade': 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-600/20',
  'PS4 & PS5 Cross-Buy': 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 ring-sky-600/20',
  'Paid PS5 Upgrade': 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 ring-amber-600/20',
  'Backwards Compatible': 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 ring-slate-500/20',
  'PS5 Only': 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 ring-violet-600/20',
  'PS Plus Classic': 'bg-teal-50 text-teal-700 ring-teal-600/20',
};

const VERDICT_STYLES = {
  'buy-now': 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-600/20',
  wait: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 ring-amber-600/20',
  hold: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 ring-slate-500/20',
  'too-new': 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 ring-sky-600/20',
  // A subscription already covering the game is its own answer, not a price.
  included: 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 ring-indigo-600/20',
  unknown: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 ring-slate-500/20',
};

/* ------------------------------------------------------------------ *
 * URL and local state
 * ------------------------------------------------------------------ */

/** Ninety days, the same window the store half is filtered on. */
const NEW_RELEASE_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Out in the last ninety days, and already out.
 *
 * Both halves of that matter. The catalog carries games dated months ahead,
 * so asking only for a recent date returns things nobody can play yet, which
 * is what the Soon tab is for. A game with no date at all is unknown rather
 * than new, the same rule the kid-friendly and purchases filters follow.
 */
const isNewRelease = (game, now) => {
  const at = Date.parse(game.releaseDate ?? game.release ?? '');
  return Number.isFinite(at) && at >= now - NEW_RELEASE_WINDOW_MS && at <= now;
};

const DEFAULT_FILTERS = {
  q: '',
  genre: 'All',
  protagonist: 'All',
  artStyle: 'All',
  upgrade: 'All',
  sale: false,
  atFloor: false,
  wishlist: false,
  sort: 'catalog',
  region: 'US',
  collection: 'all',
  kidFriendly: false,
  // Who is playing. 'all' is nobody in particular, which is the default and
  // filters nothing.
  audience: 'all',
  noPurchases: false,
  newOnly: false,
  owned: 'any',
  /*
   * Covered by the subscription, as a filter rather than a shelf.
   *
   * PS Plus was only ever a place you went, so "which of these is already
   * free for me" could not be asked of For you, of a search, or of any other
   * shelf. For somebody paying for Premium that is the question they open
   * the app with, and the only answer was to leave whatever they were
   * looking at and go to the PS Plus shelf instead.
   */
  plusOnly: false,
  // Playing on a PlayStation Portal with no console behind it, which puts
  // every PS4 game out of reach. Off unless the reader says otherwise.
  portal: false,
  view: 'grid',
  // PS5-only titles are out of the default view: this is a PS4 upgrade
  // catalog first, and they need different hardware.
};

/**
 * What a plain launch opens on.
 *
 * Not the catalog. All is nine thousand games in a fixed order, so opening
 * on it is opening on the same screen and the same top row every time,
 * reported as "always the same, same game, it's a little boring".
 *
 * Not the news, and not For you either. Both were tried. The news was
 * the wrong shape, and For you opened on a filter: it needed "new
 * releases" switched on to be about now, so the first screen arrived
 * wearing an active chip, and the obvious way to search from there was
 * to take the chip off and go and find the whole catalogue. Reported
 * exactly that way: having to click the x, then All, before searching.
 *
 * So: Trending, in the swipeable view, and no filter at all. What people
 * are playing right now needs nothing from the reader, works on a first
 * launch, and changes on its own as the store does, which is what the
 * original complaint about a fixed opening screen was asking for.
 *
 * Only a plain launch. Any link carrying any parameter is somebody asking
 * for a specific thing and gets exactly that, the catalog included.
 */
const OPENING_FILTERS = {
  ...DEFAULT_FILTERS,
  collection: 'trending',
  view: 'feed',
};

const savedRegion = () => {
  try {
    return (localStorage.getItem('region') || 'US').toUpperCase();
  } catch {
    return 'US';
  }
};

/*
 * Who is playing, remembered.
 *
 * Kept across visits for the same reason the region is: a household where a
 * five-year-old uses this does not want to set that again every time, and
 * the alternative is the app silently reverting to showing everything.
 */
const savedAudience = () => {
  try {
    const saved = localStorage.getItem(AUDIENCE_KEY);
    return audienceFor(saved) ? saved : 'all';
  } catch {
    return 'all';
  }
};

/*
 * Which hardware they have, remembered, for the same reason as the above.
 *
 * Somebody whose only console is a Portal does not stop owning a Portal
 * between visits, and the cost of forgetting is a catalogue two thirds full
 * of games they cannot play.
 */
const savedPortal = () => {
  try {
    return localStorage.getItem(PORTAL_KEY) === '1';
  } catch {
    return false;
  }
};

function readFiltersFromUrl() {
  if (typeof window === 'undefined') return DEFAULT_FILTERS;
  const params = new URLSearchParams(window.location.search);
  // One opening for everybody. Trending asks nothing of the reader, so
  // the cold and warm split the previous opener needed is gone with it.
  if ([...params].length === 0) {
    const portal = savedPortal();
    return {
      ...OPENING_FILTERS,
      /*
       * Trending is the right opening for most people and the wrong one for
       * a reader whose only console is a Portal. It is games in the news,
       * and for them that is mostly games they would have to buy before
       * finding out whether they stream at all.
       *
       * The subscription they already pay for covers 169 games they can
       * start this second. That is a better first screen than news, and it
       * is the one thing the app knows about them that nothing else uses.
       */
      ...(portal ? { collection: 'plus', view: 'grid' } : {}),
      region: savedRegion(),
      audience: savedAudience(),
      portal,
    };
  }
  const value = (key, fallback) => params.get(key) ?? fallback;
  return {
    q: value('q', ''),
    genre: value('genre', 'All'),
    protagonist: value('protagonist', 'All'),
    artStyle: value('art', 'All'),
    upgrade: value('upgrade', 'All'),
    sale: params.get('sale') === '1',
    atFloor: params.get('floor') === '1',
    wishlist: params.get('wishlist') === '1',
    sort: value('sort', 'catalog'),
    region: (value('cc', localStorage.getItem('region') || 'US') || 'US').toUpperCase(),
    // ?view=store was the whole store before "All" became it, and ?view=all
    // meant the curated list. Both still land somewhere sensible.
    collection: value('view', 'all') === 'store' ? 'all' : value('view', 'all'),
    kidFriendly: params.get('kids') === '1',
    /*
     * Falls back to the saved choice rather than to "show everything".
     *
     * Any other default would mean a link, a bookmark or a reload quietly
     * lifting the limit somebody set for a child, which is the one failure
     * in this file that matters. An explicit ?audience= still wins, and an
     * unrecognised value is ignored rather than trusted.
     */
    audience: audienceFor(params.get('audience')) ? params.get('audience') : savedAudience(),
    noPurchases: params.get('nomtx') === '1',
    newOnly: params.get('new') === '1',
    owned: value('owned', 'any'),
    plusOnly: params.get('plus') === '1',
    // An explicit ?portal= wins, so a link can turn it off; otherwise the
    // remembered answer stands, the same way the audience does.
    portal: params.has('portal') ? params.get('portal') === '1' : savedPortal(),
    view: params.get('mode') === 'feed' ? 'feed' : 'grid',
  };
}

/**
 * Which drawer is open, if any.
 *
 * The news drawer was component state, so it closed on every reload and could
 * not be linked to. For a surface somebody opens to read, those are the two
 * things that matter most: come back to where you were, and send a friend the
 * thing you were reading.
 */
function readDrawerFromUrl() {
  if (typeof window === 'undefined') return { open: false, tab: 'goss' };
  const read = new URLSearchParams(window.location.search).get('read');
  if (read === 'goss' || read === 'upcoming') return { open: true, tab: read };
  // A plain launch used to open the news here. It opens the swipeable feed
  // of new picks instead now: see OPENING_FILTERS, which is a better answer
  // to the same complaint. The news stays one tap away on the header button.
  return { open: false, tab: 'goss' };
}

/** Only non-default values reach the URL, so a plain link stays plain. */
function writeFiltersToUrl(filters, drawer) {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.genre !== 'All') params.set('genre', filters.genre);
  if (filters.protagonist !== 'All') params.set('protagonist', filters.protagonist);
  if (filters.artStyle !== 'All') params.set('art', filters.artStyle);
  if (filters.upgrade !== 'All') params.set('upgrade', filters.upgrade);
  if (filters.sale) params.set('sale', '1');
  if (filters.atFloor) params.set('floor', '1');
  if (filters.wishlist) params.set('wishlist', '1');
  if (filters.sort !== 'catalog') params.set('sort', filters.sort);
  if (filters.region !== 'US') params.set('cc', filters.region);
  if (filters.collection !== 'all') params.set('view', filters.collection);
  if (filters.kidFriendly) params.set('kids', '1');
  if (filters.audience && filters.audience !== 'all') params.set('audience', filters.audience);
  if (filters.noPurchases) params.set('nomtx', '1');
  if (filters.newOnly) params.set('new', '1');
  if (filters.owned !== 'any') params.set('owned', filters.owned);
  if (filters.plusOnly) params.set('plus', '1');
  if (filters.portal) params.set('portal', '1');
  if (filters.view === 'feed') params.set('mode', 'feed');
  if (drawer?.open) params.set('read', drawer.tab);
  const query = params.toString();
  window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
}

const WISHLIST_KEY = 'wishlist';
const LIBRARY_KEY = 'library';
const HIDDEN_KEY = 'hidden';
const RATINGS_KEY = 'ratings';
/*
 * Straight answers about kinds of game, as opposed to verdicts on games.
 *
 * Kept apart from `ratings` because they are a different claim. A rating
 * says something about one game and the model infers the rest; an answer
 * says the thing itself. Mixing them would also mean a feature answer
 * showing up as a thumb on some game the reader never saw.
 */
const ANSWERS_KEY = 'featureAnswers';
/*
 * What you actually played, as opposed to what you bought.
 *
 * Three states, one per game: playing it now, finished it, or gave up on it.
 * Kept apart from the library because owning and playing are different
 * claims, and the whole point of this is that the app was treating a
 * purchase as though it were an opinion.
 */
const AUDIENCE_KEY = 'audience';
/* Which hardware the reader actually has. A fact about them, not a mood. */
const PORTAL_KEY = 'portal';
const BACKLOG_KEY = 'backlog';
/* Which quests were open last time, so a finished one can be noticed once. */
const QUESTS_KEY = 'questsOpen';
/* The class, and the last level seen, so a level-up can be noticed once. */
const CLASS_KEY = 'heroClass';
const LEVEL_KEY = 'heroLevel';
const PLAY_STATES = ['playing', 'finished', 'bounced'];

/** Store-mirror ids are numeric; prefixing keeps them out of the catalog's namespace. */
const storeKey = (game) => `store:${game.id}`;
const SAVED_STORE_KEY = 'savedStoreGames';
const SAVED_RELEASES_KEY = 'savedReleases';
const WISHLIST_PRICES_KEY = 'wishlistPrices';
const DEAL_ALERTS_KEY = 'dealAlerts';
const SWIPE_HINT_KEY = 'seenGallerySwipe';

/** Games you are waiting on a price for, which is not the same as wanting them. */
function readDealAlerts() {
  try {
    const raw = localStorage.getItem(DEAL_ALERTS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function readFavouriteCreators() {
  try {
    const raw = localStorage.getItem(FAVOURITE_CREATORS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function readLibrary() {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

/**
 * Saved upcoming games, stored with the date they had when you saved them.
 * Keeping the old date is the whole trick: comparing it against the store's
 * current one is what turns "saved" into "tell me when it changes".
 */
function readSavedReleases() {
  try {
    const raw = localStorage.getItem(SAVED_RELEASES_KEY);
    const rows = raw ? JSON.parse(raw) : [];
    return new Map(rows.map((row) => [row.id, row]));
  } catch {
    return new Map();
  }
}

/**
 * What each wishlisted game cost when you added it.
 *
 * Recorded once, the first time a live price is seen for something on the
 * wishlist. It is what turns "you wanted this" into "this is $12 cheaper than
 * when you wanted it", which is the whole point of keeping a wishlist.
 */
function readWishlistPrices() {
  try {
    return JSON.parse(localStorage.getItem(WISHLIST_PRICES_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/**
 * Thumbs up and thumbs down, by game id.
 *
 * The one thing the catalog had no way to record. Owning, wanting and hiding
 * were all it knew, and all three are indirect: a shelf says what was bought,
 * a wishlist says what was considered, and hiding says only "not this one".
 * None of them is a reader saying what they thought of a game, which is the
 * one thing picks need most.
 */
/**
 * Stories put aside to read.
 *
 * Kept by link, because a story has no id of its own and the link is the one
 * thing every source agrees on. Trimmed from the front so a list left alone
 * for a year cannot grow without end.
 */
const READING_MAX = 200;

function readReadingList() {
  try {
    const raw = JSON.parse(localStorage.getItem(READING_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((row) => row && typeof row.link === 'string').slice(-READING_MAX);
  } catch {
    return [];
  }
}

function readRatings() {
  try {
    const raw = JSON.parse(localStorage.getItem(RATINGS_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return new Map();
    return new Map(
      Object.entries(raw).filter(([, verdict]) => verdict === 'like' || verdict === 'dislike'),
    );
  } catch {
    return new Map();
  }
}

function readBacklog() {
  try {
    const raw = JSON.parse(localStorage.getItem(BACKLOG_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return new Map();
    return new Map(Object.entries(raw).filter(([, state]) => PLAY_STATES.includes(state)));
  } catch {
    return new Map();
  }
}

function readAnswers() {
  try {
    const raw = JSON.parse(localStorage.getItem(ANSWERS_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        ([feature, verdict]) =>
          typeof feature === 'string' &&
          feature.includes(':') &&
          (verdict === 'yes' || verdict === 'no'),
      ),
    );
  } catch {
    return {};
  }
}

function readHidden() {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

/** Raw mirror rows for the store games that have been saved. */
function readSavedStoreRows() {
  try {
    const raw = localStorage.getItem(SAVED_STORE_KEY);
    const rows = raw ? JSON.parse(raw) : [];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function readWishlist() {
  try {
    const raw = localStorage.getItem(WISHLIST_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

/* ------------------------------------------------------------------ *
 * Live storefront data
 * ------------------------------------------------------------------ */

const CHUNK_SIZE = 15;
const CHUNK_COUNT = Math.ceil(gamesData.length / CHUNK_SIZE);

/** How many chunk requests may be in flight at once. */
const LOAD_CONCURRENCY = 6;
/** Grid repaints are the expensive part, so arriving chunks are grouped. */
const FLUSH_MS = 180;

/**
 * Pulls artwork, screenshots, trailers, sale prices and drop predictions from
 * /api/games. Chunk URLs are identical for every visitor, so the CDN can serve
 * most of these without touching the upstream storefront. Cards render
 * immediately and fill in as chunks land.
 *
 * Chunks are fetched several at a time. They used to go one after another,
 * which was fine whenever the CDN had them all and disastrous whenever it did
 * not: a chunk the CDN has to fill costs a couple of seconds upstream at the
 * PlayStation Store, and twenty of those in a row measured 37 to 48 seconds
 * of prices dribbling in from the top of the page down. The cache only holds
 * ten minutes, so anyone opening the app after a break paid that nearly every
 * time. Six in flight brings the same cold load to about five seconds.
 *
 * Results are also grouped before they reach state. One commit per chunk meant
 * forty renders of a 298-card grid during a load; grouping them into a flush
 * every FLUSH_MS keeps prices appearing promptly without the repaint storm.
 */
function useLiveData(region) {
  const [byTitle, setByTitle] = useState(() => new Map());
  const [chunksLoaded, setChunksLoaded] = useState(0);
  const [status, setStatus] = useState('loading');
  const [updatedAt, setUpdatedAt] = useState(null);
  const runId = useRef(0);

  const load = useCallback(
    async (force = false) => {
      const run = ++runId.current;
      if (force || runId.current > 1) {
        setStatus('loading');
        setChunksLoaded(0);
        setByTitle(new Map());
      }

      let failed = 0;
      let done = 0;
      // Games waiting to be shown, and the last time they were handed over.
      let pending = [];
      let flushedAt = 0;

      const flush = () => {
        if (pending.length === 0) return;
        const batch = pending;
        pending = [];
        flushedAt = Date.now();
        setByTitle((previous) => {
          const next = new Map(previous);
          for (const game of batch) next.set(game.title, game);
          return next;
        });
      };

      const fetchChunk = async (chunk) => {
        try {
          // `cache: 'reload'` only bypasses the browser's own cache. The CDN
          // in front of the function would still answer from its copy, so a
          // deliberate refresh also has to look like a URL it has not seen.
          const bust = force ? `&fresh=${Date.now()}` : '';
          const response = await fetch(`/api/games?chunk=${chunk}&cc=${region}${bust}`, {
            cache: force ? 'reload' : 'default',
          });
          if (!response.ok) throw new Error(`request failed: ${response.status}`);
          const payload = await response.json();
          if (runId.current !== run) return;
          pending.push(...(payload.games ?? []));
        } catch {
          failed += 1;
        }
        done += 1;
        if (runId.current !== run) return;
        setChunksLoaded(done);
        if (Date.now() - flushedAt >= FLUSH_MS) flush();
      };

      // A shared queue rather than fixed slices, so a slow chunk cannot hold
      // up the ones behind it. Taken in order, so the top of the page fills
      // first, which is the part anybody is actually looking at.
      const queue = Array.from({ length: CHUNK_COUNT }, (_, index) => index);
      const worker = async () => {
        while (queue.length > 0) {
          if (runId.current !== run) return;
          await fetchChunk(queue.shift());
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(LOAD_CONCURRENCY, CHUNK_COUNT) }, worker),
      );

      if (runId.current !== run) return;
      flush();
      setStatus(failed === CHUNK_COUNT ? 'error' : 'ready');
      setUpdatedAt(new Date());
    },
    [region],
  );

  useEffect(() => {
    // Fetching on mount and on region change is the point of this effect; the
    // state it writes lands asynchronously, once each chunk comes back.
    // eslint-disable-next-line react/set-state-in-effect
    load();
  }, [load]);

  return {
    byTitle,
    status,
    updatedAt,
    progress: chunksLoaded / CHUNK_COUNT,
    refresh: () => load(true),
  };
}

/** How many cards exist before you have scrolled anywhere. */
const PAGE_STEP = 48;

/**
 * Renders a long list a screenful at a time.
 *
 * Every game in the collection used to be in the DOM at once: 242 cards,
 * 15,784 nodes and 221 images for the default view. Unthrottled that still
 * scrolls at 60fps, but the cost is all raw per-node work, so it falls apart
 * exactly where it matters — an older or cheaper phone, or a hot one. Under a
 * 4x CPU handicap the median frame measured 83ms against the 16.7ms a smooth
 * 60fps needs.
 *
 * So the list grows instead. A sentinel below the last card asks for the next
 * batch as it comes into view, well before it is reached, which keeps the DOM
 * to roughly a quarter of what it was without ever showing an empty gap or a
 * "load more" button to press.
 */
function usePagedList(total, resetKey) {
  const [limit, setLimit] = useState(PAGE_STEP);
  // A callback ref rather than a ref object: the sentinel is only rendered
  // while there is more to show, so the observer has to follow it being
  // mounted and unmounted rather than read a ref during render.
  const [sentinel, setSentinel] = useState(null);

  // A new filter, sort or collection is a different list, so it starts again
  // from the top. One scalar key rather than a dependency array, so this stays
  // statically checkable.
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect
    setLimit(PAGE_STEP);
  }, [resetKey]);

  useEffect(() => {
    if (!sentinel || limit >= total) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setLimit((current) => Math.min(current + PAGE_STEP, total));
      },
      // Start on the next batch a screen and a half early, so the end of the
      // list is never actually reached.
      { rootMargin: '150% 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel, limit, total]);

  // Named for what it does rather than `ref`, which the lint rule reads as
  // a ref object being dereferenced mid-render.
  return { limit, attachEnd: setSentinel, hasMore: limit < total };
}

/**
 * Collapses the control bar once you start scrolling down and brings it back
 * the moment you scroll up, so the games get the screen while you browse.
 */
function useScrollCollapse(threshold = 120) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let previous = window.scrollY;
    let ticking = false;
    let settleUntil = 0;

    const apply = (next) => {
      setCollapsed((current) => {
        if (current === next) return current;
        settleUntil = performance.now() + 260;
        return next;
      });
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const current = window.scrollY;
        // Collapsing shortens the sticky bar, which shifts the page and fires
        // another scroll event; without this settle window that feedback can
        // read as a direction change and make the bar oscillate.
        if (performance.now() < settleUntil) {
          previous = current;
          return;
        }
        // A dead zone keeps trackpad jitter from toggling the bar.
        if (current < threshold) apply(false);
        else if (current > previous + 12) apply(true);
        else if (current < previous - 12) apply(false);
        previous = current;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);

  return collapsed;
}

/* ------------------------------------------------------------------ *
 * Small presentational pieces
 * ------------------------------------------------------------------ */

function UpgradeBadge({ value, listedOn = null, className = '' }) {
  /*
   * What the store lists, when nobody has checked how it is sold.
   *
   * 74 of the write-ups have no upgrade path, and this app exists to answer
   * that question, so a blank was the worst possible answer. Every one of
   * them is on a store listing that covers PS4 and PS5.
   *
   * What it is NOT is a claim that the upgrade is free, or that one purchase
   * covers both. Those are commercial terms that publishers change and that
   * differ by region, which is why the upgrade field is hand-checked in the
   * first place, and inferring one from a platform array would be turning a
   * fact into a guarantee. So it says what the store says, worded as the
   * listing rather than as a promise, and styled apart from the checked
   * badges so the two are not read as the same kind of claim.
   */
  if (!value) {
    if (!listedOn || listedOn.length < 2) return null;
    return (
      <span
        title="What the PlayStation Store lists. How the upgrade is sold has not been checked for this one."
        className={`rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 ring-1 ring-inset ring-slate-300 dark:ring-slate-600 ${className}`}
      >
        Listed on {listedOn.join(' & ')}
      </span>
    );
  }
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        UPGRADE_STYLES[value] ?? UPGRADE_STYLES['Backwards Compatible']
      } ${className}`}
    >
      {value}
    </span>
  );
}

function DiscountBadge({ price }) {
  if (!price || !price.discountPercent) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-xs font-bold text-white shadow-sm">
      <BadgePercent className="h-3.5 w-3.5" aria-hidden="true" />-{price.discountPercent}%
    </span>
  );
}

function VerdictBadge({ prediction, className = '' }) {
  if (!prediction || prediction.verdict === 'unknown') return null;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ring-1 ring-inset ${
        VERDICT_STYLES[prediction.verdict]
      } ${className}`}
    >
      {prediction.verdict === 'included' ? (
        <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {prediction.headline}
    </span>
  );
}

/**
 * Suitability at a glance, judged on content rather than the board's age
 * number. A game can be rated Mature and still be fine for a kid if what
 * earned the rating was language or a drug reference; what disqualifies it is
 * gore, brutal violence or sexual content.
 */
// `short` is what fits on a card two-up on a phone; `label` is the real one.
const FAMILY_TIERS = {
  safe: {
    label: 'Great for kids',
    short: 'Kids',
    tone: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-600/20',
  },
  mild: {
    label: 'Fine for most kids',
    short: 'Most kids',
    tone: 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 ring-sky-600/20',
  },
  mature: {
    label: 'Mature content',
    short: 'Mature',
    tone: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 ring-rose-600/20',
  },
  unknown: {
    label: 'Not rated',
    short: 'Not rated',
    tone: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 ring-slate-500/20',
  },
};

/** The board's own verdict, kept separate and shown alongside. */
const AGE_TIERS = {
  everyone: { label: 'All ages' },
  everyone10: { label: 'Ages 10+' },
  teen: { label: 'Teen 13+' },
  mature: { label: 'Mature 17+' },
  unknown: { label: 'Not rated' },
};

const FAMILY_TIER_VALUES = ['safe', 'mild'];

/**
 * Whether a rating means "a child can play this".
 *
 * The content verdict alone was not enough. It is derived from descriptor
 * wording, and the board's tier is applied as a floor, which lifts a Teen
 * game with bland descriptors to "mild" — and "mild" was passing this
 * filter. Across one scan five of the eleven games it returned were ESRB T,
 * which is 13+, under a control with a baby on it.
 *
 * So the board's own tier has a veto. Everyone and Everyone 10+ can pass;
 * Teen and Mature cannot, whatever their descriptors read like. A rating
 * that was never read stays excluded: unknown is not an assurance.
 */
/**
 * Whether a game asks for money once you are already inside it.
 *
 * Straight from the rating board: ESRB publishes these as interactive
 * elements beside the content descriptors, and names the loot-box case
 * separately as "In-Game Purchases (Includes Random Items)". So this is a
 * fact about the game rather than a guess from its genre or its price.
 */
const hasInGamePurchases = (ageRating) =>
  (ageRating?.interactive ?? []).some((entry) => /purchases/i.test(entry));

const isKidFriendly = (ageRating) =>
  FAMILY_TIER_VALUES.includes(ageRating?.family) &&
  (ageRating?.tier === 'everyone' || ageRating?.tier === 'everyone10');

function AgeBadge({ ageRating, size = 'sm' }) {
  const family = FAMILY_TIERS[ageRating?.family ?? 'unknown'] ?? FAMILY_TIERS.unknown;
  const pad = size === 'lg' ? 'px-2.5 py-1 text-sm' : 'px-1.5 py-0.5 text-[11px]';
  const board = ageRating?.source
    ? `${ageRating.source} ${ageRating.rating}${ageRating.official ? '' : ' (auto-generated)'}`
    : 'No board rating found';
  return (
    <span
      title={`${family.label}, content based. Board rating: ${board}`}
      className={`inline-flex items-center gap-1 rounded font-semibold ring-1 ring-inset ${pad} ${family.tone}`}
    >
      <Baby className="h-3.5 w-3.5" aria-hidden="true" />
      {size === 'lg' ? (
        family.label
      ) : (
        <>
          <span className="sm:hidden">{family.short}</span>
          <span className="hidden sm:inline">{family.label}</span>
        </>
      )}
    </span>
  );
}

/** The full content picture, for the detail view. */
function AgeDetail({ ageRating }) {
  if (!ageRating) {
    return (
      <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
        No age rating found for this title. Check the PS Store listing before handing it to a
        kid.
      </p>
    );
  }

  const ageTier = AGE_TIERS[ageRating.tier] ?? AGE_TIERS.unknown;

  return (
    <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Kid friendly?
        </h3>
        <AgeBadge ageRating={ageRating} size="lg" />
        <span className="text-sm text-slate-500 dark:text-slate-400">
          Board says {ageTier.label}
          {ageRating.source && ` (${ageRating.source} ${ageRating.rating})`}
          {!ageRating.official && ', auto-generated'}
        </span>
      </div>

      {ageRating.concerns.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300">
            What rules it out
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ageRating.concerns.map((concern) => (
              <span
                key={concern}
                className="rounded-md bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 text-xs text-rose-700 dark:text-rose-300"
              >
                {concern}
              </span>
            ))}
          </div>
        </div>
      )}

      {ageRating.descriptors.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Content descriptors
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ageRating.descriptors.map((descriptor) => (
              <span
                key={descriptor}
                className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs text-slate-600 dark:text-slate-300"
              >
                {descriptor}
              </span>
            ))}
          </div>
        </div>
      )}

      {ageRating.notes && <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{ageRating.notes}</p>}

      <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
        The verdict is judged on content, not the age number: gore, brutal violence and sexual
        content rule a game out, while mild violence, language and drink or drug references do
        not. A Mature-rated game with none of the former still reads as fine.
      </p>
    </div>
  );
}

/** Green for strong, amber for mixed, rose for poor. */
function scoreTone(value) {
  if (value >= 80) return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-600/20';
  if (value >= 60) return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 ring-amber-600/20';
  return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 ring-rose-600/20';
}

/**
 * Critic score and player score side by side. Both are omitted rather than
 * guessed when the storefront has no figure.
 */
function RatingChips({ ratings, size = 'sm', stars = null, votes = null }) {
  const critic = ratings?.critic ?? null;
  const user = ratings?.user ?? null;
  /*
   * PlayStation's own stars, for the games Steam cannot answer for.
   *
   * Both numbers above come from Valve, so a PlayStation exclusive showed
   * no rating whatsoever: 225 of the 506 write-ups, and the same 225 that
   * had no key art, for the same reason. Astro Bot, Demon's Souls, Gran
   * Turismo 7 and Ghost of Yotei are among the best regarded games this
   * app lists and every one of them was blank.
   *
   * Shown only when there is nothing better, and never merged with the
   * other two. It is a different audience on a different scale, so it is
   * labelled as what it is rather than converted into a percentage that
   * would read like a critic score and would not be one.
   */
  const psStars = Number.isFinite(stars) && stars > 0 ? stars : null;
  const showStars = critic == null && user == null && psStars != null;
  if (critic == null && user == null && !showStars) return null;

  const pad = size === 'lg' ? 'px-2.5 py-1 text-sm' : 'px-1.5 py-0.5 text-[11px]';
  return (
    <div className="flex flex-wrap items-center gap-1">
      {critic != null && (
        <span
          title="Metacritic critic score"
          className={`inline-flex items-center gap-1 rounded-md font-semibold ring-1 ring-inset ${pad} ${scoreTone(critic)}`}
        >
          <Star className="h-3.5 w-3.5" aria-hidden="true" />
          {critic}
          <span className={`font-normal opacity-70 ${size === 'lg' ? '' : 'hidden sm:inline'}`}>
            critics
          </span>
        </span>
      )}
      {showStars && (
        <span
          title={`${(votes ?? 0).toLocaleString()} PlayStation Store ratings`}
          className={`inline-flex items-center gap-1 rounded-md font-semibold ring-1 ring-inset ${pad} ${scoreTone(
            (psStars / 5) * 100,
          )}`}
        >
          <Star className="h-3.5 w-3.5" aria-hidden="true" />
          {psStars.toFixed(1)}
          <span className={`font-normal opacity-70 ${size === 'lg' ? '' : 'hidden sm:inline'}`}>
            on PS
          </span>
        </span>
      )}
      {user != null && (
        <span
          title={`${user.total.toLocaleString()} player reviews${user.label ? `, ${user.label}` : ''}`}
          className={`inline-flex items-center gap-1 rounded-md font-semibold ring-1 ring-inset ${pad} ${scoreTone(user.percentPositive)}`}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          {user.percentPositive}%
          <span className={`font-normal opacity-70 ${size === 'lg' ? '' : 'hidden sm:inline'}`}>
            players
          </span>
        </span>
      )}
    </div>
  );
}

/** Pros and cons, counted across the review sample rather than written by us. */
function ProsAndCons({ ratings }) {
  const pros = ratings?.pros ?? [];
  const cons = ratings?.cons ?? [];
  if (pros.length === 0 && cons.length === 0) return null;

  const column = (title, items, tone, Icon, empty) => (
    <div>
      <h4 className={`mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider ${tone}`}>
        <Icon className="h-3.5 w-3.5" />
        {title}
      </h4>
      {items.length === 0 ? (
        <p className="text-sm text-slate-400 dark:text-slate-500">{empty}</p>
      ) : (
        <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
          {items.map((item) => (
            <li key={item.label} className="flex items-baseline justify-between gap-3">
              <span>{item.label}</span>
              <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">{item.mentions}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="grid gap-6 sm:grid-cols-2">
        {column('What players praise', pros, 'text-emerald-700 dark:text-emerald-300', ThumbsUp, 'No clear pattern.')}
        {column('What they complain about', cons, 'text-rose-700 dark:text-rose-300', ThumbsDown, 'No recurring complaints.')}
      </div>
      <p className="mt-4 text-xs text-slate-400 dark:text-slate-500">
        Themes counted across a sample of player reviews. The number is how many mentioned it.
        Praise is counted only in positive reviews and complaints only in negative ones.
        {ratings.asOf && ` Sampled ${ratings.asOf}.`}
      </p>
    </div>
  );
}

const REPRESENTATION_LABELS = { queer: 'Queer representation', disability: 'Disability representation' };

/**
 * What the representation actually is, named per game. A tag alone says
 * nothing and is easy to get wrong; a sentence can be checked.
 */
function RepresentationDetail({ representation }) {
  if (!representation?.length) return null;
  return (
    <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      {representation.map((entry) => (
        <div key={entry.kind} className="not-first:mt-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300">
            {REPRESENTATION_LABELS[entry.kind] ?? entry.kind}
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{entry.note}</p>
        </div>
      ))}
      <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
        Noted by hand, and deliberately specific. If something here is wrong or a game is
        missing, it is worth correcting.
      </p>
    </div>
  );
}

/** Panes in one slide's gallery. Past this nobody is swiping anyway. */
const GALLERY_MAX = 8;

/**
 * The same image, asked for at the size it will be drawn at.
 *
 * PlayStation's CDN resizes on `w`, and its originals are not small: a
 * screenshot is around 900KB and a piece of key art around 300KB. Drawn into
 * a 180px card or a 96px thumbnail that is almost all waste, and it is paid
 * for on a phone, on mobile data, before the reader has done anything. Key
 * art at 440 is 24KB rather than 306KB, and a screenshot at 1280 is 275KB
 * rather than 900KB, which is also what 960 costs, so 1280 is the sharper
 * buy at the same price.
 *
 * Only PlayStation's image host understands `w`, so everything else is handed
 * back untouched rather than given a parameter it will ignore.
 */
const atWidth = (url, width) =>
  url && url.includes('image.api.playstation.com')
    ? `${url}${url.includes('?') ? '&' : '?'}w=${width}&thumb=false`
    : (url ?? null);

/**
 * Whether the trailers should stay put.
 *
 * A PlayStation trailer is a 30 to 70MB mp4, nothing like the few hundred KB
 * a short-video feed streams, and the feed would start one on every slide it
 * passes. On a metered or slow connection that is someone's data allowance
 * going on autoplay they did not ask for, so the screenshot stands in: the
 * Save-Data header is an explicit request not to do this, and 2g or 3g is the
 * browser saying it would not play well regardless.
 */
const dataSaverNow = () => {
  const link = typeof navigator === 'undefined' ? null : navigator.connection;
  if (!link) return false;
  return Boolean(link.saveData) || ['slow-2g', '2g', '3g'].includes(link.effectiveType);
};

function useDataSaver() {
  const [saving, setSaving] = useState(dataSaverNow);

  useEffect(() => {
    const link = navigator.connection;
    if (!link?.addEventListener) return undefined;
    const update = () => setSaving(dataSaverNow());
    link.addEventListener('change', update);
    return () => link.removeEventListener('change', update);
  }, []);

  return saving;
}

/** Cover art, or a lettered gradient when the game has no storefront match. */
function CoverArt({ game, live, className = '', width = 440 }) {
  const [failed, setFailed] = useState(false);
  /*
   * The catalog carries both storefronts' art, so a card can draw before any
   * live request lands.
   *
   * PlayStation's comes first, and it is the one that was missing. The live
   * request behind `heroImage` reads Valve's storefront, so a game Valve has
   * never heard of had nothing to fall back to but a coloured gradient with
   * its title printed on it: 211 of the 506 write-ups, and not a random 211.
   * They are the PlayStation exclusives, which is to say the games this app
   * is most about. Astro Bot, Demon's Souls, Gran Turismo 7, Alan Wake 2 and
   * the whole Sly Cooper shelf all showed as blank purple rectangles.
   */
  const image =
    atWidth(live?.heroImage, width) ??
    atWidth(game.storeArt, width) ??
    (game.steamAppId
      ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.steamAppId}/header.jpg`
      : null);

  if (!image || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 ${className}`}
      >
        {/* Clamped and sized down. This printed the full title at text-lg
            with no limit, so anything long overflowed the fixed-ratio box and
            was sliced off top and bottom: "Disco Elysium: The Final Cut" lost
            its first and last words. This is what every card shows until art
            arrives, so it has to survive a long name. */}
        <span className="line-clamp-3 px-3 text-center text-sm font-black uppercase leading-snug tracking-wide text-white/90">
          {game.title}
        </span>
      </div>
    );
  }

  return (
    <img
      src={image}
      alt={`Key art for ${game.title}`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

/** Recorded price points, oldest to newest. Nothing to draw below two points. */
function PriceSparkline({ points }) {
  if (!points || points.length < 2) return null;
  const values = points.map((point) => point.final);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 240;
  const height = 40;

  const path = points
    .map((point, index) => {
      const x = (index / (points.length - 1)) * width;
      const y = height - ((point.final - min) / span) * (height - 6) - 3;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mt-3 h-10 w-full"
      role="img"
      aria-label={`Recorded price history across ${points.length} changes`}
      preserveAspectRatio="none"
    >
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" className="text-indigo-500" />
    </svg>
  );
}

/**
 * Plays a storefront trailer. Steam serves adaptive streams only, so hls.js is
 * loaded on demand — browsers with native HLS (Safari) skip the download.
 */
function TrailerPlayer({
  video,
  poster,
  muted = false,
  // In a modal, sound and native controls arrive together and the trailer
  // plays once. The feed wants neither of those but still wants sound, so
  // both are separable; the defaults keep the modal's behaviour unchanged.
  controls = !muted,
  loop = muted,
  className,
  onWatched,
}) {
  const videoRef = useRef(null);
  const watched = useRef(false);

  /*
   * Said once, the first time the playhead reaches the end.
   *
   * Not the `ended` event, which a feed slide never fires: it loops, so the
   * video restarts instead of ending and the listener waits for ever. The
   * first pass finishing is the moment somebody has actually seen the thing,
   * whether it then loops or stops.
   */
  useEffect(() => {
    const element = videoRef.current;
    if (!element || !onWatched) return undefined;
    watched.current = false;
    const check = () => {
      if (watched.current) return;
      const { currentTime, duration } = element;
      if (!Number.isFinite(duration) || duration <= 0) return;
      if (currentTime < duration - 0.4) return;
      watched.current = true;
      onWatched();
    };
    element.addEventListener('timeupdate', check);
    element.addEventListener('ended', check);
    return () => {
      element.removeEventListener('timeupdate', check);
      element.removeEventListener('ended', check);
    };
  }, [onWatched, video]);

  /**
   * Muting is set on the element rather than left to the attribute. React
   * does update the property, but a browser that paused on an unmute needs
   * play() called from the same gesture, and that has to happen here.
   */
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    element.muted = muted;
    if (!muted) element.play().catch(() => {});
  }, [muted]);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return undefined;

    // Steam hands over an HLS manifest and nothing else, so that stays the
    // first branch and behaves exactly as before. PlayStation hands over a
    // plain mp4, which a feed slide for a store game passes straight through
    // as a string, and this effect used to bail on anything without `.hls`:
    // the element mounted with no source at all, so a store trailer was a
    // silent black box over the artwork.
    const file = typeof video === 'string' ? video : (video?.mp4 ?? null);
    if (!video?.hls && file) {
      element.src = file;
      // Muted autoplay is allowed, and the feed is always muted until asked
      // otherwise; an unmuted player needs the gesture effect below instead.
      element.play().catch(() => {});
      return () => {
        element.removeAttribute('src');
      };
    }

    if (!video?.hls) return undefined;

    let hls;
    let cancelled = false;

    if (element.canPlayType('application/vnd.apple.mpegurl')) {
      element.src = video.hls;
    } else {
      // The light build drops subtitle and alt-audio support the store
      // trailers never use, and halves the download.
      import('hls.js/light').then(({ default: Hls }) => {
        if (cancelled || !Hls.isSupported()) return;
        hls = new Hls({ maxBufferLength: 20 });
        hls.loadSource(video.hls);
        hls.attachMedia(element);
      });
    }

    return () => {
      cancelled = true;
      hls?.destroy();
      element.removeAttribute('src');
    };
  }, [video]);

  return (
    <video
      ref={videoRef}
      poster={poster}
      controls={controls}
      muted={muted}
      loop={loop}
      autoPlay
      playsInline
      className={className ?? 'h-full w-full bg-black object-contain'}
    />
  );
}

/* ------------------------------------------------------------------ *
 * Modal
 * ------------------------------------------------------------------ */

/** Cents to a plain dollar saving, for a sentence rather than a table. */
const formatSaving = (cents) =>
  cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;

const storeLink = (game) =>
  game.psnStorePath
    ? `https://store.playstation.com/en-us/${game.psnStorePath}`
    : `https://store.playstation.com/en-us/search/${encodeURIComponent(game.title)}`;
const trailerSearchLink = (title) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${title} gameplay PS5`,
  )}`;

/**
 * The sheet every detail view lives in: a bottom sheet on a phone, a centred
 * dialog on a desktop. It owns the things that are easy to get subtly wrong —
 * the escape key, the background scroll lock, focus on open, and a grab handle
 * you can drag down to dismiss — so each modal only has to supply its body.
 */
function ModalSheet({ labelledBy, onClose, children }) {
  const [drag, setDrag] = useState(0);
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  /**
   * Drag-to-dismiss, from the handle only. Dragging the whole sheet would
   * fight the scrolling inside it; the handle has nothing else to do.
   */
  const onDragStart = useCallback(
    (event) => {
      const startY = event.clientY;
      const target = event.currentTarget;
      target.setPointerCapture?.(event.pointerId);
      let travelled = 0;

      const onMove = (move) => {
        travelled = Math.max(0, move.clientY - startY);
        setDrag(travelled);
      };
      const onEnd = () => {
        target.removeEventListener('pointermove', onMove);
        target.removeEventListener('pointerup', onEnd);
        target.removeEventListener('pointercancel', onEnd);
        if (travelled > 110) onClose();
        else setDrag(0);
      };

      target.addEventListener('pointermove', onMove);
      target.addEventListener('pointerup', onEnd);
      target.addEventListener('pointercancel', onEnd);
    },
    [onClose],
  );

  return (
    <div
      /*
        * h-[100dvh] as well as inset-0, which is not belt and braces.
        *
        * On iOS a fixed element's bottom:0 resolves against the large
        * viewport, the one with Safari's toolbar hidden. With the toolbar
        * showing, the bottom of this box is behind it, and because the sheet
        * is bottom-aligned that is exactly where its buttons are. dvh is the
        * visible height, so the sheet ends where the screen does.
        */
      className="fixed inset-0 z-50 flex h-[100dvh] items-end justify-center bg-slate-900/50 backdrop-blur-sm animate-fade-in sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        style={drag > 0 ? { transform: `translateY(${drag}px)`, transition: 'none' } : undefined}
        // The content scrolls inside the sheet rather than the backdrop
        // scrolling behind it, which is what stops iOS rubber-banding the page
        // under an open dialog.
        /*
        * pb-nav, not just the home indicator.
        *
        * This padded by var(--inset-bottom) alone, 34px, while the bottom
        * navigation is 91px tall and sits above the sheet at the same z. So
        * the last 91px of every game page was behind the nav: scrolled all
        * the way to the end, four things straddled the bar and two were
        * completely underneath it, with no way to reach them.
        *
        * pb-nav keys off the pointer rather than the width, which is the
        * right test here: the nav is touch-only and shows at every width,
        * so an sm: rule would have left a touch tablet with the same hole.
        */
        className="panel-scroll pb-nav relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white dark:bg-slate-900 shadow-2xl animate-sheet-up sm:my-auto sm:max-h-[90dvh] sm:max-w-3xl sm:rounded-2xl sm:animate-pop-in"
      >
        {/* Grab handle: the standard way out of a sheet on a phone. */}
        <div
          onPointerDown={onDragStart}
          className="touch-only sticky top-0 z-20 flex h-6 cursor-grab touch-none items-center justify-center bg-gradient-to-b from-white to-transparent"
        >
          <span className="h-1 w-10 rounded-full bg-slate-300" />
        </div>

        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="tap absolute right-3 top-8 z-10 inline-flex items-center justify-center rounded-full bg-slate-900/60 text-white transition-colors hover:bg-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:top-3 sm:h-9 sm:min-h-0 sm:w-9 sm:min-w-0"
        >
          <X className="h-5 w-5" />
        </button>

        {children}
      </div>
    </div>
  );
}

/**
 * Joins a sentence onto a label without stuttering its punctuation.
 * The reasons arrive already written as sentences, so they keep their own
 * full stop rather than being handed a second one.
 */
const uncapitalize = (text) =>
  `${text.charAt(0).toLowerCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;

function GameModal({
  game,
  onHide,
  onSearchPublisher,
  verdict,
  onRate,
  live,
  pool,
  byTitle,
  wishlisted,
  owned,
  reason,
  dealWatched,
  alertsArmed,
  onToggleDealAlert,
  onOpenAlerts,
  onToggleOwned,
  playState,
  onSetPlayState,
  audience = 'all',
  favouriteCreators,
  onToggleFavouriteCreator,
  onToggleWishlist,
  onOpen,
  onClose,
}) {
  /*
   * The live PlayStation page for a written-up game that has one.
   *
   * A write-up's price comes from the mirror baked into the deploy, so it
   * knows the list price and nothing about today. Reported from a phone: a
   * card reading $59.99 while the store sold the Digital Deluxe at $24.49,
   * 65% off, with the game inside it. 398 of the 506 write-ups are joined to
   * a store row and can simply be asked.
   *
   * Through the same cache the feed's slides use, so opening a game twice is
   * one request, and a game with no store row asks for nothing at all.
   */
  const concept = useConceptMedia(game.storeId ?? null, Boolean(game.storeId));
  const conceptPrice = concept?.price ?? null;
  const storeOffer = conceptPrice?.betterOffer ?? null;
  const publisher = concept?.publisher ?? null;
  const developer = concept?.developer ?? null;

  const [selected, setSelected] = useState(null);

  // Ratings ship with the catalog; the nightly refresh overrides them.
  const ratings = live?.ratings ?? game.ratings;

  const videos = live?.videos ?? [];
  const screenshots = live?.screenshots ?? [];

  // Default view: the trailer's poster frame, falling back to key art.
  const view =
    selected ?? (videos[0] ? { kind: 'video-poster', video: videos[0] } : { kind: 'cover' });

  return (
    <ModalSheet labelledBy="game-modal-title" onClose={onClose}>
        {/* Media stage */}
        <div className="relative aspect-video w-full bg-slate-900">
          {view.kind === 'video' ? (
            <TrailerPlayer video={view.video} poster={view.video.thumbnail} />
          ) : view.kind === 'image' ? (
            <img
              src={view.src}
              alt={`Screenshot from ${game.title}`}
              className="h-full w-full object-contain"
            />
          ) : view.kind === 'video-poster' ? (
            <button
              type="button"
              onClick={() => setSelected({ kind: 'video', video: view.video })}
              className="group relative h-full w-full"
              aria-label={`Play ${view.video.name}`}
            >
              <img
                src={view.video.thumbnail}
                alt=""
                className="h-full w-full object-cover opacity-80 transition-opacity group-hover:opacity-100"
              />
              <span className="absolute inset-0 flex items-center justify-center">
                <CirclePlay
                  className="h-16 w-16 text-white drop-shadow-lg transition-transform group-hover:scale-110"
                  strokeWidth={1.25}
                />
              </span>
            </button>
          ) : (
            <CoverArt game={game} live={live} width={1280} className="h-full w-full" />
          )}
        </div>

        {/* Media thumbnails */}
        {(videos.length > 0 || screenshots.length > 0) && (
          <div className="flex gap-2 overflow-x-auto border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-4 py-3">
            {videos.map((video) => (
              <button
                key={video.id}
                type="button"
                onClick={() => setSelected({ kind: 'video', video })}
                title={video.name}
                className="relative h-14 w-24 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200 dark:ring-slate-700 transition-transform hover:scale-105"
              >
                <img src={video.thumbnail} alt="" className="h-full w-full object-cover" />
                <CirclePlay className="absolute inset-0 m-auto h-6 w-6 text-white drop-shadow" />
              </button>
            ))}
            {screenshots.map((shot) => (
              <button
                key={shot.thumb}
                type="button"
                onClick={() => setSelected({ kind: 'image', src: shot.full })}
                className="h-14 w-24 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200 dark:ring-slate-700 transition-transform hover:scale-105"
              >
                <img src={shot.thumb} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}

        <div className="p-6 sm:p-8">
          {/* Stacked on a phone: side by side, the title wraps to two lines to
              make room for two buttons that fit fine on their own row. */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <h2 id="game-modal-title" className="text-2xl font-bold text-slate-900 dark:text-slate-50 sm:pr-6">
              {game.title}
            </h2>
            <div className="flex shrink-0 items-center gap-2 sm:gap-1">
              <WishlistButton wishlisted={wishlisted} onToggle={onToggleWishlist} withLabel />
              <OwnedButton owned={owned} onToggle={onToggleOwned} withLabel />
              {onRate && <Verdict verdict={verdict} size="sm" onRate={onRate} />}
              {onHide && (
                <button
                  type="button"
                  onClick={onHide}
                  aria-label={`Stop showing ${game.title}`}
                  title="Not for me"
                  className="tap inline-flex items-center justify-center rounded-lg px-2.5 text-sm text-slate-400 dark:text-slate-500 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 sm:h-9 sm:min-h-0"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {reason && (
            <p className="mt-3 inline-flex items-start gap-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2 text-sm font-medium leading-relaxed text-indigo-700 dark:text-indigo-300">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Picked for you: {uncapitalize(reason)}</span>
            </p>
          )}

          <FamilyNotes game={game} audience={audience} />

          {onSetPlayState && <PlayState state={playState} onSet={onSetPlayState} />}

          {/* Price first, with the alert attached to it. Both used to sit
              under the metadata chips and the upgrade notes, which put the
              bell at y=1777 on an 844px screen: two screens of scrolling to
              reach the one control this app exists for. What a game costs is
              the thing you came to find out. */}
          <PricePanel game={game} live={live} offer={storeOffer} />
          <DealAlertRow
            watching={dealWatched}
            live={live}
            armed={alertsArmed}
            onToggle={onToggleDealAlert}
            onSetUp={onOpenAlerts}
          />
          <PredictionPanel live={live} />

          <div className="mt-5 grid grid-cols-3 gap-3 sm:gap-4">
            {[
              ['Genre', game.genre],
              ['Protagonist', game.protagonist],
              ['Art Style', game.artStyle],
            ].map(([label, value]) => (
              <div key={label}>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {label}
                </span>
                <span className="font-medium text-slate-800 dark:text-slate-100">{value}</span>
              </div>
            ))}
          </div>

          {/* Read from the store page, because games.json has neither
              field. Shown as a way through to the rest of their catalogue
              rather than as another label. The developer is often absent,
              because PlayStation only names one when the page's own copy
              happens to, and a guess would be worse than a gap. */}
          {onSearchPublisher && (publisher || developer) && (
            <div className="mt-4 flex flex-wrap gap-6">
              {[
                ['Developer', developer],
                ['Publisher', publisher],
              ]
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label}>
                    <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      {label}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSearchPublisher(value)}
                      className="text-left font-medium text-indigo-700 dark:text-indigo-300 underline decoration-dotted underline-offset-4 hover:decoration-solid"
                    >
                      {value}
                    </button>
                  </div>
                ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <UpgradeBadge
              value={game.ps5Upgrade}
              listedOn={game.storePlatforms}
              className="whitespace-nowrap"
            />
            <RatingChips ratings={ratings} size="lg" stars={game.storeStars} votes={game.storeVotes} />
          </div>

          <div className="mt-6 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4">
            <p className="leading-relaxed text-slate-700 dark:text-slate-200">{game.description}</p>
          </div>

          <RepresentationDetail representation={game.representation} />
          <AgeDetail ageRating={game.ageRating} />
          <ProsAndCons ratings={ratings} />

          <div className="mt-6">
            <a
              href={storeLink(game)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 font-medium text-white transition-transform duration-200 ease-spring hover:bg-indigo-700 active:scale-95"
            >
              <ExternalLink className="h-4 w-4" />
              PS Store
            </a>
          </div>

          <WatchPanel
            game={game}
            favourites={favouriteCreators}
            onToggleFavourite={onToggleFavouriteCreator}
          />

          <GameNews title={game.title} />

          <SimilarGames game={game} pool={pool} byTitle={byTitle} onOpen={onOpen} />
        </div>
    </ModalSheet>
  );
}

/**
 * Live price. The figure comes from a PC storefront, which is the only one
 * that publishes prices openly, so it is labelled plainly rather than passed
 * off as the PlayStation Store price.
 */
/**
 * Whether today's price is actually any good.
 *
 * The app has been recording a price a night per game for weeks, and until now
 * none of it reached the screen: the panel showed what a game costs today and
 * left the only question that matters unanswered. Outer Wilds at $24.99 reads
 * fine until you know it was $14.99 sixteen days ago, and Disco Elysium at
 * $39.99 reads very differently once you know it was $9.99 last month.
 *
 * Everything here is measured, and the window is always stated, because a
 * month of observation is a month of observation and not "the lowest ever".
 */
/**
 * A dearer edition that costs less than this one today.
 *
 * Reported from a phone: a card reading $59.99 while the same store page
 * sold the Digital Deluxe for $24.49, 65% off, with the whole game inside
 * it. The $59.99 was right. It was the standard edition, and the catalog
 * takes the cheapest *base* price because the standard edition is the game.
 * It just meant the page knew something the card would not say.
 *
 * Named, always. "Another edition is cheaper" without saying which is how
 * somebody ends up buying a soundtrack.
 */
function BetterEdition({ offer, title }) {
  if (!offer) return null;
  // The game's own name is already at the top of the modal; what is worth
  // reading here is which edition, so the repeated part comes off.
  const label = title
    ? offer.name.replace(title, '').replace(/^[\s:–—-]+/, '').trim() || offer.name
    : offer.name;
  const ends = offer.endsAt ? new Date(offer.endsAt) : null;

  return (
    <p className="w-full text-xs leading-relaxed text-slate-600 dark:text-slate-300">
      <span className="font-semibold text-emerald-700 dark:text-emerald-300">
        {offer.price} for the {label}
      </span>
      {offer.wasPrice ? `, down from ${offer.wasPrice}` : ''}
      {ends && Number.isFinite(ends.getTime())
        ? ` until ${ends.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
        : ''}
      . Cheaper than this edition, and the game is in it.
    </p>
  );
}

function PriceHistoryNote({ price, history }) {
  const standing = priceStanding(price, history);
  if (!standing) return null;

  const { atLow, low, days, gap } = standing;
  const window = `${days} day${days === 1 ? '' : 's'} of tracking`;

  const when = new Date(`${low.date}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <div
      className={`mt-2 w-full rounded-lg px-3 py-2 text-xs leading-relaxed ring-1 ring-inset ${
        atLow
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 ring-emerald-200 dark:ring-emerald-800'
          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 ring-amber-200 dark:ring-amber-800'
      }`}
    >
      <p className="font-semibold">
        {atLow
          ? `Lowest it has been in ${window}.`
          : `Cheaper before: ${low.formatted} on ${when}${low.discountPercent ? ` (${low.discountPercent}% off)` : ''}.`}
      </p>
      <p className="mt-0.5 text-[11px] opacity-80">
        {atLow
          ? history.saleCount > 0
            ? `${history.saleCount} sale${history.saleCount === 1 ? '' : 's'} seen in that time.`
            : 'No sale seen in that time.'
          : `${formatSaving(Math.abs(gap))} more than that today, over ${window}.`}
        {history.deepestDiscount > 0 &&
          ` Deepest cut seen: ${history.deepestDiscount}%.`}
      </p>
    </div>
  );
}

function PricePanel({ game, live, offer = null }) {
  if (!live) {
    return (
      <p className="mt-6 flex items-center gap-2 text-sm text-slate-400 dark:text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Checking the PlayStation Store...
      </p>
    );
  }

  if (!live.price) {
    return (
      <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
        No PlayStation Store price found for this title. Open the store listing to check.
      </p>
    );
  }

  const { price } = live;
  const saleEnds = price.saleEndsAt ? new Date(price.saleEndsAt) : null;

  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-bold text-slate-900 dark:text-slate-50">{price.finalFormatted}</span>
        {price.discountPercent > 0 && (
          <span className="text-sm text-slate-400 dark:text-slate-500 line-through">{price.initialFormatted}</span>
        )}
      </div>
      <DiscountBadge price={price} />
      <a
        href={storeLink(game)}
        target="_blank"
        rel="noopener noreferrer"
        className="-my-2 inline-flex shrink-0 items-center gap-1 py-2 text-sm font-medium text-indigo-600 dark:text-indigo-300 hover:underline"
      >
        Store
        <ArrowUpRight className="h-3.5 w-3.5" />
      </a>
      {saleEnds && (
        <p className="w-full text-xs font-medium text-rose-600 dark:text-rose-300">
          Sale ends {saleEnds.toLocaleDateString([], { month: 'short', day: 'numeric' })}
        </p>
      )}
      <BetterEdition offer={offer ?? price.betterOffer} title={game.title ?? game.name} />
      <PriceHistoryNote price={price} history={live.history} />
    </div>
  );
}

/**
 * The predictor's own track record, fetched once and shared by every panel.
 *
 * It stays quiet until there is enough history to say anything, which is the
 * honest state for a while yet. When it does speak it is the only line here
 * that is measured rather than reasoned.
 */
let calibrationPromise = null;
function useCalibration() {
  const [calibration, setCalibration] = useState(null);
  useEffect(() => {
    let live = true;
    calibrationPromise ??= fetch('/api/backtest')
      .then((response) => response.json())
      .catch(() => null);
    calibrationPromise.then((value) => {
      if (live) setCalibration(value);
    });
    return () => {
      live = false;
    };
  }, []);
  return calibration;
}

/**
 * The drop predictor's reasoning, shown in full. The score is a heuristic, so
 * the panel always says what produced it rather than asking for trust.
 */
function PredictionPanel({ live }) {
  const calibration = useCalibration();
  const prediction = live?.prediction;
  if (!prediction || prediction.verdict === 'unknown') return null;

  const history = live.history;

  // A game already in a subscription catalog has no drop question to answer,
  // so the panel states that instead of showing a probability of nothing.
  if (prediction.verdict === 'included') {
    return (
      <div className="mt-4 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Price outlook
          </h3>
          <VerdictBadge prediction={prediction} />
        </div>
        <ul className="mt-3 space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
          {prediction.reasons.map((reason) => (
            <li key={reason} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-indigo-300" />
              {reason}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Price outlook
        </h3>
        <VerdictBadge prediction={prediction} />
      </div>

      <div className="mt-3 flex items-center gap-3">
        <div
          className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          role="meter"
          aria-valuenow={prediction.score}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Estimated chance of a lower price within 30 days"
        >
          <div
            className={`h-full rounded-full ${
              prediction.score >= 60
                ? 'bg-amber-500'
                : prediction.score >= 35
                  ? 'bg-slate-400'
                  : 'bg-emerald-500'
            }`}
            style={{ width: `${prediction.score}%` }}
          />
        </div>
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">{prediction.score}%</span>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Estimated chance of a lower price in the next {prediction.horizonDays} days.
      </p>

      {prediction.depth && (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          When it does drop, expect around{' '}
          <span className="font-semibold text-slate-900 dark:text-slate-50">{prediction.depth.percent}% off</span>
          {prediction.depth.basis === 'seen-before'
            ? ', the deepest cut recorded for it so far.'
            : ', the usual depth for a game this age, at the store\u2019s standard steps.'}
        </p>
      )}

      <ul className="mt-3 space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
        {prediction.reasons.map((reason) => (
          <li key={reason} className="flex gap-2">
            <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-300" />
            {reason}
          </li>
        ))}
      </ul>

      {history?.points?.length > 1 && (
        <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-3">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Recorded since {history.since} · lowest {history.lowest.formatted} on{' '}
            {history.lowest.date}
          </p>
          <PriceSparkline points={history.points} />
        </div>
      )}

      <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
        A heuristic from release age, current discount, typical sale windows and the price
        history this site has recorded, not an announced sale. Confidence:{' '}
        {prediction.confidence}
        {prediction.confidence === 'low' && ', history is still being collected'}.
      </p>

      {calibration?.ready && (
        <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
          Scored against what actually happened: over {calibration.samples} past moments it
          beat a base-rate guess by {calibration.skill > 0 ? '' : '−'}
          {Math.abs(calibration.skill).toFixed(3)} Brier
          {calibration.skill > 0 ? '' : ', meaning it is not yet earning its keep'}.
        </p>
      )}
    </div>
  );
}

/**
 * "Tell me when this goes on sale", per game.
 *
 * Separate from the wishlist on purpose. A wishlist is a list of things you
 * want; this is a list of things you are waiting on a price for, and they are
 * not the same list. Something can be worth an alert without being something
 * you have decided to buy, and plenty of wishlisted games you already own the
 * disc of.
 */
function DealAlertRow({ watching, live, armed, onToggle, onSetUp }) {
  const onSale = (live?.price?.discountPercent ?? 0) > 0;

  const label = watching
    ? armed
      ? onSale
        ? 'Watching this. You will hear when it drops further.'
        : 'Watching this. You will hear when a deal starts.'
      : // Promising an alert that has nowhere to go is the one thing this row
        // must not do. The game is saved either way; what is missing is a
        // channel, and saying so is the only way the reader can fix it.
        onSale
        ? 'Saved. Turn alerts on to hear if it drops further.'
        : 'Saved. Turn alerts on to hear when a deal starts.'
    : onSale
      ? 'Tell me if this gets cheaper still'
      : 'Tell me when this goes on sale';

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={watching}
        className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium ring-1 ring-inset transition-transform duration-200 ease-spring active:scale-[0.99] ${
          watching
            ? armed
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 ring-emerald-200 dark:ring-emerald-800'
              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 ring-amber-200 dark:ring-amber-800'
            : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 ring-slate-200 dark:ring-slate-700 hover:bg-slate-100'
        }`}
      >
        {watching ? (
          <BellRing className="h-4 w-4 shrink-0" />
        ) : (
          <Bell className="h-4 w-4 shrink-0" />
        )}
        <span className="flex-1">{label}</span>
        {watching && armed && <Check className="h-4 w-4 shrink-0" />}
      </button>

      {watching && !armed && (
        <button
          type="button"
          onClick={onSetUp}
          className="mt-1.5 inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-indigo-600 dark:text-indigo-300 transition-transform duration-200 ease-spring active:scale-95 hover:underline"
        >
          <Bell className="h-4 w-4" />
          Turn alerts on
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}


function WishlistButton({ wishlisted, onToggle, withLabel = false }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      aria-pressed={wishlisted}
      aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
      className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors sm:h-8 ${
        wishlisted
          ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 hover:bg-rose-100'
          : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 hover:text-slate-600'
      }`}
    >
      <Heart className={`h-4 w-4 ${wishlisted ? 'fill-current' : ''}`} />
      {withLabel && (wishlisted ? 'Wishlisted' : 'Wishlist')}
    </button>
  );
}

/**
 * Marks a game as already owned. Kept next to the wishlist heart because the
 * two are the same decision from opposite ends: one is "someday", the other is
 * "already done" — and either way the game should stop competing for attention.
 */
function OwnedButton({ owned, onToggle, withLabel = false }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      aria-pressed={owned}
      aria-label={owned ? 'Remove from library' : 'Add to library'}
      title={owned ? 'In your library' : 'Mark as owned'}
      className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors sm:h-8 ${
        owned
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-100'
          : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 hover:text-slate-600'
      }`}
    >
      <CircleCheck className="h-4 w-4" />
      {withLabel && (owned ? 'In library' : 'I own it')}
    </button>
  );
}

/**
 * Playing it, finished it, gave up on it.
 *
 * A row rather than a menu, because all three are one tap from any state and
 * the common move is playing to finished. Tapping the state a game is
 * already in clears it, the way the thumbs do.
 *
 * "Gave up" is worded as a thing that happened rather than a verdict. People
 * stop playing good games, and a control that made quitting sound like an
 * accusation would get used less, which costs the model the signal it is
 * here for.
 */
const PLAY_LABELS = {
  playing: { label: 'Playing', done: 'Playing it', icon: CirclePlay, tone: 'sky' },
  finished: { label: 'Finished', done: 'Finished it', icon: Check, tone: 'emerald' },
  bounced: { label: 'Gave up', done: 'Gave up on it', icon: X, tone: 'slate' },
};

const PLAY_TONES = {
  sky: 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 ring-sky-200 dark:ring-sky-800',
  emerald:
    'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 ring-emerald-200 dark:ring-emerald-800',
  slate:
    'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 ring-slate-300 dark:ring-slate-600',
};

function PlayState({ state, onSet }) {
  return (
    <div className="mt-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        Have you played it?
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {PLAY_STATES.map((key) => {
          const { label, done, icon: Icon, tone } = PLAY_LABELS[key];
          const on = state === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSet(key)}
              aria-pressed={on}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-transform duration-200 ease-spring active:scale-95 ${
                on
                  ? `ring-1 ring-inset ${PLAY_TONES[tone]}`
                  : 'text-slate-500 dark:text-slate-400 ring-1 ring-inset ring-slate-200 dark:ring-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {on ? done : label}
            </button>
          );
        })}
      </div>
      {state === 'finished' && (
        <p className="mt-2 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
          Counted as strongly as a thumbs up, and it will not be suggested to you again.
        </p>
      )}
      {state === 'bounced' && (
        <p className="mt-2 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
          Counted against games like it, more gently than a thumbs down. Plenty of good games
          get put down.
        </p>
      )}
    </div>
  );
}

/**
 * Who is playing.
 *
 * Above the toggles rather than among them, because it is a different kind
 * of question. The others narrow a list; this one says who the list is for,
 * and it is the only filter in the app that stays on while somebody
 * searches.
 *
 * It does not replace the kid-friendly toggle, which is a quick yes or no
 * over both rating tiers at once. This is the version that says which tier,
 * and that can explain itself on each game.
 */
/**
 * What a parent would want flagged, said plainly.
 *
 * The board writes these in two different fields and only one of them
 * changes the age on the box. Violence and swearing are content
 * descriptors; talking to strangers and spending money are "interactive
 * elements", and an Everyone rating says nothing about either. 163 games
 * rated for the youngest audience put a child in contact with people
 * nobody has vetted, and 222 of them sell things.
 */
function FamilyNotes({ game, audience }) {
  const flags = parentFlags(game);
  const said = plainDescriptors(game);
  /*
   * A game can be open while sitting outside the chosen audience: from a
   * link, from the library, or from a shelf of things already played. The
   * list filters, a single game does not disappear, so it says where it
   * stands instead.
   */
  const outside = whyNot(game, audienceFor(audience));
  if (!outside && !flags.strangers && !flags.purchases && said.length === 0 && !flags.unrated)
    return null;

  return (
    <div className="mt-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3.5 py-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        Worth knowing
      </p>
      <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {outside && (
          <li className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong className="font-semibold">
                Outside what you have set for {audienceFor(audience)?.label ?? 'this age'}.
              </strong>{' '}
              {outside}
            </span>
          </li>
        )}
        {flags.strangers && (
          <li className="flex items-start gap-2">
            <Users className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong className="font-semibold">Talks to other players.</strong> The board flags
              this one for unmoderated contact with people it has not seen.
            </span>
          </li>
        )}
        {flags.purchases && (
          <li className="flex items-start gap-2">
            <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong className="font-semibold">Sells things inside the game.</strong>
            </span>
          </li>
        )}
        {flags.unrated ? (
          <li className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>No board rating found, so nobody has checked what is in it.</span>
          </li>
        ) : (
          said.length > 0 && (
            <li className="flex items-start gap-2">
              <Baby className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>Contains {said.join(', ')}.</span>
            </li>
          )
        )}
      </ul>
    </div>
  );
}

function AudiencePicker({ value, onChange }) {
  const chosen = audienceFor(value) ?? audienceFor('all');
  return (
    <div className="w-full">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        Who is playing
      </p>
      <div className="flex flex-wrap gap-2">
        {AUDIENCES.map((audience) => {
          const on = audience.id === chosen.id;
          return (
            <button
              key={audience.id}
              type="button"
              onClick={() => onChange(audience.id)}
              aria-pressed={on}
              title={audience.hint}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-transform duration-200 ease-spring active:scale-95 sm:h-7 ${
                on
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              {audience.id !== 'all' && <Baby className="h-3.5 w-3.5" />}
              {audience.label}
            </button>
          );
        })}
      </div>
      {chosen.tiers && (
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {/*
            * Says what a rating is and is not. Everyone covers Tetris and it
            * covers long text-heavy strategy games a five-year-old cannot
            * play, so promising suitability here would be promising
            * something no rating board certifies.
            */}
          Showing games whose content is rated for this age. A rating says what is in a game,
          not whether it will suit a particular child. Anything unrated is left out.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Card
 * ------------------------------------------------------------------ */

/** A date still ahead of us, which is the only kind worth printing on a card. */
const isUnreleased = (iso) => {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(at) && at > Date.now();
};

const releaseLabel = (iso) =>
  new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });

function GameCard({
  game,
  live,
  wishlisted,
  owned,
  reason,
  saving,
  verdict,
  onRate,
  actions = true,
  onToggleWishlist,
  onOpen,
}) {
  const ratings = live?.ratings ?? game.ratings;
  const standing = priceStanding(live?.price, live?.history);
  const unreleased = isUnreleased(game.releaseDate);

  return (
    <div className="card-skip group relative flex h-full animate-rise-in flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm transition-all duration-200 ease-spring hover:-translate-y-1 hover:shadow-lg focus-within:ring-2 focus-within:ring-indigo-500 active:scale-[0.98]">
      <button
        type="button"
        onClick={onOpen}
        className="flex flex-1 flex-col text-left focus:outline-none"
      >
        <div className="relative aspect-[460/215] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
          <CoverArt game={game} live={live} className="h-full w-full" />
          {live?.videos?.length > 0 && (
            <span className="absolute bottom-2 right-2 rounded-full bg-slate-900/70 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100">
              <CirclePlay className="h-4 w-4" />
            </span>
          )}
          {live?.price?.discountPercent > 0 && !owned && (
            <span className="absolute left-2 top-2">
              <DiscountBadge price={live.price} />
            </span>
          )}
          {owned && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm">
              <CircleCheck className="h-3 w-3" />
              Owned
            </span>
          )}
        </div>

        <div className="flex flex-1 flex-col p-2.5 sm:p-4">
          {/* One quiet row, not three loud ones. A card used to carry up to
              six chips in five colours — genre, upgrade type, a drop verdict,
              representation, an age badge and two scores — stacked above two
              truncated lines of description, which left the price as the
              smallest and last thing on a card in an app about prices. All of
              it is still on the open game, where there is room for it. What is
              left here is what you scan by: the name, a muted line of context,
              and the price. */}
          {/* Always two lines tall, whether the title needs them or not.
              The grid equalises the height of a row, so a one-line title next
              to a two-line one left its card stretched with a band of nothing
              between the genre and the price. Reserving the second line makes
              the two cards the same height for the same reason. */}
          <h2 className="mb-1.5 line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-tight text-slate-800 dark:text-slate-100 sm:min-h-[3rem] sm:pr-7 sm:text-base">
            {game.title}
          </h2>
          {/* Assembled as a list and joined, rather than each part carrying
              its own leading separator. Thirteen of every hundred store rows
              have no genre, and those used to read as "· 4.9" with the dot
              hanging off the front of the line.

              The store's star rating waits for ten votes: five-from-one-vote
              is the commonest number in the mirror and the least telling. */}
          <p className="mb-2 flex items-center gap-1.5 overflow-hidden text-[11px] font-medium text-slate-400 dark:text-slate-500">
            {[
              game.genre ? (
                <span key="genre" className="truncate">
                  {game.genre}
                </span>
              ) : null,
              ratings?.critic != null ? (
                <span key="critic" className="shrink-0 tabular-nums">
                  {ratings.critic}
                </span>
              ) : null,
              isKidFriendly(game.ageRating) ? (
                <Baby key="kids" className="h-3 w-3 shrink-0" aria-label="Kid friendly" />
              ) : null,
              game.stars != null && (game.votes ?? 0) >= 10 ? (
                <span
                  key="stars"
                  className="inline-flex shrink-0 items-center gap-0.5 tabular-nums"
                  title={`${game.stars.toFixed(1)} out of 5 from ${game.votes.toLocaleString()} players`}
                >
                  <Star className="h-3 w-3" />
                  {game.stars.toFixed(1)}
                </span>
              ) : null,
            ]
              .filter(Boolean)
              .flatMap((part, index) =>
                index === 0
                  ? [part]
                  : [
                      <span key={`sep-${part.key}`} aria-hidden="true">
                        ·
                      </span>,
                      part,
                    ],
              )}
          </p>
          {reason && (
            <p className="mb-2 line-clamp-2 text-[11px] font-medium leading-relaxed text-indigo-600 dark:text-indigo-300">
              <Sparkles className="mr-1 inline h-3 w-3 align-[-1px]" />
              {reason}
            </p>
          )}
          {/* The price row is always here, even before a price arrives and
              even when none ever will. It used to render only once a price
              existed, which meant every card in the grid grew by a line as
              its chunk landed — the whole page shuffling under your thumb
              while you were reading it — and the fifty titles the store has
              no readable price for just ended early with no explanation. */}
          <div className={`mt-auto min-h-[2.25rem] pr-10 pt-2 ${onRate ? 'pl-[4.75rem]' : ''}`}>
            {live?.price ? (
              <>
                {/* A price you do not have to pay is not the headline. If a
                    Plus tier covers the game, that is the answer, and the
                    price it would otherwise cost goes quiet beside it. */}
                {live.price.plus?.included ? (
                  <p className="flex items-baseline gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-1.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-white">
                      PS Plus
                    </span>
                    <span className="text-xs text-slate-400 dark:text-slate-500 line-through">
                      {live.price.finalFormatted}
                    </span>
                  </p>
                ) : (
                  <p className="flex items-baseline gap-1.5">
                    <span className="text-base font-bold tabular-nums text-slate-900 dark:text-slate-50 sm:text-lg">
                      {live.price.finalFormatted}
                    </span>
                    {live.price.discountPercent > 0 && (
                      <span className="text-xs text-slate-400 dark:text-slate-500 line-through">
                        {live.price.initialFormatted}
                      </span>
                    )}
                  </p>
                )}
                {/* The depth of a cut says nothing on its own. Sorting Best
                    deals by discount puts 50% off at the top whether that is
                    the floor or half what it went for last month, and this is
                    the difference, in the two words a card has room for. */}
                {unreleased ? (
                  <p className="mt-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
                    Out {releaseLabel(game.releaseDate)}
                  </p>
                ) : null}
                {standing && (
                  <p
                    className={`mt-1 text-[11px] font-semibold ${
                      standing.atLow ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {standing.atLow
                      ? 'Lowest yet'
                      : `Was ${standing.low.formatted}`}
                  </p>
                )}
                {saving > 0 && (
                  <p className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                    {formatSaving(saving)} cheaper than when you added it
                  </p>
                )}
              </>
            ) : live ? (
              // The chunk arrived and carried no price: the store has no page
              // we can read for this one. Saying so beats an empty gap.
              <p className="text-[11px] text-slate-400 dark:text-slate-500">Price not tracked</p>
            ) : (
              // Still in flight. A bar the width of a price keeps the card the
              // same height it will be a moment from now.
              <span
                aria-hidden="true"
                className="block h-4 w-14 animate-pulse rounded bg-slate-100 dark:bg-slate-800"
              />
            )}
          </div>
        </div>
      </button>

      {/* One control on a card, not six.
          
          Every card carried three: a hover rail for pointers and a bordered
          row of three full-width targets for touch. Forty eight cards made
          that a hundred and forty four buttons on one screen, and the row was
          the loudest thing on it. Owning and hiding a game are things you do
          once, from the game itself, so they live in its page now; wanting
          one is the thing you do while scanning, so it stays here.
          
          It sits over the price row rather than below it, so losing the rail
          took forty four pixels off every card instead of moving them. */}
      {actions && (
        <button
          type="button"
          onClick={onToggleWishlist}
          aria-pressed={wishlisted}
          aria-label={wishlisted ? `Remove ${game.title} from wishlist` : `Add ${game.title} to wishlist`}
          className={`tap absolute bottom-1 right-1 z-10 inline-flex items-center justify-center rounded-full transition-all duration-200 ease-spring active:scale-90 ${
            wishlisted
              ? 'text-rose-500'
              : 'text-slate-300 dark:text-slate-600 hover:text-rose-400'
          }`}
        >
          <Heart className={`h-[22px] w-[22px] ${wishlisted ? 'fill-current' : ''}`} />
        </button>
      )}

      {/* Outside the card's own button, for the reason the heart is: a button
          inside a button is not valid markup, React objects to it, and the
          inner one stops being reachable by keyboard. Only on a card that is
          a suggestion; everywhere else a card is just a game, and a game does
          not need answering. */}
      {onRate && (
        <div className="absolute bottom-1 left-2 z-10">
          <Verdict verdict={verdict} size="sm" onRate={onRate} />
        </div>
      )}
    </div>
  );
}

/**
 * What the catalog could not answer, answered from somewhere else.
 *
 * A search that ends in nothing is a bad answer to a real question. This is
 * a PlayStation catalog, and plenty of games arrive on PC first and come to
 * PlayStation a year later; in the meantime the person asking still wants to
 * know what it is, what it costs and whether it is even out.
 *
 * Deliberately not styled as a catalog card. These are not games you can buy
 * on a PlayStation, and the section has to read that way at a glance rather
 * than in the small print: its own heading, its own colour, every price
 * marked PC, and a link that goes to Steam.
 *
 * Nothing here is generated. It is Valve's storefront record read at the
 * moment of asking, because a made-up release date for a game somebody is
 * waiting for is worse than no answer at all.
 */
/** What to print where a release date goes. */
function releaseLine(item) {
  const date = String(item.released ?? '').trim();
  const vague = !date || /^(to be announced|tba|coming soon)$/i.test(date);
  if (item.announced) return vague ? 'Announced, no date yet' : `Out ${date}`;
  return vague ? 'No release date listed' : date;
}

/**
 * What to say about a game off the release calendar, in one line.
 *
 * Separate from releaseLine above, which reads a Steam row: that one has
 * `released` as free text and an `announced` flag, and a calendar game has
 * an ISO date and nothing else. Passing one to the other returns "no
 * release date listed" for every game that has a perfectly good date.
 *
 * The calendar holds the last two months as well as the next few, so this
 * has to read sensibly in both directions.
 */
function calendarLine(game) {
  const iso = game.releaseDate;
  const when = iso ? new Date(iso) : null;
  if (!when || Number.isNaN(when.getTime())) return 'On the release calendar';

  const day = () => when.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const away = daysUntil(iso);
  if (away < 0) return `Out ${day()}`;
  if (away === 0) return 'Out today';
  if (away === 1) return 'Out tomorrow';
  if (away <= 30) return `Out in ${away} days, ${day()}`;
  return `Out ${day()}`;
}

function Elsewhere({ query, onOpenStore }) {
  const [state, setState] = useState({ status: 'loading', items: [] });

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return undefined;
    let live = true;
    // eslint-disable-next-line react/set-state-in-effect
    setState({ status: 'loading', items: [] });
    fetch(`/api/elsewhere?q=${encodeURIComponent(term)}`)
      .then((response) => response.json())
      .then((payload) => {
        if (live) setState({ status: 'ready', items: payload.items ?? [] });
      })
      .catch(() => {
        if (live) setState({ status: 'error', items: [] });
      });
    return () => {
      live = false;
    };
  }, [query]);

  if (state.status === 'loading') {
    return (
      <p className="mt-8 flex items-center justify-center gap-2 text-sm text-slate-400 dark:text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Looking outside PlayStation...
      </p>
    );
  }
  if (state.items.length === 0) return null;

  /*
   * Games we turn out to have, told apart from games we do not.
   *
   * Searching "The Outer Worlds II" said "not on PlayStation that we can
   * see" while the mirror held it as "The Outer Worlds 2". The heading was
   * a claim, and it was wrong. Anything the server matched back to our own
   * index is lifted out of that section entirely and shown as what it is.
   */
  const here = state.items.filter((item) => item.onPlayStation);
  const away = state.items.filter((item) => !item.onPlayStation);

  return (
    <div className="mx-auto mt-10 max-w-xl text-left">
      {here.length > 0 && (
        <div className="mb-8">
          <h3 className="mb-1 text-sm font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            On PlayStation after all
          </h3>
          <p className="mb-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Spelled a little differently here, so the search missed it. This is the catalog
            entry.
          </p>
          <ul className="space-y-2">
            {here.map((item) => (
              <li key={`here-${item.id}`}>
                <button
                  type="button"
                  onClick={() => onOpenStore?.(item.onPlayStation)}
                  className="flex w-full gap-3 rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 text-left transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                >
                  {item.onPlayStation.art && (
                    <img
                      src={item.onPlayStation.art}
                      alt=""
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.hidden = true;
                      }}
                      className="h-16 w-28 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {item.onPlayStation.name}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {item.onPlayStation.price ?? 'Price not listed'}
                      </span>
                      <span className="rounded bg-emerald-200/70 dark:bg-emerald-900/70 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-200">
                        {item.onPlayStation.platforms?.join(' / ') || 'PlayStation'}
                      </span>
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {away.length === 0 ? null : (
        <>
      <h3 className="mb-1 text-sm font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
        Not on PlayStation that we can see
      </h3>
      <p className="mb-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Found on PC instead, read from Steam just now. Games do come across later; if this one
        does, it will turn up in the catalog on its own.
      </p>
      <ul className="space-y-2">
        {away.map((item) => (
          <li key={item.id}>
            <a
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="flex gap-3 rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/60 dark:bg-amber-950/30 p-3 transition-colors hover:bg-amber-50 dark:hover:bg-amber-950/50"
            >
              {item.art && (
                <img
                  src={item.art}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.hidden = true;
                  }}
                  className="h-16 w-28 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {item.name}
                </p>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {item.price ?? 'Price not listed'}
                  </span>
                  {item.wasPrice && (
                    <span className="line-through">{item.wasPrice}</span>
                  )}
                  <span className="rounded bg-slate-200 dark:bg-slate-700 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    PC
                  </span>
                  {/* Steam writes an undated game's date as the words "To be
                      announced", so saying "Announced, To be announced" is
                      what you get for pasting two fields together. */}
                  <span>{releaseLine(item)}</span>
                </p>
                {item.summary && (
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {item.summary}
                  </p>
                )}
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            </a>
          </li>
        ))}
      </ul>
        </>
      )}
    </div>
  );
}

function EmptyState({ filters, personalized, wishlistEmpty, status, onClear, onSearchStore }) {
  // Asked of the picks themselves rather than of the library and wishlist.
  // Counting only those two meant somebody who had thumbed twenty games and
  // owned none was told there was nothing to work from, under a list of
  // picks worked out from exactly that.
  if (filters.collection === 'genius' && !personalized) {
    return (
      <div className="py-20 text-center text-slate-500 dark:text-slate-400">
        <Sparkles className="mx-auto mb-3 h-8 w-8 text-indigo-300" />
        <p className="text-lg text-slate-700 dark:text-slate-200">Nothing to work from yet.</p>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed">
          Thumb a few games up or down, tick the ones you own, or heart the ones you want.
          Picks appear as soon as there is one, and sharpen with every game you rate.
        </p>
      </div>
    );
  }

  /*
   * A shelf nobody has filled yet is not a filter problem.
   *
   * The Played shelf starts empty for everybody, and the general message
   * told the reader "no games match these filters" under a button offering
   * to clear filters that were never set, which does nothing. A new shelf
   * that looks broken on the one visit where it is guaranteed to be empty
   * is a bad first impression of the whole feature.
   */
  if (filters.collection === 'backlog' && !filters.q.trim()) {
    return (
      <div className="py-20 text-center text-slate-500 dark:text-slate-400">
        <CirclePlay className="mx-auto mb-3 h-8 w-8 text-sky-300" />
        <p className="text-lg text-slate-700 dark:text-slate-200">
          Nothing recorded as played yet.
        </p>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed">
          Open any game and say whether you are playing it, finished it, or gave up on it.
          Finishing one counts nearly as much as a thumbs up, and giving up is the only way to
          tell the picks that something was not for you after all.
        </p>
      </div>
    );
  }

  // Name the thing that actually emptied the list. Searching a word nothing
  // matches used to be reported as "no games matching those filters", followed
  // by a tip about PS5-only titles being hidden, which was both the wrong
  // diagnosis and the wrong remedy: no PS5 toggle brings back a word that is
  // not in the catalog.
  const query = filters.q.trim();
  const searching = query.length > 0;

  return (
    <div className="py-20 text-center text-slate-500 dark:text-slate-400">
      <Sparkles className="mx-auto mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
      <p className="text-lg text-slate-700 dark:text-slate-200">
        {searching ? `Nothing here matches “${query}”.` : 'No games match these filters.'}
      </p>

      {searching ? (
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed">
          {filters.collection === 'all'
            ? 'It may still be in the wider store.'
            : 'You are inside a collection, so this only searched part of the catalog.'}
        </p>
      ) : (
        <>
          {filters.wishlist && wishlistEmpty && (
            <p className="mt-1 text-sm">Your wishlist is empty. Tap the heart on any card.</p>
          )}
          {filters.atFloor && (
            <p className="mt-1 text-sm">
              Nothing here is at its lowest recorded price right now.
            </p>
          )}
          {filters.sale && status === 'loading' && (
            <p className="mt-1 text-sm">Still checking prices, so more may appear.</p>
          )}
        </>
      )}

      <div className="mt-5 flex flex-col items-center gap-3">
        {/* When a search came up empty the whole store is the useful next move,
            so it belongs here rather than orphaned at the foot of the page. */}
        {searching && onSearchStore && (
          <button
            type="button"
            onClick={onSearchStore}
            className="inline-flex min-h-[2.75rem] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-700"
          >
            <Search className="h-4 w-4" />
            Look in the whole store
          </button>
        )}
        <button
          type="button"
          onClick={onClear}
          className="inline-flex min-h-[2.75rem] items-center px-3 font-medium text-indigo-600 dark:text-indigo-300 hover:underline"
        >
          {searching ? 'Clear search and filters' : 'Clear all filters'}
        </button>
      </div>

      {searching && <Elsewhere query={query} />}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Watch it first
 * ------------------------------------------------------------------ */

const FAVOURITE_CREATORS_KEY = 'favouriteCreators';

/**
 * YouTube lets you search inside a single channel, which turns "has this
 * person played it" into one link rather than a search you have to sift.
 */
const creatorSearchLink = (handle, title) =>
  `https://www.youtube.com/@${handle}/search?query=${encodeURIComponent(title)}`;

const reviewSearchLink = (title) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} review`)}`;

const creatorsByHandle = Object.fromEntries(creatorsData.map((creator) => [creator.handle, creator]));

/**
 * Whose take on a game you want.
 *
 * Every creator this app tracks is a woman, trans, or non-binary, so the
 * coverage list already reads from outside the default games-press voice.
 * These narrow it further when you want a specific vantage point, and they
 * match on the identity each creator states for themselves rather than on
 * anything inferred.
 */
const CREATOR_LENSES = [
  { value: 'any', label: 'Anyone', match: () => true },
  {
    value: 'women',
    // Matches the stated word, never pronouns. Including "she/they" here put a
    // creator whose stated identity is "non-binary (she/they)" under Women,
    // which is the pronoun-based inference this file claims not to make. A
    // pronoun is not an identity, and non-binary is not a subset of women.
    label: 'Women',
    match: (creator) => /\bwom(a|e)n\b/i.test(creator.identity ?? ''),
  },
  {
    value: 'trans',
    label: 'Trans & non-binary',
    match: (creator) => /trans|non-binary|transmasc/i.test(creator.identity ?? ''),
  },
];

const lensFor = (value) => CREATOR_LENSES.find((lens) => lens.value === value) ?? CREATOR_LENSES[0];

/** A real video, so the link lands on the video rather than a profile page. */
const videoLink = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;

/**
 * Who has actually covered this game.
 *
 * The catalog carries verified coverage: every creator's uploads were indexed
 * and matched against game titles, so this is a list of videos that exist
 * rather than a guess from genre. Starred creators come first.
 */
function WatchPanel({ game, favourites, onToggleFavourite }) {
  const [showAll, setShowAll] = useState(false);
  const [lensValue, setLensValue] = useState('any');
  const lens = lensFor(lensValue);

  const covered = useMemo(() => {
    const entries = (game.coverage ?? [])
      .map((entry) => ({ ...entry, creator: creatorsByHandle[entry.handle] }))
      .filter((entry) => entry.creator && lens.match(entry.creator));
    return entries.sort(
      (a, b) =>
        Number(favourites.has(b.handle)) - Number(favourites.has(a.handle)) || b.videos - a.videos,
    );
  }, [game, favourites, lens]);

  // The searchable list follows the same lens, so picking one narrows both
  // what has been found and what is offered to look for.
  const uncovered = useMemo(
    () =>
      creatorsData
        .filter((creator) => lens.match(creator))
        .filter((creator) => !covered.some((entry) => entry.handle === creator.handle)),
    [covered, lens],
  );

  // How many videos the lens is hiding, so narrowing never looks like nothing
  // exists when in fact it was filtered out.
  const totalCovered = (game.coverage ?? []).filter((entry) => creatorsByHandle[entry.handle]).length;

  return (
    <div className="mt-6 border-t border-slate-100 dark:border-slate-800 pt-5">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        Watch it first
      </h3>

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <a
          href={reviewSearchLink(game.title)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-transform duration-200 ease-spring hover:bg-rose-700 active:scale-95"
        >
          <CirclePlay className="h-4 w-4" />
          Reviews
        </a>
        <a
          href={trailerSearchLink(game.title)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white transition-transform duration-200 ease-spring hover:bg-slate-900 active:scale-95"
        >
          <CirclePlay className="h-4 w-4" />
          Gameplay
        </a>
      </div>

      <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-0.5">
        {CREATOR_LENSES.map((entry) => (
          <button
            key={entry.value}
            type="button"
            onClick={() => setLensValue(entry.value)}
            aria-pressed={lensValue === entry.value}
            className={`h-9 shrink-0 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
              lensValue === entry.value
                ? 'bg-violet-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {covered.length > 0 ? (
        <>
          <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
            {covered.length === 1 ? 'One creator has' : `${covered.length} creators have`} played
            this. Each link opens their actual video.
            {covered.length < totalCovered &&
              ` ${totalCovered - covered.length} more hidden by this lens.`}
          </p>
          <ul className="space-y-1.5">
            {covered.map((entry) => (
              <li key={entry.handle} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleFavourite(entry.handle)}
                  aria-pressed={favourites.has(entry.handle)}
                  aria-label={`${favourites.has(entry.handle) ? 'Unstar' : 'Star'} ${entry.creator.name}`}
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded transition-transform duration-200 ease-spring active:scale-90 sm:h-7 sm:w-7 ${
                    favourites.has(entry.handle)
                      ? 'text-amber-500'
                      : 'text-slate-300 dark:text-slate-600 hover:text-slate-500'
                  }`}
                >
                  <Star className={`h-4 w-4 ${favourites.has(entry.handle) ? 'fill-current' : ''}`} />
                </button>
                <a
                  href={videoLink(entry.videoId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-100 group-hover:text-indigo-600">
                        {entry.creator.name}
                      </span>
                      <span className="text-[11px] text-violet-600 dark:text-violet-300">{entry.creator.identity}</span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        {entry.videos === 1 ? '1 video' : `${entry.videos} videos`}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {entry.videoTitle}
                    </span>
                  </span>
                  <CirclePlay className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600 group-hover:text-rose-600" />
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
          {totalCovered > 0
            ? `${totalCovered} tracked ${totalCovered === 1 ? 'creator has' : 'creators have'} played this, but none matching this lens.`
            : 'None of the tracked creators has a video for this one.'}
        </p>
      )}

      <button
        type="button"
        onClick={() => setShowAll((open) => !open)}
        className="mt-3 inline-flex min-h-[2.25rem] items-center text-xs font-medium text-indigo-600 dark:text-indigo-300 hover:underline"
      >
        {showAll
          ? 'Hide'
          : `Search the other ${uncovered.length} ${uncovered.length === 1 ? 'channel' : 'channels'}`}
      </button>

      {showAll && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {uncovered.map((creator) => (
            <li key={creator.handle}>
              <a
                href={creatorSearchLink(creator.handle, game.title)}
                target="_blank"
                rel="noopener noreferrer"
                title={`${creator.identity}: ${creator.note}`}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-3 text-xs text-slate-600 dark:text-slate-300 transition-colors hover:bg-slate-200 sm:h-7"
              >
                {creator.name}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
        Coverage comes from indexing every tracked creator's uploads and matching them to this
        title, so these are videos that exist rather than a guess. Channels with no match are
        searchable above in case they posted since. Every creator here is a woman, trans or
        non-binary, and the lens matches what each states for themselves.
      </p>
    </div>
  );
}

/**
 * "More like this": scores every other game against one you are looking at.
 * Weighted so that the things you actually browse by — the curated tags and
 * the genre — matter more than incidental matches like protagonist.
 */
function similarGames(game, pool, limit = 4) {
  const tags = new Set(game.tags ?? []);
  const scored = [];

  for (const other of pool) {
    if (other.id === game.id) continue;
    let score = 0;
    if (other.genre === game.genre) score += 3;
    for (const tag of other.tags ?? []) if (tags.has(tag)) score += 2;
    if (other.artStyle === game.artStyle) score += 2;
    if (other.protagonist === game.protagonist) score += 1;
    if (other.ageRating?.family === game.ageRating?.family) score += 1;
    if (score >= 4) scored.push({ other, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.other.title.localeCompare(b.other.title))
    .slice(0, limit)
    .map((entry) => entry.other);
}

/**
 * What the press has been saying about this one game.
 *
 * The merged publisher feeds only carry the last day or so, which is no help
 * when you open a game whose moment was last month, so a single game's news
 * comes from a search across the whole press instead. Nothing is fetched until
 * the modal is open, which is the only time it is worth asking.
 */
function GameNews({ title }) {
  const [state, setState] = useState({ status: 'loading', items: [] });
  // Scoped by masthead, which is the only honest way to do it: each of these
  // sites is an LGBTQ+ outlet or a worker-owned one founded by queer writers.
  // There is no filter here claiming to find pieces written by a woman, since
  // a feed does not carry that and guessing from a byline is guessing at
  // someone's identity. Women critics are surfaced in the list above instead.
  const [queerOnly, setQueerOnly] = useState(false);

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react/set-state-in-effect
    setState({ status: 'loading', items: [] });
    const scope = queerOnly ? '&perspective=queer' : '';
    fetch(`/api/news?game=${encodeURIComponent(title)}${scope}`)
      .then((response) => response.json())
      .then((payload) => {
        if (live) setState({ status: 'ready', items: payload.items ?? [] });
      })
      .catch(() => {
        if (live) setState({ status: 'error', items: [] });
      });
    return () => {
      live = false;
    };
  }, [title, queerOnly]);

  const toggle = (
    <div className="mb-3 flex gap-1.5">
      {[
        [false, 'All press'],
        [true, 'Queer & worker-owned'],
      ].map(([value, label]) => (
        <button
          key={String(value)}
          type="button"
          onClick={() => setQueerOnly(value)}
          aria-pressed={queerOnly === value}
          className={`h-9 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
            queerOnly === value
              ? 'bg-violet-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  if (state.status === 'loading') {
    return (
      <div className="mt-8 border-t border-slate-100 dark:border-slate-800 pt-6">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          <Newspaper className="h-4 w-4" />
          In the news
        </h3>
        {toggle}
        <p className="flex items-center gap-2 text-sm text-slate-400 dark:text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking the press...
        </p>
      </div>
    );
  }

  return (
    <div className="mt-8 border-t border-slate-100 dark:border-slate-800 pt-6">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        <Newspaper className="h-4 w-4" />
        In the news
      </h3>
      {toggle}
      {state.items.length === 0 && (
        <p className="text-sm text-slate-400 dark:text-slate-500">
          {state.status === 'error'
            ? 'Could not reach the press just now.'
            : queerOnly
              ? 'Nothing from the queer or worker-owned press on this one yet.'
              : 'Nothing in the press on this one right now.'}
        </p>
      )}
      <ul className="space-y-1.5">
        {state.items.map((item) => (
          <li key={item.link}>
            <a
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-baseline gap-2 rounded-lg px-2 py-1.5 -mx-2 transition-colors hover:bg-slate-50"
            >
              <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {item.source}
              </span>
              <span className="min-w-0 flex-1 text-sm leading-snug text-slate-700 dark:text-slate-200 group-hover:text-slate-900">
                {item.title}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
                {relativeTime(item.publishedAt)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SimilarGames({ game, pool, byTitle, onOpen }) {
  const similar = useMemo(() => similarGames(game, pool), [game, pool]);
  if (similar.length === 0) return null;

  return (
    <div className="mt-6 border-t border-slate-100 dark:border-slate-800 pt-5">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        More like this
      </h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {similar.map((other) => {
          const live = byTitle.get(other.title);
          return (
            <button
              key={other.id}
              type="button"
              onClick={() => onOpen(other.id)}
              className="group overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 text-left transition-all duration-200 ease-spring hover:-translate-y-0.5 hover:shadow-md active:scale-95"
            >
              <div className="aspect-[460/215] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                <CoverArt game={other} live={live} className="h-full w-full" />
              </div>
              <div className="p-2">
                <p className="line-clamp-2 text-xs font-semibold leading-tight text-slate-700 dark:text-slate-200">
                  {other.title}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">{other.genre}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Feed view
 * ------------------------------------------------------------------ */


/**
 * Wide media for a store game, read once per concept and kept for the session.
 *
 * The mirror carries one image per game: the vertical capsule, 460px wide.
 * Stretched across a phone it is a crop of a crop, and it was all a store
 * slide ever had, which is why the feed went flat the moment the library
 * became the whole store rather than the written-up few: those still had
 * Steam's wide screenshots and their trailer, and the other eight thousand
 * had neither. The concept page already carries eight screenshots and the
 * trailer, and the endpoint already returns them. A slide only has to ask,
 * and only once it is nearly on screen.
 */
const conceptMedia = new Map();
const conceptMediaInFlight = new Map();

function useConceptMedia(storeId, enabled) {
  const [media, setMedia] = useState(() => (storeId ? conceptMedia.get(storeId) ?? null : null));

  useEffect(() => {
    if (!enabled || !storeId) return undefined;
    const cached = conceptMedia.get(storeId);
    if (cached) {
      // eslint-disable-next-line react/set-state-in-effect
      setMedia(cached);
      return undefined;
    }

    let alive = true;
    const read =
      conceptMediaInFlight.get(storeId) ??
      fetch(`/api/concept?id=${storeId}`)
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => ({
          shots: (payload?.screenshots ?? []).filter(Boolean),
          trailer: payload?.trailer ?? null,
          // The live PlayStation price, which is the only place the other
          // editions are known: a written-up game's price comes from the
          // baked mirror and has no idea the Digital Deluxe is 65% off.
          price: payload?.price ?? null,
          // games.json has no publisher or developer field, so for a
          // written-up game this read is the only place either is known.
          // Without it the tap-through to everything else they made would
          // work on the store's 8,700 games and not on the 506 best ones.
          publisher: payload?.publisher ?? null,
          developer: payload?.developer ?? null,
        }))
        .catch(() => ({
          shots: [],
          trailer: null,
          price: null,
          publisher: null,
          developer: null,
        }))
        .then((value) => {
          // Remembered either way: a slide with no screenshot still has its
          // key art, so a failed read costs a flourish rather than the card,
          // and scrolling past it again should not ask a second time.
          conceptMedia.set(storeId, value);
          conceptMediaInFlight.delete(storeId);
          return value;
        });
    conceptMediaInFlight.set(storeId, read);
    read.then((value) => {
      if (alive) setMedia(value);
    });

    return () => {
      alive = false;
    };
  }, [storeId, enabled]);

  return media;
}

/**
 * One full-screen card in the feed. Snap points do the paging, so this only
 * has to look right and get out of the way — the art runs edge to edge and
 * the text sits over a gradient rather than in a panel.
 */
function FeedSlide({
  game,
  live,
  wishlisted,
  verdict,
  onRate,
  reason,
  actions = true,
  muted,
  onToggleMuted,
  onToggleWishlist,
  onOpen,
}) {
  // The trailer plays only while this slide is the one on screen, and starts
  // muted the way a feed does. Anything off screen is torn down so a long
  // scroll never leaves a stack of decoding videos behind.
  const slideRef = useRef(null);
  const [centred, setCentred] = useState(false);

  /*
   * Asked once, after the trailer has run through.
   *
   * The heart and the no button are already on the rail, and mostly go
   * unpressed: scrolling is free and saying something is a decision. The
   * moment after a trailer finishes is the one moment somebody definitely
   * has an opinion, so that is when it is worth asking for.
   *
   * Once per slide, and never again once answered or waved away. A feed
   * that keeps asking is a feed people learn to scroll past.
   */
  const [asked, setAsked] = useState(false);
  const [answered, setAnswered] = useState(false);
  const onWatched = useCallback(() => setAsked(true), []);
  const showPrompt = asked && !answered && actions;

  useEffect(() => {
    const element = slideRef.current;
    if (!element) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => setCentred(entry.isIntersecting),
      { threshold: 0.6 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Media is read a screen early so a slide is already dressed by the time it
  // arrives, rather than swapping its background in under the reader. Once a
  // slide has been near it stays near: the answer is cached, and re-arming
  // would only ask again.
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = slideRef.current;
    if (!element || near) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true);
      },
      { rootMargin: '150% 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);

  // A wide screenshot fills the screen far better than the 460px capsule, so
  // use one as soon as the live data arrives and fall back until then.
  // Asked for the trailer, mostly. The screenshots come back with it and
  // stand in where a store row has no art at all, but a row almost always has
  // some and it is better than they are: see the note on the background.
  const storeMedia = useConceptMedia(game.storeId, near && !(live?.screenshots?.length > 0));
  const dataSaver = useDataSaver();

  // The order here is about what each source actually is, which is not what
  // the shape of the code suggests.
  //
  // A written-up game falls back to Steam's header.jpg, and that really is a
  // 460x215 capsule, so one of Steam's screenshots fills a phone far better.
  // That is what the first line is for, and the note this replaces was
  // written for that case.
  //
  // A store row is not that case. `heroImage` holds PlayStation's own key
  // art, which the mirror carries at 3840x2160, 16:9, measured at eight of
  // eight: already the wide hero a capsule is not, and drawn by someone paid
  // to make the game look good. A gameplay screenshot is a lateral move at
  // best and often a downgrade, which is plain on Sly 3, where bold character
  // art became a dark and murky frame. So the key art goes ahead of the
  // screenshots and they stand in only where a row has no art at all.
  const background =
    live?.screenshots?.[0]?.full ??
    atWidth(live?.heroImage, 1280) ??
    atWidth(storeMedia?.shots?.[0], 1280) ??
    (game.steamAppId
      ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.steamAppId}/header.jpg`
      : null);
  const ratings = live?.ratings ?? game.ratings;
  const price = live?.price;
  const standing = priceStanding(price, live?.history);

  const trailer = live?.videos?.[0] ?? storeMedia?.trailer ?? null;

  /*
   * The slide is a game's whole gallery, not one picture of it.
   *
   * Both sources hand over eight screenshots and the feed was showing one,
   * which makes a game something to scroll past rather than something to
   * look at. Swiping sideways moves through them; swiping up still moves to
   * the next game, which is the gesture people already have.
   *
   * The key art leads, because it is drawn to sell the game while a gameplay
   * frame is whatever the capture caught. Deduplicated, because for a
   * written-up game the hero already is the first screenshot.
   */
  const gallery = useMemo(() => {
    const shots = live?.screenshots?.length
      ? live.screenshots.map((shot) => shot.full)
      : (storeMedia?.shots ?? []).map((shot) => atWidth(shot, 1280));
    return [...new Set([background, ...shots].filter(Boolean))].slice(0, GALLERY_MAX);
  }, [background, live, storeMedia]);

  const galleryRef = useRef(null);
  const [pane, setPane] = useState(0);

  /*
   * A gesture nobody knows about is a feature nobody has.
   *
   * Sideways on a feed slide is not a thing this app did until now, and the
   * dots alone read as decoration. So the first gallery a reader meets says
   * what it is, once, and never again on any device where it was dismissed.
   * It goes the moment they swipe, because at that point they know.
   */
  const [hintSeen, setHintSeen] = useState(() => {
    try {
      return localStorage.getItem(SWIPE_HINT_KEY) === '1';
    } catch {
      // Private browsing, or storage turned off. Showing the hint again is a
      // far smaller problem than failing to draw the slide.
      return false;
    }
  });
  /*
   * Double tap to save it, which is the one gesture a feed is expected to
   * have. Counted by hand rather than left to onDoubleClick, because that
   * does not fire for touch, and touch is what this view is for.
   *
   * It only ever adds. Taking something off a wishlist by tapping twice in
   * the wrong place is a worse surprise than the tap doing nothing, so the
   * heart below is the way back off.
   */
  const lastTap = useRef(0);
  const [burst, setBurst] = useState(0);
  const onGalleryTap = useCallback(() => {
    const now = Date.now();
    const quick = now - lastTap.current < 320;
    lastTap.current = quick ? 0 : now;
    if (!quick) return;
    setBurst((n) => n + 1);
    if (!wishlisted) onToggleWishlist();
  }, [wishlisted, onToggleWishlist]);

  const dismissHint = useCallback(() => {
    setHintSeen(true);
    try {
      localStorage.setItem(SWIPE_HINT_KEY, '1');
    } catch {
      // Nothing to do: it will offer the hint again next time.
    }
  }, []);

  const onGalleryScroll = useCallback(
    (event) => {
      const { scrollLeft, clientWidth } = event.currentTarget;
      if (clientWidth > 0) setPane(Math.round(scrollLeft / clientWidth));
      if (scrollLeft > 8) dismissHint();
    },
    [dismissHint],
  );

  return (
    <section
      ref={slideRef}
      className="feed-slide relative flex h-full w-full items-end overflow-hidden bg-slate-900"
    >
      {gallery.length === 0 ? (
        <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600" />
      ) : (
        <div
          ref={galleryRef}
          onScroll={onGalleryScroll}
          onPointerUp={onGalleryTap}
          className="no-scrollbar absolute inset-0 flex snap-x snap-mandatory overflow-y-hidden overflow-x-auto overscroll-x-contain"
        >
          {gallery.map((src, index) => (
            // Clipped to its own pane: the 5% scale that keeps a single
            // still from showing its edges will otherwise bleed into the
            // panes either side, so a swipe shows slivers of two other
            // screenshots down the sides of the one being looked at.
            <div key={src} className="relative h-full w-full shrink-0 snap-center overflow-hidden">
              <img
                src={src}
                alt=""
                // The first is the slide; the rest are only worth fetching
                // once somebody swipes toward them. Eight at 275KB each is
                // not something to spend on a slide nobody opened.
                loading={index === 0 ? 'eager' : 'lazy'}
                decoding="async"
                className="h-full w-full scale-105 object-cover"
              />
              {index === 0 && centred && trailer && !dataSaver && (
                <TrailerPlayer
                  video={trailer}
                  poster={src}
                  muted={muted}
                  onWatched={onWatched}
                  // A feed slide loops and never shows the browser's own
                  // controls, whether or not the sound is on.
                  controls={false}
                  loop
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
            </div>
          ))}
        </div>
      )}
      {burst > 0 && (
        <Heart
          key={burst}
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 z-20 h-24 w-24 -translate-x-1/2 -translate-y-1/2 animate-heart-pop fill-white text-white drop-shadow-lg"
        />
      )}
      {gallery.length > 1 && centred && !hintSeen && (
        <button
          type="button"
          onClick={dismissHint}
          // Up by the dots it belongs to. Down at the bottom right it sat on
          // top of the heart, and a long title reached it too.
          className="absolute right-4 top-8 z-10 flex h-9 items-center gap-1.5 rounded-full bg-black/55 px-3 text-xs font-semibold text-white backdrop-blur sm:h-7"
        >
          {gallery.length - 1} more <ArrowUpRight className="h-3.5 w-3.5 rotate-45" />
        </button>
      )}
      {gallery.length > 1 && (
        <div className="pointer-events-none absolute left-0 right-0 top-3 z-10 flex justify-center gap-1.5">
          {gallery.map((src, index) => (
            <span
              key={src}
              className={`h-1 rounded-full transition-all duration-200 ${
                index === pane ? 'w-5 bg-white' : 'w-1.5 bg-white/45'
              }`}
            />
          ))}
        </div>
      )}
      {/*
        Transparent to the finger. It covers the whole slide so the text below
        it stays readable over any screenshot, and until the gallery arrived
        nothing underneath wanted touching. Now the images do: left as it was,
        it swallows both the swipe between them and the double tap, and the
        only reason the swipe looked fine in testing is that the test moved
        the strip by setting scrollLeft rather than by dragging it.
      */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-slate-950/10" />

      <div className="relative w-full p-5 pb-[calc(6rem+var(--inset-bottom))] sm:p-8 sm:pb-[calc(6.5rem+var(--inset-bottom))]">
        <div className="mx-auto flex max-w-3xl items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-white/15 px-2 py-1 text-xs font-semibold text-white backdrop-blur">
                {game.genre}
              </span>
              {game.ps5Upgrade && (
                <span className="rounded-md bg-white/15 px-2 py-1 text-xs font-semibold text-white backdrop-blur">
                  {game.ps5Upgrade}
                </span>
              )}
              {price?.discountPercent > 0 && (
                <span className="rounded-md bg-rose-600 px-2 py-1 text-xs font-bold text-white">
                  -{price.discountPercent}%
                </span>
              )}
              {standing && (
                <span
                  className={`rounded-md px-2 py-1 text-xs font-bold text-white backdrop-blur ${
                    standing.atLow ? 'bg-emerald-600' : 'bg-amber-600/90'
                  }`}
                >
                  {standing.atLow ? 'Lowest yet' : `Was ${standing.low.formatted}`}
                </span>
              )}
            </div>

            {showPrompt && (
              /* Above the title rather than over it: the point is to catch
                 an opinion, not to cover the thing it is about. */
              <div className="animate-rise-in mb-2 flex flex-wrap items-center gap-2 rounded-2xl bg-black/55 px-3 py-2 backdrop-blur">
                <span className="text-xs font-semibold text-white/90">Seen enough?</span>
                <button
                  type="button"
                  onClick={() => {
                    if (!wishlisted) onToggleWishlist();
                    setAnswered(true);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-bold text-slate-900 transition-transform duration-200 ease-spring active:scale-95"
                >
                  <Heart className={`h-3.5 w-3.5 ${wishlisted ? 'fill-current' : ''}`} />
                  Want it
                </button>
                {onRate && (
                  <button
                    type="button"
                    onClick={() => {
                      onRate('dislike');
                      setAnswered(true);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-bold text-white transition-transform duration-200 ease-spring active:scale-95"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                    Not for me
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAnswered(true)}
                  aria-label="Dismiss"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/60 transition-transform duration-200 ease-spring active:scale-95"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <h2 className="text-3xl font-bold leading-tight text-white drop-shadow sm:text-5xl">
              {game.title}
            </h2>

            {reason && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-indigo-500/25 px-3 py-1 text-sm font-medium text-white ring-1 ring-inset ring-white/25 backdrop-blur">
                <Sparkles className="h-3.5 w-3.5" />
                {reason}
              </p>
            )}

            <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/80 sm:text-base">
              {game.description}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/90">
              {ratings?.critic != null && (
                <span className="inline-flex items-center gap-1.5">
                  <Star className="h-4 w-4" /> {ratings.critic} critics
                </span>
              )}
              {ratings?.user && (
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4" /> {ratings.user.percentPositive}% players
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Baby className="h-4 w-4" />
                {(FAMILY_TIERS[game.ageRating?.family ?? 'unknown'] ?? FAMILY_TIERS.unknown).label}
              </span>
              {price && (
                <span className="inline-flex items-baseline gap-2 font-semibold">
                  {price.finalFormatted}
                  {price.discountPercent > 0 && (
                    <span className="text-xs font-normal text-white/50 line-through">
                      {price.initialFormatted}
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>

          {/* Action rail, thumb-reachable on a phone.
              
              Three things, not five. Marking a game owned and opening its
              store page both sat here and both already live on the game's
              own page, which is one tap away through the middle button. What
              is left is what you actually do while scrolling: want it, look
              at it, hear it.

              A fourth was added, and only one: no. The heart already says yes
              and the picks read it, but there was nothing anywhere in a
              scrolling feed for the commoner verdict, so the model could only
              ever be taught by the games somebody liked. One tap here is
              worth more to it than a dozen hearts, because it is the half it
              never hears. */}
          <div className="flex shrink-0 flex-col items-center gap-3">
            {actions && (
              <>
            <button
              type="button"
              onClick={onToggleWishlist}
              aria-pressed={wishlisted}
              aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              className={`rounded-full p-3 backdrop-blur transition-transform duration-200 ease-spring active:scale-90 ${
                wishlisted ? 'bg-rose-600 text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <Heart className={`h-5 w-5 ${wishlisted ? 'fill-current' : ''}`} />
            </button>
            {onRate && (
              <button
                type="button"
                // Tapping it again takes it back: rating is a toggle everywhere else.
                onClick={() => onRate('dislike')}
                aria-pressed={verdict === 'dislike'}
                aria-label={verdict === 'dislike' ? 'Undo not for me' : 'Not for me'}
                title="Not for me"
                className={`rounded-full p-3 backdrop-blur transition-transform duration-200 ease-spring active:scale-90 ${
                  verdict === 'dislike'
                    ? 'bg-slate-900/80 text-white'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <ThumbsDown className={`h-5 w-5 ${verdict === 'dislike' ? 'fill-current' : ''}`} />
              </button>
            )}
              </>
            )}
            <button
              type="button"
              onClick={onOpen}
              aria-label={`Details for ${game.title}`}
              className="rounded-full bg-white/15 p-3 text-white backdrop-blur transition-transform duration-200 ease-spring hover:bg-white/25 active:scale-90"
            >
              <Info className="h-5 w-5" />
            </button>
            {trailer && (
              <button
                type="button"
                onClick={onToggleMuted}
                aria-pressed={!muted}
                aria-label={muted ? 'Turn trailer sound on' : 'Turn trailer sound off'}
                className={`rounded-full p-3 text-white backdrop-blur transition-transform duration-200 ease-spring active:scale-90 ${
                  muted ? 'bg-white/15 hover:bg-white/25' : 'bg-white/90 text-slate-900 dark:text-slate-50 hover:bg-white'
                }`}
              >
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * What has changed since you saved something. A game can slip, get pulled
 * forward, or simply come out; all three are worth a word.
 */
function releaseUpdates(saved, upcoming) {
  if (!upcoming || saved.size === 0) return [];
  const current = new Map(
    [...(upcoming.games ?? []), ...(upcoming.recent ?? [])].map((game) => [game.id, game]),
  );

  const updates = [];
  for (const row of saved.values()) {
    const now = current.get(row.id);
    if (!now) continue;
    const wasOut = new Date(row.releaseDate).getTime() <= Date.now();
    const isOut = new Date(now.releaseDate).getTime() <= Date.now();

    if (now.releaseDate !== row.releaseDate) {
      const later = new Date(now.releaseDate) > new Date(row.releaseDate);
      updates.push({
        id: row.id,
        title: now.title,
        kind: later ? 'delayed' : 'moved-up',
        from: row.releaseDate,
        to: now.releaseDate,
      });
    } else if (isOut && !wasOut) {
      updates.push({ id: row.id, title: now.title, kind: 'out', to: now.releaseDate });
    }
  }
  return updates;
}

const UPDATE_TEXT = {
  delayed: (update) =>
    `Delayed to ${new Date(update.to).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`,
  'moved-up': (update) =>
    `Moved up to ${new Date(update.to).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`,
  out: () => 'Out now',
};

/**
 * Phone navigation.
 *
 * A 390pt screen cannot hold a wordmark, a search field and four icon buttons
 * on one row without squeezing the search down to two characters, and a bar
 * across the bottom is where a hand actually rests. Pointer layouts keep the
 * single header row and never see this.
 */
function BottomBar({ view, collection, onView, onBriefing, onForYou, canSurprise, updates }) {
  const items = [
    { key: 'grid', label: 'Browse', icon: LayoutGrid, active: view === 'grid' },
    { key: 'feed', label: 'Feed', icon: Rows3, active: view === 'feed' },
    { key: 'goss', label: 'Goss', icon: Flame, badge: updates },
    /*
     * The For you section, not a drawer over the top of it.
     *
     * This used to open a sheet holding twelve picks in a single column,
     * which on a phone was the only For you there was: the section itself
     * is behind a chip in a row that collapses as soon as the page scrolls.
     * Reported as wanting it scrollable and a grid, and it was neither,
     * because it was not the section at all.
     */
    {
      key: 'surprise',
      label: 'For you',
      icon: Sparkles,
      disabled: !canSurprise,
      active: collection === 'genius' && view === 'grid',
    },
  ];

  return (
    <nav
      aria-label="Sections"
      /*
       * Above the drawers, not under them.
       *
       * The news drawer is a full-screen overlay at z-40 and this sat at
       * z-30, so opening Goss took the navigation off the screen entirely
       * and the only way back was the drawer's own close button. Reported
       * as the nav bar disappearing, which is exactly what it did.
       */
      className="touch-only fixed inset-x-0 bottom-0 z-50 border-t border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 pb-[var(--inset-bottom)] backdrop-blur"
    >
      <div className="flex">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={item.disabled}
            aria-current={item.active ? 'page' : undefined}
            onClick={() => {
              if (item.key === 'goss') onBriefing();
              else if (item.key === 'surprise') onForYou();
              else onView(item.key);
            }}
            className={`relative flex h-14 flex-1 flex-col items-center justify-center gap-0.5 transition-colors active:bg-slate-100 disabled:opacity-40 ${
              item.active ? 'text-indigo-600 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <item.icon className={`h-[22px] w-[22px] ${item.active ? 'stroke-[2.4]' : ''}`} />
            <span className="text-[10px] font-semibold tracking-tight">{item.label}</span>
            {item.badge > 0 && (
              <span className="absolute right-[26%] top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}

/* ------------------------------------------------------------------ *
 * Genius picks
 * ------------------------------------------------------------------ */

/**
 * The same picks, run against the whole store rather than the write-ups.
 *
 * The phone holds 506 games. The mirror holds 9,222, and the ones nobody has
 * written up are exactly the ones a reader is least likely to have found on
 * their own, so leaving them out makes the picks safest where they should be
 * most useful. Ranking them has to happen on the server, because the index is
 * 5MB, so what goes up is the profile: a few hundred short strings, no id, no
 * account, nothing kept at the other end.
 *
 * Only while the sheet is open. There is no reason to spend a request on
 * picks nobody is looking at.
 */
function useMirrorPicks(body, enabled) {
  const [state, setState] = useState({ status: 'idle', games: [] });

  useEffect(() => {
    if (!enabled || !body) {
      // eslint-disable-next-line react/set-state-in-effect
      setState({ status: 'idle', games: [] });
      return undefined;
    }
    let cancelled = false;
    // eslint-disable-next-line react/set-state-in-effect
    setState((previous) => ({ ...previous, status: 'loading' }));
    fetch('/api/picks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('bad status'))))
      .then((payload) => {
        if (cancelled) return;
        setState({ status: 'ready', games: payload.games ?? [] });
      })
      .catch(() => {
        // The written-up picks are already on screen and are the better half
        // anyway, so a failure here quietly shows fewer rather than an error.
        if (!cancelled) setState({ status: 'error', games: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [body, enabled]);

  return state;
}

/* ------------------------------------------------------------------ *
 * Email price alerts
 * ------------------------------------------------------------------ */

const THEME_KEY = 'theme';

/**
 * Light, dark, or whatever the phone says.
 *
 * The class is already set before first paint by a script in index.html, so
 * this only has to keep it in step afterwards. "System" is the default and
 * stays live: changing the phone's appearance while the app is open moves
 * the app with it, which is the behaviour anyone who schedules dark mode at
 * sunset expects.
 */
function useTheme() {
  const [choice, setChoice] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) ?? 'system';
    } catch {
      return 'system';
    }
  });

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = choice === 'dark' || (choice === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', dark);
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? '#020617' : '#ffffff');
    };
    apply();

    if (choice !== 'system') return undefined;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [choice]);

  const set = useCallback((next) => {
    setChoice(next);
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      // Without storage the choice lasts for this visit only.
    }
  }, []);

  return [choice, set];
}

/*
 * Sound in the feed starts off, every visit, and is not remembered.
 *
 * It used to be remembered across visits, and that one line quietly broke
 * autoplay for anybody who had ever turned sound on. A phone refuses to
 * start a video with sound unless a tap asked for it, so a visit that opened
 * unmuted opened with every trailer frozen on its first frame, paused, with
 * nothing on screen explaining why. Measured both ways against a browser set
 * to refuse: muted reached 0.47s of playback, unmuted sat at 0.00 and paused.
 *
 * So the two complaints behind this, that videos often do not play and that
 * it should start muted, were the same bug. Sound still stays on across
 * slides once asked for, because that is component state and costs nothing;
 * it just does not survive a reload, where there is no tap to justify it.
 */
const FEED_STARTS_MUTED = true;

const ALERT_TOKEN_KEY = 'alertToken';

/**
 * Whether this browser can be pushed to at all.
 *
 * On an iPhone the answer is no until the site has been added to the Home
 * Screen, and Safari does not expose PushManager before that, so the check
 * doubles as the detection for "tell them to install it first".
 */
const pushSupported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

const isInstalled = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true);

const isApple = () =>
  typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

/** VAPID keys travel as base64url; subscribe() wants the raw bytes. */
function decodeKey(base64) {
  const padded = `${base64}${'='.repeat((4 - (base64.length % 4)) % 4)}`
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

const readAlertToken = () => {
  try {
    return localStorage.getItem(ALERT_TOKEN_KEY);
  } catch {
    return null;
  }
};

/** Whole percentages people actually think in. */
const ALERT_THRESHOLDS = [
  [0, 'Any drop'],
  [20, '20% or more'],
  [33, 'A third off'],
  [50, 'Half price'],
];

/**
 * The state behind "email me when this drops".
 *
 * The wishlist stays where it lives, in localStorage. What goes to the server
 * is the address, the ids being watched and their titles, and nothing else.
 * The token the server returns is kept here so a later wishlist edit can be
 * synced without asking for the address a second time.
 */
function useAlerts(wishlist, dealAlerts, region, saved = []) {
  const [token, setToken] = useState(readAlertToken);
  const [state, setState] = useState({
    status: 'loading',
    configured: null,
    pushAvailable: null,
    vapidPublicKey: null,
    pushEnabled: false,
    emailConfirmed: false,
    confirmed: false,
    email: null,
    watching: 0,
    minDiscount: 20,
  });

  // Two lists feed this: things you want, and things you asked to be told the
  // price of. Saved store games are in here too now. They are not in the
  // nightly catalog walk, so the job reads their price from the concept page
  // instead; what it cannot do is say a drop is the lowest ever, because
  // nothing has been recording them.
  const watchable = useMemo(
    () => {
      const wanted = (game) => wishlist.has(game.id) || dealAlerts.has(game.id);
      return [...gamesData.filter(wanted), ...saved.filter(wanted)].map((game) => ({
        id: game.id,
        title: game.title,
      }));
    },
    [wishlist, dealAlerts, saved],
  );

  // Which channels this site has, and where this browser stands with them.
  // Always asks for both: the capability answer decides what the sheet can
  // offer, and it is needed whether or not there is a token yet.
  useEffect(() => {
    let live = true;
    Promise.all([
      fetch('/api/alerts').then((response) => response.json()),
      token
        ? fetch(`/api/alerts?status=${encodeURIComponent(token)}`).then((response) => response.json())
        : Promise.resolve(null),
    ])
      .then(([capability, status]) => {
        if (!live) return;

        if (token && status && !status.ok) {
          // The subscription is gone; forget the token rather than pretend.
          try {
            localStorage.removeItem(ALERT_TOKEN_KEY);
          } catch {
            // Nothing to clean up if storage is unavailable.
          }
          setToken(null);
        }

        setState((previous) => ({
          ...previous,
          ...(status?.ok ? status : { pushEnabled: false, emailConfirmed: false, confirmed: false }),
          status: 'ready',
          configured: capability.email ?? capability.configured ?? null,
          pushAvailable: Boolean(capability.push) && pushSupported(),
          vapidPublicKey: capability.vapidPublicKey ?? null,
        }));
      })
      .catch(() => {
        if (live) setState((previous) => ({ ...previous, status: 'ready' }));
      });
    return () => {
      live = false;
    };
  }, [token]);

  // Keep the watched set in step with the wishlist, quietly and after the
  // tapping has stopped.
  useEffect(() => {
    if (!token) return undefined;
    const timer = setTimeout(() => {
      fetch('/api/alerts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'sync', token, games: watchable, region }),
      })
        .then((response) => response.json())
        .then((payload) => {
          if (payload.ok) setState((previous) => ({ ...previous, ...payload }));
        })
        .catch(() => {});
    }, 900);
    return () => clearTimeout(timer);
  }, [token, watchable, region]);

  const subscribe = useCallback(
    async (email, minDiscount) => {
      const response = await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'subscribe', email, games: watchable, minDiscount, region }),
      });
      const payload = await response.json();
      if (payload.ok) {
        try {
          localStorage.setItem(ALERT_TOKEN_KEY, payload.token);
        } catch {
          // Without storage the token lives only for this visit.
        }
        setToken(payload.token);
        setState((previous) => ({ ...previous, ...payload, email, minDiscount, status: 'ready' }));
      }
      return payload;
    },
    [watchable, region],
  );

  /**
   * Turns on notifications for this phone.
   *
   * The permission prompt has to come from the tap itself, so everything here
   * runs in that gesture. Every failure has its own sentence, because "did
   * not work" on a notification prompt is the least helpful thing an app can
   * say: blocked, unsupported and not-installed all need different actions.
   */
  const enablePush = useCallback(async () => {
    if (!pushSupported()) {
      return {
        ok: false,
        error:
          isApple() && !isInstalled()
            ? 'On an iPhone this needs the app on your Home Screen first. Tap Share, then Add to Home Screen, and open it from there.'
            : 'This browser cannot do notifications.',
      };
    }
    if (!state.vapidPublicKey) return { ok: false, error: 'Push is not switched on for this site.' };

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return {
        ok: false,
        error:
          permission === 'denied'
            ? 'Notifications are blocked for this app. Turn them back on in your phone settings, then try again.'
            : 'Notifications were not allowed.',
      };
    }

    try {
      const registration = await navigator.serviceWorker.ready;
      // An existing subscription is reused: re-subscribing with a different
      // key is what makes a browser hand back a dead endpoint.
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeKey(state.vapidPublicKey),
        }));

      const response = await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'subscribe-push',
          token,
          subscription: subscription.toJSON(),
          games: watchable,
          minDiscount: state.minDiscount,
          region,
        }),
      });
      const payload = await response.json();
      if (!payload.ok) return payload;

      try {
        localStorage.setItem(ALERT_TOKEN_KEY, payload.token);
      } catch {
        // Without storage the token lives only for this visit.
      }
      setToken(payload.token);
      setState((previous) => ({ ...previous, ...payload }));
      return payload;
    } catch (error) {
      return { ok: false, error: `Could not subscribe this phone (${error?.message ?? error}).` };
    }
  }, [state.vapidPublicKey, state.minDiscount, token, watchable, region]);

  const disablePush = useCallback(async () => {
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      await subscription?.unsubscribe();
    } catch {
      // The server record is what stops the sending; the local one is tidiness.
    }
    if (token) {
      await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'unsubscribe-push', token }),
      }).catch(() => {});
    }
    setState((previous) => ({ ...previous, pushEnabled: false }));
  }, [token]);

  const setThreshold = useCallback(
    (minDiscount) => {
      setState((previous) => ({ ...previous, minDiscount }));
      if (!token) return;
      fetch('/api/alerts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'sync', token, games: watchable, minDiscount, region }),
      }).catch(() => {});
    },
    [token, watchable, region],
  );

  const stop = useCallback(async () => {
    if (token) {
      await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'unsubscribe', token }),
      }).catch(() => {});
    }
    try {
      localStorage.removeItem(ALERT_TOKEN_KEY);
    } catch {
      // Already gone as far as this browser is concerned.
    }
    setToken(null);
    setState((previous) => ({ ...previous, confirmed: false, email: null, watching: 0 }));
  }, [token]);

  return { ...state, token, watchable, subscribe, enablePush, disablePush, setThreshold, stop };
}

/**
 * The sign-up sheet. Four states, and each one says exactly where things
 * stand: mail not switched on, not signed up, waiting on a confirmation
 * click, or running.
 */
function AlertsSheet({ alerts, onClose }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState(null);
  const [showPush, setShowPush] = useState(false);

  const count = alerts.watchable.length;
  const needsHomeScreen = isApple() && !isInstalled();

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await alerts.subscribe(email.trim(), alerts.minDiscount);
    setBusy(false);
    if (result.ok) setSent(true);
    else setError(result.error ?? 'That did not work. Try again in a moment.');
  };

  const togglePush = async () => {
    setPushBusy(true);
    setPushError(null);
    if (alerts.pushEnabled) {
      await alerts.disablePush();
    } else {
      const result = await alerts.enablePush();
      if (!result.ok) setPushError(result.error ?? 'That did not work.');
    }
    setPushBusy(false);
  };

  const thresholds = (
    <>
      <p className="mt-6 text-sm font-semibold text-slate-700 dark:text-slate-200">Tell me when it is</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {ALERT_THRESHOLDS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => alerts.setThreshold(value)}
            aria-pressed={alerts.minDiscount === value}
            className={`min-h-[2.75rem] rounded-xl px-3 py-2 text-sm font-medium transition-all duration-200 ease-spring active:scale-[0.97] ${
              alerts.minDiscount === value
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );

  return (
    <ModalSheet labelledBy="alerts-title" onClose={onClose}>
      <div className="p-6 sm:p-8">
        <h2 id="alerts-title" className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-50">
          <Mail className="h-6 w-6 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
          Email me when it drops
        </h2>

        <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {count === 0
            ? 'Heart a game, or tap the bell on one, and it becomes part of the list this watches.'
            : // Two lists feed this, so the copy cannot name only one of them.
              `Watching ${count === 1 ? '1 game' : `${count} games`} from your wishlist and your bells. Add to either and it joins on its own.`}
        </p>

        {/* Email is the channel this app is set up around. It goes first, at
            full width, and says plainly when it cannot deliver yet. */}
        <div className="mt-5 rounded-2xl bg-slate-50 dark:bg-slate-950 p-4 ring-1 ring-inset ring-slate-200 dark:ring-slate-700">
          {alerts.emailConfirmed ? (
            <>
              <p className="inline-flex items-start gap-2 text-sm leading-relaxed text-emerald-800 dark:text-emerald-200">
                <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Emailing <strong className="font-semibold">{alerts.email}</strong> the
                  night a watched game gets cheaper.
                </span>
              </p>
              <button
                type="button"
                onClick={() => {
                  alerts.stop();
                  onClose();
                }}
                className="mt-3 min-h-[2.75rem] w-full rounded-xl bg-white dark:bg-slate-900 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 ring-1 ring-inset ring-slate-300 dark:ring-slate-600 transition-transform duration-200 ease-spring active:scale-[0.98] hover:bg-slate-100"
              >
                Stop emails and delete my address
              </button>
            </>
          ) : sent || (alerts.token && alerts.email) ? (
            <p className="inline-flex items-start gap-2 text-sm leading-relaxed text-indigo-900 dark:text-indigo-200">
              <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Check your inbox at <strong className="font-semibold">{alerts.email ?? email}</strong>.
                There is a confirmation link waiting, and nothing is sent until you
                click it. Look in spam if it is not there in a minute.
              </span>
            </p>
          ) : alerts.configured === false ? (
            // The reader of this app is also the person who owns the site, so
            // the honest thing is the actual two steps rather than a shrug.
            <>
              <p className="inline-flex items-start gap-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Email needs a sending key before anything can arrive, so the form
                  is hidden rather than pretending.
                </span>
              </p>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  Get a free API key at <strong className="font-semibold">resend.com</strong>,
                  signing up with the address you want the alerts at.
                </li>
                <li>
                  In Netlify, add it under Site settings → Environment variables as{' '}
                  <code className="rounded bg-slate-200 dark:bg-slate-700 px-1 py-0.5 font-mono text-xs">RESEND_API_KEY</code>,
                  then redeploy.
                </li>
              </ol>
              <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                No domain and no DNS records needed. The default sender only
                delivers to the address that owns the Resend account, which is
                exactly what one person watching their own wishlist wants.
              </p>
            </>
          ) : (
            <form onSubmit={submit}>
              <label htmlFor="alert-email" className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
                Your email
              </label>
              <input
                id="alert-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-2 min-h-[2.75rem] w-full rounded-xl border border-slate-300 dark:border-slate-600 px-3 text-base outline-none transition-all duration-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={busy}
                className="mt-3 min-h-[2.75rem] w-full rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-[0.98] hover:bg-indigo-700 disabled:opacity-60"
              >
                {busy ? 'Sending confirmation…' : 'Email me about drops'}
              </button>
              {error && (
                <p role="alert" className="mt-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>

        {thresholds}

        <p className="mt-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          One email a night at most, only when something is actually cheaper than
          it was when you added it, and never twice for the same sale. We store
          your address and the game ids being watched. Nothing else, no tracking,
          no sharing, and every email has a one-click unsubscribe.
        </p>

        {/* Phone notifications still work and cost nothing, but they are not
            what was asked for, so they sit behind a line of text rather than a
            button competing with the email form. */}
        {alerts.pushAvailable !== false && !needsHomeScreen && (
          <div className="mt-5 border-t border-slate-100 dark:border-slate-800 pt-4">
            {alerts.pushEnabled ? (
              <p className="flex items-start gap-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span className="flex-1">
                  This phone is also getting notifications.{' '}
                  <button
                    type="button"
                    onClick={togglePush}
                    disabled={pushBusy}
                    className="font-semibold text-indigo-600 dark:text-indigo-300 hover:underline disabled:opacity-60"
                  >
                    {pushBusy ? 'Turning off…' : 'Turn those off'}
                  </button>
                </span>
              </p>
            ) : showPush ? (
              <>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  A notification on this phone needs nothing set up, so it works
                  even while email is waiting on a key.
                </p>
                <button
                  type="button"
                  onClick={togglePush}
                  disabled={pushBusy}
                  className="mt-2 min-h-[2.75rem] w-full rounded-xl bg-white dark:bg-slate-900 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 ring-1 ring-inset ring-slate-300 dark:ring-slate-600 transition-transform duration-200 ease-spring active:scale-[0.98] hover:bg-slate-100 disabled:opacity-60"
                >
                  {pushBusy ? 'Asking…' : 'Notify this phone instead'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setShowPush(true)}
                className="text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-700 hover:underline"
              >
                Prefer a phone notification?
              </button>
            )}

            {pushError && (
              <p role="alert" className="mt-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-sm leading-relaxed text-rose-800 dark:text-rose-200">
                {pushError}
              </p>
            )}
          </div>
        )}
      </div>
    </ModalSheet>
  );
}

/**
 * Thumbs up, thumbs down.
 *
 * A pair of buttons rather than one, because a catalog that can only be told
 * yes learns a strange shape of taste: everything unrated looks the same
 * whether it was never seen or seen and rejected.
 */
function Verdict({ verdict, onRate, size = 'md' }) {
  const box =
    size === 'sm' ? 'h-9 w-9' : 'h-11 w-11';
  const icon = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  const options = [
    { value: 'like', Icon: ThumbsUp, label: 'More like this', on: 'bg-emerald-600 text-white' },
    { value: 'dislike', Icon: ThumbsDown, label: 'Less like this', on: 'bg-rose-600 text-white' },
  ];
  return (
    <div className="flex gap-1.5">
      {options.map(({ value, Icon, label, on }) => (
        <button
          key={value}
          type="button"
          onClick={() => onRate(value)}
          aria-pressed={verdict === value}
          aria-label={label}
          title={label}
          className={`flex ${box} items-center justify-center rounded-full transition-all duration-200 ease-spring active:scale-90 ${
            verdict === value
              ? on
              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          <Icon className={icon} />
        </button>
      ))}
    </div>
  );
}

const TIER_LOOK = {
  bronze: 'text-amber-700 dark:text-amber-500',
  silver: 'text-slate-500 dark:text-slate-300',
  gold: 'text-yellow-600 dark:text-yellow-400',
  platinum: 'text-cyan-600 dark:text-cyan-300',
};

/**
 * Choosing who you are, once, at the start.
 *
 * Not decoration. Each class is recorded as answers about features the
 * recommender already scores on, the same shape the guided questions
 * produce, so a Hearthkeeper really does get cosier picks from the next
 * screen. Nothing is locked by it and it can be changed whenever.
 */
function ClassPicker({ chosen, onPick }) {
  return (
    <div className="mt-5">
      <p className="pixel text-xs font-bold text-indigo-500">Choose your class</p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {CLASSES.map((entry) => {
          const on = entry.id === chosen;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onPick(entry.id)}
              aria-pressed={on}
              className={`pixel-box-sm flex items-start gap-3 p-3 text-left transition-transform duration-150 active:translate-x-[2px] active:translate-y-[2px] ${
                on
                  ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50'
                  : 'text-slate-300 dark:text-slate-600 hover:text-slate-400'
              }`}
            >
              <span className="text-xl leading-none" aria-hidden="true">
                {entry.sigil}
              </span>
              <span className="min-w-0">
                <span
                  className={`pixel block text-[11px] font-bold ${
                    on ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {entry.name}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-slate-500 dark:text-slate-400">
                  {entry.blurb}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
        A class is a statement about what you like, recorded the same way the questions are. It
        changes your picks straight away, locks nothing, and you can change it whenever.
      </p>
    </div>
  );
}

/**
 * The codex: every kind of game there is, and which you have met.
 *
 * Thirty-one entries read from the catalogue itself, so a genre added to a
 * write-up tomorrow becomes a new thing to find without anybody updating a
 * list. An entry is met by saying something about a game of that kind,
 * which makes this a record of where the reader has been rather than a
 * list to grind: scrolling past a Watercolor game discovers nothing,
 * because the app cannot tell scrolling from staring out of the window.
 */
function Codex({ codex, progress }) {
  return (
    <div className="mt-6">
      <p className="pixel text-xs font-bold text-slate-500 dark:text-slate-400">
        Codex {progress.found}/{progress.total}
      </p>
      <div className="mt-3 space-y-3">
        {codex.map((kind) => (
          <div key={kind.id}>
            <p className="pixel text-[10px] font-bold text-slate-400 dark:text-slate-500">
              {kind.label} {kind.entries.filter((e) => e.found).length}/{kind.entries.length}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {kind.entries.map((entry) => (
                <span
                  key={entry.value}
                  title={
                    entry.found
                      ? `${entry.count} ${entry.count === 1 ? 'game' : 'games'} on the record`
                      : 'Not met yet. Say something about one and it fills in.'
                  }
                  className={`pixel px-2 py-1 text-[10px] font-bold ${
                    entry.found
                      ? entry.weight > 0
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-700 dark:bg-slate-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-300 dark:text-slate-600'
                  }`}
                >
                  {/* An unmet entry still shows its name. A row of question
                      marks is a tease; a name is a thing to go and find. */}
                  {entry.value}
                  {entry.found && entry.count > 1 && (
                    <span className="ml-1 opacity-60">{entry.count}</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
        Filled in by saying something about a game of that kind. Lit means you go towards them,
        dark means you have met them and were not won over.
      </p>
    </div>
  );
}

/** The trophy case: everything won, and everything still out there. */
function TrophyCase({ trophies }) {
  const byTier = TIER_ORDER.map((tier) => ({
    tier,
    items: trophies.filter((trophy) => trophy.tier === tier),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="mt-6">
      <p className="pixel text-xs font-bold text-slate-500 dark:text-slate-400">
        Trophies {trophies.filter((t) => t.won).length}/{trophies.length}
      </p>
      <div className="mt-3 space-y-4">
        {byTier.map((group) => (
          <div key={group.tier}>
            <p className={`pixel text-[10px] font-bold ${TIER_LOOK[group.tier]}`}>{group.tier}</p>
            <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {group.items.map((trophy) => (
                <div
                  key={trophy.id}
                  className={`flex items-start gap-2 px-2 py-1.5 ${
                    trophy.won ? '' : 'opacity-40'
                  }`}
                  title={trophy.detail}
                >
                  <span
                    className={`pixel mt-px text-[13px] leading-none ${TIER_LOOK[trophy.tier]}`}
                    aria-hidden="true"
                  >
                    {trophy.won ? '\u25C6' : '\u25C7'}
                  </span>
                  <span className="min-w-0">
                    <span className="pixel block text-[10px] font-bold text-slate-800 dark:text-slate-100">
                      {trophy.name}
                    </span>
                    {/* Locked trophies say what they want. A row of question
                        marks is a tease rather than a goal. */}
                    <span className="block text-xs leading-snug text-slate-500 dark:text-slate-400">
                      {trophy.detail}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The reader, as a character sheet.
 *
 * Asked for as gamification and RPG-like fun. The easy version of that is
 * points for opening the app and a streak that punishes you for having a
 * life, which is a slot machine with a games catalogue attached and would
 * make this worse at the thing it is for.
 *
 * So nothing here is invented. The rank counts opinions the reader actually
 * recorded, the stats are the feature weights the recommender already ranks
 * on, and the quests are the gaps in that profile. Finishing one makes the
 * picks better, which is the only reward this app has to offer and happens
 * to be a real one.
 */
/**
 * What a finished quest actually got the reader.
 *
 * Each one names the thing that improved rather than congratulating them.
 * "Nice work" is the app being pleased with itself; "the model knows what
 * you make of your own shelf now" is the reason the quest existed.
 */
/**
 * What each level actually bought the reader.
 *
 * Tied to the thing that improved rather than to the number. A level is
 * worth announcing because the picks genuinely changed, and saying so beats
 * "level 4!" on its own.
 */
const LEVEL_WORDS = [
  '',
  '',
  'Enough to work from. Your picks are yours now rather than simply the best reviewed.',
  'The model has a shape to your taste and has started ruling things out.',
  'It can tell your genres apart now, not just your favourites.',
  'Breadth is showing. The picks are reaching past the obvious.',
  'It knows what you avoid as well as what you choose.',
];

const QUEST_DONE_WORDS = {
  'judge-owned': 'Your shelf is on the record now, so your picks stop guessing about games you already have.',
  'finish-playing': 'Finished. That counts nearly as much as a thumbs up, and it will not be suggested back to you.',
  'first-finish': 'First finish recorded. The app knows what you played now, not just what you bought.',
  'first-words': 'That is enough to work from. Your picks are yours rather than simply the best reviewed.',
  coverage: 'A tenth of the catalogue has your opinion on it. That is a lot to rank the rest against.',
};

function CharacterSheet({
  rank,
  title,
  stats,
  quests,
  coverage,
  hero,
  trophies,
  codex,
  codexAt,
  chosenClass,
  onPickClass,
  onClose,
  onTune,
  onGo,
}) {
  const sigil = classFor(chosenClass)?.sigil ?? '\u2728';
  return (
    <ModalSheet labelledBy="sheet-title" onClose={onClose}>
      <div className="p-6 sm:p-8">
        {/* The nameplate. Level first and large, because that is the number
            somebody opens this to see. */}
        <div className="flex items-start gap-3">
          <div className="pixel-box animate-pixel-pop flex h-16 w-16 shrink-0 flex-col items-center justify-center text-indigo-600 dark:text-indigo-400">
            <span className="pixel text-[9px] font-bold leading-none opacity-70">LV</span>
            <span className="pixel text-2xl font-black leading-none">{hero.level}</span>
          </div>
          <div className="min-w-0 flex-1 pr-8">
            <h2 id="sheet-title" className="pixel text-base font-black leading-tight text-slate-900 dark:text-slate-50">
              {sigil} {title}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {hero.xp.toLocaleString()} XP from {rank.said}{' '}
              {rank.said === 1 ? 'thing' : 'things'} you have told it
            </p>
          </div>
        </div>

        {/* The XP bar, stepped rather than smooth. */}
        <div className="mt-4 text-indigo-500">
          <div className="pixel-box-sm h-5 w-full overflow-hidden bg-slate-100 dark:bg-slate-800 p-[2px]">
            <div
              className="pixel-bar h-full transition-[width] duration-700 ease-swift"
              style={{ width: `${Math.max(2, Math.round(hero.through * 100))}%` }}
            />
          </div>
          <p className="pixel mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
            {hero.into.toLocaleString()} / {hero.need.toLocaleString()} to level {hero.level + 1}
          </p>
        </div>

        {stats.length === 0 ? (
          <p className="mt-6 rounded-xl bg-slate-100 dark:bg-slate-800/60 px-4 py-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Nothing on the sheet yet, because nothing has been said yet. Rate a few games, or
            answer some questions, and this fills with what the model works out about you.
          </p>
        ) : (
          <div className="mt-6 space-y-4">
            {stats.map((group) => (
              <div key={group.id}>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {group.label}
                </p>
                <div className="mt-1.5 space-y-1.5">
                  {group.entries.map((entry) => (
                    <div key={entry.feature} className="flex items-center gap-2">
                      {/* The weight, drawn to scale. These are the numbers the
                          ranking actually uses, not a score made up for the
                          sheet, so a short bar means the model is unsure. */}
                      <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className="h-full rounded-full bg-indigo-500"
                          style={{ width: `${Math.round(Math.min(1, entry.weight) * 100)}%` }}
                        />
                      </div>
                      {/* Wrapping rather than truncating: "disabled and
                          neurodivergent characters" is the whole point of
                          that stat and it does not fit on one line. */}
                      <span className="text-sm leading-snug text-slate-700 dark:text-slate-200">
                        {entry.phrase}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {quests.length > 0 && (
          <>
            <h3 className="mt-8 text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Worth doing next
            </h3>
            <ul className="mt-3 space-y-2.5">
              {quests.map((quest) => (
                <li
                  key={quest.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-3"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    {quest.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {quest.detail}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}

        <Codex codex={codex} progress={codexAt} />

        <TrophyCase trophies={trophies} />

        <ClassPicker chosen={chosenClass} onPick={onPickClass} />

        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onTune}
            className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-500"
          >
            <Sparkles className="h-4 w-4" />
            Answer a few questions
          </button>
          <button
            type="button"
            onClick={onGo}
            className="inline-flex items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-transform duration-200 ease-spring active:scale-95 hover:bg-slate-200"
          >
            See your picks
          </button>
        </div>

        <p className="mt-5 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
          {coverage.total > 0 && (
            <>
              You have said something about {coverage.said} of {coverage.total} written-up games.{' '}
            </>
          )}
          Nothing here counts time spent or visits made. It counts what you told it, because that
          is the only thing it actually knows.
        </p>
      </div>
    </ModalSheet>
  );
}

/**
 * Being asked, instead of only being watched.
 *
 * Asked for directly: the For you section should "give you an option to
 * improve the algorithm with guided questions". Everything the model knew
 * came from games the reader had already said something about, which is
 * right as a default and slow as a start. A reader who has rated nothing
 * gets the best-reviewed games, and the only way out of that was a dozen
 * thumbs, one game at a time.
 *
 * The questions are not a different model. Each one is a feature the ranking
 * already scores on, worded by the same function that writes the sentence
 * under a pick, so answering "cozy games" is answered back as "because you
 * go for cozy games". Nothing here can teach the model a thing the ranking
 * cannot use.
 *
 * One at a time, and skippable. A page of twenty toggles is a form, and a
 * form is the thing the old mood sheet got wrong: it asked the reader to do
 * the work before it would do any.
 */
/**
 * "Which would you rather play?"
 *
 * The same question the guided sheet asks in words, asked with two covers
 * instead. Picking one game over another is a sharper signal than a thumb on
 * one game alone, and because the pair is built so the two differ in exactly
 * one named way, the tap is readable: see src/duel.js for how a pair is
 * chosen and why it is never about genre.
 *
 * The feature is never named before the choice. Saying "which of these has
 * the pixel-art look" would be asking the question and supplying the answer,
 * and what comes back would be a reading comprehension score rather than a
 * preference. It is named afterwards, in the summary, where it is the app
 * showing its working rather than leading the witness.
 */
/**
 * A stack of covers, gone through quickly.
 *
 * The duels ask which of two you would rather play, which is sharper and
 * slower. This is the blunt instrument beside it: one game, yes or no, next.
 * The recommender's worst state is an empty one and the fastest way out is a
 * lot of cheap opinions.
 *
 * Swipes and buttons both, and the buttons are not a fallback: a swipe is
 * invisible to anybody using a keyboard or a screen reader, and undiscoverable
 * to everybody else until they try it. The buttons are the interface; the
 * swipe is the shortcut for people who already know it is there.
 */
function SwipeDeck({ games, onVerdict, onClose }) {
  const [run] = useState(() => games);
  const [at, setAt] = useState(0);
  const [taken, setTaken] = useState(0);
  const [drag, setDrag] = useState(null);
  const from = useRef(null);
  const game = run[at] ?? null;
  const done = game === null;

  const decide = (kind) => {
    if (kind && game) {
      onVerdict(game, kind);
      setTaken((previous) => previous + 1);
    }
    setDrag(null);
    from.current = null;
    setAt((previous) => previous + 1);
  };

  /*
   * The drag is followed on the window, not on the card.
   *
   * The obvious version takes pointer capture on the card and reads
   * React's onPointerMove and onPointerUp. It does not work: the capture
   * provokes a pointercancel immediately after the press, so the card
   * jumped back to nothing before the first move and no swipe ever
   * registered, while the buttons beside it worked perfectly. Window
   * listeners are what the sheet's own drag-to-dismiss already uses, and
   * they have none of that.
   *
   * The travel is kept in a local rather than in state, because the end of
   * the gesture needs the last position and a state read inside these
   * listeners is whatever it was when they were created.
   */
  const onPointerDown = (event) => {
    const startX = event.clientX;
    const startY = event.clientY;
    let last = { dx: 0, dy: 0 };
    from.current = true;
    setDrag(last);

    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onAbort);
      from.current = null;
    };
    const onMove = (move) => {
      last = { dx: move.clientX - startX, dy: move.clientY - startY };
      setDrag(last);
    };
    const onEnd = () => {
      stop();
      const direction = swipeFrom(last.dx, last.dy);
      setDrag(null);
      /*
       * A drag that did not travel far enough springs back rather than
       * counting. Most drags on a card are somebody scrolling, and a
       * verdict read out of a wobble is an opinion nobody gave.
       */
      if (direction) decide(SWIPES[direction]);
    };
    const onAbort = () => {
      stop();
      setDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onAbort);
  };

  const leaning = drag ? swipeFrom(drag.dx, drag.dy) : null;

  return (
    <ModalSheet labelledBy="deck-title" onClose={onClose}>
      <div className="p-6 sm:p-8">
        <h2 id="deck-title" className="pr-10 text-2xl font-bold text-slate-900 dark:text-slate-50">
          Quick run
        </h2>
        <p className="mt-1.5 pr-10 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          Yes, no, or save it for later. Flick the cover or use the buttons.
          Every answer goes straight into the picks.
        </p>

        {done ? (
          <div className="mt-6 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 px-4 py-5">
            <Sparkles className="h-6 w-6 text-indigo-500" />
            <p className="mt-2 text-sm font-semibold text-indigo-900 dark:text-indigo-100">
              {run.length === 0
                ? 'Nothing left to go through: you have said something about all of these.'
                : taken === 0
                  ? 'Nothing taken, since you skipped the lot.'
                  : `${taken} ${taken === 1 ? 'answer' : 'answers'} in. The picks have been worked out again.`}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-500"
            >
              {taken > 0 ? 'See the picks' : 'Back to the picks'}
            </button>
          </div>
        ) : (
          <>
            <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {at + 1} of {run.length}
            </p>

            <div
              key={game.id}
              onPointerDown={onPointerDown}
              style={
                drag
                  ? {
                      transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(${drag.dx / 22}deg)`,
                      transition: 'none',
                    }
                  : undefined
              }
              className="flick-card animate-rise-in mt-2 select-none overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 transition-transform duration-200 ease-spring"
            >
              <div className="relative">
                {/*
                    Capped against the viewport, not only shaped by a ratio.
                    At 3:4 the cover is 472px tall on a 402-wide phone, which
                    put the Yes/Save/No row at 816 with the nav starting at
                    783: the three answers this screen exists for opened
                    underneath the navigation, reachable only by scrolling a
                    sheet that gives no sign it scrolls. The cap lets the art
                    crop instead of the answers disappearing.
                */}
                <CoverArt
                  game={game}
                  className="aspect-[3/4] max-h-[32dvh] w-full object-cover"
                  width={420}
                />
                {/* What the flick is about to do, while it is still undoable. */}
                {leaning && (
                  <span
                    className={`absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wide text-white ${
                      leaning === 'right'
                        ? 'bg-emerald-600'
                        : leaning === 'left'
                          ? 'bg-rose-600'
                          : 'bg-indigo-600'
                    }`}
                  >
                    {leaning === 'right' ? 'Yes' : leaning === 'left' ? 'No' : 'Saved'}
                  </span>
                )}
              </div>
              <div className="px-3 py-2.5">
                <p className="text-base font-bold leading-snug text-slate-900 dark:text-slate-50">
                  {game.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{game.genre}</p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => decide('disliked')}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-100 transition-transform duration-200 ease-spring active:scale-95"
              >
                <ThumbsDown className="h-4 w-4" />
                No
              </button>
              <button
                type="button"
                onClick={() => decide('wishlisted')}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-sm font-semibold text-indigo-700 dark:text-indigo-300 transition-transform duration-200 ease-spring active:scale-95"
              >
                <Heart className="h-4 w-4" />
                Save
              </button>
              <button
                type="button"
                onClick={() => decide('liked')}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95"
              >
                <ThumbsUp className="h-4 w-4" />
                Yes
              </button>
            </div>

            <button
              type="button"
              onClick={() => decide(null)}
              className="mt-3 w-full rounded-xl px-4 py-2 text-sm font-medium text-slate-500 dark:text-slate-400 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Not sure, next
            </button>
          </>
        )}
      </div>
    </ModalSheet>
  );
}

/**
 * One game to play now, instead of nine thousand to browse.
 *
 * Two taps of context and then a single answer, with the reason and a way to
 * ask again. The whole point is that it ends in a decision: a list of forty
 * things that suit your evening is the problem, not the answer.
 *
 * It never claims to know a running time, because nothing in this app does:
 * there is no playtime field in the write-ups, the store mirror or the price
 * service. "A bit" and "a proper run" are read off the kind of game, which
 * is a judgement the sheet states rather than a measurement it implies.
 */
function TonightSheet({ games, taste, featuresOf, onOpen, onClose }) {
  const [sitting, setSitting] = useState('any');
  const [mood, setMood] = useState(null);
  const [passed, setPassed] = useState(() => new Set());

  const result = pickFor({ games, sitting, mood, taste, featuresOf, exclude: passed });

  /* Changing the question starts the answer over: the games passed on under
     "a bit, cosy" were passed on for that, not for whatever is asked next. */
  const ask = (next) => {
    next();
    setPassed(new Set());
  };

  const choices = [
    ['any', 'However long'],
    ['short', 'Just a bit'],
    ['long', 'A proper run'],
  ];
  const moods = [
    [null, 'Anything'],
    ['cozy', 'Cosy'],
    ['social', 'With people'],
    ['graphics', 'Something to look at'],
  ];

  return (
    <ModalSheet labelledBy="tonight-title" onClose={onClose}>
      <div className="p-6 sm:p-8">
        <h2 id="tonight-title" className="pr-10 text-2xl font-bold text-slate-900 dark:text-slate-50">
          What tonight?
        </h2>
        <p className="mt-1.5 pr-10 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          One answer, not a shelf. Nothing here knows how long a game takes,
          so the first question is about the kind of thing you want rather
          than the clock.
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {choices.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => ask(() => setSitting(value))}
              aria-pressed={sitting === value}
              className={`h-9 rounded-full px-3 text-xs font-semibold transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
                sitting === value
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {moods.map(([value, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => ask(() => setMood(value))}
              aria-pressed={mood === value}
              className={`h-9 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
                mood === value
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {result ? (
          <div key={result.game.id} className="animate-rise-in mt-4">
            <button
              type="button"
              onClick={() => onOpen(result.game)}
              className="flex w-full gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-left transition-transform duration-200 ease-spring active:scale-[0.99]"
            >
              <CoverArt
                game={result.game}
                className="h-28 w-20 shrink-0 rounded-xl object-cover"
                width={200}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold leading-snug text-slate-900 dark:text-slate-50">
                  {result.game.title}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                  {result.game.genre}
                </span>
                <span className="mt-1.5 block text-xs leading-relaxed text-indigo-600 dark:text-indigo-300">
                  {result.why.join(' · ')}
                </span>
              </span>
            </button>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onOpen(result.game)}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95"
              >
                <CirclePlay className="h-4 w-4" />
                Have a look
              </button>
              <button
                type="button"
                onClick={() => setPassed((previous) => new Set(previous).add(result.game.id))}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-100 transition-transform duration-200 ease-spring active:scale-95"
              >
                <RefreshCw className="h-4 w-4" />
                Something else
              </button>
            </div>
          </div>
        ) : (
          /* Nothing rather than a weak pick: on a narrow enough ask any
             picker will produce something nobody wants, and from the outside
             that is indistinguishable from a good answer. */
          <div className="mt-4 rounded-2xl bg-slate-100 dark:bg-slate-800/60 px-4 py-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {passed.size > 0
              ? 'That is everything that fits. Widen it, or start again with a different mood.'
              : 'Nothing in the written-up games fits that combination. Try a different mood, or however long.'}
          </div>
        )}
      </div>
    </ModalSheet>
  );
}

function DuelRound({ pairs, onAnswer, onClose, describe }) {
  /*
   * Fixed on mount, like the guided questions and for the same reason: every
   * answer changes which pairs are worth showing, so walking a list that
   * re-derives under you skips one per answer.
   */
  /*
   * Fixed on mount, like the guided questions and for the same reason: every
   * answer changes which pairs are worth showing, so walking a list that
   * re-derives under you skips one per answer.
   *
   * Sides are shuffled here, and that is not cosmetic. duelsFor always puts
   * the game that has the feature first, so without this the answer is
   * always the left-hand card: eight taps down one side and the profile has
   * eight yeses nobody meant. Shuffled once per round rather than per render
   * so the covers do not swap under a thumb already moving.
   */
  const [run] = useState(() =>
    pairs.map((pair) => (Math.random() < 0.5 ? { ...pair, flipped: true } : pair)),
  );
  const [at, setAt] = useState(0);
  const [taken, setTaken] = useState([]);
  const pair = run[at] ?? null;
  const done = pair === null;

  const pick = (game) => {
    const verdict = verdictFrom(pair, game.id);
    if (verdict) {
      onAnswer([verdict.feature], verdict.verdict);
      setTaken((previous) => [...previous, verdict]);
    }
    setAt((previous) => previous + 1);
  };

  const lines = tallyFrom(taken, describe);

  return (
    <ModalSheet labelledBy="duel-title" onClose={onClose}>
      <div className="p-6 sm:p-8">
        <h2 id="duel-title" className="pr-10 text-2xl font-bold text-slate-900 dark:text-slate-50">
          Rather play?
        </h2>
        <p className="mt-1.5 pr-10 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          Two games, one tap. Each pair differs in one particular way, and
          which one you go for tells the picks more than a thumbs up on either
          would.
        </p>

        {done ? (
          <div className="mt-6 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 px-4 py-5">
            <Sparkles className="h-6 w-6 text-indigo-500" />
            <p className="mt-2 text-sm font-semibold text-indigo-900 dark:text-indigo-100">
              {run.length === 0
                ? 'No pairs to put up just yet.'
                : lines.length === 0
                  ? 'Nothing taken, since you skipped them all.'
                  : `Taken. ${lines.length} ${lines.length === 1 ? 'thing' : 'things'} learned.`}
            </p>
            {lines.length > 0 && (
              /* What it took from the round, in the reader's own terms. A
                 feed of picks that cannot say why it changed is one nobody
                 can correct. */
              <ul className="mt-2 space-y-1">
                {lines.map((line, index) => (
                  <li
                    key={`${line.feature}-${index}`}
                    className="text-xs leading-relaxed text-indigo-700 dark:text-indigo-300"
                  >
                    {line.words}
                  </li>
                ))}
              </ul>
            )}
            {run.length === 0 && (
              <p className="mt-1 text-xs leading-relaxed text-indigo-700 dark:text-indigo-300">
                Pairs need two well-regarded games of the same kind that differ
                in one way, and both still unrated by you. Rate a few and more
                open up.
              </p>
            )}
            <button
              type="button"
              onClick={onClose}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-500"
            >
              {lines.length > 0 ? 'See the picks' : 'Back to the picks'}
            </button>
          </div>
        ) : (
          <>
            <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {at + 1} of {run.length}
            </p>

            {/* Keyed so the pair animates in rather than the covers swapping
                under the reader's finger. */}
            <div key={pair.feature} className="animate-rise-in mt-2 grid grid-cols-2 gap-3">
              {(pair.flipped ? [pair.b, pair.a] : [pair.a, pair.b]).map((game) => (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => pick(game)}
                  className="group overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-left transition-transform duration-200 ease-spring active:scale-95 hover:border-indigo-400"
                >
                  <CoverArt game={game} className="aspect-[3/4] w-full object-cover" width={320} />
                  <span className="block px-2.5 py-2">
                    <span className="line-clamp-2 text-sm font-bold leading-snug text-slate-900 dark:text-slate-50">
                      {game.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {game.genre}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            {/* Skipping is not the same as picking at random, and treating it
                as one is how a round ends up with answers nobody gave. */}
            <button
              type="button"
              onClick={() => setAt((previous) => previous + 1)}
              className="mt-3 w-full rounded-xl px-4 py-2 text-sm font-medium text-slate-500 dark:text-slate-400 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              No strong feeling
            </button>
          </>
        )}
      </div>
    </ModalSheet>
  );
}

function GuidedQuestions({ questions, answers, answered, onAnswer, onClose }) {
  /*
   * The run is fixed when the sheet opens, and stepped through.
   *
   * Which questions are worth asking depends on what the profile already
   * knows, so every answer changes the list: the one just answered drops
   * out and everything behind it shifts up a place. Walking that by index
   * skips a question per answer, and it did. Answering "the 3D look" moved
   * "Adventure games" into the slot that had just been read past, so it was
   * never asked at all; three answers in, three questions had gone by
   * unseen.
   *
   * Same bargain as the picks themselves, which hold still while they are
   * being read. Anything newly worth asking is there the next time this is
   * opened.
   */
  const [run] = useState(() => questions);
  const [at, setAt] = useState(0);
  /*
   * Answers given in this sitting, which is not the same number as answers
   * held. Skipping every question and being told "Taken" is the app claiming
   * to have heard something nobody said.
   */
  const [taken, setTaken] = useState(0);
  const question = run[at] ?? null;
  const done = question === null;

  const answer = (verdict) => {
    onAnswer(question.features, verdict);
    setTaken((previous) => previous + 1);
    setAt((previous) => previous + 1);
  };

  return (
    <ModalSheet labelledBy="questions-title" onClose={onClose}>
      <div className="p-6 sm:p-8">
        {/* Clear of the close button, which sits over the top right corner
            and had the second line of this running under it. */}
        <h2 id="questions-title" className="pr-10 text-2xl font-bold text-slate-900 dark:text-slate-50">
          Tune your picks
        </h2>
        <p className="mt-1.5 pr-10 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          {answered === 0
            ? 'A few questions about what you go for. Each answer changes the For you list straight away, and you can change your mind by answering again.'
            : `${answered} ${answered === 1 ? 'answer' : 'answers'} in so far. These are the ones still worth asking.`}
        </p>

        {done ? (
          <div className="mt-6 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 px-4 py-5 text-center">
            <Sparkles className="mx-auto h-6 w-6 text-indigo-500" />
            <p className="mt-2 text-sm font-semibold text-indigo-900 dark:text-indigo-100">
              {run.length === 0
                ? 'Nothing left to ask just yet.'
                : taken === 0
                  ? 'Nothing taken, since none of those landed.'
                  : `Taken. Your picks have been worked out again from ${answered} ${answered === 1 ? 'answer' : 'answers'}.`}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-indigo-700 dark:text-indigo-300">
              {run.length === 0
                ? 'Rate a few games and more questions open up, because the ones worth asking are the ones the list cannot already guess.'
                : taken === 0
                  ? 'No harm done: skipping is an answer in itself, and these will be waiting next time.'
                  : 'Rating games sharpens it further, and new questions appear as the obvious ones get answered.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-500"
            >
              {taken > 0 ? 'See the picks' : 'Back to the picks'}
            </button>
          </div>
        ) : (
          <>
            <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {at + 1} of {run.length}
            </p>
            {/* Keyed so the card animates in on each answer rather than the
                words changing under the reader's finger. */}
            <div
              key={question.features.join()}
              className="animate-rise-in mt-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-6 text-center"
            >
              <p className="text-lg font-bold leading-snug text-slate-900 dark:text-slate-50">
                {question.phrase.charAt(0).toUpperCase() + question.phrase.slice(1)}
              </p>
              {/* The count is the honest answer to "does this matter". A
                  question that moves eleven games should look smaller than
                  one that moves two hundred. */}
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {question.games} written-up {question.games === 1 ? 'game' : 'games'}, and more in the store
              </p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => answer('yes')}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95 hover:bg-emerald-500"
              >
                <ThumbsUp className="h-4 w-4" />
                More of this
              </button>
              <button
                type="button"
                onClick={() => answer('no')}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-200 dark:bg-slate-700 px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-100 transition-transform duration-200 ease-spring active:scale-95 hover:bg-slate-300 dark:hover:bg-slate-600"
              >
                <ThumbsDown className="h-4 w-4" />
                Less of this
              </button>
            </div>

            {/* Skipping is not the same as saying no, and conflating the two
                is how a questionnaire ends up with answers nobody gave. */}
            <button
              type="button"
              onClick={() => setAt((previous) => previous + 1)}
              className="mt-3 w-full rounded-xl px-4 py-2 text-sm font-medium text-slate-500 dark:text-slate-400 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              No strong feeling, skip it
            </button>
          </>
        )}

        {answered > 0 && (
          <>
            <h3 className="mt-8 text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              What you have said
            </h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {answers.map(({ key, features, verdict, phrase }) => (
                <li key={key}>
                  {/* Tapping it again clears it, and clears every feature the
                      phrase covers. Answers a reader cannot see or undo are
                      answers they have to live with. */}
                  <button
                    type="button"
                    onClick={() => onAnswer(features, verdict)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                      verdict === 'yes'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 hover:bg-emerald-200'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    {verdict === 'yes' ? (
                      <ThumbsUp className="h-3 w-3" />
                    ) : (
                      <ThumbsDown className="h-3 w-3" />
                    )}
                    {phrase}
                    <X className="h-3 w-3 opacity-50" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </ModalSheet>
  );
}


/**
 * The picks, and the reason for each.
 *
 * This replaced a sheet that asked what you were in the mood for and drew a
 * game at random from whatever matched. That question had a real problem: it
 * asked the reader to do the work, every time, and it forgot the answer the
 * moment the sheet closed. Six moods meant six fixed lists, the same for
 * everybody, and nothing a reader did ever changed them.
 *
 * So this asks nothing and remembers everything. The reasons are the ones the
 * model actually ranked on, and the thumbs are here rather than only on the
 * game page because the fastest way to a profile worth having is to be able
 * to disagree with a pick where it is shown to you.
 */
function GeniusSheet({
  picks,
  taste,
  ratings,
  mirror,
  ruledOut,
  unseenAnswers,
  answered,
  onTune,
  onRefresh,
  onRate,
  onOpenGame,
  onOpenStore,
  onClose,
}) {
  const [burst, setBurst] = useState(null);
  const positives = taste?.positives ?? 0;

  /*
   * Deduped once, and counted from the same list that is shown. The heading
   * used to be decided by the undeduped one, so it could introduce a list
   * that had nothing left in it.
   */
  const shownFromStore = useMemo(
    () =>
      (mirror.games ?? []).filter(
        (row) => !picks.some((pick) => normalizeTitle(pick.game.title) === normalizeTitle(row.name)),
      ),
    [mirror, picks],
  );

  const rate = (id, verdict) => {
    setBurst(ratings.get(id) === verdict ? null : `${id}:${verdict}`);
    onRate(id, verdict);
  };

  return (
    <ModalSheet labelledBy="genius-title" onClose={onClose}>
      <div className="p-6 sm:p-8">
        <h2 id="genius-title" className="text-2xl font-bold text-slate-900 dark:text-slate-50">
          Genius picks
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          {/*
            * Three cases, not two. Somebody who has only ever thumbed games
            * down has rated plenty, and telling them nothing is rated yet
            * reads as the app having thrown their answers away, when in fact
            * every one of them has already been taken out of this list.
            */}
          {positives > 0
            ? `Worked out from ${positives} ${positives === 1 ? 'game' : 'games'} you have rated, owned or wanted. Thumb anything here and the list moves.`
            : ruledOut > 0
              ? `${ruledOut} ruled out so far and none of them are here. Thumb something up and these stop being just the best reviewed.`
              : 'Nothing rated yet, so these are simply the best reviewed. Thumb a few and this becomes yours.'}
        </p>

        <button
          type="button"
          onClick={onTune}
          className="mt-4 inline-flex h-9 items-center gap-2 rounded-full bg-indigo-50 dark:bg-indigo-950/50 px-3.5 text-xs font-semibold sm:h-7 text-indigo-700 dark:text-indigo-300 transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {answered > 0
            ? `Tune these · ${answered} ${answered === 1 ? 'answer' : 'answers'}`
            : 'Tune these with a few questions'}
        </button>

        {/* Same bargain as the tab: the list stays put while it is being
            read, and anything answered since waits here. */}
        {unseenAnswers > 0 && (
          <button
            type="button"
            onClick={onRefresh}
            className="mt-4 inline-flex h-9 items-center gap-2 rounded-full bg-indigo-600 px-3.5 text-xs font-semibold text-white sm:h-7 transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-500"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {unseenAnswers === 1
              ? 'Work these out again with your answer'
              : `Work these out again with your ${unseenAnswers} answers`}
          </button>
        )}

        {picks.length === 0 ? (
          <p className="mt-6 rounded-xl bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-sm leading-relaxed text-amber-800 dark:text-amber-200">
            Everything in the catalog is already owned, wanted, rated or hidden.
            Nothing left to suggest, which is its own kind of answer.
          </p>
        ) : (
          <ul className="mt-5 space-y-3">
            {picks.map((pick, index) => {
              const { game } = pick;
              const verdict = ratings.get(game.id);
              return (
                <li
                  key={game.id}
                  className="animate-rise-in overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm"
                  style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
                >
                  <button
                    type="button"
                    onClick={() => onOpenGame(game.id)}
                    className="flex w-full items-stretch gap-3 text-left"
                  >
                    <div className="w-28 shrink-0 bg-slate-100 dark:bg-slate-800">
                      <CoverArt game={game} live={null} className="h-full w-full" />
                    </div>
                    <div className="min-w-0 flex-1 py-3 pr-3">
                      {index === 0 && (
                        <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-indigo-500">
                          Top pick
                        </p>
                      )}
                      <h3 className="truncate text-base font-bold text-slate-900 dark:text-slate-50">
                        {game.title}
                      </h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {pick.reason ?? explain(pick.hits ?? [])}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 px-3 py-2">
                    <span className="truncate text-xs text-slate-400 dark:text-slate-500">
                      {verdict === 'like'
                        ? 'More like this'
                        : verdict === 'dislike'
                          ? 'Less like this'
                          : game.fromStore
                            ? 'From the store'
                            : 'Written up'}
                    </span>
                    <div className="relative">
                      {burst === `${game.id}:like` && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -top-6 right-2 animate-rise-in text-lg"
                        >
                          {'\u2728'}
                        </span>
                      )}
                      <Verdict
                        verdict={verdict}
                        size="sm"
                        onRate={(value) => rate(game.id, value)}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/*
          * Shown only when the model has something particular to say about at
          * least a few of them. With a profile built entirely from write-ups,
          * none of which the mirror carries, there is no store-side signal to
          * rank on and every row falls back to "well reviewed" — which is a
          * list of good games, not a list of picks, and the app has several
          * of those already.
          */}
        {mirror.status === 'ready' && shownFromStore.filter((row) => row.distinctive).length >= 3 && (
          <>
            <h3 className="mt-8 text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              From the rest of the store
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
              Nobody has written these up, which is also why you are unlikely to have come
              across them. Ranked the same way, on what the store knows.
            </p>
            <ul className="mt-3 space-y-2">
              {shownFromStore.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => onOpenStore(row)}
                    className="flex w-full items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <div className="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                      {row.art && (
                        <img
                          src={atWidth(row.art, 160)}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                        {row.name}
                      </p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {row.reason}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </ModalSheet>
  );
}

/**
 * Picks over the whole store, not just the written-up part of it.
 *
 * Two halves arrive from different places and are shown as one list. The 506
 * write-ups are ranked on the device, where their genres, art styles, leads
 * and tags live. The other 8,800 are ranked on the server, because the index
 * is 5MB and ranking it on a phone means shipping it to a phone.
 *
 * They interleave by score rather than sitting in two blocks. A written-up
 * game is not automatically a better answer than one from the mirror, and
 * stacking them would say it was; the scores are produced by the same
 * function with the same constants at both ends, so they can be compared.
 */
/**
 * For you, as one ranked list, from the two places its picks come from.
 *
 * The written-up games are ranked here from the reader's own signals, and
 * the store mirror is ranked on the server, so a complete For you is the
 * two merged on score. Pulled out of GeniusPanel because the swipeable
 * view needs exactly the same list: when the feed built its own, it had
 * only the written half, which is empty under the new-releases filter, and
 * showed "No games match these filters" next to a chip reading 48.
 */
function mergeGeniusPicks({ picks, mirror, newOnly, openedAt, storeRowCache }) {
  /*
   * A game from the store can reach the written half too, because the row
   * cache keeps rows after the heart that saved them is taken back. It is
   * then in the catalog, in no signal, and excluded by nothing, so it can
   * be picked. Opened as a write-up it gets looked up by slug in
   * games.json, which holds no store:NNN, so the card did nothing at all
   * when tapped. Its row comes back with it here.
   */
  const rowsById = new Map((storeRowCache ?? []).map((row) => [`store:${row.id}`, row]));
  const written = (picks ?? [])
    .filter((pick) => !newOnly || isNewRelease(pick.game, openedAt))
    .map((pick) => ({
      key: `c-${pick.game.id}`,
      score: pick.score,
      game: pick.game,
      reason: pick.reason ?? explain(pick.hits ?? []),
      row: pick.game.fromStore ? (rowsById.get(pick.game.id) ?? null) : null,
    }));
  /*
   * The same normalising the join and the server use, not toLowerCase.
   * Trademark signs and curly apostrophes survive a lowercase, so 22 of the
   * 398 joined titles slipped past it and listed twice: Horizon Forbidden
   * West and Marvel's Spider-Man 2 among them.
   */
  const seen = new Set((picks ?? []).map((pick) => normalizeTitle(pick.game.title)));
  const fromStore = (mirror?.games ?? [])
    // A game with a write-up is already above under its own entry, which
    // says more about it than the mirror's row ever could.
    .filter((row) => !seen.has(normalizeTitle(row.name)))
    .map((row) => ({
      key: `s-${row.id}`,
      score: row.pickScore ?? 0,
      game: storeRowAsGame(row),
      reason: row.reason,
      row,
    }));
  return [...written, ...fromStore].sort((a, b) => b.score - a.score);
}

function GeniusPanel({
  picks,
  mirror,
  newOnly,
  openedAt,
  unseenAnswers,
  answered,
  onTune,
  onSheet,
  characterTitle,
  onRefresh,
  ratings,
  saved,
  byTitle,
  storeRowCache,
  curatedByName,
  onRate,
  onOpenCurated,
  onOpenStore,
}) {
  const merged = useMemo(
    () => mergeGeniusPicks({ picks, mirror, newOnly, openedAt, storeRowCache }),
    [picks, mirror, newOnly, openedAt, storeRowCache],
  );

  return (
    <>
      {/* The list holds still while it is being read, so anything answered
          since it was built is waiting here rather than quietly rearranging
          the page. */}
      {unseenAnswers > 0 && (
        <button
          type="button"
          onClick={onRefresh}
          className="mb-3 inline-flex h-9 items-center gap-2 rounded-full bg-indigo-600 px-3.5 text-xs font-semibold text-white sm:h-7 transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-500"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {unseenAnswers === 1
            ? 'Work the list out again with your answer'
            : `Work the list out again with your ${unseenAnswers} answers`}
        </button>
      )}

      {/* Beside the count, because this is where a reader decides the list
          is not quite right about them. */}
      <div className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onTune}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-indigo-50 dark:bg-indigo-950/50 px-3.5 text-xs font-semibold sm:h-7 text-indigo-700 dark:text-indigo-300 transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {answered > 0
            ? `Tune your picks · ${answered} ${answered === 1 ? 'answer' : 'answers'}`
            : 'Tune your picks with a few questions'}
        </button>
        {/* What the app thinks it knows about you, which is the other half
            of the same question and the place the quests live. */}
        <button
          type="button"
          onClick={onSheet}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 px-3.5 text-xs font-semibold sm:h-7 text-slate-600 dark:text-slate-300 transition-transform duration-200 ease-spring active:scale-95 hover:bg-slate-200"
        >
          <Gamepad2 className="h-3.5 w-3.5" />
          {characterTitle}
        </button>
      </div>

      <p className="mb-3 text-xs font-medium text-slate-400 dark:text-slate-500">
        {mirror.status === 'loading'
          ? `${picks.length} from your catalog, still ranking the rest of the store…`
          : mirror.status === 'error'
            ? `${picks.length} from your catalog. The rest of the store could not be reached.`
            : newOnly
              ? `${merged.length} picks, out in the last ninety days.`
              : `${merged.length} picks, from across the whole store.`}
      </p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
        {merged.map((entry) => {
          const twin = entry.row ? curatedByName.get(entry.row.name?.toLowerCase()) : null;
          const id = twin ? twin.id : entry.game.id;
          return (
            <GameCard
              key={entry.key}
              game={entry.game}
              // Written-up games carry no price of their own; the live feed
              // is keyed by title. Reading storeLive off them meant every
              // pick in this tab sat on the loading shimmer for good.
              /*
               * Three places a price can come from, and a card needs
               * whichever it has. A store row carries its own; a write-up is
               * priced by title from the live feed; and a store row that
               * reached the written half carries neither until its row is
               * turned back into one, which is why the cards resurrected
               * above went on shimmering after they started opening.
               */
              live={
                entry.game.storeLive ??
                byTitle.get(entry.game.title) ??
                (entry.row ? storeRowAsLive(entry.row) : null)
              }
              reason={entry.reason}
              wishlisted={saved.wishlist.has(id)}
              owned={saved.library.has(id)}
              verdict={ratings.get(id)}
              onRate={(value) => onRate(entry.row, twin, value, id)}
              onToggleWishlist={() => saved.toggle(entry.row, twin ?? (entry.row ? null : entry.game), 'wishlist')}
              onOpen={() =>
                entry.row && !twin ? onOpenStore(entry.row) : onOpenCurated(twin ? twin.id : entry.game.id)
              }
            />
          );
        })}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Store mirror
 * ------------------------------------------------------------------ */

/**
 * The long tail behind the curated catalog: everything the store itself lists,
 * as the store lists it. These cards deliberately look different from the
 * hand-picked ones — no kid-friendly verdict, no representation note, no
 * description — because nobody has read these games, only indexed them.
 */
/**
 * A game from the store mirror, opened.
 *
 * The mirror's index only holds enough for a card, so the rest — the
 * description, the screenshots, the trailer, the live price and the drop
 * prediction — is read from the store the moment you open one. The card you
 * tapped is shown immediately and fills in around itself, so this never
 * starts as a blank sheet.
 *
 * Most of what used to be curated-only now arrives here too, because it
 * turned out to be derivable rather than written: the age rating and its
 * descriptors come from the store's own rating block, and the player score
 * and the pros and cons are counted from Steam's review corpus once the
 * nightly matcher has tied this game to its Steam listing. A game with no
 * Steam release simply has none, which is the honest answer.
 *
 * What it still does not claim is the representation note, because that is
 * a judgement somebody has to make and sign, not a fact to be read off a
 * page. Those exist only where one has been written.
 */
function StoreGameModal({
  game,
  region,
  wishlisted,
  owned,
  verdict,
  onRate,
  dealWatched,
  alertsArmed,
  onToggleDealAlert,
  onOpenAlerts,
  onToggleWishlist,
  onToggleOwned,
  onSearchPublisher,
  onClose,
}) {
  const [detail, setDetail] = useState(null);
  const [status, setStatus] = useState('loading');
  const [shot, setShot] = useState(null);
  const [expanded, setExpanded] = useState(false);
  // Joined once so the fetch effect depends on a stable string, not an array
  // that is a new object on every render.
  const genreList = (game.genres ?? []).join(',');

  useEffect(() => {
    let live = true;
    // Fetching the listing on open is the point of this effect.
    // eslint-disable-next-line react/set-state-in-effect
    setStatus('loading');
    fetch(
      `/api/concept?id=${game.id}&cc=${region}&genres=${encodeURIComponent(genreList)}` +
        (game.steamAppId ? `&steam=${game.steamAppId}` : ''),
    )
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('failed'))))
      .then((payload) => {
        if (!live) return;
        setDetail(payload);
        setStatus('ready');
      })
      .catch(() => {
        if (live) setStatus('error');
      });
    return () => {
      live = false;
    };
  }, [game.id, region, genreList, game.steamAppId]);

  // Some store descriptions open with the tagline verbatim, and the tagline
  // is already on screen a few lines above: OneShot printed "The World Knows
  // You Exist." twice, once as the tagline and once as the first sentence of
  // its own description. One in twelve games checked did this. Dropping the
  // repeat is better than dropping the tagline, which is usually the better
  // line of the two and is what the card has room for.
  const description = useMemo(() => {
    const text = (detail?.description ?? '').trim();
    const tagline = (detail?.tagline ?? '').trim();
    if (!text || !tagline) return text;
    if (!text.toLowerCase().startsWith(tagline.toLowerCase())) return text;
    const rest = text.slice(tagline.length).trim();
    // Only when something is left: a description that is nothing but the
    // tagline should still say something rather than going blank.
    return rest.length > 0 ? rest : text;
  }, [detail?.description, detail?.tagline]);

  const art = detail?.art ?? game.art;
  const screenshots = detail?.screenshots ?? [];
  const hero = shot ?? art;
  const stars = detail?.stars ?? game.stars;
  const votes = detail?.votes ?? game.votes;
  const release = detail?.releaseDate ?? game.release;
  const ageRating = detail?.ageRating ?? game.ageRating ?? null;

  // PricePanel and PredictionPanel are the catalog's, and take the same shapes.
  const asGame = { title: game.name, psnStorePath: `concept/${game.id}` };
  const asLive = detail ? { price: detail.price, prediction: detail.prediction, history: null } : null;

  return (
    <ModalSheet labelledBy="store-modal-title" onClose={onClose}>
      <div className="relative aspect-video w-full bg-slate-900">
        {detail?.trailer && !shot ? (
          <video
            src={detail.trailer}
            poster={atWidth(art, 1280) ?? undefined}
            controls
            // Nothing is fetched until play is pressed: these files run to
            // tens of megabytes and the poster holds the stage until then.
            preload="none"
            playsInline
            className="h-full w-full bg-black object-contain"
          />
        ) : hero ? (
          <img
            src={atWidth(hero, 1280)}
            alt={`Key art for ${game.name}`}
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
            className="h-full w-full object-cover"
          />
        ) : null}
      </div>

      {/*
        Every image here is asked for at the size it is drawn at. The store
        serves screenshots around 900KB each, and this strip puts nine of them
        in 96x56 buttons: opening one game used to pull 15MB of imagery before
        the reader had done anything at all.
      */}
      {screenshots.length > 0 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto bg-slate-50 dark:bg-slate-950 p-2">
          {[...(art ? [art] : []), ...screenshots].map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setShot(src === art ? null : src)}
              className={`h-14 w-24 shrink-0 overflow-hidden rounded-md ring-1 transition-transform hover:scale-105 ${
                (shot ?? art) === src ? 'ring-2 ring-indigo-500' : 'ring-slate-200 dark:ring-slate-700'
              }`}
            >
              <img
                src={atWidth(src, 256)}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}

      <div className="p-6 sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <h2 id="store-modal-title" className="text-2xl font-bold text-slate-900 dark:text-slate-50 sm:pr-6">
            {game.name}
          </h2>
          <div className="flex shrink-0 items-center gap-2 sm:gap-1">
            <WishlistButton wishlisted={wishlisted} onToggle={onToggleWishlist} withLabel />
            <OwnedButton owned={owned} onToggle={onToggleOwned} withLabel />
            {onRate && <Verdict verdict={verdict} size="sm" onRate={onRate} />}
          </div>
        </div>

        {detail?.tagline && (
          <p className="mt-2 text-sm font-medium text-slate-500 dark:text-slate-400">{detail.tagline}</p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {/* Two different things, kept visibly apart: PlayStation's stars out
              of five, and the share of Steam reviewers who liked it. */}
          <RatingChips ratings={detail?.ratings} size="lg" />
          {stars > 0 && (
            <span
              title={`${(votes ?? 0).toLocaleString()} PlayStation ratings`}
              className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-sm font-semibold text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-600/20"
            >
              <Star className="h-3.5 w-3.5 fill-current" />
              {stars.toFixed(1)}
              <span className="font-normal opacity-70">
                {(votes ?? 0).toLocaleString()} ratings
              </span>
            </span>
          )}
          {(game.platforms ?? []).map((platform) => (
            <span
              key={platform}
              className="rounded-md bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-sm font-semibold text-slate-600 dark:text-slate-300"
            >
              {platform}
            </span>
          ))}
          {(game.genres ?? []).map((genre) => (
            <span
              key={genre}
              className="rounded-md bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 text-sm font-semibold text-indigo-700 dark:text-indigo-300"
            >
              {genre}
            </span>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          {[
            // The studio first: it is the one people name. PlayStation
            // publishes a developer nowhere, so this is read from the
            // page's own copy or from the baked set, and is simply absent
            // when neither knows rather than guessed at.
            ['Developer', detail?.developer ?? game.developer],
            ['Publisher', detail?.publisher ?? game.publisher],
            ['Released', release ? new Date(release).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : null],
          ]
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {label}
                </span>
                {/* Both studios are facts that are also questions: having
                    found one Bethesda game, or one Naughty Dog game, the
                    next thing somebody wants is the rest of them. */}
                {label !== 'Released' && onSearchPublisher ? (
                  <button
                    type="button"
                    onClick={() => onSearchPublisher(value)}
                    className="text-left font-medium text-indigo-700 dark:text-indigo-300 underline decoration-dotted underline-offset-4 hover:decoration-solid"
                  >
                    {value}
                  </button>
                ) : (
                  <span className="font-medium text-slate-800 dark:text-slate-100">{value}</span>
                )}
              </div>
            ))}
        </div>

        {detail?.ratings && (
          <div className="mt-5">
            <ProsAndCons ratings={detail.ratings} />
          </div>
        )}

        {ageRating && (
          <div className="mt-5">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Rated
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <AgeBadge ageRating={ageRating} size="lg" />
              {/* The board's own descriptors, quoted. This is the whole
                  reason the badge can be trusted: it is not a guess from the
                  genre, it is what the rating was issued on. */}
              {[...ageRating.descriptors, ...(ageRating.interactive ?? [])].map((entry) => (
                <span
                  key={entry}
                  className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                >
                  {entry}
                </span>
              ))}
            </div>
          </div>
        )}

        {status === 'loading' && !detail && (
          <p className="mt-6 flex items-center gap-2 text-sm text-slate-400 dark:text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Reading the store listing...
          </p>
        )}

        {description && (
          <div className="mt-5">
            {/* Store copy runs to marketing-page length — several screens of
                bullet points on a phone. It opens clamped, with the rest one
                tap away. */}
            <p
              className={`whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-200 ${
                expanded ? '' : 'line-clamp-5'
              }`}
            >
              {description}
            </p>
            {description.length > 320 && (
              <button
                type="button"
                onClick={() => setExpanded((open) => !open)}
                className="mt-1 text-sm font-medium text-indigo-600 dark:text-indigo-300 hover:underline"
              >
                {expanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        )}

        <PricePanel game={asGame} live={asLive} />
        {/* The nightly job reads a price for every watched store game from
            its concept page, so this promises nothing it cannot keep. What it
            cannot say is that a drop is the lowest ever: only catalog games
            have their prices recorded night after night. */}
        <DealAlertRow
          watching={dealWatched}
          live={asLive}
          armed={alertsArmed}
          onToggle={onToggleDealAlert}
          onSetUp={onOpenAlerts}
        />
        <PredictionPanel live={asLive} />

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <a
            href={reviewSearchLink(game.name)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 font-medium text-white transition-transform duration-200 ease-spring hover:bg-rose-700 active:scale-95"
          >
            <CirclePlay className="h-4 w-4" />
            Reviews
          </a>
          <a
            href={trailerSearchLink(game.name)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 font-medium text-white transition-transform duration-200 ease-spring hover:bg-slate-800 active:scale-95"
          >
            <CirclePlay className="h-4 w-4" />
            Gameplay
          </a>
          <a
            href={detail?.storeUrl ?? `https://store.playstation.com/en-us/concept/${game.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 font-medium text-white transition-transform duration-200 ease-spring hover:bg-indigo-700 active:scale-95"
          >
            <ExternalLink className="h-4 w-4" />
            PS Store
          </a>
        </div>

        <GameNews title={game.name} />

        <p className="mt-8 border-t border-slate-100 dark:border-slate-800 pt-4 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
          Indexed from the PlayStation Store. The rating is PlayStation's own, from{' '}
          {(votes ?? 0).toLocaleString()} players. This game is not one of the hand-reviewed
          entries, so there is no kid-friendly verdict or representation note on it.
        </p>
      </div>
    </ModalSheet>
  );
}

/**
 * A store row wearing the catalog's shape.
 *
 * The mirror publishes nine facts and the catalog carries fifteen, so the six
 * that are hand-made come back empty rather than invented, and `coverage`
 * records which kind of row this is. Every card in the app reads these field
 * names, which is the whole point: one card, not two of them drifting apart.
 *
 * The id is namespaced because concept ids and catalog ids are different
 * numbering schemes, and an accidental collision would heart the wrong game.
 */
/**
 * An upcoming release in the mirror's shape.
 *
 * Both come from the same place: a PlayStation Store concept id. The upcoming
 * endpoint simply names its fields differently. Normalising here means one
 * adapter, one key namespace and one saved cache rather than three of each,
 * and a game you saved before release stays the same game afterwards.
 */
function upcomingAsStoreRow(row) {
  return {
    id: row.id,
    name: row.title,
    release: row.releaseDate,
    platforms: row.platforms,
    genres: row.genres,
    publisher: row.publisher,
    price: row.price,
    stars: row.stars,
    votes: row.votes,
    art: row.art,
    steamAppId: row.steamAppId ?? null,
  };
}

function storeRowAsGame(row, coverage = 'store') {
  return {
    id: `store:${row.id}`,
    storeId: row.id,
    title: row.name,
    genre: (row.genres ?? [])[0] ?? null,
    // The catalog's platform field is one of PS4 or PS5 and the "show PS5
    // only titles" filter compares against it, so a joined list would read as
    // neither and quietly escape the filter.
    platform: (row.platforms ?? []).length === 1 && row.platforms[0] === 'PS5' ? 'PS5' : 'PS4',
    publisher: row.publisher ?? null,
    releaseDate: row.release ?? null,
    stars: row.stars ?? null,
    votes: row.votes ?? null,
    coverage,
    // None of this is knowable from the mirror, and guessing it is how a
    // store row would start pretending to be a curated one.
    artStyle: null,
    protagonist: null,
    tags: [],
    representation: [],
    // Present on upcoming rows and on mirror rows swept since ratings were
    // read; absent on older ones, where null means "not known" rather than
    // "fine for children", which is why the kid filter excludes it.
    ageRating: row.ageRating ?? null,
    ratings: null,
    description: null,
    // Known once the nightly matcher has tied this concept to a Steam
    // listing, which is what lets the store view show a player score and the
    // pros and cons counted from it.
    steamAppId: row.steamAppId ?? null,
    ps5Upgrade: null,
    // Carried on the row itself: a saved store game is not in the live price
    // feed, which is keyed by catalog title, so without this its card would
    // sit on the loading shimmer for ever.
    storeLive: storeRowAsLive(row),
    // The row this was built from, so a card can open the store view for it
    // and hearting it can cache it without having to find it again.
    raw: row,
    // The catalog's search index is built once from games.json and cannot
    // know about these, so each row brings its own.
    searchRow: {
      title: indexText(row.name ?? ''),
      meta: indexText([...(row.genres ?? []), row.publisher ?? ''].join(' ')),
    },
  };
}

/**
 * The live-data shape a card expects, built from the row itself.
 *
 * Store rows carry their own art and price, so they never wait on the live
 * endpoint the catalog uses. `ratings` stays null deliberately: PlayStation's
 * stars run to five and are often five-from-one-vote, and dropping them into
 * the slot that holds Metacritic's hundred would read as a perfect score.
 */
function storeRowAsLive(row) {
  return {
    heroImage: row.art ?? null,
    price: row.price
      ? {
          finalFormatted: row.price,
          discountPercent: 0,
          // Same shape the live price read produces, so the card's PS Plus
          // badge works for a store row without knowing where it came from.
          // No tier: the catalog page says a game is included, not which
          // tier covers it, and inventing one would be worse than omitting.
          plus: row.plusIncluded ? { included: true, tier: row.plusTier ?? null } : undefined,
        }
      : null,
    ratings: null,
  };
}

/** Query state for the mirror, kept out of the component that renders it. */
function useStoreSearch({ active, q, genre, sort, platform = '', plusOnly = false, familyOnly = false, audience = 'all', noPurchases = false, newOnly = false }) {
  const [state, setState] = useState({ status: 'idle', games: [], total: 0, page: 0 });
  const request = useRef(0);
  // Everything that decides which games belong in the list, as against which
  // of them match what has been typed.
  const shape = `${genre}|${sort}|${platform}|${plusOnly}|${familyOnly}|${audience}|${noPurchases}|${newOnly}`;
  const lastShape = useRef(shape);

  useEffect(() => {
    if (!active) return undefined;
    const run = ++request.current;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (genre) params.set('genre', genre);
    if (sort) params.set('sort', sort);
    if (platform) params.set('platform', platform);
    if (plusOnly) params.set('plus', '1');
    if (familyOnly) params.set('family', '1');
    if (audience && audience !== 'all') params.set('audience', audience);
    if (noPurchases) params.set('nopurchases', '1');
    if (newOnly) params.set('new', '1');

    // Rows are kept while a query narrows, because a list shrinking under the
    // typing is the answer arriving. Changing a filter is not that: the old
    // rows are not a stale version of the answer, they are the wrong answer.
    // Tapping PS Plus left the unfiltered library on screen for as long as the
    // request took, so games that are not on PS Plus sat under the PS Plus
    // chip, which is exactly what the chip promises they are not.
    const shapeChanged = lastShape.current !== shape;
    lastShape.current = shape;

    // eslint-disable-next-line react/set-state-in-effect
    setState((previous) =>
      shapeChanged
        ? { status: 'loading', games: [], total: 0, page: 0 }
        : { ...previous, status: 'loading' },
    );
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/store?${params}`);
        if (!response.ok) throw new Error(String(response.status));
        const payload = await response.json();
        if (request.current !== run) return;
        setState({ status: 'ready', games: payload.games, total: payload.total, page: 0 });
      } catch {
        if (request.current === run) setState({ status: 'error', games: [], total: 0, page: 0 });
      }
    }, q ? 220 : 0);

    return () => clearTimeout(timer);
  }, [active, q, genre, sort, platform, plusOnly, familyOnly, audience, noPurchases, newOnly, shape]);

  const more = useCallback(async () => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (genre) params.set('genre', genre);
    if (sort) params.set('sort', sort);
    if (platform) params.set('platform', platform);
    if (plusOnly) params.set('plus', '1');
    if (familyOnly) params.set('family', '1');
    if (audience && audience !== 'all') params.set('audience', audience);
    if (noPurchases) params.set('nopurchases', '1');
    if (newOnly) params.set('new', '1');
    params.set('page', String(state.page + 1));
    try {
      const response = await fetch(`/api/store?${params}`);
      const payload = await response.json();
      setState((previous) => ({
        ...previous,
        games: [...previous.games, ...payload.games],
        page: payload.page,
      }));
    } catch {
      // A failed "load more" leaves what is already on screen alone.
    }
  }, [q, genre, sort, platform, plusOnly, familyOnly, audience, noPurchases, newOnly, state.page]);

  return { ...state, more };
}

/**
 * The "Whole store" view. Browsing sorts by PlayStation's own star rating,
 * weighted down until enough people have voted, so the top is genuinely
 * well-liked rather than one five-star review.
 */
/**
 * The whole store as a feed, so the view switch means the same thing here as
 * it does anywhere else.
 */
/**
 * What PlayStation Plus is giving away right now.
 *
 * The scan answers "is this in the catalog", which is a different question
 * from "what is free this month". The monthly games are claimed and kept, and
 * nothing on a game's store page marks them, so they come from the blog post
 * that announces them. Shown only when that post could actually be read: a
 * panel whose whole job is to say "this one is free" has no business guessing.
 */
function PlusThisMonth({ now, onSearch, portal = false }) {
  const monthly = now?.monthly;
  const catalog = now?.catalog;
  if (!monthly && !catalog) return null;

  // Each name searches for itself. Being told a game is free and left to
  // retype its name is a strange place to stop, and the mirror has a page for
  // most of them.
  const row = (entry, label, tone) => {
    if (!entry) return null;
    return (
      <div className="min-w-0">
        <p className={`text-[11px] font-bold uppercase tracking-wide ${tone}`}>
          {label} · {entry.month}
        </p>
        <p className="mt-1 text-sm font-semibold leading-snug text-slate-900 dark:text-white">
          {entry.games.map((name, index) => (
            <Fragment key={name}>
              {index > 0 && <span className="text-slate-400 dark:text-slate-500"> · </span>}
              {onSearch ? (
                <button
                  type="button"
                  onClick={() => onSearch(name)}
                  /*
                   * Padding cancelled by an equal negative margin: the hit
                   * area grows to something a thumb can find while the
                   * sentence these sit inside does not move a pixel. Giving
                   * them a height instead would turn a flowing line of game
                   * names into a column of blocks.
                   */
                  className="-my-2.5 py-2.5 text-left underline decoration-dotted underline-offset-4 hover:decoration-solid"
                >
                  {name}
                </button>
              ) : (
                name
              )}
            </Fragment>
          ))}
        </p>
      </div>
    );
  };

  const link = monthly?.link ?? catalog?.link;

  return (
    <div className="mb-3 rounded-2xl bg-gradient-to-br from-indigo-50 to-violet-50 p-4 ring-1 ring-indigo-100 dark:from-indigo-950/50 dark:to-violet-950/40 dark:ring-indigo-900/60">
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-300" />
        <div className="min-w-0 flex-1 space-y-3">
          {row(monthly, 'Yours to claim this month', 'text-indigo-600 dark:text-indigo-300')}
          {row(catalog, 'Just added to the catalog', 'text-violet-600 dark:text-violet-300')}
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className="-my-2.5 inline-flex items-center gap-1 py-2.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
            >
              PlayStation Blog <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {/*
            * The one caveat this panel needs on a Portal.
            *
            * The shelf under it promises there is nothing to buy and nothing
            * to install, and the monthly games sit above that line while not
            * all of them stream: December's Amnesia: The Bunker is a PS4
            * game. Saying which would mean naming platforms for three titles
            * that arrive as text from a blog post, two of which are not in
            * the mirror at all, and unknown is not a yes anywhere else here.
            * Not dropped either, because claiming is still worth doing: a
            * claimed game is kept for good whatever you play it on.
            *
            * Inside this column, not beside it. The first version of this
            * was a sibling of the column in a flex row, so it took a share
            * of the width and squeezed the headings down to one word per
            * line, with the caveat printed across them.
            */}
          {portal && (
            <p className="text-[11px] leading-relaxed text-indigo-700/80 dark:text-indigo-300/80">
              Claiming these keeps them for good, but not all of them stream to a Portal.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function StoreFeed({ query, curatedFirst = [], curatedReason, curatedByName, saved, platform = '', plusOnly = false, familyOnly = false, audience = 'all', noPurchases = false, newOnly = false, muted, onToggleMuted, onOpenCurated, onOpenStore }) {
  const results = useStoreSearch({ active: true, q: query, genre: '', sort: 'rating', platform, plusOnly, familyOnly, audience, noPurchases, newOnly });
  const [sentinel, setSentinel] = useState(null);
  const loadMore = results.more;
  const hasMore = results.games.length < results.total;

  useEffect(() => {
    if (!sentinel || !hasMore) return undefined;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && loadMore(), {
      rootMargin: '150% 0px',
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel, hasMore, loadMore]);

  if (results.status === 'loading' && results.games.length === 0) {
    return <PanelMessage icon={Loader2} spin label="Searching the store index..." />;
  }
  if (results.games.length === 0 && curatedFirst.length === 0) {
    return <PanelMessage icon={Search} label="Nothing in the index matches that." />;
  }

  return (
    <>
      {/* Written-up games the mirror has no page for, first. */}
      {curatedFirst.map((game) => (
        <FeedSlide
          key={`curated-${game.id}`}
          game={game}
          live={game.storeLive}
          reason={game.curatedReason ?? curatedReason}
          wishlisted={saved.wishlist.has(game.id)}
          verdict={saved.ratings?.get(game.id)}
          onRate={saved.rate ? (value) => saved.rate(null, game, value) : undefined}
          muted={muted}
          onToggleMuted={onToggleMuted}
          onToggleWishlist={() => saved.toggle(null, game, 'wishlist')}
          onOpen={() => onOpenCurated(game.id)}
        />
      ))}
      {results.games
        .filter((row) => !saved.hidden.has(storeKey(row)))
        .filter((row) => !curatedFirst.some((game) => game.title === row.name))
        .map((row) => {
          const twin = curatedByName.get(row.name?.toLowerCase());
          const game = storeRowAsGame(row);
          const key = twin ? twin.id : game.id;
          return (
            <FeedSlide
              key={game.id}
              game={game}
              live={game.storeLive}
              reason={twin ? 'In your catalog, with the full write-up' : undefined}
              wishlisted={saved.wishlist.has(key)}
              verdict={saved.ratings?.get(key)}
              onRate={saved.rate ? (value) => saved.rate(row, twin, value) : undefined}
              muted={muted}
              onToggleMuted={onToggleMuted}
              onToggleWishlist={() => saved.toggle(row, twin, 'wishlist')}
              onOpen={() => (twin ? onOpenCurated(twin.id) : onOpenStore(row))}
            />
          );
        })}
      {hasMore && <div ref={setSentinel} aria-hidden="true" className="h-px" />}
    </>
  );
}

function StorePanel({ query, curatedFirst = [], curatedReason, curatedByName, saved, platform = '', plusOnly = false, familyOnly = false, audience = 'all', noPurchases = false, newOnly = false, onOpenCurated, onOpenStore, onSearch }) {
  const [genre, setGenre] = useState('');
  const [sort, setSort] = useState('rating');
  const [facets, setFacets] = useState({ genres: [], size: 0 });

  useEffect(() => {
    let live = true;
    fetch('/api/store?facets=1')
      .then((response) => response.json())
      .then((payload) => {
        if (live) setFacets(payload);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const results = useStoreSearch({ active: true, q: query, genre, sort, platform, plusOnly, familyOnly, audience, noPurchases, newOnly });

  /** Settled on nothing, as opposed to not having answered yet. */
  const nothingFound =
    results.status !== 'loading' && results.games.length === 0 && curatedFirst.length === 0;

  /**
   * The studio this search turned out to be about, if it was about one.
   *
   * Worked out from the answer rather than asked for separately: when
   * every game that came back has the same publisher and that publisher
   * is what was typed, saying so is the difference between a list of
   * eleven games and an answer to the question.
   *
   * Deliberately silent when the results are mixed. "Capcom" returns
   * Capcom Arcade Stadium alongside everything else Capcom published, and
   * a header is only worth it when it is true of the whole list.
   */
  const publisherSearched = useMemo(() => {
    const typed = query.trim();
    if (typed.length < 3 || results.games.length === 0) return null;
    const first = results.games[0]?.publisher;
    if (!first) return null;
    if (!results.games.every((game) => game.publisher === first)) return null;
    return fold(first).includes(fold(typed)) ? first : null;
  }, [query, results.games]);

  // Ask for the next page a screen and a half early, so the end of the list is
  // never actually reached. A callback ref because the sentinel only exists
  // while there is more to load.
  /*
   * The store rows that actually reach the grid, as one list.
   *
   * Two filters used to sit inline on the map: hidden games, and rows the
   * written-up results above already cover. Both took games off the screen
   * and neither took them off the count, so searching "hollow knight" said
   * three matches over two cards. Counting from the same list that is
   * rendered is the only way those two stay in step.
   */
  const shownStore = useMemo(
    () =>
      results.games
        .filter((row) => !saved.hidden.has(storeKey(row)))
        .filter((row) => !curatedFirst.some((game) => game.title === row.name)),
    [results.games, saved.hidden, curatedFirst],
  );
  /*
   * Only the duplicates on the pages fetched so far can be known about, so
   * the total is corrected by those rather than guessed at for the pages
   * nobody has scrolled to.
   */
  const matchCount =
    Math.max(0, results.total - (results.games.length - shownStore.length)) + curatedFirst.length;

  const [moreSentinel, setMoreSentinel] = useState(null);
  const loadMore = results.more;
  const hasMore = results.games.length < results.total;
  useEffect(() => {
    if (!moreSentinel || !hasMore) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadMore();
      },
      { rootMargin: '150% 0px' },
    );
    observer.observe(moreSentinel);
    return () => observer.disconnect();
  }, [moreSentinel, hasMore, loadMore]);

  return (
    <>
      {plusOnly && (
        <PlusThisMonth now={facets.plusNow} onSearch={onSearch} portal={platform === 'PS5'} />
      )}
      <p className="mb-3 text-xs font-medium text-slate-400 dark:text-slate-500">
        {plusOnly ? (
          <>
            {(results.total + curatedFirst.length).toLocaleString()}{' '}
            {/*
              * Said differently to somebody who cannot buy a disc.
              *
              * "Covered by your subscription" is the useful fact for most
              * readers. For one playing on a Portal it is only half of it:
              * the other half is that these are the games they can start
              * without buying anything first, which is the whole question
              * they opened the app to ask.
              *
              * Today nothing but a Portal asks the mirror for PS5 rows, so
              * the platform is the signal. If that stops being true this
              * needs its own prop rather than a guess.
              */}
            {platform === 'PS5'
              ? 'included with your Plus and streamable to a Portal, so there is nothing to buy and nothing to install.'
              : `covered so far · ${COLLECTION_BLURBS.plus}`}
          </>
        ) : publisherSearched ? (
          <>
            {results.total.toLocaleString()}{' '}
            {results.total === 1 ? 'game' : 'games'} published by{' '}
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {publisherSearched}
            </span>
          </>
        ) : query ? (
          /*
           * While searching, what is on screen rather than what the mirror
           * holds.
           *
           * "N of 9,222 games indexed" is the right line for browsing the
           * store and the wrong one for a search, because the written-up
           * games listed above these results are not in that index and were
           * not in that N. Searching "pixel art" put twenty-four games on
           * screen under a line reading "0 of 9,222", which reads as the app
           * contradicting itself.
           *
           * A count is only honest once the store has answered, though, and
           * the first version of this line was not careful about that: a
           * request that failed or timed out reported "0 matches, catalog
           * and store", which is a confident statement that the thing does
           * not exist, made at exactly the moment the app does not know. On
           * a dropped connection a search for a game that is certainly there
           * read as the game not being there. Saying nothing about a number
           * the app has not got is the whole fix.
           */
          results.status === 'error' ? (
            'The store could not be reached, so these are the written-up games only.'
          ) : results.status !== 'ready' ? (
            `Searching for ${query}…`
          ) : (
            <>
              {matchCount.toLocaleString()} {matchCount === 1 ? 'match' : 'matches'}, catalog and
              store
            </>
          )
        ) : (
          <>
            {results.total.toLocaleString()} of {facets.size.toLocaleString()} games indexed ·{' '}
            {COLLECTION_BLURBS.all}
          </>
        )}
      </p>

      {/*
        * Sorting and genre chips are for picking through a list. With no
        * list they are two dozen buttons between the search box and the
        * only thing on the page that answers the question.
        *
        * Searching "hozy" did find it, on PC, and said so, under "Best
        * rated, Newest, Any genre, Action 2924, Adventure 2500" and twenty
        * more. Reported as the game not being there at all, which is what
        * an answer below the fold is.
        */}
      {/*
        * Tall enough for a thumb.
        *
        * These rendered at 24px, roughly half what a finger needs, and that
        * is fine with a mouse so it never showed up: every sweep of this app
        * had been run in a browser reporting itself as a pointer device,
        * which is also the layout it was then being shown. Twenty-six fiddly
        * targets on the busiest shelf in the app, and thirty-four on PS Plus.
        *
        * Back to the compact size on a pointer, where small is correct.
        */}
      {!(nothingFound && query) && (
      <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-0.5">
        {[
          ['rating', 'Best rated'],
          ['new', 'Newest'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setSort(value)}
            aria-pressed={sort === value}
            className={`h-9 shrink-0 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
              sort === value
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
        <span className="w-px shrink-0 self-stretch bg-slate-200 dark:bg-slate-700" />
        <button
          type="button"
          onClick={() => setGenre('')}
          aria-pressed={genre === ''}
          className={`h-9 shrink-0 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
            genre === '' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
          }`}
        >
          Any genre
        </button>
        {facets.genres.slice(0, 24).map((entry) => (
          <button
            key={entry.genre}
            type="button"
            onClick={() => setGenre(entry.genre === genre ? '' : entry.genre)}
            aria-pressed={genre === entry.genre}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
              genre === entry.genre
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {entry.genre}
            <span className={genre === entry.genre ? 'text-white/60' : 'text-slate-400 dark:text-slate-500'}>
              {entry.count}
            </span>
          </button>
        ))}
      </div>
      )}

      {results.status === 'loading' && results.games.length === 0 && curatedFirst.length === 0 ? (
        <PanelMessage icon={Loader2} spin label="Searching the store index..." />
      ) : results.games.length === 0 && curatedFirst.length === 0 ? (
        <PanelMessage
          icon={Search}
          label={
            results.status === 'error'
              ? 'The store index is not answering right now.'
              : 'Nothing in the index matches that.'
          }
          /*
           * The mirror is 8,885 games and the store is bigger, so a game can
           * be real and absent from here: Hunt: Showdown 1896 was October's
           * monthly game and has no page in the index at all. Being told a
           * game is free and then shown an empty screen is a dead end, and
           * the store is where it gets claimed anyway.
           */
          action={
            query && results.status !== 'error'
              ? {
                  label: 'Look on the PlayStation Store',
                  onClick: () =>
                    window.open(
                      `https://store.playstation.com/en-us/search/${encodeURIComponent(query)}`,
                      '_blank',
                      'noopener,noreferrer',
                    ),
                }
              : undefined
          }
        >
          {/* The mirror is a PlayStation index, so the honest next answer to
              a game it has never heard of is where the game actually is. */}
          {query && results.status !== 'error' && (
            <Elsewhere query={query} onOpenStore={onOpenStore} />
          )}
        </PanelMessage>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
            {/* Written-up games the mirror cannot answer for, first. */}
            {curatedFirst.map((game) => (
              <GameCard
                key={`curated-${game.id}`}
                game={game}
                live={game.storeLive}
                reason={game.curatedReason ?? curatedReason}
                wishlisted={saved.wishlist.has(game.id)}
                owned={saved.library.has(game.id)}
                onToggleWishlist={() => saved.toggle(null, game, 'wishlist')}
                onOpen={() => onOpenCurated(game.id)}
              />
            ))}
            {shownStore
              .map((row) => {
                const twin = curatedByName.get(row.name?.toLowerCase());
                const game = storeRowAsGame(row);
                const key = twin ? twin.id : game.id;
                return (
                  <GameCard
                    key={game.id}
                    game={game}
                    live={game.storeLive}
                    reason={twin ? 'In your catalog, with the full write-up' : undefined}
                    wishlisted={saved.wishlist.has(key)}
                    owned={saved.library.has(key)}
                    onToggleWishlist={() => saved.toggle(row, twin, 'wishlist')}
                    onOpen={() => (twin ? onOpenCurated(twin.id) : onOpenStore(row))}
                  />
                );
              })}
          </div>

          {/* The rest of the app grows its lists as you reach them; this was
              the one place that stopped and asked you to press a button. */}
          {results.games.length < results.total && (
            <div ref={setMoreSentinel} className="mt-6 flex justify-center py-4">
              <Loader2 className="h-5 w-5 animate-spin text-slate-300 dark:text-slate-600" />
            </div>
          )}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Briefing: news + release calendar
 * ------------------------------------------------------------------ */

/**
 * Both panels fetch on first open rather than on mount — nobody should pay for
 * seven RSS feeds and a store crawl just to browse the catalog.
 */
function useDeferredEndpoint(url, active) {
  const [state, setState] = useState({ status: 'idle', data: null });
  const started = useRef(false);

  const load = useCallback(
    async (force = false) => {
      if (started.current && !force) return;
      started.current = true;
      setState((previous) => ({ status: 'loading', data: force ? null : previous.data }));
      try {
        const response = await fetch(url, force ? { cache: 'reload' } : undefined);
        if (!response.ok) throw new Error(String(response.status));
        setState({ status: 'ready', data: await response.json() });
      } catch {
        setState({ status: 'error', data: null });
      }
    },
    [url],
  );

  useEffect(() => {
    if (!active) return;
    // Kicking off the first fetch is the point of this effect.
    // eslint-disable-next-line react/set-state-in-effect
    load();
  }, [active, load]);

  return { ...state, reload: () => load(true) };
}

function relativeTime(iso) {
  if (!iso) return '';
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return '';
  if (minutes < 60) return `${Math.max(minutes, 1)}m ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / 1440)}d ago`;
}

/* ------------------------------------------------------------------ *
 * The Goss
 * ------------------------------------------------------------------ */

const READING_KEY = 'readingList';
/**
 * How often this reader opens each voice in the Goss.
 *
 * The one thing the feed can honestly learn from. Opening a story is a real
 * signal and it is the only one there is: nothing here measures how long
 * something stayed on screen or how far it was scrolled, because the app has
 * no truthful way to observe either.
 */
const GOSS_OPENS_KEY = 'gossOpens';

/** The same count, by the sort of thing it was rather than by who said it. */
const GOSS_KIND_OPENS_KEY = 'gossKindOpens';

/** Voices the reader has turned down, which is the other half of saying why. */
const GOSS_MUTED_KEY = 'gossMuted';

/** Storage is a shared, editable space: treat what comes back as hostile. */
const readGossOpens = (key = GOSS_OPENS_KEY) => {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        ([voice, n]) => typeof voice === 'string' && Number.isFinite(n) && n > 0,
      ),
    );
  } catch {
    return {};
  }
};

/** Storage is a shared, editable space: treat what comes back as hostile. */
const readMutedVoices = () => {
  try {
    const rows = JSON.parse(localStorage.getItem(GOSS_MUTED_KEY) ?? '[]');
    if (!Array.isArray(rows)) return new Set();
    return new Set(rows.filter((voice) => typeof voice === 'string' && voice.length > 0));
  } catch {
    return new Set();
  }
};

const GOSS_SEEN_KEY = 'gossSeenAt';
const GOSS_READ_KEY = 'gossRead';

function readOpenedStories() {
  try {
    return parseRead(localStorage.getItem(GOSS_READ_KEY));
  } catch {
    // No storage means every story reads as unread, which is the safe way
    // round: nothing is hidden that has not been seen.
    return [];
  }
}

/**
 * Each kind gets its own colour and its own word, because the whole point of
 * the panel is telling at a glance what sort of thing you are looking at.
 */
const GOSS_KINDS = {
  beef: {
    label: 'Beef',
    icon: Flame,
    pill: 'bg-rose-500 text-white',
    glow: 'from-rose-500/15 dark:from-rose-500/10',
  },
  trailer: {
    label: 'Trailers',
    icon: Clapperboard,
    pill: 'bg-indigo-500 text-white',
    glow: 'from-indigo-500/15 dark:from-indigo-500/10',
  },
  review: {
    label: 'Reviews',
    icon: Star,
    pill: 'bg-amber-500 text-white',
    glow: 'from-amber-500/15 dark:from-amber-500/10',
  },
  pod: {
    label: 'Heard it',
    icon: Mic,
    pill: 'bg-emerald-500 text-white',
    glow: 'from-emerald-500/15 dark:from-emerald-500/10',
  },
  buzz: {
    label: 'Buzz',
    icon: MessageCircle,
    pill: 'bg-sky-500 text-white',
    glow: 'from-sky-500/15 dark:from-sky-500/10',
  },
};

const GOSS_ORDER = ['beef', 'trailer', 'review', 'pod', 'buzz'];

const heatLabel = (heat) =>
  heat >= 1000 ? `${(heat / 1000).toFixed(heat >= 10_000 ? 0 : 1)}k` : String(heat);

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

/**
 * One burst.
 *
 * A post and a headline are not the same object and should not look the same:
 * a post *is* the story, so it gets the author's face and its full text, while
 * a headline is a pointer to one, so it gets the picture and a summary. Both
 * always name who said it, which is the only honest way to carry gossip about
 * real people.
 */
/**
 * The video id out of a watch link, or null for anything that is not one.
 *
 * Every YouTube burst carries its id in the link it already has, so the feed
 * can show a real 16:9 still and play the thing in place without a second
 * request to find out what it is.
 */
function youTubeId(link) {
  // watch?v=, youtu.be/, /shorts/ and /embed/. Shorts matter: 12 of 59 videos
  // in one sample were shorts, and matching only watch links left every one
  // of them as a still with no way to play it.
  const match = /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/)([\w-]{11})(?![\w-])/.exec(link ?? '');
  return match ? match[1] : null;
}

/**
 * The media at the top of a card.
 *
 * 181 of 222 bursts arrive with a picture and the feed was rendering them as
 * 64x96 stamps beside the text, which is a column of headlines with postage
 * on it. The art leads instead, full width and 16:9.
 *
 * Video gets the same treatment plus a play control. Nothing from YouTube
 * loads until it is pressed: the still is a plain image, and only a tap
 * swaps in the player. That keeps a feed of forty videos to forty images
 * rather than forty embeds, and means nothing is handed to YouTube for
 * someone who only scrolled past.
 */
function GossMedia({ burst, videoId, playing, onPlay, onStop }) {
  // maxres is the only still that is natively 16:9; the hqdefault the feed
  // supplies is 4:3 with bars, so it is the fallback rather than the source.
  const [src, setSrc] = useState(
    videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : burst.image,
  );
  const [dead, setDead] = useState(false);
  const frame = useRef(null);

  /*
   * A video stops when you scroll past it.
   *
   * An embed keeps playing wherever it is, so a feed you scroll through
   * leaves its sound behind: the thing you started is still talking three
   * screens up, still streaming, and there is nothing on the page to stop it
   * because the card that owns it is no longer on the page. Leaving the
   * viewport puts the card back to its still, which also releases the player
   * and whatever it was downloading.
   *
   * A quarter visible, so a glance at the top or bottom of the screen does
   * not kill a video you are still watching.
   */
  useEffect(() => {
    if (!playing || !onStop) return undefined;
    const node = frame.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) onStop();
      },
      { threshold: 0.25 },
    );
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [playing, onStop]);

  if (dead) return null;

  if (playing && videoId) {
    return (
      <div ref={frame} className="relative aspect-video w-full bg-black">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`}
          title={burst.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="absolute inset-0 h-full w-full border-0"
        />
      </div>
    );
  }

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => {
          // maxres does not exist for every upload; fall back once, then give
          // up and let the card be text, rather than showing a broken frame.
          if (videoId && src !== burst.image && burst.image) setSrc(burst.image);
          else setDead(true);
        }}
        className="h-full w-full object-cover transition-transform duration-500 ease-swift group-hover:scale-[1.03]"
      />
      {videoId && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent"
          />
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Play ${burst.title}`}
            className="tap absolute inset-0 grid place-items-center transition-transform duration-200 ease-spring active:scale-95"
          >
            <span className="grid h-14 w-14 place-items-center rounded-full bg-white/90 text-slate-900 shadow-lg backdrop-blur transition-all duration-200 group-hover:bg-white">
              <Play className="ml-0.5 h-6 w-6 fill-current" />
            </span>
          </button>
        </>
      )}
    </div>
  );
}

function GossCard({
  burst,
  reason,
  onMore,
  onLess,
  fresh,
  kept,
  onKeep,
  read,
  readLinks,
  onRead,
  playing,
  onPlay,
  onStop,
  onOpenGame,
}) {
  /*
   * Whether this card has been given a "more", so the button can answer.
   *
   * There is deliberately no matching state for "less": muting a voice takes
   * the card out of For you at once, so anything this component tried to say
   * about it would unmount in the same breath. The undo for that lives in a
   * banner outside the list, which is the only place it can survive.
   */
  const [said, setSaid] = useState(null);
  const kind = GOSS_KINDS[burst.kind] ?? GOSS_KINDS.buzz;
  const post = burst.source === 'Bluesky';
  const external = burst.externalLink ? hostOf(burst.externalLink) : null;
  const videoId = youTubeId(burst.link);
  const also = burst.also ?? [];
  const [showAlso, setShowAlso] = useState(false);
  // A post's picture stays inline under its text, where it reads as something
  // the person attached. A headline's or a video's picture is the thing
  // itself, so it leads.
  const hero = videoId || (!post && burst.image) ? true : false;

  return (
    <article className="group relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 transition-all duration-200 ease-spring hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-lg">
      {hero && (
        <GossMedia
          burst={burst}
          videoId={videoId}
          playing={playing}
          onPlay={onPlay}
          onStop={onStop}
        />
      )}

      <div className="relative p-3">
        {!hero && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b to-transparent ${kind.glow}`}
          />
        )}

        <div className="relative">
          <div className="mb-2 flex items-center gap-1.5">
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${kind.pill}`}
            >
              <kind.icon className="h-3 w-3" />
              {kind.label}
            </span>
            {fresh && (
              <span
                className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-rose-500"
                title="New since you last looked"
              />
            )}
            {burst.heat > 0 && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold text-rose-500">
                <Flame className="h-3 w-3" />
                {heatLabel(burst.heat)}
              </span>
            )}
            {/* How many outlets ran it, which for a headline is what the
                engagement count is for a post: the one number on the card
                that says this is today's big story rather than today's
                hundredth. A flat river of headlines can never tell you
                that. */}
            {also.length > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                <Newspaper className="h-3 w-3" />
                {also.length + 1} outlets
              </span>
            )}
            <span className="ml-auto shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
              {relativeTime(burst.publishedAt)}
            </span>
          </div>

          <div className="flex gap-3">
            {post && burst.avatar && (
              <img
                src={burst.avatar}
                alt=""
                loading="lazy"
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
                className="h-9 w-9 shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 object-cover"
              />
            )}

            {/* The save button used to float in the bottom right corner, so
                every card carried six units of blank space to keep a third
                line of headline from running underneath it. On a feed where
                most posts are three lines that was a hole in every card, and
                two cards filled a phone. It lives in the footer row now and
                the hole is gone. */}
            <div className="min-w-0 flex-1">
              <p className="mb-0.5 truncate text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {post ? (burst.authorName ?? burst.author) : burst.source}
                {burst.note && (
                  <span
                    className={`font-normal ${
                      burst.tone === 'queer'
                        ? 'text-violet-500 dark:text-violet-300'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {' '}
                    · {burst.note}
                  </span>
                )}
              </p>
              {/* The link stretches over the text block only, so the picture
                  above can carry its own play control without nesting a
                  button inside an anchor.

                  Opening it is also what marks it read. Nothing else counts:
                  scrolling past a headline is not reading it, and playing a
                  trailer in the card is not either. */}
              <a
                href={burst.link}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onRead?.(burst.link, burst)}
                onAuxClick={(event) => {
                  // Opening in a background tab with the middle button is
                  // how a lot of reading actually gets done, and it fires no
                  // click at all.
                  if (event.button === 1) onRead?.(burst.link, burst);
                }}
                className={`line-clamp-3 text-sm leading-snug after:absolute after:inset-0 after:content-[''] hover:underline ${
                  read
                    ? 'font-medium text-slate-400 dark:text-slate-500'
                    : 'font-semibold text-slate-800 dark:text-slate-100'
                }`}
              >
                {burst.title}
              </a>
              {burst.summary && (
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {burst.summary}
                </p>
              )}

              {/*
                * Why this one is here, when there is a reason worth giving.
                *
                * A feed that cannot explain itself is one nobody can correct,
                * and the app already says why it picked a game. Most stories
                * get nothing: "because it is recent" on all two hundred is
                * noise that teaches people to stop reading the few that say
                * something real.
                */}
              {reason && (
                <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
                  <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {reason}
                </p>
              )}

              {/* Everyone else who ran it, on request.
                  
                  Folded rather than dropped, because which outlet you want to
                  read it from is a real preference and not one this app gets
                  to make: four versions of the EA report is noise, but being
                  shown only GameSpot's when Game Developer also covered it is
                  a worse answer than showing all four.
                  
                  relative z-10 for the same reason as the game chip below:
                  the headline stretches an invisible layer over the whole
                  card, and anything that does not lift out of it cannot be
                  pressed at all. */}
              {also.length > 0 && (
                <div className="relative z-10 mt-2">
                  <button
                    type="button"
                    onClick={() => setShowAlso((open) => !open)}
                    aria-expanded={showAlso}
                    className="inline-flex h-9 items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/60 pl-2.5 pr-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300 transition-colors hover:bg-amber-100 dark:hover:bg-amber-900/60 sm:h-7"
                  >
                    {showAlso
                      ? 'Hide the rest'
                      : `Also on this: ${also
                          .slice(0, 2)
                          .map((row) => row.source)
                          .join(', ')}${also.length > 2 ? ` +${also.length - 2}` : ''}`}
                    <ChevronDown
                      className={`h-3 w-3 transition-transform duration-200 ${showAlso ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {showAlso && (
                    <ul className="mt-1.5 space-y-1.5 border-l-2 border-amber-200 dark:border-amber-900 pl-2.5">
                      {also.map((row) => (
                        <li key={row.link}>
                          <a
                            href={row.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => onRead?.(row.link, row)}
                            onAuxClick={(event) => {
                              if (event.button === 1) onRead?.(row.link, row);
                            }}
                            className="block hover:underline"
                          >
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {row.source}
                            </span>
                            <span
                              className={`block text-xs leading-snug ${
                                readLinks?.has(row.link)
                                  ? 'text-slate-400 dark:text-slate-500'
                                  : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {row.title}
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {post && burst.image && (
                <img
                  src={burst.image}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.hidden = true;
                  }}
                  className="mt-2 h-40 w-full rounded-lg bg-slate-100 dark:bg-slate-800 object-cover"
                />
              )}
              {external && (
                <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-500 dark:text-indigo-300">
                  <ExternalLink className="h-3 w-3" />
                  {external}
                </p>
              )}

              {/* The game the story is about, and what the store knows about
                  it. This is the whole point of the catalog sitting behind
                  the feed: reading that something is out is one thing, being
                  told it is already covered by your PS Plus is another. */}
              {burst.game && onOpenGame && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenGame(burst.game);
                  }}
                  /* relative z-10, because the headline above stretches an
                     invisible layer across the whole card to make all of it
                     clickable. Without lifting out of that, this button is
                     under it and cannot be pressed at all. */
                  className="relative z-10 mt-2 inline-flex h-9 max-w-full items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 pl-2.5 pr-3 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-200 dark:hover:bg-slate-700 sm:h-7"
                >
                  <Gamepad2 className="h-3 w-3 shrink-0 text-indigo-500" />
                  <span className="truncate">{burst.game.name}</span>
                  {burst.game.plus ? (
                    <span className="shrink-0 rounded bg-indigo-600 px-1.5 py-px text-[10px] font-black uppercase text-white">
                      PS Plus
                    </span>
                  ) : burst.game.price ? (
                    <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                      {burst.game.price}
                    </span>
                  ) : null}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/*
        * What you can do about a story, where you are reading it.
        *
        * Saving was the only thing a card could do, and the only way to tell
        * the feed it had got something wrong was a panel behind an icon at
        * the top. An opinion is cheapest at the moment you have it, which is
        * here, with the thing you have an opinion about on screen.
        *
        * All three lift out of the headline's own layer, which stretches an
        * invisible sheet over the whole card: anything that does not is
        * underneath it and cannot be pressed at all.
        */}
      <div className="relative z-10 flex items-center gap-1.5 border-t border-slate-100 dark:border-slate-800 px-3 py-1.5">
        <button
              type="button"
              onClick={() => {
                onMore?.(burst);
                setSaid('more');
              }}
              aria-label={`More like this from ${voiceName(burst) ?? 'here'}`}
              className={`inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors sm:h-7 ${
                said === 'more'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <ThumbsUp className="h-3.5 w-3.5" />
              {said === 'more' ? 'Noted' : 'More'}
            </button>
            <button
              type="button"
              onClick={() => {
                onLess?.(burst);
                setSaid('less');
              }}
              aria-label={`Less like this from ${voiceName(burst) ?? 'here'}`}
              className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 sm:h-7"
            >
              <ThumbsDown className="h-3.5 w-3.5" />
              Less
            </button>
            <span className="flex-1" />
            {onKeep && (
              /* Put it aside rather than lose it. The feed turns over fast:
                 three hundred things a day, and the long read somebody wanted
                 is gone by evening under a pile of trailers. */
              <button
                type="button"
                onClick={onKeep}
                aria-pressed={Boolean(kept)}
                aria-label={
                  kept ? `Remove ${burst.title} from saved` : `Save ${burst.title} to read later`
                }
                title={kept ? 'Saved to read' : 'Save to read later'}
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 ease-spring active:scale-90 sm:h-7 sm:w-7 ${
                  kept
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 dark:text-slate-500 hover:text-indigo-500'
                }`}
              >
                <Bookmark className={`h-4 w-4 ${kept ? 'fill-current' : ''}`} />
              </button>
        )}
      </div>
    </article>
  );
}


/**
 * The gossip column.
 *
 * Bursts arrive already interleaved by kind, so scrolling gives you a beef,
 * then a trailer, then a review, rather than eighteen layoff stories in a row.
 * The chips are there for when you want only one of those.
 */
/**
 * The shelves, in the order a reader is likely to want them.
 *
 * These come from the press feeds, which each declare what they are. Only
 * "Queer press" was ever offered, as a one-off beside the kind chips, while
 * the other seven tones sat in the data unused: somebody who wanted the
 * PlayStation sites, or the people who write about RPGs, had no way to ask.
 */
const GOSS_TONES = [
  ['playstation', 'PlayStation'],
  ['rpg', 'RPGs'],
  ['queer', 'Queer press'],
  ['essays', 'Essays'],
  ['indie', 'Indie'],
  ['retro', 'Retro'],
  ['trade', 'The trade'],
  ['cozy', 'Cozy'],
  ['nintendo', 'Nintendo'],
];

/**
 * What the feed has worked out, and the way to tell it it is wrong.
 *
 * The ranking already says why it put a story where it did. Saying why is
 * only half of it: an explanation you cannot answer is a statement, and the
 * reason this is here at all is that a feed nobody can correct is one that
 * gets steadily more confident about a mistake.
 *
 * It shows counts rather than a score. "You have opened Aftermath eighteen
 * times" is a fact the reader can check against their own memory; "Aftermath:
 * 0.87" is a number they have to take on trust.
 */
function GossTuning({ opens = {}, muted = new Set(), onToggleMuted, names, kinds }) {
  const rows = Object.entries(opens)
    .filter(([, times]) => Number.isFinite(times) && times > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);
  // A voice turned down before it was ever opened, or long enough ago that it
  // has dropped off the list, still needs a way back.
  for (const voice of muted) {
    if (!rows.some(([name]) => name === voice)) rows.push([voice, 0]);
  }

  const topKind = [...(kinds ?? new Map())].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const kindWords = {
    beef: 'industry beef',
    trailer: 'trailers',
    review: 'reviews',
    pod: 'podcasts',
    buzz: 'chatter',
  }[topKind];

  return (
    <div className="mb-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3 ring-1 ring-inset ring-slate-200 dark:ring-slate-700">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        What this feed has learned
      </p>
      {rows.length === 0 ? (
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Nothing yet. It starts paying attention the first time you open
          something, and until then this is the same feed everybody gets.
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Counted from what you have opened{kindWords ? `, mostly ${kindWords}` : ''}. Turn
            anyone down and they leave For you, but stay in Top and Latest.
          </p>
          <ul className="mt-2 space-y-1">
            {rows.map(([voice, times]) => {
              const off = muted.has(voice);
              return (
                <li key={voice} className="flex items-center gap-2">
                  <span
                    className={`min-w-0 flex-1 truncate text-xs ${
                      off
                        ? 'text-slate-400 line-through dark:text-slate-500'
                        : 'font-medium text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {names?.get(voice) ?? voice.slice(voice.indexOf(':') + 1)}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                    {times === 0 ? 'muted' : `${times} opened`}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleMuted?.(voice)}
                    aria-pressed={off}
                    className={`inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[11px] font-semibold transition-colors sm:h-7 ${
                      off
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 ring-1 ring-inset ring-slate-200 dark:ring-slate-600'
                    }`}
                  >
                    {off ? 'Turn back on' : 'Less of this'}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function GossPanel({
  bursts,
  counts,
  status,
  onReload,
  reading,
  onKeep,
  opened,
  onRead,
  onOpenGame,
  affinity,
  kindAffinity,
  muted,
  onToggleMuted,
  onMore,
  onLess,
  opens,
  interestIn,
}) {
  /*
   * The saved shelf is built from what was stored, not from what is still in
   * the feed.
   *
   * This read the live bursts at first, which meant a saved story vanished
   * from it the moment the feed stopped carrying it, which is within a day.
   * The whole row is kept for exactly that reason, and then it was never
   * read: a story saved last week showed no chip at all.
   */
  const keptLinks = useMemo(() => new Set(reading.map((row) => row.link)), [reading]);
  const readLinks = useMemo(() => new Set(opened), [opened]);
  const keptRows = useMemo(
    () =>
      [...reading]
        .reverse()
        .map((row) => ({
          ...row,
          kind: 'buzz',
          channel: 'press',
          summary: '',
          note: 'Saved',
        })),
    [reading],
  );
  const [kind, setKind] = useState('all');
  const [tone, setTone] = useState('all');
  /*
   * For you is the opening order, and Top and Latest stay where they were.
   *
   * Top and Latest are the same feed for everybody: one ranked by how loud a
   * thing is, one by the clock. Neither notices that you open one writer
   * every day and never open another, which is the whole difference between
   * a list of what happened and a feed.
   *
   * With nothing known about a reader it falls through to newest first, so
   * a first visit is not a worse version of Latest.
   */
  const [order, setOrder] = useState('you');
  const [tuningOpen, setTuningOpen] = useState(false);
  /*
   * The undo for turning a voice down, which cannot live on the card.
   *
   * Muting takes the card out of For you in the same render, so a button
   * inside it would unmount before it could be pressed. Out here it outlives
   * the thing it is about, which is the whole requirement: a mis-tap should
   * never quietly cost somebody a writer they wanted.
   */
  const [muteNotice, setMuteNotice] = useState(null);

  /*
   * The Unread list holds still while you are reading it.
   *
   * Opening a story is what marks it read, so a live filter would take the
   * card out from under the finger that just tapped it: you come back from
   * the article to a list that has closed over the gap and moved everything
   * below it up. The picks list had exactly this bug and it was the worst
   * thing in the app, because the action you take is the thing that
   * rearranges what you were about to take it on.
   *
   * So the list is the stories that were unread when you opened it, and the
   * ones you read go grey where they stand. Leaving the filter and coming
   * back rebuilds it, and so does the feed refreshing, which is the whole of
   * the refresh it needs.
   */
  /*
   * One video at a time.
   *
   * Each card used to own whether its own video was playing, so tapping
   * three while scrolling left three players alive and three soundtracks
   * going at once. Which one is playing is a fact about the feed, not about
   * a card, so the feed holds it: starting one stops the last.
   */
  const [playingLink, setPlayingLink] = useState(null);
  const stopPlaying = useCallback(() => setPlayingLink(null), []);

  const [heldUnread, setHeldUnread] = useState(null);
  useEffect(() => {
    if (kind !== 'unread') {
      // eslint-disable-next-line react/set-state-in-effect
      if (heldUnread) setHeldUnread(null);
      return;
    }
    if (heldUnread?.bursts === bursts) return;
    // eslint-disable-next-line react/set-state-in-effect
    setHeldUnread({
      bursts,
      links: new Set(
        bursts.filter((burst) => !readLinks.has(burst.link)).map((burst) => burst.link),
      ),
    });
  }, [kind, heldUnread, bursts, readLinks]);

  // Read once per mount, then immediately record this visit: the dots have to
  // keep pointing at the same things while you scroll, but a reopen tomorrow
  // should compare against today.
  const [seenAt] = useState(() => {
    try {
      return Number(localStorage.getItem(GOSS_SEEN_KEY)) || 0;
    } catch {
      return 0;
    }
  });

  const loaded = bursts.length > 0;
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(GOSS_SEEN_KEY, String(Date.now()));
    } catch {
      // Without storage every burst simply reads as new.
    }
  }, [loaded]);

  const isFresh = (burst) => {
    const at = burst.publishedAt ? Date.parse(burst.publishedAt) : NaN;
    return Boolean(seenAt) && Number.isFinite(at) && at > seenAt;
  };

  if (status === 'loading' && bursts.length === 0) {
    return <PanelMessage icon={Loader2} spin label="Getting into it..." />;
  }
  if (bursts.length === 0) {
    return (
      <PanelMessage
        icon={Flame}
        label="Nothing to report. Suspiciously quiet."
        action={{ label: 'Try again', onClick: onReload }}
      />
    );
  }

  // "Queer press" filters on where a story came from rather than what sort
  // of thing it is, which is a different axis to the rest. It is here
  // because folding the news column into this feed would otherwise have
  // quietly removed the one filter that column existed to offer.
  const byKind =
    kind === 'all'
      ? bursts
      : kind === 'kept'
        ? keptRows
        : kind === 'guide'
          ? bursts.filter((burst) => burst.guide)
          : kind === 'unread'
          ? bursts.filter((burst) =>
              heldUnread?.bursts === bursts
                ? heldUnread.links.has(burst.link)
                : !readLinks.has(burst.link),
            )
          : bursts.filter((burst) => burst.kind === kind);

  const picked = tone === 'all' ? byKind : byKind.filter((burst) => burst.tone === tone);

  const ordered =
    kind === 'kept'
      ? picked
      : order === 'latest'
      ? [...picked].sort(
          (a, b) => new Date(b.publishedAt ?? 0) - new Date(a.publishedAt ?? 0),
        )
      : order === 'you'
      ? rankForYou(picked, {
          affinity,
          kinds: kindAffinity,
          muted,
          read: readLinks,
          interestIn,
        })
      : rankAcrossChannels(picked);

  /*
   * Why each pick is where it is, worked out once for the whole list.
   *
   * Only the handful that have a reason worth printing get one: labelling
   * every story "because it is recent" is noise that teaches people to stop
   * reading the labels on the few that matter.
   */
  /*
   * Not a hook: this sits below the early returns above, so a useMemo here
   * is a conditional hook and React will not have it. The work is one pass
   * over a list already in hand, which is cheaper than the render it is part
   * of.
   */
  /*
   * Nice names for the voices the feed is carrying right now, so the tuning
   * list can say "Aftermath" rather than "press:Aftermath". Anything it has
   * learned but is not carrying today falls back to the tail of its key.
   */
  const voiceNames = new Map();
  for (const burst of bursts) {
    const key = voiceOf(burst);
    if (key && !voiceNames.has(key)) voiceNames.set(key, voiceName(burst) ?? key);
  }

  const reasons =
    order === 'you'
      ? new Map(
          rankWithReasons(ordered, {
          affinity,
          kinds: kindAffinity,
          muted,
          read: readLinks,
          interestIn,
        })
            .filter((row) => row.reason)
            .map((row) => [row.burst.link, row.reason]),
        )
      : new Map();

  /*
   * Four outlets on one report arrive as one card, and this is the last
   * possible moment to do it: the filters above have already run, so the
   * Reviews shelf and the queer press shelf still hold every story they held
   * before, and each view folds only within itself. The counts on the chips
   * stay counts of stories rather than cards, which is what they claim to be.
   */
  const shown = foldStories(ordered);
  const freshCount = bursts.filter(isFresh).length;
  const keptCount = reading.length;
  const unreadCount = bursts.filter((burst) => !readLinks.has(burst.link)).length;
  const guideCount = bursts.filter((burst) => burst.guide).length;
  const chips = [
    ['all', 'Everything', bursts.length],
    ...GOSS_ORDER.filter((key) => (counts?.[key] ?? 0) > 0).map((key) => [
      key,
      GOSS_KINDS[key].label,
      counts[key],
    ]),
    /*
     * Walkthroughs and item lists, which Top files under yesterday because
     * they are published hourly. The chip is how you get at them on the
     * evening you are actually playing the game: nothing is hidden, it is
     * only placed.
     */
    ...(guideCount > 0 ? [['guide', 'Guides', guideCount]] : []),
    /*
     * Only once something has been read, because until then Unread is a
     * second button for Everything wearing a different number.
     */
    ...(unreadCount < bursts.length ? [['unread', 'Unread', unreadCount]] : []),
    ...(keptCount > 0 ? [['kept', 'Saved', keptCount]] : []),
  ];

  // Only the shelves that have something on them today.
  const toneChips = GOSS_TONES.map(([value, label]) => [
    value,
    label,
    byKind.filter((burst) => burst.tone === value).length,
  ]).filter(([, , count]) => count > 0);

  return (
    <>
      {freshCount > 0 && (
        <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-rose-50 dark:bg-rose-950/50 px-2.5 py-1 text-xs font-semibold text-rose-600 dark:text-rose-300">
          <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
          {freshCount} new since you last looked
        </p>
      )}

      <div className="mb-2 flex gap-1.5">
        {[
          ['you', 'For you', Sparkles],
          ['top', 'Top', Flame],
          ['latest', 'Latest', Clock],
        ].map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => setOrder(value)}
            aria-pressed={order === value}
            className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
              order === value
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 ring-1 ring-inset ring-slate-200 dark:ring-slate-700 hover:bg-slate-100'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
        {/*
          * The way in to what the feed thinks it knows.
          *
          * Only beside For you, because it is the only order that uses any
          * of it: offering to tune a list sorted by the clock would be
          * offering a control that cannot change anything, which is the
          * thing that made two places to filter confusing elsewhere.
          */}
        {order === 'you' && (
          <button
            type="button"
            onClick={() => setTuningOpen((open) => !open)}
            aria-expanded={tuningOpen}
            aria-label="What this feed has learned about you"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 ease-spring active:scale-95 sm:h-7 sm:w-7 ${
              tuningOpen
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 ring-1 ring-inset ring-slate-200 dark:ring-slate-700'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {tuningOpen && order === 'you' && (
        <GossTuning
          opens={opens}
          muted={muted}
          onToggleMuted={onToggleMuted}
          names={voiceNames}
          kinds={kindAffinity}
        />
      )}

      <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
        {chips.map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            onClick={() => setKind(value)}
            aria-pressed={kind === value}
            className={`h-9 shrink-0 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
              kind === value
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 ring-1 ring-inset ring-slate-200 dark:ring-slate-700 hover:bg-slate-100'
            }`}
          >
            {label}
            <span className="ml-1 opacity-60">{count}</span>
          </button>
        ))}
      </div>

      {/* The shelves. Only shown when there is more than one to choose
          between, so a narrow kind filter does not leave a row of one. */}
      {toneChips.length > 1 && (
        <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTone('all')}
            aria-pressed={tone === 'all'}
            className={`h-9 shrink-0 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
              tone === 'all'
                ? 'bg-indigo-600 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 ring-1 ring-inset ring-slate-200 dark:ring-slate-700 hover:bg-slate-100'
            }`}
          >
            Every shelf
          </button>
          {toneChips.map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTone(tone === value ? 'all' : value)}
              aria-pressed={tone === value}
              className={`h-9 shrink-0 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
                tone === value
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 ring-1 ring-inset ring-slate-200 dark:ring-slate-700 hover:bg-slate-100'
              }`}
            >
              {label}
              <span className="ml-1 opacity-60">{count}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 && (
        <PanelMessage icon={Flame} label="Nothing of that sort right now." />
      )}

      {/* Sits where the level-up and finished-quest cards sit, for the
          same reason: it has to be readable without covering what the
          reader was looking at, and gone the moment it is dealt with. */}
        {muteNotice?.voice && (
        <div className="pointer-events-none fixed inset-x-3 bottom-[calc(3.5rem+var(--inset-bottom)+0.75rem)] z-40 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:max-w-sm">
            <div className="animate-rise-in pointer-events-auto flex items-center gap-2 rounded-2xl bg-slate-900 dark:bg-slate-100 px-3 py-2 shadow-2xl">
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-white dark:text-slate-900">
                {muteNotice.name ?? 'That voice'} is out of For you
              </span>
              <button
                type="button"
                onClick={() => {
                  onToggleMuted?.(muteNotice.voice);
                  setMuteNotice(null);
                }}
                className="inline-flex h-9 shrink-0 items-center rounded-full px-3 text-xs font-bold text-indigo-300 dark:text-indigo-600 sm:h-7"
              >
                Undo
              </button>
              <button
                type="button"
                onClick={() => setMuteNotice(null)}
                aria-label="Dismiss"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/50 dark:text-slate-900/50 sm:h-7 sm:w-7"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
        </div>
        )}
      <ul className="space-y-2">
        {shown.map((burst) => (
          <li key={burst.link}>
            <GossCard
              burst={burst}
              reason={reasons.get(burst.link)}
              onMore={onMore}
              onLess={(row) => {
                onLess?.(row);
                setMuteNotice({ voice: voiceOf(row), name: voiceName(row) });
              }}
              fresh={isFresh(burst)}
              kept={keptLinks.has(burst.link)}
              onKeep={() => onKeep(burst)}
              read={readLinks.has(burst.link)}
              readLinks={readLinks}
              onRead={onRead}
              playing={playingLink === burst.link}
              onPlay={() => setPlayingLink(burst.link)}
              onStop={stopPlaying}
              onOpenGame={onOpenGame}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

const MONTH_LABEL = (iso) =>
  new Date(iso).toLocaleDateString([], { month: 'long', year: 'numeric' });

const daysUntil = (iso) =>
  Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);

/**
 * Grouped by month so a long scroll still reads as a calendar rather than a
 * list. The day block on the left is the anchor your eye follows down.
 */
function UpcomingPanel({
  games,
  recent,
  status,
  onReload,
  catalogTitles,
  saved,
  onToggleSaved,
  updates,
}) {
  const [when, setWhen] = useState('ahead');
  const [playing, setPlaying] = useState(null);

  const savedList = useMemo(
    () => [...games, ...recent].filter((game) => saved.has(game.id)),
    [games, recent, saved],
  );
  const list = when === 'ahead' ? games : when === 'out' ? recent : savedList;
  const updateFor = useMemo(() => new Map(updates.map((u) => [u.id, u])), [updates]);

  const months = useMemo(() => {
    const groups = new Map();
    for (const game of list) {
      const key = MONTH_LABEL(game.releaseDate);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(game);
    }
    return [...groups.entries()];
  }, [list]);

  if (status === 'loading' && games.length === 0 && recent.length === 0) {
    return <PanelMessage icon={Loader2} spin label="Checking the store calendar..." />;
  }
  if (games.length === 0 && recent.length === 0) {
    return (
      <PanelMessage
        icon={CalendarDays}
        label="No dated releases came back."
        action={{ label: 'Try again', onClick: onReload }}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="no-scrollbar -mb-2 flex gap-1.5 overflow-x-auto">
        {[
          ['ahead', 'Coming soon', games.length],
          ['out', 'Just released', recent.length],
          ['saved', 'Saved', savedList.length],
        ].map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            onClick={() => setWhen(value)}
            aria-pressed={when === value}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
              when === value
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 ring-1 ring-inset ring-slate-200 dark:ring-slate-700 hover:bg-slate-100'
            }`}
          >
            {value === 'saved' && <Bell className="h-3.5 w-3.5" />}
            {label}
            <span className={when === value ? 'text-white/60' : 'text-slate-400 dark:text-slate-500'}>{count}</span>
          </button>
        ))}
      </div>

      {updates.length > 0 && when !== 'saved' && (
        <button
          type="button"
          onClick={() => setWhen('saved')}
          className="flex w-full items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-left text-sm font-medium text-amber-800 dark:text-amber-200 ring-1 ring-inset ring-amber-200 dark:ring-amber-800 transition-transform duration-200 ease-spring active:scale-[0.99]"
        >
          <Bell className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            {updates.length === 1
              ? `${updates[0].title}: ${UPDATE_TEXT[updates[0].kind](updates[0]).toLowerCase()}`
              : `${updates.length} of your saved games changed`}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" />
        </button>
      )}

      {list.length === 0 && (
        <PanelMessage
          icon={when === 'saved' ? Bell : CalendarDays}
          label={
            when === 'saved'
              ? 'Nothing saved yet. Tap the bell on a release to follow it.'
              : when === 'ahead'
                ? 'Nothing dated ahead right now.'
                : 'Nothing has landed in the last two months.'
          }
        />
      )}

      {months.map(([month, entries]) => (
        <section key={month}>
          <h3 className="sticky top-0 z-10 -mx-1 mb-2 bg-slate-50/95 px-1 py-1 text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 backdrop-blur">
            {month}
          </h3>
          <ul className="space-y-2">
            {entries.map((game) => {
              const date = new Date(game.releaseDate);
              const away = daysUntil(game.releaseDate);
              const inCatalog = catalogTitles.has(game.title.toLowerCase());
              const update = updateFor.get(game.id);
              const isPlaying = playing === game.id;

              return (
                <li key={game.id} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                  <div className="flex items-stretch gap-3 p-2.5">
                    <div className="flex w-12 shrink-0 flex-col items-center justify-center self-center rounded-lg bg-slate-900 py-1.5 text-white">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-white/60">
                        {date.toLocaleDateString([], { month: 'short' })}
                      </span>
                      <span className="text-lg font-bold leading-none tabular-nums">
                        {date.getDate()}
                      </span>
                    </div>

                    {game.art && (
                      <button
                        type="button"
                        onClick={() => game.trailer && setPlaying(isPlaying ? null : game.id)}
                        disabled={!game.trailer}
                        aria-label={game.trailer ? `Play the ${game.title} trailer` : undefined}
                        className="relative h-14 w-14 shrink-0 self-center overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 disabled:cursor-default"
                      >
                        <img
                          src={game.art}
                          alt=""
                          loading="lazy"
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                          }}
                          className="h-full w-full object-cover"
                        />
                        {game.trailer && (
                          <span className="absolute inset-0 flex items-center justify-center bg-slate-900/35 text-white transition-colors hover:bg-slate-900/50">
                            <CirclePlay className="h-5 w-5 drop-shadow" />
                          </span>
                        )}
                      </button>
                    )}

                    <a
                      href={game.storeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-w-0 flex-1"
                    >
                      <p className="line-clamp-2 text-sm font-semibold leading-snug text-slate-800 dark:text-slate-100">
                        {game.title}
                      </p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {game.publisher}
                        {game.genres?.length > 0 && ` · ${game.genres.join(', ')}`}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {update && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                            {UPDATE_TEXT[update.kind](update)}
                          </span>
                        )}
                        <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          {game.platforms?.join(' / ') || 'PS5'}
                        </span>
                        {away > 0 && away <= 30 && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {away <= 1 ? 'Tomorrow' : `in ${away} days`}
                          </span>
                        )}
                        {game.price && (
                          <span className="rounded bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            {game.price}
                          </span>
                        )}
                        {inCatalog && (
                          <span className="rounded bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                            In catalog
                          </span>
                        )}
                      </div>
                    </a>

                    <button
                      type="button"
                      onClick={() => onToggleSaved(game)}
                      aria-pressed={saved.has(game.id)}
                      aria-label={
                        saved.has(game.id)
                          ? `Stop following ${game.title}`
                          : `Follow ${game.title} for date changes`
                      }
                      title={saved.has(game.id) ? 'Following' : 'Tell me if this changes'}
                      className={`tap inline-flex shrink-0 items-center justify-center self-center rounded-lg transition-colors ${
                        saved.has(game.id)
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300'
                          : 'text-slate-300 dark:text-slate-600 hover:bg-slate-100 hover:text-slate-600'
                      }`}
                    >
                      <Bell className={`h-4 w-4 ${saved.has(game.id) ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  {isPlaying && game.trailer && (
                    <div className="border-t border-slate-100 dark:border-slate-800 p-2.5 pt-2">
                      <video
                        src={game.trailer}
                        poster={game.art ?? undefined}
                        controls
                        autoPlay
                        playsInline
                        className="w-full rounded-lg bg-black"
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function PanelMessage({ icon: Icon, label, spin = false, action, children = null }) {
  return (
    <div className="py-16 text-center text-slate-500 dark:text-slate-400">
      <Icon className={`mx-auto mb-3 h-7 w-7 text-slate-300 dark:text-slate-600 ${spin ? 'animate-spin' : ''}`} />
      <p className="text-sm">{label}</p>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-3 rounded-full bg-slate-900 px-4 py-1.5 text-sm font-medium text-white transition-transform duration-200 ease-spring active:scale-95"
        >
          {action.label}
        </button>
      )}
      {children}
    </div>
  );
}

/**
 * A slide-over rather than another view mode: news and dates are things you
 * dip into and dismiss, and the catalog stays exactly where you left it.
 */
function BriefingDrawer({
  onOpenGame,
  open,
  tab,
  onTab,
  onClose,
  catalogTitles,
  // Worked out above, where the ratings and the wishlist live. Reaching for
  // them from in here is what made the Goss tab throw on open.
  interestIn,
  upcoming,
  saved,
  onToggleSaved,
  updates,
}) {
  /*
   * The reading list lives here rather than in the app above, because this
   * is where the panel that uses it is rendered. Put higher up it was simply
   * not in scope, and the Goss tab threw on open: keptLinks is not defined.
   */
  const [reading, setReading] = useState(readReadingList);

  /*
   * What has been opened, which lives here for the same reason the reading
   * list does: this is the component that renders the panel using it.
   */
  const [opened, setOpened] = useState(readOpenedStories);
  const [gossOpens, setGossOpens] = useState(readGossOpens);
  const [gossKindOpens, setGossKindOpens] = useState(() => readGossOpens(GOSS_KIND_OPENS_KEY));
  const [mutedVoices, setMutedVoices] = useState(readMutedVoices);
  const gossAffinity = useMemo(() => affinityFrom(gossOpens), [gossOpens]);
  const gossKindAffinity = useMemo(() => affinityFrom(gossKindOpens), [gossKindOpens]);

  /*
   * Turning a voice down, and turning it back up.
   *
   * Stored as a list rather than a count, because this one is not a guess
   * the feed is making from behaviour: it is an answer, and an answer should
   * not decay on its own the way an affinity does.
   */
  /*
   * "More like this", which is the same statement as having opened it.
   *
   * Counted into the same tally rather than given a weight of its own: a
   * reader who taps it is saying they want more of this voice, and that is
   * exactly what opening one of its stories says. Two channels for one
   * meaning would only mean having to keep them in step for ever.
   */
  const boostVoice = useCallback((burst) => {
    const voice = voiceOf(burst);
    if (!voice) return;
    setGossOpens((previous) => {
      const next = { ...previous, [voice]: (previous[voice] ?? 0) + 1 };
      try {
        localStorage.setItem(GOSS_OPENS_KEY, JSON.stringify(next));
      } catch {
        // Without storage it holds for the visit, which is the whole of the
        // value while somebody is actually reading.
      }
      return next;
    });
  }, []);

  const toggleMutedVoice = useCallback((voice) => {
    if (!voice) return;
    setMutedVoices((previous) => {
      const next = new Set(previous);
      if (next.has(voice)) next.delete(voice);
      else next.add(voice);
      try {
        localStorage.setItem(GOSS_MUTED_KEY, JSON.stringify([...next]));
      } catch {
        // Without storage it lasts the visit, which is still the whole of
        // the value while you are reading.
      }
      return next;
    });
  }, []);

  const markStoryRead = useCallback((link, burst) => {
    /*
     * Opening something is also how the feed learns whose work you read.
     *
     * Counted per voice rather than per story, because the question the feed
     * is trying to answer is "whose work does this person come back for",
     * and one writer's ten pieces are ten answers to it.
     */
    const count = (setter, key, name) => {
      if (!name) return;
      setter((previous) => {
        const next = { ...previous, [name]: (previous[name] ?? 0) + 1 };
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // Without storage the feed simply does not learn, which is the
          // behaviour it had before any of this.
        }
        return next;
      });
    };
    count(setGossOpens, GOSS_OPENS_KEY, voiceOf(burst));
    // And what sort of thing it was. A related story opened from inside a
    // card carries no kind of its own, so it only counts toward its voice.
    count(setGossKindOpens, GOSS_KIND_OPENS_KEY, burst?.kind ?? null);
    setOpened((previous) => {
      const next = markRead(previous, link);
      if (next === previous) return previous;
      try {
        localStorage.setItem(GOSS_READ_KEY, JSON.stringify(next));
      } catch {
        // Without storage it lasts for this visit, which is still most of
        // the value: the second scroll of one sitting is the worst one.
      }
      return next;
    });
  }, []);

  /**
   * Keeping a story to read.
   *
   * The whole row is kept, not just its link, because the feed is rebuilt
   * every fifteen minutes and a story drops out of it within a day: holding
   * only the link would leave a list that knows what you saved but not what
   * it was called.
   */
  const keepStory = useCallback((burst) => {
    setReading((previous) => {
      const without = previous.filter((row) => row.link !== burst.link);
      const next =
        without.length === previous.length
          ? [
              ...without,
              {
                link: burst.link,
                title: burst.title,
                source: burst.source,
                image: burst.image ?? null,
                publishedAt: burst.publishedAt ?? null,
                keptAt: new Date().toISOString(),
              },
            ].slice(-READING_MAX)
          : without;
      try {
        localStorage.setItem(READING_KEY, JSON.stringify(next));
      } catch {
        // Without storage the list lasts for this visit only.
      }
      return next;
    });
  }, []);

  const goss = useDeferredEndpoint('/api/goss', open);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const active = tab === 'upcoming' ? upcoming : goss;

  return (
    <div
      /* h-[100dvh] for the same reason as the modal sheet: inset-0 alone is
         the toolbar-hidden height on iOS, so the foot of the drawer, and the
         end of the list inside it, sit behind Safari's toolbar. */
      className="fixed inset-0 z-40 flex h-[100dvh] justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="News and releases"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 animate-fade-in bg-slate-900/40 backdrop-blur-sm"
      />
      {/* pb-nav so the last story is not sitting under the navigation,
          which now stays on top of this rather than being covered by it. */}
      <aside className="pb-nav relative flex h-full w-full max-w-md animate-slide-in flex-col border-l border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pt-[var(--inset-top)] shadow-2xl sm:max-w-lg lg:max-w-2xl">
        <header className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5">
          <div className="flex flex-1 gap-1">
            {[
              ['goss', 'Goss', Flame],
              ['upcoming', 'Upcoming', CalendarDays],
            ].map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                onClick={() => onTab(value)}
                aria-pressed={tab === value}
                className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-9 ${
                  tab === value
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={active.reload}
            aria-label="Refresh"
            className="tap inline-flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 sm:h-9 sm:min-h-0 sm:w-9 sm:min-w-0"
          >
            <RefreshCw className={`h-4 w-4 ${active.status === 'loading' ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="tap inline-flex items-center justify-center rounded-full text-slate-400 dark:text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 sm:h-9 sm:min-h-0 sm:w-9 sm:min-w-0"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="no-scrollbar panel-scroll flex-1 overflow-y-auto p-3">
          {tab === 'goss' ? (
            <GossPanel
              bursts={goss.data?.bursts ?? []}
              counts={goss.data?.counts ?? null}
              status={goss.status}
              onReload={goss.reload}
              reading={reading}
              onKeep={keepStory}
              opened={opened}
              onRead={markStoryRead}
              onOpenGame={onOpenGame}
              affinity={gossAffinity}
              kindAffinity={gossKindAffinity}
              muted={mutedVoices}
              onToggleMuted={toggleMutedVoice}
              onMore={boostVoice}
              onLess={(burst) => toggleMutedVoice(voiceOf(burst))}
              opens={gossOpens}
              interestIn={interestIn}
            />
          ) : (
            <UpcomingPanel
              games={upcoming.data?.games ?? []}
              recent={upcoming.data?.recent ?? []}
              status={upcoming.status}
              onReload={upcoming.reload}
              catalogTitles={catalogTitles}
              saved={saved}
              onToggleSaved={onToggleSaved}
              updates={updates}
            />
          )}
        </div>

        <footer className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 pb-[calc(0.5rem+var(--inset-bottom))] pt-2 text-[11px] text-slate-400 dark:text-slate-500">
          {tab === 'goss'
            ? 'Posts, headlines and episodes from the people who said them. Tap through for the source.'
            : 'Read from the PS Store nightly, so delayed games move themselves and new ones turn up on their own.'}
        </footer>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * App
 * ------------------------------------------------------------------ */

/** Compact on/off control used throughout the filter sheet. */
function TogglePill({ active, onClick, icon: Icon, label, count, tone, ariaLabel }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={active}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
        active ? `${tone} text-white` : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
      }`}
    >
      <Icon className={`h-3.5 w-3.5 ${active && label === 'Wishlist' ? 'fill-current' : ''}`} />
      {label}
      {count !== undefined && count !== 0 && (
        <span className={active ? 'text-white/60' : 'text-slate-400 dark:text-slate-500'}>{count}</span>
      )}
    </button>
  );
}

/** Options are plain strings, or {value, label} when the two differ. */
/** A small caps label that turns one long panel into a few short ones. */
function SheetGroup({ label, children, className = '' }) {
  return (
    <div className={className}>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        {label}
      </p>
      {children}
    </div>
  );
}

/** Light, dark, or follow the phone. */
function ThemePicker({ value, onChange }) {
  return (
    <div className="flex gap-1.5">
      {[
        ['system', 'Auto', Smartphone],
        ['light', 'Light', Sun],
        ['dark', 'Dark', Moon],
      ].map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={value === key}
          className={`inline-flex min-h-[2.25rem] flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 ${
            value === key
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}

function Select({ label, value, options, onChange }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        // w-full so a long label like "All Upgrade Types" is the select's
        // problem to shrink rather than overflowing its box, and a tighter
        // right pad so the native chevron does not sit on the text.
        className="w-full min-w-0 cursor-pointer truncate rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 py-2 pl-3 pr-8 text-sm outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
      >
        {options.map((option) => {
          const optionValue = typeof option === 'string' ? option : option.value;
          const optionLabel = typeof option === 'string' ? option : option.label;
          return (
            <option key={optionValue} value={optionValue}>
              {optionValue === 'All' ? label : optionLabel}
            </option>
          );
        })}
      </select>
    </label>
  );
}

export default function App() {
  const [filters, setFilters] = useState(readFiltersFromUrl);
  const [wishlist, setWishlist] = useState(readWishlist);
  const [dealAlerts, setDealAlerts] = useState(readDealAlerts);
  const [hidden, setHidden] = useState(readHidden);
  const [ratings, setRatings] = useState(readRatings);
  const [featureAnswers, setFeatureAnswers] = useState(readAnswers);
  const [backlog, setBacklog] = useState(readBacklog);
  const [savedReleases, setSavedReleases] = useState(readSavedReleases);
  const [favouriteCreators, setFavouriteCreators] = useState(readFavouriteCreators);
  const [library, setLibrary] = useState(readLibrary);
  const [storeRowCache, setStoreRowCache] = useState(readSavedStoreRows);
  const [activeGameId, setActiveGameId] = useState(null);
  // Store-mirror games are keyed apart from catalog ids so both can share one
  // wishlist and one library without ever colliding.
  const [activeStoreGame, setActiveStoreGame] = useState(null);
  const [geniusOpen, setGeniusOpen] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [duelOpen, setDuelOpen] = useState(false);
  const [tonightOpen, setTonightOpen] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const [sheetOpenCharacter, setSheetOpenCharacter] = useState(false);
  const [questDone, setQuestDone] = useState(null);
  const [leveledTo, setLeveledTo] = useState(null);
  const [xpPop, setXpPop] = useState(null);
  const [heroClass, setHeroClass] = useState(() => {
    try {
      return classFor(localStorage.getItem(CLASS_KEY))?.id ?? null;
    } catch {
      return null;
    }
  });
  /*
   * One clock for the session.
   *
   * Read during render, Date.now() gives a different answer every pass, so a
   * list filtered against it is never quite the same list twice and React
   * says so. It is also the wrong behaviour: the ninety-day window has no
   * business moving while somebody is reading the page.
   */
  const [openedAt] = useState(() => Date.now());
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [theme, setTheme] = useTheme();
  const [feedMuted, setFeedMuted] = useState(FEED_STARTS_MUTED);

  const toggleFeedMuted = useCallback(() => {
    // Not written down anywhere: see FEED_STARTS_MUTED. A remembered unmute
    // is what stopped the trailers playing at all.
    setFeedMuted((previous) => !previous);
  }, []);
  const [wishlistPrices, setWishlistPrices] = useState(readWishlistPrices);
  const [sheetOpen, setSheetOpen] = useState(false);
  const scrolled = useScrollCollapse();

  const { byTitle, status, updatedAt, progress, refresh } = useLiveData(filters.region);
  const barRef = useRef(null);
  const collectionsRef = useRef(null);

  // A chip with no number on it reads as decorative rather than as a real
  // collection, so the mirror's size is fetched once, up front — this is a
  // few hundred bytes, not the 2.7MB index, and costs nothing idle.
  const [storeSize, setStoreSize] = useState(null);
  const [storePlus, setStorePlus] = useState(0);
  /* The part of it a Portal could start. Smaller, and the one that matters
     to a reader with no console. */
  const [storePlusPs5, setStorePlusPs5] = useState(0);
  useEffect(() => {
    let live = true;
    fetch('/api/store?facets=1')
      .then((response) => response.json())
      .then((payload) => {
        if (!live) return;
        if (typeof payload.size === 'number') setStoreSize(payload.size);
        if (typeof payload.plus?.included === 'number') setStorePlus(payload.plus.included);
        if (typeof payload.plus?.includedPs5 === 'number')
          setStorePlusPs5(payload.plus.includedPs5);

      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const [briefing, setBriefing] = useState(readDrawerFromUrl);

  // The calendar is fetched when the panel opens, and also when something is
  // being followed — that is the only way the header can say a date moved
  // before you go looking.
  //
  // And for Trending, which is built out of the same recent releases. It
  // is the shelf a plain launch opens on, so this is now the first thing
  // the app asks for rather than something it fetches when you go
  // looking: without it the opening screen read "no games match these
  // filters" over an empty feed.
  const upcoming = useDeferredEndpoint(
    '/api/upcoming',
    (briefing.open && briefing.tab === 'upcoming') ||
      savedReleases.size > 0 ||
      filters.collection === 'soon',
  );

  /*
   * Trending is its own endpoint now, blended on the server.
   *
   * It used to be the calendar's recent releases sorted by vote count,
   * which is why the opening screen showed Call of Duty every single day:
   * 734,343 ratings against 64,488 for the next game, so a popularity
   * ranking never moved. The server now mixes the press, the calendar and
   * what is still to come, because counting thirteen matched stories on a
   * phone would mean sending it three hundred.
   */
  const trending = useDeferredEndpoint(
    '/api/trending',
    filters.collection === 'trending',
  );

  const releaseChanges = useMemo(
    () => releaseUpdates(savedReleases, upcoming.data),
    [savedReleases, upcoming.data],
  );

  /** Saving stores today's date so a later one reads as a change. */
  const toggleSavedRelease = useCallback((game) => {
    setSavedReleases((previous) => {
      const next = new Map(previous);
      if (next.has(game.id)) next.delete(game.id);
      else next.set(game.id, { id: game.id, title: game.title, releaseDate: game.releaseDate });
      try {
        localStorage.setItem(SAVED_RELEASES_KEY, JSON.stringify([...next.values()]));
      } catch {
        // Storage is a convenience; the in-memory map still works.
      }
      return next;
    });
  }, []);

  // Acknowledging an update means adopting the new date as the saved one.
  const clearReleaseChanges = useCallback(() => {
    setSavedReleases((previous) => {
      const next = new Map(previous);
      for (const change of releaseChanges) {
        const row = next.get(change.id);
        if (row) next.set(change.id, { ...row, releaseDate: change.to });
      }
      try {
        localStorage.setItem(SAVED_RELEASES_KEY, JSON.stringify([...next.values()]));
      } catch {
        // Same as above.
      }
      return next;
    });
  }, [releaseChanges]);

  // Lets the calendar mark a release we already track in the catalog, and lets
  // the store mirror hand a game back to its curated page when we have one.
  const curatedByName = useMemo(
    () => new Map(gamesData.map((game) => [game.title.toLowerCase(), game])),
    [],
  );
  const catalogTitles = useMemo(() => new Set(curatedByName.keys()), [curatedByName]);

  /*
   * What this reader has already said about the game a story is about.
   *
   * A story carries a store id and a name, and the two sides of the app key
   * their opinions differently: a written-up game by its own id, a store row
   * by `store:<id>`. Both are checked, because the same game can be met
   * either way and an opinion given on one is an opinion about the game.
   *
   * The negatives are read first on purpose. Somebody who thumbed a game
   * down or bounced off it has told the app to stop putting it in front of
   * them, and letting its news back in through the Goss would be the app
   * hearing that and ignoring it.
   */
  const gossInterest = useCallback(
    (burst) => {
      const game = burst?.game;
      if (!game?.name) return null;
      const twin = curatedByName.get(String(game.name).toLowerCase());
      const keys = [twin?.id, game.storeId == null ? null : `store:${game.storeId}`].filter(
        Boolean,
      );
      if (keys.length === 0) return null;
      const verdicts = keys.map((key) => ratings.get(key)).filter(Boolean);
      const states = keys.map((key) => backlog.get(key)).filter(Boolean);
      if (verdicts.includes('dislike')) return 'disliked';
      if (states.includes('bounced')) return 'bounced';
      if (states.includes('playing')) return 'playing';
      if (keys.some((key) => wishlist.has(key))) return 'wishlisted';
      if (verdicts.includes('like')) return 'liked';
      if (keys.some((key) => library.has(key))) return 'owned';
      if (states.includes('finished')) return 'finished';
      return null;
    },
    [curatedByName, ratings, backlog, wishlist, library],
  );


  const set = useCallback(
    (key, value) =>
      setFilters((previous) => {
        /*
         * For you is a grid, by whichever route you reach it.
         *
         * The app opens in the feed so the first thing on screen is a game
         * rather than a wall of boxes, and every other shelf inherits that
         * happily: a feed of deals is a fine way to look at deals. A feed of
         * recommendations is not, because the point of a list of picks is
         * seeing them next to each other, and forty-eight of them one per
         * screen is a worse version of the same list.
         *
         * Done here rather than at each button because there are three ways
         * in, the chip, the phone's bottom bar and a bookmarked URL, and the
         * first two both used to land in the feed.
         */
        /*
         * Changing shelf ends the search.
         *
         * This file already says it elsewhere: a search is a question about
         * the whole catalogue, and everything else is a way of narrowing a
         * shelf. What it did not do is act on that when you left. The query
         * survived the move, so searching a game and then tapping Deals gave
         * you the deals on that one game, under a chip saying 93, and the
         * only way out was to delete the text by hand.
         *
         * Reported as the search bar not clearing itself, and as the app
         * needing far too many presses. Both are this.
         */
        if (key === 'collection') {
          return {
            ...previous,
            collection: value,
            q: '',
            // For you is a grid by whichever route you reach it. The app
            // opens in the feed and every other shelf inherits that happily;
            // a feed of recommendations is a worse version of the same list,
            // one per screen. Done here because there are three ways in: the
            // chip, the phone's bottom bar and a bookmarked URL.
            ...(value === 'genius' ? { view: 'grid' } : {}),
          };
        }
        return { ...previous, [key]: value };
      }),
    [],
  );

  // Filters live in the URL so a filtered view can be linked or bookmarked.
  useEffect(() => {
    writeFiltersToUrl(filters, briefing);
    try {
      localStorage.setItem('region', filters.region);
      localStorage.setItem(AUDIENCE_KEY, filters.audience);
      localStorage.setItem(PORTAL_KEY, filters.portal ? '1' : '0');
    } catch {
      // A browser refusing storage just means the region resets next visit.
    }
  }, [filters, briefing]);

  // The strip is wider than a phone, so a collection reached by any route
  // other than tapping its own chip would otherwise leave that chip off screen.
  useEffect(() => {
    const active = collectionsRef.current?.querySelector('[data-active]');
    active?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [filters.collection]);

  useEffect(() => {
    const element = barRef.current;
    if (!element) return undefined;
    const publish = () => {
      document.documentElement.style.setProperty(
        '--bar-height',
        `${Math.round(element.getBoundingClientRect().height)}px`,
      );
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onPopState = () => setFilters(readFiltersFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const toggleFavouriteCreator = useCallback((handle) => {
    setFavouriteCreators((previous) => {
      const next = new Set(previous);
      if (next.has(handle)) next.delete(handle);
      else next.add(handle);
      try {
        localStorage.setItem(FAVOURITE_CREATORS_KEY, JSON.stringify([...next]));
      } catch {
        // Storage is a convenience; the in-memory set still works.
      }
      return next;
    });
  }, []);

  const toggleOwned = useCallback((id) => {
    setLibrary((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(LIBRARY_KEY, JSON.stringify([...next]));
      } catch {
        // Storage is a convenience; the in-memory set still works.
      }
      return next;
    });
  }, []);

  /**
   * Thumbs up or down, and tapping the same one again takes it back.
   *
   * Takes it back rather than flipping it, because the alternative is that a
   * mis-tap cannot be undone without stating the opposite of what you think,
   * and a profile built from corrections nobody meant is worse than a thin
   * one.
   */
  const rateGame = useCallback((id, verdict) => {
    setRatings((previous) => {
      const next = new Map(previous);
      if (next.get(id) === verdict) next.delete(id);
      else next.set(id, verdict);
      try {
        localStorage.setItem(RATINGS_KEY, JSON.stringify(Object.fromEntries(next)));
      } catch {
        // Storage is a convenience; the in-memory map still works.
      }
      return next;
    });
  }, []);


  /**
   * Playing, finished, or gave up. Saying it again takes it back.
   *
   * The same shape as the thumbs, because it is the same kind of act: a
   * statement about one game that you can withdraw by repeating it. Moving
   * from playing to finished is the ordinary path and needs no separate
   * control.
   */
  const setPlayState = useCallback((id, state) => {
    setBacklog((previous) => {
      const next = new Map(previous);
      if (next.get(id) === state) next.delete(id);
      else next.set(id, state);
      try {
        localStorage.setItem(BACKLOG_KEY, JSON.stringify(Object.fromEntries(next)));
      } catch {
        // Storage is a convenience; the in-memory map still ranks.
      }
      return next;
    });
  }, []);

  /**
   * One answer, applied to every feature that says the same thing.
   *
   * A question covers a phrase rather than a feature, because the two halves
   * of the catalog both have an Action genre and asking twice reads as the
   * questions not being thought about. Answering it has to go the same way
   * round: the reader said yes to Action games, not to one vocabulary's
   * spelling of it.
   *
   * Answering the same way twice clears it, which is how the thumbs already
   * work, so a mistake is undone by repeating it rather than by hunting for
   * a reset.
   */
  const answerFeature = useCallback((features, verdict) => {
    setFeatureAnswers((previous) => {
      const next = { ...previous };
      const clearing = features.every((feature) => previous[feature] === verdict);
      for (const feature of features) {
        if (clearing) delete next[feature];
        else next[feature] = verdict;
      }
      try {
        localStorage.setItem(ANSWERS_KEY, JSON.stringify(next));
      } catch {
        // Storage is a convenience; the in-memory answers still rank.
      }
      return next;
    });
  }, []);

  /** "Not for me": the game drops out of every list until you unhide it. */
  const hideGame = useCallback((id) => {
    setHidden((previous) => {
      const next = new Set(previous);
      next.add(id);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      } catch {
        // Storage is a convenience; the in-memory set still works.
      }
      return next;
    });
  }, []);

  const unhideAll = useCallback(() => {
    setHidden(new Set());
    try {
      localStorage.removeItem(HIDDEN_KEY);
    } catch {
      // Nothing to do: the in-memory set is already cleared.
    }
  }, []);

  const toggleWishlist = useCallback((id) => {
    setWishlist((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(WISHLIST_KEY, JSON.stringify([...next]));
      } catch {
        // Storage is a convenience here; the in-memory set still works.
      }
      return next;
    });
  }, []);

  /**
   * Keeps the row itself, not just its id.
   *
   * The wishlist draws from the catalog and a store game is not in it, so
   * hearting one has to keep enough of the row to draw a card from later.
   * The cache is additive and capped; what actually shows is whatever it
   * holds that is still hearted or owned, so un-hearting needs no bookkeeping.
   */
  /**
   * Which cached rows something still points at.
   *
   * Held in a ref rather than read as state, because the cache is written
   * from a callback that must not be rebuilt every time a heart or a thumb
   * moves.
   */
  const spokenFor = useRef(new Set());
  useEffect(() => {
    // dealAlerts included: a row cached only by arming a price alert was
    // evictable, and losing it leaves the alert armed against a game the app
    // can no longer describe, which is an alert that never fires.
    spokenFor.current = new Set([
      ...wishlist,
      ...library,
      ...hidden,
      ...ratings.keys(),
      ...dealAlerts,
    ]);
  }, [wishlist, library, hidden, ratings, dealAlerts]);

  const rememberStoreRow = useCallback((row) => {
    setStoreRowCache((previous) => {
      if (previous.some((entry) => entry.id === row.id)) return previous;
      const next = [...previous, row];

      const trimmed = evictStoreRows(next, spokenFor.current);

      try {
        localStorage.setItem(SAVED_STORE_KEY, JSON.stringify(trimmed));
      } catch {
        // Without storage the row lasts for this visit only.
      }
      return trimmed;
    });
  }, []);

  /**
   * Hearting or owning a store game.
   *
   * A store row that is also in the curated catalog is saved under the
   * curated id, never its own: otherwise the same game could sit in the
   * wishlist twice, once with a write-up and once without. Everything else
   * caches its row first so the wishlist has something to draw.
   */
  const toggleStoreSaved = useCallback(
    (row, twin, kind) => {
      const toggle = kind === 'owned' ? toggleOwned : toggleWishlist;
      if (twin) {
        toggle(twin.id);
        return;
      }
      rememberStoreRow(row);
      toggle(storeKey(row));
    },
    [rememberStoreRow, toggleOwned, toggleWishlist],
  );

  /**
   * Rating a game from the store side.
   *
   * The row is kept, as it is when a store game is saved. Without that the
   * rating survives the reload and the game does not, so the profile holds an
   * opinion about something it can no longer describe, and the signal it was
   * given counts for nothing.
   */
  const rateStoreRow = useCallback(
    (row, verdict) => {
      rememberStoreRow(row);
      rateGame(storeKey(row), verdict);
    },
    [rememberStoreRow, rateGame],
  );

  /** Mirrors toggleStoreSaved: a game written up under its own id is rated there. */
  const rateAnywhere = useCallback(
    (row, twin, verdict) => {
      if (twin) rateGame(twin.id, verdict);
      else rateStoreRow(row, verdict);
    },
    [rateGame, rateStoreRow],
  );

  const storeSaved = useMemo(
    () => ({
      wishlist,
      library,
      hidden,
      ratings,
      toggle: toggleStoreSaved,
      rate: rateAnywhere,
      hide: hideGame,
    }),
    [wishlist, library, hidden, ratings, toggleStoreSaved, rateAnywhere, hideGame],
  );

  /**
   * Opening a game from any list.
   *
   * A curated game opens its write-up. Anything carrying a mirror row opens
   * the store view instead, which is the one that knows how to fetch detail
   * for a concept id. Without this a store game saved to the wishlist simply
   * did nothing when tapped, because the write-up is looked up in games.json
   * and a store id is not in there.
   */
  /**
   * Show everything this studio put out.
   *
   * Lands on All, because that is the shelf backed by the whole mirror and
   * the only one that can answer for a publisher's whole output; a
   * publisher search inside Cozy would be a handful of games and look like
   * the rest were missing. Closes whatever was open, since the answer is
   * behind it.
   */
  const searchPublisher = useCallback((name) => {
    if (!name) return;
    setActiveStoreGame(null);
    setActiveGameId(null);
    setFilters((previous) => ({ ...previous, q: name, collection: 'all' }));
  }, []);

  const openGame = useCallback((game) => {
    if (game.raw) setActiveStoreGame(game.raw);
    else setActiveGameId(game.id);
  }, []);

  /**
   * Hearting or owning from any list.
   *
   * A non-curated game has to leave its row behind as well as its id, or the
   * wishlist would hold something it cannot draw.
   */
  const saveGame = useCallback(
    (game, kind) => {
      if (game.raw) rememberStoreRow(game.raw);
      (kind === 'owned' ? toggleOwned : toggleWishlist)(game.id);
    },
    [rememberStoreRow, toggleOwned, toggleWishlist],
  );

  /**
   * The same thing from a bare mirror row, which is what the store view holds.
   *
   * Every path that saves a non-curated game has to come through one of these
   * two. The store view used to toggle the id directly and keep no row, so a
   * game hearted from inside it went into a wishlist that then showed nothing
   * at all.
   */
  const saveStoreRow = useCallback(
    (row, kind) => {
      rememberStoreRow(row);
      (kind === 'owned' ? toggleOwned : toggleWishlist)(storeKey(row));
    },
    [rememberStoreRow, toggleOwned, toggleWishlist],
  );

  const toggleDealAlert = useCallback((id) => {
    setDealAlerts((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(DEAL_ALERTS_KEY, JSON.stringify([...next]));
      } catch {
        // Storage is a convenience here; the in-memory set still works.
      }
      return next;
    });
  }, []);

  /** Watching a store game for deals keeps its row for the same reason. */
  const watchStoreRow = useCallback(
    (row) => {
      rememberStoreRow(row);
      toggleDealAlert(storeKey(row));
    },
    [rememberStoreRow, toggleDealAlert],
  );

  /**
   * Everything there is to have an opinion about, as one list.
   *
   * The write-ups and the store mirror describe games in different words, and
   * joining them is what lets a liked write-up say anything about the 8,834
   * games nobody has written up. Store rows only appear here once they have
   * been saved, since those are the only ones the phone is holding.
   */
  const rateable = useMemo(
    () =>
      unify(gamesData, storeRowCache).map((game) =>
        // One id space for both halves. The mirror numbers its games and the
        // write-ups name theirs, and the rest of the app has always written a
        // saved store game down as store:123 — so a rating on one was stored
        // under an id nothing else in the app could look up, and quietly
        // counted for nothing from the next reload onwards.
        game.fromStore ? { ...game, id: storeKey(game), storeRowId: game.id } : game,
      ),
    [storeRowCache],
  );

  /**
   * What you have said about games, good and bad.
   *
   * Hiding is in here as evidence, which it never used to be: the old
   * recommender read owned and wishlisted only, so it could learn what you
   * liked and never once learn what you did not. A reader could hide fifty
   * games and get the same picks as somebody who had hidden none.
   */
  const signals = useMemo(() => {
    const byId = new Map(rateable.map((game) => [game.id, game]));
    const rows = [];
    const seen = new Set();
    const push = (id, kind) => {
      const game = byId.get(id);
      if (!game || seen.has(id)) return;
      seen.add(id);
      rows.push({ game, kind });
    };
    /*
     * Strongest first, and each game counts once: a game both owned and
     * thumbed up is one opinion, not two.
     *
     * The thumbs stay ahead of everything, because they are the only signal
     * that means exactly what it says. The play states come next, ahead of
     * owning, since what you did with a game outranks having bought it: a
     * game finished and also owned should count as finished.
     */
    for (const [id, verdict] of ratings) push(id, verdict === 'like' ? 'liked' : 'disliked');
    for (const [id, state] of backlog) push(id, state);
    for (const id of library) push(id, 'owned');
    for (const id of wishlist) push(id, 'wishlisted');
    for (const id of hidden) push(id, 'hidden');
    return rows;
  }, [rateable, ratings, backlog, library, wishlist, hidden]);

  /**
   * The picks hold still while you are looking at them.
   *
   * Every rating changes the profile, which re-ranks everything, and a single
   * thumbs-down measured here moved all 94 cards and dropped 51 games out of
   * the list altogether. Answering one suggestion rearranged every other
   * suggestion on screen, so the card under your finger a moment ago is gone
   * and you cannot tell what you just did.
   *
   * So the ranking is built from the signals as they stood when the list was
   * opened, and the thumbs on the cards go on reflecting the live answers.
   * What you said is recorded immediately; where it moves things is decided
   * when you ask, which is what the refresh is for.
   */
  const geniusSurfaceOpen = geniusOpen || filters.collection === 'genius';
  const [frozen, setFrozen] = useState(null);

  /*
   * Everything already spoken for, as one list.
   *
   * Written out three times before, and a fourth kind of signal is exactly
   * how three copies of a list drift apart. A game you finished belongs here
   * for the obvious reason: being recommended a game you have played to the
   * end is the clearest possible sign the app is not paying attention.
   */
  const ruledOutIds = useMemo(
    () => [...library, ...wishlist, ...hidden, ...backlog.keys()],
    [library, wishlist, hidden, backlog],
  );

  useEffect(() => {
    if (!geniusSurfaceOpen) {
      // eslint-disable-next-line react/set-state-in-effect
      if (frozen) setFrozen(null);
      return;
    }
    // eslint-disable-next-line react/set-state-in-effect
    if (!frozen) setFrozen({ signals, ruledOut: ruledOutIds });
  }, [geniusSurfaceOpen, frozen, signals, ruledOutIds]);

  const rankingSignals = frozen?.signals ?? signals;

  /**
   * Answers given since this list was built, and so not yet reflected in it.
   *
   * Counted by comparing the answers themselves rather than how many there
   * are. Taking one thumb back is a change that makes the count smaller, and
   * swapping a yes for a no leaves it identical, so a length is wrong in both
   * directions: it would offer nothing to apply while the list was stale.
   */
  const unseenAnswers = useMemo(() => {
    if (!frozen) return 0;
    const before = new Map(frozen.signals.map((row) => [row.game.id, row.kind]));
    let changed = 0;
    const now = new Set();
    for (const row of signals) {
      now.add(row.game.id);
      if (before.get(row.game.id) !== row.kind) changed += 1;
    }
    for (const id of before.keys()) if (!now.has(id)) changed += 1;
    return changed;
  }, [frozen, signals]);
  const refreshPicks = useCallback(() => setFrozen(null), []);

  /** The chips a hand-checked rating can settle, where the write-up wins. */
  const passesRatingChips = useCallback(
    (game) => {
      if (filters.kidFriendly && !isKidFriendly(game.ageRating)) return false;
      if (filters.noPurchases && (!game.ageRating || hasInGamePurchases(game.ageRating)))
        return false;
      /*
       * A Portal on its own streams PS5 games and nothing else, so a PS4
       * game is not a worse option here, it is an impossible one. This gate
       * is the one the recommender's picks pass through, so it has to be
       * here as well as on the shelf, or For You keeps offering games the
       * reader cannot start.
       */
      if (filters.portal && !playsOnPortal(game)) return false;
      return true;
    },
    [filters.kidFriendly, filters.noPurchases, filters.portal],
  );

  /**
   * Each half answers the genre in its own words.
   *
   * The two vocabularies share only Action, Party and Puzzle, and a game is
   * often filed differently in each: the store calls Solar Ash Action, its
   * write-up calls it a Platformer. Neither is wrong, so neither is made to
   * answer in the other's words. A write-up is matched on its own genre; the
   * mirror is asked in the store's, and a game the two disagree about turns
   * up from whichever half recognises the word.
   *
   * Matching write-ups against store genres was tried and does not work here:
   * the catalog on the device is joined only to store rows already cached, so
   * a write-up has no store genre to match against, and 73 games vanished
   * from both halves at once.
   */
  const passesChips = useCallback(
    (game) => {
      const { genre } = filters;
      if (genre !== 'All' && game.genre !== genre) return false;
      return passesRatingChips(game);
    },
    [filters, passesRatingChips],
  );

  /*
   * The answers in the shape the model takes, and stable across renders so
   * the memos below do not re-rank on every keystroke elsewhere.
   */
  const answerList = useMemo(
    () => Object.entries(featureAnswers).map(([feature, verdict]) => ({ feature, verdict })),
    [featureAnswers],
  );

  // Never touches live data, so picks stay instant while prices load.
  /*
   * A yes answer personalizes the list as much as a thumbs up does.
   *
   * This decides whether the For you section shows picks with reasons or
   * falls back to the best reviewed, and testing rated games alone meant
   * somebody could answer every question and still be told nothing was
   * rated yet.
   */
  const geniusIsPersonalized =
    rankingSignals.some((row) => SIGNAL_WEIGHTS[row.kind] > 0) ||
    answerList.some((answer) => answer.verdict === 'yes');
  const geniusResult = useMemo(() => {
    /*
     * Owned and wanted games belong here too.
     *
     * They were dropped from this list when picks moved over, and the
     * diversity pass hid it: a game you own matches your own profile almost
     * exactly, so the penalty for resembling what is already picked drives it
     * to the bottom rather than the top. Celeste came back at 48 of 48 for
     * somebody who owned Celeste, which is far enough down to look like
     * nothing is wrong and is still wrong.
     */
    const exclude = new Set([
      ...(frozen?.ruledOut ?? ruledOutIds),
      ...rankingSignals.map((row) => row.game.id),
    ]);
    if (!geniusIsPersonalized) {
      // No taste to work from yet. An empty collection reads as broken rather
      // than as "rate something first", so it falls back to a quality ranking.
      return { picks: starterPicks(gamesData, { exclude, limit: 48 }), taste: null };
    }
    /*
     * Narrowed before ranking, for the reason the store half is: ranking
     * first and filtering after answers "which of your 48 picks are kid
     * friendly", which cut the list to a sixth of itself while 169 games
     * qualified and were never considered.
     */
    const pool = rateable.filter((game) => passesChips(game));
    return geniusPicksFor(pool, rankingSignals, { exclude, limit: 48, answers: answerList });
  }, [
    rateable,
    rankingSignals,
    answerList,
    geniusIsPersonalized,
    frozen,
    ruledOutIds,
    passesChips,
  ]);

  /**
   * The written-up half of the picks, narrowed by the chips.
   *
   * Without this the chips sat lit above a list that ignored them: turning on
   * kid friendly in the For you tab changed nothing at all, which reads as
   * the filter being broken rather than as the tab not taking part.
   *
   * Genre is checked against both vocabularies because a joined game has one
   * of each, and the chip is offering whichever list the reader was last
   * looking at.
   */
  // Already narrowed, because the pool was narrowed before it was ranked.
  const geniusPicks = geniusResult.picks;

  /**
   * What is worth asking next.
   *
   * Built from the written-up catalog rather than the mirror, for the same
   * reason the profile is: the mirror is 5MB and lives on a server, while
   * these have to be ready the moment the sheet opens. The features are
   * shared across both halves anyway, so an answer about Adventure games
   * reaches the 9,000 games nobody has written up.
   */
  /*
   * The answers to show back, one per phrase rather than one per feature.
   *
   * A single answer writes both halves' spelling of the same thing, so
   * listing the features directly showed "Action games" twice as two chips
   * that could not be cleared independently, because clearing either clears
   * both.
   */
  const answeredChips = useMemo(() => {
    const byPhrase = new Map();
    for (const { feature, verdict } of answerList) {
      const phrase = describeFeature(feature);
      if (!phrase) continue;
      const chip = byPhrase.get(phrase);
      // Every feature the phrase covers, so clearing the chip clears the
      // answer rather than half of it: one tap wrote both halves' spelling
      // of Action games, and passing back a single feature left the other
      // one set with nothing on screen to say so.
      if (chip) chip.features.push(feature);
      else byPhrase.set(phrase, { key: feature, features: [feature], verdict, phrase });
    }
    return [...byPhrase.values()];
  }, [answerList]);

  /*
   * The character sheet, assembled from what the app already knows.
   *
   * Nothing new is stored for this and nothing new is counted. The rank is
   * the number of signals the recommender is already working from, the
   * stats are its own weights, and the quests are the gaps the guided
   * questions already look for.
   */
  /*
   * The hero, recomputed from everything already recorded.
   *
   * Nothing is incremented and nothing is stored, which is what makes a
   * reader who has used this for months arrive at level six rather than
   * level one, and what makes undoing a rating take its points back.
   */
  const hero = useMemo(() => {
    const features = new Set();
    for (const row of signals) for (const feature of featuresOf(row.game)) features.add(feature);
    const xp = xpFrom({ ratings, library, wishlist, backlog, answers: featureAnswers, features });
    const level = levelFromXp(xp);
    const stats = statsFrom({
      ratings,
      library,
      wishlist,
      backlog,
      answers: featureAnswers,
      features,
      level: level.level,
    });
    const codex = codexFrom({
      catalog: gamesData,
      signals,
      weights: geniusResult.taste?.weights ?? new Map(),
    });
    return {
      ...level,
      trophies: trophiesFrom(stats),
      codex,
      codexAt: codexProgress(codex),
    };
  }, [signals, ratings, library, wishlist, backlog, featureAnswers, geniusResult.taste]);

  /* A level-up, noticed once, by remembering the last level seen. */
  useEffect(() => {
    let before = 0;
    try {
      before = Number(localStorage.getItem(LEVEL_KEY)) || 0;
    } catch {
      before = 0;
    }
    try {
      localStorage.setItem(LEVEL_KEY, String(hero.level));
    } catch {
      // Without storage a level-up simply goes unremarked.
    }
    // Nothing on a first visit: an unknown previous level is not level zero.
    // eslint-disable-next-line react/set-state-in-effect
    if (before > 0 && hero.level > before) setLeveledTo(hero.level);
  }, [hero.level]);

  /*
   * Points, as they land.
   *
   * A level costs 100 * level^1.45, so the second one is a hundred points
   * away: four rated games with nothing said in between. The level-up card
   * is the big moment and it should stay rare, but between those the total
   * was moving in silence, and the moving total is the half of this that was
   * asked for and could not be seen.
   *
   * Only gains pop. Taking a game back off the wishlist really does take its
   * points back and the badge will show the smaller number, but flashing a
   * penalty at somebody for changing their mind would be a worse app.
   */
  const seenXp = useRef(null);
  useEffect(() => {
    const before = seenXp.current;
    seenXp.current = hero.xp;
    // The first reading is the total they arrived with, not a thing just
    // earned, so a reload must not replay the whole history at them.
    if (before === null || hero.xp <= before) return undefined;
    // eslint-disable-next-line react/set-state-in-effect
    setXpPop({ gained: hero.xp - before, at: Date.now() });
    return undefined;
  }, [hero.xp]);

  useEffect(() => {
    if (!xpPop) return undefined;
    const timer = setTimeout(() => setXpPop(null), 1200);
    return () => clearTimeout(timer);
  }, [xpPop]);

  const pickClass = useCallback(
    (id) => {
      setHeroClass(id);
      try {
        localStorage.setItem(CLASS_KEY, id);
      } catch {
        // The choice lasts for this visit only.
      }
      /*
       * Recorded as taste, not as a costume. A class grants answers about
       * the same features the guided questions write, so the picks move
       * immediately; without this the choice would be decoration and the
       * screen would be claiming otherwise.
       */
      for (const answer of answersForClass(id)) {
        answerFeature([answer.feature], answer.verdict);
      }
    },
    [answerFeature],
  );

  const character = useMemo(() => {
    const rank = rankFor(signals.length);
    const taste = geniusResult.taste;
    return {
      rank,
      title: titleFor(taste, rank.name),
      stats: statsFor(taste),
      coverage: coverageFor(signals.length, gamesData.length),
    };
  }, [signals, geniusResult.taste]);

  const questions = useMemo(
    () =>
      questionsFor(gamesData, geniusResult.taste, {
        limit: 10,
        asked: new Set(Object.keys(featureAnswers)),
      }),
    [geniusResult.taste, featureAnswers],
  );

  /*
   * The same gap the questions look for, put as two covers instead.
   *
   * `asked` is every feature already answered, in words or in covers, so the
   * two never ask the same thing twice. `skip` is every game the reader has
   * an opinion about: a duel between two games you have already rated is a
   * memory test, not a question.
   */
  const duelPairs = useMemo(() => {
    const opinionated = new Set([
      ...ratings.keys(),
      ...backlog.keys(),
      ...library,
      ...wishlist,
      ...hidden,
    ]);
    return duelsFor(gamesData, geniusResult.taste, {
      limit: 8,
      asked: new Set(Object.keys(featureAnswers)),
      skip: opinionated,
    });
  }, [geniusResult.taste, featureAnswers, ratings, backlog, library, wishlist, hidden]);

  /*
   * After `questions` on purpose: a quest to decide how you feel about a
   * kind of game is the same gap the guided questions look for, so it reads
   * that list rather than working it out a second time and risking two
   * answers to one question.
   */
  const quests = useMemo(
    () =>
      questsFor({
        signals,
        backlog,
        library,
        wishlist,
        ratings,
        catalog: gamesData,
        blankKinds: questions,
      }).slice(0, 4),
    [signals, backlog, library, wishlist, ratings, questions],
  );

  /*
   * A quest clears by disappearing, which is tidy and completely silent.
   * This is the half that says so: the ids open last time are kept, and
   * anything gone since has been done.
   *
   * Only ever one message, and only for something the reader did. Nothing
   * fires on a first visit, where there is no memory to compare against and
   * an empty set would otherwise read as having finished everything.
   */
  useEffect(() => {
    let before = [];
    try {
      const raw = JSON.parse(localStorage.getItem(QUESTS_KEY) ?? 'null');
      before = Array.isArray(raw) ? raw.filter((id) => typeof id === 'string') : [];
    } catch {
      before = [];
    }
    const done = before.length > 0 ? justFinished(quests, before) : [];
    try {
      localStorage.setItem(QUESTS_KEY, JSON.stringify(questsToRemember(quests)));
    } catch {
      // Without storage a finished quest simply goes unremarked.
    }
    // eslint-disable-next-line react/set-state-in-effect
    if (done.length > 0) setQuestDone(done[0]);
  }, [quests]);


  /**
   * The profile and what to leave out, as one string.
   *
   * A string rather than the objects themselves because the fetch below keys
   * off it: sets and maps are new on every render, so an effect watching them
   * would re-request the same picks for as long as the sheet stayed open.
   */
  const mirrorRequest = useMemo(() => {
    const taste = geniusResult.taste;
    /*
     * Answers count here as well. Gating on rated games alone meant a reader
     * who had only answered questions got picks from the written-up few
     * hundred and nothing from the 9,000 in the mirror, which is the half
     * the answers were most useful for.
     */
    if (!taste || (taste.positives === 0 && (taste.said?.yes ?? 0) === 0)) return null;
    const ruledOut = [
      ...(frozen?.ruledOut ?? ruledOutIds),
      ...rankingSignals.map((row) => row.game.id),
    ];
    const known = new Map(rateable.map((game) => [game.id, game]));
    return JSON.stringify({
      taste: packTaste(taste),
      // The mirror knows its own games by number, so anything already ruled
      // out goes back as the number it was indexed under.
      exclude: ruledOut.map((id) => known.get(id)?.storeRowId ?? id),
      // The mirror knows these games under other ids and slightly other
      // names, so the ids alone do not reach them.
      excludeTitles: [
        ...ruledOut.map((id) => known.get(id)?.title).filter(Boolean),
        /*
         * Games a write-up has already failed on a rating chip.
         *
         * The same game can hold two board ratings: Escape Academy is DJCTQ
         * 12 in its write-up and ESRB E10 in the mirror. The written half
         * dropped it from a kid-friendly list on the first, and the store
         * half put it straight back on the second, so it sat under "kid
         * friendly" wearing a teen badge. The hand-checked rating wins
         * everywhere else in this app, so it wins here.
         *
         * Ratings only, never genre. The two halves disagree about genre by
         * design rather than by error: the store calls Ender Lilies and Solar
         * Ash and 71 others Action, while their write-ups call them
         * Metroidvania and Platformer, and neither is wrong. Suppressing on
         * that disagreement took 73 games out of both halves at once, which
         * is worse than the chip having done nothing.
         */
        ...rateable
          .filter((game) => !game.fromStore && !passesRatingChips(game))
          .map((game) => game.title),
      ],
      // Enough for a grid. The sheet shows the first handful of them.
      limit: 48,
      newOnly: filters.newOnly,
      // Narrow before ranking, not after. Filtering the picks that came back
      // answers "which of your picks are horror"; the question somebody asks
      // by tapping a genre while reading their picks is "what horror is for
      // me", and those are different lists.
      // Always asked, in the store's own words. If the store has no such
      // genre it answers with none, which is the true answer: there are no
      // Metroidvanias in the mirror because the mirror does not use the word.
      genre: filters.genre === 'All' ? '' : filters.genre,
      familyOnly: filters.kidFriendly,
      noPurchases: filters.noPurchases,
    });
  }, [
    geniusResult,
    rateable,
    frozen,
    rankingSignals,
    ruledOutIds,
    filters.newOnly,
    filters.genre,
    filters.kidFriendly,
    filters.noPurchases,
    passesRatingChips,
  ]);

  // The sheet and the For you tab are the same picks on two surfaces, so
  // either one being open is reason enough to have ranked the store.
  const mirrorPicks = useMirrorPicks(mirrorRequest, geniusSurfaceOpen);

  /** Everything said no to, which is a thing worth counting even with no yes. */
  const ruledOutCount = useMemo(
    () => [...ratings.values()].filter((verdict) => verdict === 'dislike').length + hidden.size,
    [ratings, hidden],
  );

  const geniusReasons = useMemo(
    () =>
      new Map(
        geniusPicks.map((pick) => [pick.game.id, pick.reason ?? (pick.hits ? explain(pick.hits) : undefined)]),
      ),
    [geniusPicks],
  );

  // Lay down the baseline price for anything newly wishlisted, once its live
  // price arrives. Written once per game and never revised, so the comparison
  // stays anchored to the day you added it.
  useEffect(() => {
    if (wishlist.size === 0) return;
    let added = false;
    const next = { ...wishlistPrices };
    for (const game of gamesData) {
      if (!wishlist.has(game.id) || next[game.id]) continue;
      const price = byTitle.get(game.title)?.price;
      if (!price || typeof price.final !== 'number') continue;
      next[game.id] = {
        final: price.final,
        formatted: price.finalFormatted,
        at: new Date().toISOString().slice(0, 10),
      };
      added = true;
    }
    if (!added) return;
    // eslint-disable-next-line react/set-state-in-effect
    setWishlistPrices(next);
    try {
      localStorage.setItem(WISHLIST_PRICES_KEY, JSON.stringify(next));
    } catch {
      // Storage is a convenience; the comparison just resets next visit.
    }
  }, [wishlist, byTitle, wishlistPrices]);

  /** Wishlisted games that are cheaper now than when they went on the list. */
  const wishlistDrops = useMemo(() => {
    const drops = [];
    for (const game of gamesData) {
      if (!wishlist.has(game.id)) continue;
      const price = byTitle.get(game.title)?.price;
      const baseline = wishlistPrices[game.id];
      if (!price || !baseline || typeof price.final !== 'number') continue;
      if (price.final < baseline.final) {
        drops.push({
          game,
          price,
          baseline,
          savedCents: baseline.final - price.final,
        });
      }
    }
    return drops.sort((a, b) => b.savedCents - a.savedCents);
  }, [wishlist, byTitle, wishlistPrices]);

  const savingsById = useMemo(
    () => new Map(wishlistDrops.map((drop) => [drop.game.id, drop.savedCents])),
    [wishlistDrops],
  );

  // The wishlist can only be mailed about if the server knows it exists, so
  // this is the one thing the app keeps off the phone, and only once asked.
  const savedStoreGames = useMemo(
    () =>
      storeRowCache
        .map(storeRowAsGame)
        .filter(
          (game) => wishlist.has(game.id) || library.has(game.id) || dealAlerts.has(game.id),
        ),
    [storeRowCache, wishlist, library, dealAlerts],
  );

  /**
   * The catalog, plus every store game that has been saved.
   *
   * Below this line nothing tells the two apart: same filters, same sorts,
   * same cards. A store row simply carries fewer facts, so the hand-made
   * filters pass over it on their own rather than having to be told to.
   */
  const catalog = useMemo(
    () => (savedStoreGames.length > 0 ? [...gamesData, ...savedStoreGames] : gamesData),
    [savedStoreGames],
  );

  const alerts = useAlerts(wishlist, dealAlerts, filters.region, savedStoreGames);

  // Keeps typing responsive while React re-filters in the background.
  const deferredQuery = useDeferredValue(filters.q);

  // Relevance for the current query, or null when nothing is being searched.
  // Title matches decide the result on their own; the genre/tag pass only runs
  // when no title matched at all, so "roguelike" finds roguelikes without
  // letting tags dilute a search for a name.

  /**
   * Upcoming and just-released games, in the catalog's shape.
   *
   * Unlike the store mirror this is small enough to hold in full, so it needs
   * no server paging and no special render path: it is simply the pool the
   * "Coming soon" collection filters, and every sort, chip and card works on
   * it unchanged.
   */
  const upcomingGames = useMemo(() => {
    const rows = [...(upcoming.data?.games ?? []), ...(upcoming.data?.recent ?? [])];
    return rows
      .filter((row) => row?.id && row?.title)
      .map((row) => storeRowAsGame(upcomingAsStoreRow(row), 'upcoming'));
  }, [upcoming.data]);

  /**
   * What people are playing now.
   *
   * There is no play-count anywhere in this app's reach, so this does
   * not pretend to have one. It takes the games that came out recently
   * and orders them by how many people have rated them, which is the
   * nearest thing the store publishes to a crowd, and says so in the
   * blurb rather than calling it an algorithm.
   *
   * Recent releases only. Ranking the whole catalogue this way returns
   * the same handful of enormous games for ever, which is the fixed
   * shelf this is meant to replace.
   */
  const trendingGames = useMemo(() => {
    const rows = trending.data?.games ?? [];
    return rows
      .filter((row) => row?.id && row?.title)
      .map((row) => ({
        ...storeRowAsGame(upcomingAsStoreRow(row), 'upcoming'),
        // Why it is here, in the shelf's own words: "3 stories this week",
        // "Out tomorrow", "Out 6 days ago". A shelf about right now owes the
        // reader the reason, or it is just another list of games.
        trendingWhy: row.trendingWhy ?? null,
      }));
  }, [trending.data]);

  /**
   * Is a search running that the release calendar should answer too?
   *
   * Not on the Soon shelf, where the calendar is already the whole pool and
   * adding it again would list everything twice.
   */
  const searchingAhead =
    deferredQuery.trim().length > 1 && filters.collection !== 'soon';

  /**
   * Searching looks in the whole store as well as the catalog.
   *
   * Typing a game's name and being told it is "not here, try the wider
   * store" is the clearest way the two halves gave themselves away as two
   * halves. The mirror is searched server side alongside the local catalog,
   * and the results arrive as ordinary games.
   *
   * The collection that already is the store does its own searching, and the
   * calendar is its own pool, so neither needs this.
   */
  const searchingWidely =
    deferredQuery.trim().length > 1 &&
    filters.collection !== 'all' &&
    filters.collection !== 'soon';

  const storeSearch = useStoreSearch({
    active: searchingWidely,
    q: searchingWidely ? deferredQuery.trim() : '',
    genre: '',
    sort: 'relevance',
  });

  const storeMatches = useMemo(() => {
    if (!searchingWidely) return [];
    // A game that is in the catalog, or already saved from the store, is
    // itself: the richer copy wins and the duplicate is dropped.
    const known = new Set(gamesData.map((game) => fold(game.title)));
    const saved = new Set(savedStoreGames.map((game) => game.id));
    return (storeSearch.games ?? [])
      .filter((row) => row?.name && !known.has(fold(row.name)) && !saved.has(`store:${row.id}`))
      .map((row) => storeRowAsGame(row));
  }, [searchingWidely, storeSearch.games, savedStoreGames]);

  const searching = deferredQuery.trim().length >= 2;

  const pool = useMemo(() => {
    const base = storeMatches.length > 0 ? [...catalog, ...storeMatches] : catalog;
    /*
     * The shelf decides the pool only while nobody is searching.
     *
     * These two returns were unconditional, and the app opens on Trending,
     * so the pool a search scored against was the handful of trending rows.
     * Anything the store's own search could not answer therefore returned
     * nothing at all: "pixel art" matches 57 written-up games on their art
     * style, the mirror has no art style to match on, and the one half that
     * could answer was not in the pool to be asked.
     *
     * Which is the rule stated a few lines down, that a search is a question
     * about everything rather than about this shelf. It was enforced for
     * every shelf except the two that replace the pool outright, and one of
     * those is the shelf the app opens on.
     */
    if (!searching) {
      if (filters.collection === 'trending') return trendingGames;
      if (filters.collection === 'soon') return upcomingGames;
    }

    /*
     * A search looks ahead of the release calendar as well as behind it.
     *
     * The calendar was its own pool, reachable only by picking the Soon
     * shelf first, so typing the name of a game that is not out yet found
     * nothing from anywhere else in the app. Reported as not being able to
     * find upcoming games at all, which was exactly right: the one surface
     * that knows about them is the one you had to already be on.
     *
     * Only while searching. Browsing a shelf is asking what is on it, and
     * salting every shelf with unreleased games answers a question nobody
     * asked; typing a name is asking whether this app knows that game, and
     * "yes, in March" is a real answer to it.
     */
    return searchingAhead ? [...base, ...upcomingGames] : base;
  }, [
    filters.collection,
    searching,
    upcomingGames,
    trendingGames,
    catalog,
    storeMatches,
    searchingAhead,
  ]);

  /**
   * Whether this shelf is drawn by paging the store, or filtered here.
   *
   * All and PS Plus are the whole mirror, which is far too big to hold, so
   * they hand rendering to a component that pages the server. That component
   * is told about the filters the server can apply and knows nothing of the
   * rest, which was fine until two of the rest stopped being browse filters.
   *
   * Wishlist and Owned are not questions about the store. They are questions
   * about a few dozen rows this app already holds, and the store cannot
   * answer either one. Sending them through the pager meant the toggle
   * silently did nothing: hearting an upcoming game and tapping Wishlist on
   * the default shelf returned all 9,222 games, which reads exactly like the
   * game was never saved.
   *
   * So when either is on, the shelf stops being the store. The ordinary grid
   * already filters both correctly, and `catalog` already carries every
   * saved store row, upcoming ones included, so there is nothing to page.
   */
  /**
   * A search is a question about everything, not about this shelf.
   *
   * Reported as the search getting stuck to the filters, and it was
   * worse than that. Typing a name while on For you returned the picks
   * unchanged, because that shelf is ranked rather than filtered and
   * never consulted the query at all: searching "hollow knight" on the
   * screen the app opens with answered with BeamNG.drive. On Cozy or a
   * wishlist the query did apply and the shelf then removed everything,
   * which reads the same way to a reader: nothing works.
   *
   * So a query takes the view over. The shelf steps aside, every
   * narrowing filter stops applying, and the whole catalogue answers.
   *
   * Bypassed rather than cleared, which is the point. The filters keep
   * their state while the search runs, so clearing the box puts the
   * reader back on the shelf they were on with the chips they had set,
   * and nothing they chose was thrown away to answer one question.
   */
  /*
   * Four of the filters ask something only the write-ups can answer.
   *
   * Art style, protagonist, upgrade type and the catalogue's own genres
   * come from the hand-written entries. The store mirror of 9,222 games
   * carries none of those fields, and its genre vocabulary meets the
   * catalogue's in three values out of sixteen, so there is no version of
   * "show me the pixel-art ones" the mirror could answer even in principle.
   *
   * They were being handed to the shelf and quietly dropped. The select
   * moved, the URL gained `&art=2D`, and the same 9,222 games stayed on
   * screen, cold load included. Reported as the filters not doing
   * anything, which is exactly what they were doing.
   *
   * So the shelf becomes the write-ups while one of these is set, which is
   * the only honest answer and the same thing the wishlist and library
   * filters already do a line below.
   */
  const writeUpOnly =
    filters.genre !== 'All' ||
    filters.protagonist !== 'All' ||
    filters.artStyle !== 'All' ||
    filters.upgrade !== 'All' ||
    /*
     * On sale and At its lowest belong here too, for a different reason.
     *
     * Those are facts about a price, and prices are not in the mirror: they
     * are read per game on the device and cached. So the mirror cannot be
     * asked for the discounted ones any more than it can be asked for the
     * pixel-art ones, and both pills sat on the main shelf doing nothing at
     * all. Reported exactly that way: Deals picked in the sheet while the
     * bar said All, and only the bar was obeyed.
     *
     * The Deals chip always worked because it is not a mirror shelf, which
     * is what made one of the two look broken while the other did not.
     */
    filters.sale ||
    filters.atFloor;

  /** Said in the reader's words, not the field names, and only when set. */
  const writeUpFields = [
    filters.genre !== 'All' && 'the kind of game',
    filters.protagonist !== 'All' && 'who you play',
    filters.artStyle !== 'All' && 'art style',
    filters.upgrade !== 'All' && 'upgrade type',
    filters.sale && 'being on sale',
    filters.atFloor && 'being at its lowest',
  ].filter(Boolean);

  const storePaged =
    searching ||
    ((filters.collection === 'all' || filters.collection === 'plus') &&
      !writeUpOnly &&
      !filters.wishlist &&
      filters.owned === 'any');

  const searchScores = useMemo(() => {
    const query = parseQuery(deferredQuery);
    if (!query.folded) return null;

    /*
     * A kind of game, asked for by name.
     *
     * The write-ups carry sharper genres than the store does, and six
     * mood tags, and none of it was searchable: "metroidvania" found
     * nothing although thirty-six games are labelled exactly that.
     *
     * Added to the title pass rather than kept as a fallback. The
     * fallback only ran when nothing matched by name, so one game
     * happening to have "puzzle" in its title was enough to hide every
     * puzzle game from somebody who asked for puzzles.
     */
    const asked = conceptFor(deferredQuery);
    const CONCEPT = 200;

    const titles = new Map();
    for (const game of pool) {
      const row = SEARCH_ROWS.get(game.id) ?? game.searchRow;
      const score = scoreMatch(row.title, query);
      if (score > 0) titles.set(game.id, score + 1000);
      else if (asked && matchesConcept(game, asked)) titles.set(game.id, CONCEPT);
    }
    if (titles.size > 0) return titles;

    const meta = new Map();
    for (const game of pool) {
      const row = SEARCH_ROWS.get(game.id) ?? game.searchRow;
      const score = scoreMatch(row.meta, query);
      if (score > 0) meta.set(game.id, score);
    }
    return meta;
  }, [deferredQuery, pool]);

  /**
   * Curated games the mirror does not have, for a search inside All.
   *
   * The mirror is built by walking concept ids, and a good part of the PS4
   * back catalogue does not have a concept page to walk: Outer Wilds, No
   * Man's Sky, Firewatch and Stardew Valley are all in the catalog here with
   * product-path store links, and all four return nothing from the mirror.
   * 107 of the 306 written-up games are missing from it, 101 of them PS4.
   *
   * Making All store-backed therefore broke searching for them from the
   * default view, which is as basic a thing as this app does. They are put
   * back in front of the store results, which is also the right order: a game
   * with a full write-up is a better answer than a store row.
   */
  /*
   * The written-up games shown ahead of the store's own results.
   *
   * These are handed to the shelf as a separate list, so every filter the
   * shelf applies has to be applied to them too or they walk straight past
   * it. That is how Dead Cells, Moonlighter, Celeste and Rayman Legends
   * stayed on the PS Plus shelf for a reader who cannot run any of them.
   */
  const portalOnly = useCallback(
    (list) => (filters.portal ? list.filter((game) => playsOnPortal(game)) : list),
    [filters.portal],
  );

  const curatedOnlyMatches = useMemo(() => {
    // From any shelf now, because a search is answered from everywhere.
    if (filters.collection !== 'all' && !searching) return [];
    const query = deferredQuery.trim();
    if (query.length < 2 || !searchScores) return [];

    /*
     * The calendar's matches come first too, for the same reason.
     *
     * All is drawn by paging the store mirror, and the mirror is a walk of
     * concept pages that exist, so a game announced for March is not in it.
     * This slot is already how a written-up game the mirror lacks gets in
     * front of the store results, and an unreleased game needs exactly the
     * same door.
     *
     * By id, so a game that is both on the calendar and in the mirror is
     * listed once. The calendar's copy wins: it carries the release date,
     * which is the thing somebody searching for an unreleased game wants.
     */
    const seen = new Set();
    const both = [...upcomingGames, ...catalog].filter((game) => {
      if (seen.has(game.id)) return false;
      seen.add(game.id);
      return true;
    });

    return both
      .filter((game) => searchScores.has(game.id) && !hidden.has(game.id))
      .sort((a, b) => (searchScores.get(b.id) ?? 0) - (searchScores.get(a.id) ?? 0))
      .slice(0, 24)
      .map((game) => ({
        ...game,
        storeLive: byTitle.get(game.title) ?? game.storeLive,
        /*
         * Says only what is certain.
         *
         * The line used to read "the store mirror has no page for it" for
         * every written-up game in these results. That was close enough when
         * the mirror was smaller; it now holds 177 of the 306, so it was
         * wrong more often than right, and DREDGE sat under a label saying
         * the store had never heard of it.
         *
         * Telling the two apart needs to know whether the mirror has this
         * title, and nothing here does: byTitle is the live price feed for
         * the written-up games, so it answers yes for all of them. Rather
         * than guess, this says the part that is true either way.
         */
        curatedReason:
          game.coverage === 'upcoming'
            ? calendarLine(game)
            : 'Written up here, so this one comes first',
      }));
  }, [
    filters.collection,
    searching,
    deferredQuery,
    searchScores,
    catalog,
    upcomingGames,
    hidden,
    byTitle,
  ]);

  const filteredGames = useMemo(() => {
    const collection = COLLECTIONS.find((entry) => entry.value === filters.collection);

    const isGenius = filters.collection === 'genius';
    const geniusRank = isGenius
      ? new Map(geniusPicks.map((pick, index) => [pick.game.id, index]))
      : null;

    const matches = pool.filter((game) => {
      if (hidden.has(game.id)) return false;

      /*
       * While a search runs, only the search decides.
       *
       * Hiding still applies, because a game somebody hid is a game they
       * asked never to see again and a search is not a way around that.
       * Everything below this line is a way of narrowing a shelf, and a
       * search is not a shelf.
       */
      /*
       * Above the search, unlike every other narrowing filter.
       *
       * This is not a way of narrowing a shelf, it is a fact about what the
       * reader can start. Searching "hollow knight" on a Portal with no
       * console should not surface a game that will never run on it, and the
       * first version of this sat below the early return and did exactly
       * that: nine PS4 games across the PS Plus shelf and a search.
       */
      if (filters.portal && !playsOnPortal(game)) return false;

      /*
       * And the subscription, for the same reason, above the search.
       *
       * The line this file draws is between facts about the reader and ways
       * of narrowing a shelf. Who is playing and what they can stream are
       * facts, and survive a search; on sale and at its lowest are shelf
       * narrowings, and step aside for one. What is already covered by the
       * subscription is a fact of the same kind: searching a title does not
       * make somebody stop paying for Plus, and for a reader who opened the
       * app to find something free tonight it is the whole question.
       *
       * If it empties a search the empty state already offers to clear the
       * search and the filters together, which is the way back out.
       */
      if (filters.plusOnly && !byTitle.get(game.title)?.price?.plus?.included) return false;

      if (searching) return searchScores ? searchScores.has(game.id) : true;

      if (isGenius && !geniusRank.has(game.id)) return false;
      if (collection?.tag && !game.tags.includes(collection.tag)) return false;
      if (filters.collection === 'plus' && !byTitle.get(game.title)?.price?.plus?.included)
        return false;
      if (filters.collection === 'deals' && !(byTitle.get(game.title)?.price?.discountPercent > 0))
        return false;
      if (searchScores && !searchScores.has(game.id)) return false;
      if (filters.genre !== 'All' && game.genre !== filters.genre) return false;
      if (filters.protagonist !== 'All' && game.protagonist !== filters.protagonist) return false;
      if (filters.artStyle !== 'All' && game.artStyle !== filters.artStyle) return false;
      if (filters.upgrade !== 'All' && game.ps5Upgrade !== filters.upgrade) return false;
      if (filters.kidFriendly && !isKidFriendly(game.ageRating)) return false;
      /*
       * Who is playing outranks a search.
       *
       * Every other narrowing filter steps aside while somebody is typing,
       * because a search is a question about the whole catalogue. This one
       * does not. If a five-year-old is holding the pad, they are still
       * holding it when a search runs, and a filter that quietly lifts
       * itself at the moment somebody goes looking is worse than no filter.
       */
      if (!suitsAudience(game, audienceFor(filters.audience))) return false;
      if (filters.newOnly && !isNewRelease(game, openedAt)) return false;
      // Unrated is unknown, not innocent: the same rule the kid filter uses.
      if (filters.noPurchases && (!game.ageRating || hasInGamePurchases(game.ageRating)))
        return false;
      if (filters.owned === 'owned' && !library.has(game.id)) return false;
      if (filters.owned === 'unowned' && library.has(game.id)) return false;
      if (filters.wishlist && !wishlist.has(game.id)) return false;
      if (filters.collection === 'backlog' && !backlog.has(game.id)) return false;
      if (filters.sale && !(byTitle.get(game.title)?.price?.discountPercent > 0)) return false;
      if (filters.atFloor) {
        const entry = byTitle.get(game.title);
        // No record is not the same as not at the floor, but it cannot be
        // shown as one either, so an unproven game is excluded rather than
        // claimed. The chip says "proven" for exactly that reason.
        if (!priceStanding(entry?.price, entry?.history)?.atLow) return false;
      }
      return true;
    });

    // While a search is running, closeness to what was typed is the order
    // that makes sense; an explicit sort still overrides it.
    if (searchScores && filters.sort === 'catalog') {
      return [...matches].sort(
        (a, b) =>
          searchScores.get(b.id) - searchScores.get(a.id) || a.title.localeCompare(b.title),
      );
    }

    const liveFor = (game) => byTitle.get(game.title);

    // The deals view ranks itself: deepest discount first, then biggest saving
    // in absolute terms, unless the reader picked an explicit sort.
    if (filters.collection === 'deals' && filters.sort === 'catalog') {
      return [...matches].sort((a, b) => {
        const priceA = liveFor(a)?.price;
        const priceB = liveFor(b)?.price;
        const cut = (priceB?.discountPercent ?? 0) - (priceA?.discountPercent ?? 0);
        if (cut !== 0) return cut;
        const savedA = (priceA?.initial ?? 0) - (priceA?.final ?? 0);
        const savedB = (priceB?.initial ?? 0) - (priceB?.final ?? 0);
        return savedB - savedA;
      });
    }

    // The picks arrive ranked, so catalog order means "keep the ranking".
    if (isGenius && filters.sort === 'catalog') {
      return [...matches].sort((a, b) => geniusRank.get(a.id) - geniusRank.get(b.id));
    }

    if (filters.sort === 'catalog') return matches;

    const liveOf = liveFor;
    const priceOf = (game) => liveOf(game)?.price?.final ?? Number.POSITIVE_INFINITY;
    const discountOf = (game) => liveOf(game)?.price?.discountPercent ?? -1;
    // "Best time to buy" ranks the lowest drop-likelihood first: the games
    // least likely to get cheaper are the ones worth buying today.
    const buyScoreOf = (game) => liveOf(game)?.prediction?.score ?? Number.POSITIVE_INFINITY;

    return [...matches].sort((a, b) => {
      if (filters.sort === 'title') return a.title.localeCompare(b.title);
      if (filters.sort === 'price') return priceOf(a) - priceOf(b);
      if (filters.sort === 'buy') return buyScoreOf(a) - buyScoreOf(b);
      return discountOf(b) - discountOf(a);
    });
  }, [pool, searchScores, searching, filters, wishlist, library, hidden, backlog, byTitle, geniusPicks, openedAt]);

  // Cards are added as you reach them rather than all at once; a different
  // filter, sort or collection is a different list, so it starts over.
  const { limit: shownLimit, attachEnd, hasMore } = usePagedList(
    filteredGames.length,
    `${filters.collection}|${filters.sort}|${filters.view}|${filteredGames.length}`,
  );
  const shownGames = useMemo(
    () => filteredGames.slice(0, shownLimit),
    [filteredGames, shownLimit],
  );

  /**
   * What the swipeable view shows, which is not always what the grid shows.
   *
   * For you is ranked by the picker, not filtered out of a pool, and a good
   * half of its picks are store games that were never in `catalog`: the
   * picker is handed the mirror, the grid pipeline is not. In the grid that
   * is handled by GeniusPanel, which takes the picks directly. The feed had
   * no such branch, so it fell through to the ordinary pipeline, which
   * could not find the picks and rendered "No games match these filters"
   * over a shelf whose own chip said 48.
   *
   * It had been that way unnoticed because nothing opened on it: the sweep
   * checks For you in the grid and the feed on All, never the two together.
   * Now that a plain launch lands exactly there, it is the first screen.
   */
  const feedSlides = useMemo(() => {
    // A search is answered by the search, not by the picker: For you is
    // ranked rather than filtered, so it would hand back its picks
    // whatever was typed.
    if (filters.collection !== 'genius' || searching) {
      return shownGames.map((game) => ({ key: game.id, game, reason: undefined }));
    }
    return mergeGeniusPicks({
      picks: geniusPicks,
      mirror: mirrorPicks,
      newOnly: filters.newOnly,
      openedAt,
      storeRowCache,
    }).filter((entry) => !hidden.has(entry.game.id));
  }, [
    filters.collection,
    filters.newOnly,
    searching,
    shownGames,
    geniusPicks,
    mirrorPicks,
    storeRowCache,
    hidden,
    openedAt,
  ]);

  // Scanning a list of discounts, the useful number is not how many are
  // discounted but how many are as cheap as this record has ever seen them.
  const atFloorCount = useMemo(() => {
    let count = 0;
    for (const game of filteredGames) {
      const live = byTitle.get(game.title);
      if (priceStanding(live?.price, live?.history)?.atLow) count += 1;
    }
    return count;
  }, [filteredGames, byTitle]);

  // Every game, whatever it runs on. The catalog used to hide PS5-only
  // titles unless asked, which made the default view a smaller library than
  // the one it reported having.
  const visiblePool = pool;

  // Chip counts have to keep describing the catalog whatever is being
  // browsed, or switching to Coming soon would read every other chip as zero.
  const catalogPool = catalog;

  /*
   * What the evening picker may choose from.
   *
   * The written-up games, because those are the ones with a genre worth
   * reading a sitting off and a write-up to open. Minus anything hidden, and
   * minus what a Portal cannot stream when that is how the reader plays:
   * answering "what tonight" with a game they cannot start is the one answer
   * that is worse than no answer.
   */
  const tonightPool = useMemo(
    () =>
      catalogPool.filter(
        (game) => !hidden.has(game.id) && (!filters.portal || playsOnPortal(game)),
      ),
    [catalogPool, hidden, filters.portal],
  );

  /*
   * The quick-run stack: games with nothing said about them yet.
   *
   * Built from the same pool the evening picker uses, so a Portal reader is
   * never asked to judge a game they cannot play.
   */
  const deckGames = useMemo(
    () =>
      deckFor(tonightPool, {
        limit: 20,
        exclude: new Set([...ratings.keys(), ...backlog.keys(), ...library, ...wishlist]),
      }),
    [tonightPool, ratings, backlog, library, wishlist],
  );

  const saleCount = useMemo(
    () => catalogPool.filter((game) => byTitle.get(game.title)?.price?.discountPercent > 0).length,
    [catalogPool, byTitle],
  );

  /**
   * Written-up games a Plus tier covers, read from their live price.
   *
   * These and the store's own scan answer the same question from different
   * ends, and neither covers the other: the price read only runs for the
   * written-up catalog, and the scan only reaches games that are in the
   * mirror. So the collection shows both, with these first.
   */
  const curatedPlusGames = useMemo(() => {
    const covered = catalogPool.filter(
      (game) => byTitle.get(game.title)?.price?.plus?.included,
    );
    // Typing in this collection has to narrow it. Without this the written-up
    // half ignored the query entirely: searching "Dredge" inside PS Plus
    // still listed Horizon Forbidden West and every other covered game,
    // while the store half filtered correctly, which reads as the search
    // being broken rather than as two lists with different rules.
    const narrowed =
      deferredQuery.trim().length > 1 && searchScores
        ? covered.filter((game) => searchScores.has(game.id))
        : covered;
    // The store panel reads live data off the game, so it has to travel with
    // it; without this the card shows a loading bar where the price and the
    // PS Plus badge belong.
    return narrowed.map((game) => ({ ...game, storeLive: byTitle.get(game.title) }));
  }, [catalogPool, byTitle, deferredQuery, searchScores]);
  const plusCount = curatedPlusGames.length;

  // Over the whole pool, not the filtered results: a chip that counted its own
  // output would read zero the moment you switched it on.
  const atFloorTotal = useMemo(
    () =>
      visiblePool.filter((game) => {
        const entry = byTitle.get(game.title);
        return priceStanding(entry?.price, entry?.history)?.atLow;
      }).length,
    [visiblePool, byTitle],
  );

  const kidFriendlyCount = useMemo(
    () => catalogPool.filter((game) => isKidFriendly(game.ageRating)).length,
    [catalogPool],
  );

  /*
   * Counted over the write-ups, like every other chip here.
   *
   * It is the smaller of the two numbers in the app and the honest one to
   * put on this chip: the store mirror's 6,870 PS5 rows are what the shelf
   * will show, but the mirror is paged by the server and that total is not
   * something the device holds. A chip promising 6,870 beside a shelf
   * counting 164 would be the app contradicting itself, which is the exact
   * fault the store count line downstairs already had to be fixed for.
   */
  const portalCount = useMemo(
    () => catalogPool.filter((game) => playsOnPortal(game)).length,
    [catalogPool],
  );

  const noPurchasesCount = useMemo(
    () =>
      catalogPool.filter((game) => game.ageRating && !hasInGamePurchases(game.ageRating)).length,
    [catalogPool],
  );

  /**
   * Out in the last ninety days and already out.
   *
   * Counted over the written-up games, which is what the chip sits above;
   * the store half is filtered at the other end, where the release dates for
   * all 9,222 live. A game with no date is unknown rather than new.
   */
  const newCount = useMemo(
    () => catalogPool.filter((game) => isNewRelease(game, openedAt)).length,
    [catalogPool, openedAt],
  );

  const collectionCounts = useMemo(() => {
    // A lookup rather than another rung on a ternary ladder: there are now
    // five collections that count something of their own and the nesting had
    // stopped being readable.
    const special = {
      all: storeSize,
      curated: catalogPool.length,
      soon: upcomingGames.length,
      trending: trendingGames.length,
      deals: saleCount,
      // Both ends of the same question. The overlap is small while the scan
      // is early, and a chip that undercounts is worse than one that is a
      // little generous about a game appearing on both lists.
      //
      // On a Portal it counts the streamable half instead. A chip promising
      // 188 over a shelf that can only ever show 169 is the app telling the
      // reader about games it is itself refusing to list.
      plus: filters.portal
        ? curatedPlusGames.filter((game) => playsOnPortal(game)).length + storePlusPs5
        : plusCount + storePlus,
      genius: geniusPicks.length,
    };
    const counts = {};
    for (const entry of COLLECTIONS) {
      counts[entry.value] =
        entry.value in special
          ? (special[entry.value] ?? null)
          : entry.tag
            ? catalogPool.filter((game) => game.tags.includes(entry.tag)).length
            : catalogPool.length;
    }
    return counts;
  }, [
    catalogPool,
    saleCount,
    plusCount,
    curatedPlusGames,
    filters.portal,
    storePlus,
    storePlusPs5,
    geniusPicks,
    storeSize,
    upcomingGames,
    trendingGames,
  ]);

  const activeGame = activeGameId ? gamesData.find((game) => game.id === activeGameId) : null;

  const clearFilters = () =>
    setFilters((previous) => ({
      ...DEFAULT_FILTERS,
      region: previous.region,
      sort: previous.sort,
      collection: previous.collection,
    }));

  // Removable chips so a collapsed bar still shows what is being filtered.
  const activeChips = useMemo(() => {
    const chips = [];
    const add = (key, label, clear) => chips.push({ key, label, clear });
    if (filters.q) add('q', `"${filters.q}"`, () => set('q', ''));
    if (filters.genre !== 'All') add('genre', filters.genre, () => set('genre', 'All'));
    if (filters.protagonist !== 'All')
      add('protagonist', filters.protagonist, () => set('protagonist', 'All'));
    if (filters.artStyle !== 'All') add('art', filters.artStyle, () => set('artStyle', 'All'));
    if (filters.upgrade !== 'All') add('upgrade', filters.upgrade, () => set('upgrade', 'All'));
    if (filters.portal) add('portal', 'On a PS Portal', () => set('portal', false));
    if (filters.sale) add('sale', 'On sale', () => set('sale', false));
    if (filters.atFloor) add('floor', 'At its lowest', () => set('atFloor', false));
    if (filters.plusOnly) add('plus', 'On PS Plus', () => set('plusOnly', false));
    if (filters.kidFriendly) add('kids', 'Kid friendly', () => set('kidFriendly', false));
    if (filters.noPurchases)
      add('nomtx', 'No in-game purchases', () => set('noPurchases', false));
    if (filters.newOnly) add('new', 'New releases', () => set('newOnly', false));
    if (filters.wishlist) add('wishlist', 'Wishlist', () => set('wishlist', false));
    if (filters.owned !== 'any')
      add('owned', filters.owned === 'owned' ? 'In my library' : 'Not owned', () =>
        set('owned', 'any'),
      );
    return chips;
  }, [filters, set]);

  const activeFilterCount = activeChips.length;

  /** The ones a search has set aside, which is everything but the query. */
  const pausedChips = activeChips.filter((chip) => chip.key !== 'q');

  /**
   * What a search stepped over, in a sentence, or nothing to say.
   *
   * The greyed chips only appear in the compact header, which means
   * they are not there in the state most searches start from. This line
   * sits with the results, where it is always read, and it exists
   * because a search that quietly ignores a shelf is as confusing as
   * one that quietly obeys it: the reader should be told either way.
   */
  const setAside = useMemo(() => {
    if (!searching) return null;
    const shelf =
      filters.collection !== 'all'
        ? (COLLECTIONS.find((entry) => entry.value === filters.collection)?.label ?? null)
        : null;
    const parts = [...(shelf ? [shelf] : []), ...pausedChips.map((chip) => chip.label)];
    if (parts.length === 0) return null;
    const listed =
      parts.length === 1
        ? parts[0]
        : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
    return `${listed} ${parts.length === 1 ? 'is' : 'are'} waiting until you clear the search.`;
  }, [searching, filters.collection, pausedChips]);

  // The feed scrolls inside its own container, so the window listener never
  // fires there. Keeping the bar compact also keeps the slide height stable.
  const compact = scrolled || filters.view === 'feed';

  const filtersActive =
    Boolean(filters.q) ||
    filters.sale ||
    filters.atFloor ||
    filters.plusOnly ||
    filters.wishlist ||
    filters.kidFriendly ||
    filters.owned !== 'any' ||
    activeFilterCount > 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-50">
      {/* Control bar. Collapses to a single compact row as soon as you scroll
          down, and springs back the moment you scroll up. */}
      <header
        ref={barRef}
        style={{ paddingTop: 'calc(var(--inset-top) + var(--bar-pad))' }}
        /*
         * Not sticky while the filter sheet is open.
         *
         * The sheet renders inside this bar, which makes the bar 976px tall
         * on an 874px screen. A sticky element taller than the viewport is
         * pinned at the top and never moves, so everything past the fold is
         * unreachable: scrolling the page ten thousand pixels left the "Show
         * N games" button sitting at 906, off the bottom, for ever. Reported
         * as a button that cannot be pressed, and it could not.
         *
         * Letting the bar scroll away while the sheet is open is the small
         * fix. The chips go with it, which is fine: they are part of the
         * panel you are already reading.
         */
        className={`gutter z-20 transition-[padding] duration-300 ease-swift ${
          sheetOpen ? 'relative' : 'sticky top-0'
        } ${
          filters.view === 'feed'
            ? 'feed-header absolute inset-x-0 border-b-0 bg-transparent'
            : 'border-b border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 backdrop-blur'
        } ${compact ? '[--bar-pad:0.5rem] pb-2' : '[--bar-pad:0.75rem] pb-3 sm:pb-4 sm:[--bar-pad:1rem]'}`}
      >
        <div className="mx-auto max-w-7xl">
          {/* Always-visible row: identity, search, filters, view switch. */}
          <div className="flex items-center gap-2">
            <h1
              className={`hidden shrink-0 font-bold tracking-tight text-slate-800 dark:text-slate-100 transition-all duration-300 ease-swift sm:block ${
                compact ? 'text-base' : 'text-lg sm:text-2xl'
              }`}
            >
              PS<span className="text-indigo-600 dark:text-indigo-300">4→5</span>
              <span className="hidden sm:inline"> Catalog</span>
            </h1>

            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search games, studios or a kind of game"
                /* Names what it can do, because none of it is visible
                   otherwise: a box labelled "Search games" is a box you
                   type a title into, and the studio and kind searches
                   would go unused by anyone not told they exist. */
                placeholder="Search games, studios, horror…"
                enterKeyHint="search"
                className="w-full rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 py-2 pl-8 pr-10 text-base outline-none transition-all duration-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 sm:py-1.5 sm:text-sm"
                value={filters.q}
                onChange={(event) => set('q', event.target.value)}
              />
              {/*
                * Its own clear button, because the native one is not there.
                *
                * `type="search"` gets a cancel cross on desktop Safari and
                * nothing at all on iOS, which is the phone this is used on.
                * So clearing a search meant holding backspace, and the app
                * was reported as needing far too many presses. The native
                * one is hidden in index.css so the two never both appear.
                */}
              {filters.q && (
                <button
                  type="button"
                  onClick={() => set('q', '')}
                  aria-label="Clear the search"
                  className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/*
              * The level, in the header, on every screen.
              *
              * This lived as a grey pill on the For you shelf labelled with
              * the reader's title, "Adept of a woman in the lead", which
              * says nothing about levels and is on one tab out of four.
              * Reported as not being able to find it anywhere, which was
              * fair: nothing on screen suggested there was anything to find.
              *
              * A number in a box is the thing people look for, so that is
              * what it shows.
              */}
            <span className="relative shrink-0">
              <button
                type="button"
                onClick={() => setSheetOpenCharacter(true)}
                aria-label={`Level ${hero.level}, ${Math.round(hero.through * 100)}% of the way to the next. Your character sheet, trophies and codex`}
                title={`Level ${hero.level} \u00b7 ${hero.into}/${hero.need} XP`}
                className="pixel-box-sm relative inline-flex h-11 shrink-0 items-center gap-1 overflow-hidden bg-white dark:bg-slate-900 px-2 text-indigo-600 dark:text-indigo-400 transition-transform duration-150 active:translate-x-[2px] active:translate-y-[2px] sm:h-9"
              >
                {/* Out of the way while the gain is showing. Sliding a
                    green number over the top of the level left half a digit
                    visible behind it, which reads as a rendering fault
                    rather than as a reward. */}
                <span
                  className={`pixel text-[9px] font-bold leading-none transition-opacity duration-150 ${xpPop ? 'opacity-0' : 'opacity-70'}`}
                >
                  LV
                </span>
                <span
                  className={`pixel text-sm font-black leading-none transition-opacity duration-150 ${xpPop ? 'opacity-0' : 'opacity-100'}`}
                >
                  {hero.level}
                </span>
                {/* How far into this level. The number alone says where you
                    got to; this says how far there is left to go, which is
                    the part that makes the next rating feel worth doing. */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-slate-200 dark:bg-slate-700"
                >
                  <span
                    className="pixel-bar block h-full text-indigo-500 dark:text-indigo-400"
                    style={{ width: `${Math.max(2, Math.round(hero.through * 100))}%` }}
                  />
                </span>
              </button>
              {xpPop && (
                /* key on the timestamp so a second gain restarts the
                   animation instead of inheriting a finished one. */
                <span
                  key={xpPop.at}
                  aria-hidden="true"
                  className="animate-pixel-float pixel pointer-events-none absolute left-1/2 top-1/2 whitespace-nowrap text-[10px] font-black text-emerald-600 dark:text-emerald-400"
                >
                  +{xpPop.gained}
                </span>
              )}
            </span>

            <button
              type="button"
              onClick={() => setSheetOpen((open) => !open)}
              aria-expanded={sheetOpen}
              aria-label="Filters"
              className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-9 ${
                sheetOpen || activeFilterCount > 0
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {activeFilterCount > 0 && (
                <span className="tabular-nums">{activeFilterCount}</span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-300 ease-spring ${
                  sheetOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => setGeniusOpen(true)}
              aria-label="Picks worked out from your ratings"
              title="Genius picks"
              className="pointer-only inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 transition-all duration-200 ease-spring hover:bg-indigo-200 active:scale-90 disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() =>
                setBriefing({
                  open: true,
                  tab: releaseChanges.length > 0 ? 'upcoming' : briefing.tab,
                })
              }
              aria-label={
                releaseChanges.length > 0
                  ? `News and upcoming releases, ${releaseChanges.length} update${releaseChanges.length === 1 ? '' : 's'}`
                  : 'News and upcoming releases'
              }
              title="News & upcoming"
              className="relative pointer-only inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700 dark:text-sky-300 transition-all duration-200 ease-spring hover:bg-sky-200 active:scale-90"
            >
              <Newspaper className="h-4 w-4" />
              {releaseChanges.length > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                  {releaseChanges.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => set('view', filters.view === 'feed' ? 'grid' : 'feed')}
              aria-label={filters.view === 'feed' ? 'Switch to grid' : 'Switch to feed'}
              title={filters.view === 'feed' ? 'Grid view' : 'Feed view'}
              className="pointer-only inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 transition-all duration-200 ease-spring hover:bg-slate-200 active:scale-90"
            >
              {filters.view === 'feed' ? (
                <LayoutGrid className="h-4 w-4" />
              ) : (
                <Rows3 className="h-4 w-4" />
              )}
            </button>
          </div>

          {/*
            Collection strip: one compact scrollable row, hidden once
            collapsed.

            Collapsing is max-height and opacity, which takes it off the
            screen and leaves it in the tab order, so a keyboard was still
            walking through twelve chips nobody could see. `inert` takes it
            out of reach as well as out of sight, which is what "hidden"
            was supposed to mean.
          */}
          <div
            inert={compact && !sheetOpen}
            className={`overflow-hidden transition-all duration-300 ease-swift ${
              compact && !sheetOpen ? 'max-h-0 opacity-0' : 'mt-2 max-h-16 opacity-100'
            }`}
          >
            <nav
              ref={collectionsRef}
              aria-label="Collections"
              className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5"
            >
              {COLLECTIONS.map((entry, index) => {
                const active = filters.collection === entry.value;
                return (
                  <Fragment key={entry.value}>
                    {/* The moods are a different question from the places, so
                        the strip shows the seam rather than running eleven
                        chips together as one undifferentiated row. */}
                    {entry.mood && !COLLECTIONS[index - 1]?.mood && (
                      <span
                        aria-hidden="true"
                        className="my-1.5 w-px shrink-0 bg-slate-200 dark:bg-slate-700"
                      />
                    )}
                    <button
                      type="button"
                      data-active={active ? 'true' : undefined}
                      onClick={() => set('collection', entry.value)}
                      aria-current={active ? 'true' : undefined}
                      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-spring active:scale-95 sm:h-7 ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {entry.value === 'deals' && <BadgePercent className="h-3.5 w-3.5" />}
                      {entry.value === 'genius' && <Sparkles className="h-3.5 w-3.5" />}
                      {entry.label}
                      {/* Only the open collection shows its size. Eleven
                          counts spent 240px of a 390px screen telling you ten
                          numbers you had not asked for, and the one you did
                          want is for the list you are actually looking at. */}
                      {active && collectionCounts[entry.value] != null && (
                        <span className="tabular-nums text-white/60 dark:text-slate-900/50">
                          {collectionCounts[entry.value]}
                        </span>
                      )}
                    </button>
                  </Fragment>
                );
              })}
            </nav>
          </div>

          {/* Filter sheet: everything else lives here instead of on screen. */}
          {sheetOpen && (
            <div className="mt-3 animate-sheet-down space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-sm">
              <SheetGroup label="Refine">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                <Select
                  label="All Genres"
                  value={filters.genre}
                  options={GENRES}
                  onChange={(value) => set('genre', value)}
                />
                <Select
                  label="All Protagonists"
                  value={filters.protagonist}
                  options={PROTAGONISTS}
                  onChange={(value) => set('protagonist', value)}
                />
                <Select
                  label="All Art Styles"
                  value={filters.artStyle}
                  options={ART_STYLES}
                  onChange={(value) => set('artStyle', value)}
                />
                <Select
                  label="All Upgrade Types"
                  value={filters.upgrade}
                  options={UPGRADES}
                  onChange={(value) => set('upgrade', value)}
                />
                <Select
                  label="Sort"
                  value={filters.sort}
                  options={SORTS}
                  onChange={(value) => set('sort', value)}
                />
                <Select
                  label="Region"
                  value={filters.region}
                  options={REGIONS}
                  onChange={(value) => set('region', value)}
                />
              </div>

              </SheetGroup>

              <SheetGroup label="Show only">
              <div className="flex flex-wrap items-center gap-1.5">
                <AudiencePicker
                  value={filters.audience}
                  onChange={(id) => set('audience', id)}
                />

                {/*
                  * Hardware, not taste, which is why it sits beside who is
                  * playing rather than among the moods below. Both answer the
                  * same question: what can actually be started here.
                  */}
                <div className="w-full">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    How you play
                  </p>
                  <TogglePill
                    active={filters.portal}
                    onClick={() => set('portal', !filters.portal)}
                    icon={Smartphone}
                    label="On a PS Portal"
                    count={filters.portal ? undefined : portalCount}
                    tone="bg-indigo-600"
                    ariaLabel={
                      filters.portal
                        ? 'Showing only games a PlayStation Portal can stream. Tap to show everything.'
                        : 'Show only games a PlayStation Portal can stream on its own.'
                    }
                  />
                  {filters.portal && (
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {PORTAL_CAVEAT}
                    </p>
                  )}
                </div>
                {/*
                  * Not while the Deals shelf is open, because it is the same
                  * question asked twice.
                  *
                  * Deals is a shelf and On sale is a way of narrowing one, so
                  * the pill earns its place next to PS Plus or For you. Next
                  * to Deals it is a control that cannot change anything, and
                  * having two places to filter where one of them does nothing
                  * is exactly what was reported as confusing.
                  */}
                {/*
                  * Not on the PS Plus shelf, where it is the shelf, for the
                  * same reason On sale is not offered on Deals: a control
                  * that cannot change what is on screen is the thing that
                  * made having two places to filter confusing.
                  */}
                {filters.collection !== 'plus' && (
                  <TogglePill
                    active={filters.plusOnly}
                    onClick={() => set('plusOnly', !filters.plusOnly)}
                    icon={Sparkles}
                    label="On PS Plus"
                    count={plusCount}
                    tone="bg-indigo-600"
                    ariaLabel={
                      filters.plusOnly
                        ? 'Showing only games your PlayStation Plus already covers. Tap to show everything.'
                        : 'Show only games your PlayStation Plus already covers, so there is nothing to buy.'
                    }
                  />
                )}
                {filters.collection !== 'deals' && (
                  <TogglePill
                    active={filters.sale}
                    onClick={() => set('sale', !filters.sale)}
                    icon={BadgePercent}
                    label="On sale"
                    count={saleCount}
                    tone="bg-rose-600"
                  />
                )}
                <TogglePill
                  active={filters.atFloor}
                  onClick={() => set('atFloor', !filters.atFloor)}
                  icon={TrendingDown}
                  label="At its lowest"
                  count={atFloorTotal}
                  tone="bg-emerald-600"
                />
                <TogglePill
                  active={filters.kidFriendly}
                  onClick={() => set('kidFriendly', !filters.kidFriendly)}
                  icon={Baby}
                  label="Kid friendly"
                  count={kidFriendlyCount}
                  tone="bg-emerald-600"
                />
                <TogglePill
                  active={filters.newOnly}
                  onClick={() => set('newOnly', !filters.newOnly)}
                  icon={Sparkles}
                  label="New releases"
                  count={newCount}
                  tone="bg-violet-600"
                />
                <TogglePill
                  active={filters.noPurchases}
                  onClick={() => set('noPurchases', !filters.noPurchases)}
                  icon={Wallet}
                  label="No in-game purchases"
                  count={noPurchasesCount}
                  tone="bg-sky-600"
                />
                <TogglePill
                  active={filters.wishlist}
                  onClick={() => set('wishlist', !filters.wishlist)}
                  icon={Heart}
                  label="Wishlist"
                  count={wishlist.size}
                  tone="bg-rose-600"
                />
                {/* One pill for one question. Owned and not-owned were two
                    controls spending two slots of a wrapping row on a single
                    three-state answer, and they could never both be on. */}
                <TogglePill
                  active={filters.owned !== 'any'}
                  onClick={() =>
                    set(
                      'owned',
                      filters.owned === 'any'
                        ? 'owned'
                        : filters.owned === 'owned'
                          ? 'unowned'
                          : 'any',
                    )
                  }
                  icon={filters.owned === 'unowned' ? Sparkles : CircleCheck}
                  label={
                    filters.owned === 'owned'
                      ? 'I own it'
                      : filters.owned === 'unowned'
                        ? 'Not owned'
                        : 'Owned?'
                  }
                  ariaLabel={
                    filters.owned === 'owned'
                      ? 'Showing games you own. Tap for games you do not own.'
                      : filters.owned === 'unowned'
                        ? 'Showing games you do not own. Tap to stop filtering by library.'
                        : 'Not filtering by library. Tap for games you own.'
                  }
                  count={filters.owned === 'owned' ? library.size : undefined}
                  tone={filters.owned === 'unowned' ? 'bg-slate-700' : 'bg-emerald-600'}
                />
              </div>
              </SheetGroup>

              <div className="grid gap-3 sm:grid-cols-2">
                <SheetGroup label="Appearance">
                  <ThemePicker value={theme} onChange={setTheme} />
                </SheetGroup>

                <SheetGroup label="Live data">
                  <div className="flex items-center justify-between gap-3">
                    <LiveStatus
                      status={status}
                      progress={progress}
                      updatedAt={updatedAt}
                      onRefresh={refresh}
                    />
                    {filtersActive && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="-my-2.5 inline-flex shrink-0 items-center py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                </SheetGroup>

                {/*
                  * A way to say "done", asked for directly.
                  *
                  * The request was a button in case the filters did not
                  * apply on their own. The reason they were not applying is
                  * fixed above, so this is no longer the only way to get a
                  * result out of the sheet. It stays because on a phone the
                  * sheet covers the shelf it is filtering: you change
                  * something, you cannot see what happened, and a count you
                  * can read before you close is the confirmation the sheet
                  * itself was in the way of.
                  */}
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-[0.99] hover:bg-indigo-700"
                >
                  <Check className="h-4 w-4 shrink-0" />
                  {storePaged
                    ? 'Show results'
                    : `Show ${filteredGames.length} ${filteredGames.length === 1 ? 'game' : 'games'}`}
                </button>
              </div>
            </div>
          )}

          {/* Active filters stay visible as removable chips once collapsed.

              While a search runs they are shown greyed and labelled as
              waiting, because they are not applying and a chip that looks
              active while doing nothing is how the search came to feel
              stuck to them. Still removable: a reader who decides they
              are done with one should not have to clear the search to
              say so. */}
          {compact && !sheetOpen && filtersActive && (
            <div className="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto">
              {searching && pausedChips.length > 0 && (
                <span className="shrink-0 text-xs font-medium text-slate-400 dark:text-slate-500">
                  Waiting:
                </span>
              )}
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.clear}
                  /*
                   * Taller than it looks, by the same trick the other small
                   * controls here use: py-1 made a 24px target on a 28px
                   * floor of 36, and this is the control you press to undo a
                   * filter you did not mean to set. The negative margin
                   * gives the padding back to the row, so the bar keeps its
                   * height and the thumb gets 40px against a 36px floor.
                   */
                  className={`-my-2 inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-3 text-xs font-medium transition-transform duration-200 ease-spring active:scale-95 ${
                    searching && chip.key !== 'q'
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 line-through decoration-slate-400/60'
                      : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                  }`}
                >
                  {chip.label}
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {filters.view === 'feed' ? (
        /* Feed: one game per screen, snapped, scrolled with a flick. */
        <main
          className="feed-scroll no-scrollbar h-[calc(100dvh-var(--bar-height))] overflow-y-auto"
          aria-label="Game feed"
        >
          {/* The collection chip has to mean the same thing in both views.
              Whole store used to fall through to the curated list here.

              A fresh search carries none of the shelf's narrowing with it
              either, or "kid friendly" left on an hour ago quietly decides
              that a game somebody typed by name does not exist. */}
          {storePaged ? (
            <StoreFeed
              query={deferredQuery.trim()}
              curatedFirst={portalOnly(
                filters.collection === 'plus' && !searching ? curatedPlusGames : curatedOnlyMatches,
              )}
              platform={filters.portal ? 'PS5' : ''}
              plusOnly={(filters.collection === 'plus' && !searching) || filters.plusOnly}
              familyOnly={filters.kidFriendly && !searching}
              audience={filters.audience}
              noPurchases={filters.noPurchases && !searching}
              newOnly={filters.newOnly && !searching}
              curatedReason={
                filters.collection === 'plus'
                  ? 'In your catalog, covered by Plus'
                  : 'Written up here; the store mirror has no page for it'
              }
              curatedByName={curatedByName}
              saved={storeSaved}
              muted={feedMuted}
              onToggleMuted={toggleFeedMuted}
              onOpenCurated={setActiveGameId}
              onOpenStore={setActiveStoreGame}
            />
          ) : (
            feedSlides.map(({ key, game, reason }) => (
            <FeedSlide
              key={key}
              game={game}
              live={byTitle.get(game.title) ?? game.storeLive}
              wishlisted={wishlist.has(game.id)}
              reason={
                filters.collection === 'genius'
                  ? (reason ?? geniusReasons.get(game.id))
                  : undefined
              }
              muted={feedMuted}
              onToggleMuted={toggleFeedMuted}
              /* The no, which this feed alone was not passing. The slide has
                 drawn a thumbs-down since it was written and guards it on
                 onRate being present, so on the main feed it has never once
                 appeared: there was a heart and no way to say the opposite.
                 The trailer prompt wants it too, or it can only ask half a
                 question. */
              verdict={ratings.get(game.id)}
              onRate={(value) => rateGame(game.id, value)}
              onToggleWishlist={() => saveGame(game, 'wishlist')}
              onOpen={() => openGame(game)}
            />
          ))
          )}
          {!storePaged && hasMore && (
            <div ref={attachEnd} aria-hidden="true" className="h-px" />
          )}
          {!storePaged && feedSlides.length === 0 && (
            <EmptyState
              filters={filters}
              personalized={geniusIsPersonalized}
              wishlistEmpty={wishlist.size === 0}
              status={status}
              onClear={clearFilters}
              onSearchStore={() => set('collection', 'all')}
            />
          )}
        </main>
      ) : (
        <main className="gutter pb-nav mx-auto max-w-7xl pt-3">
          {/*
            * Said out loud, because this filter breaks the rule the others
            * follow. A search sets every narrowing filter aside and says so;
            * this one stays on, so it has to say that too, or a short list
            * reads as the catalogue being short rather than as a limit the
            * reader set earlier and forgot.
            */}
          {audienceFor(filters.audience)?.tiers && (
            <p className="mb-3 flex items-start gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs leading-relaxed text-emerald-800 dark:text-emerald-200">
              <Baby className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-semibold">
                  Showing games rated for {audienceFor(filters.audience).label}.
                </span>{' '}
                This stays on while you search.{' '}
                <button
                  type="button"
                  onClick={() => set('audience', 'all')}
                  className="font-semibold underline underline-offset-2"
                >
                  Show everything
                </button>
              </span>
            </p>
          )}
          {setAside && (
            <p className="mb-3 flex items-start gap-2 rounded-xl bg-slate-100 dark:bg-slate-800/60 px-3 py-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <Search className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-semibold">Searching everything.</span> {setAside}
              </span>
            </p>
          )}
          {/* One answer instead of a shelf, on the shelf whose whole job is
              answering. Always here, not only on a cold start: deciding what
              to play tonight does not get easier once the picks are good. */}
          {filters.collection === 'genius' && !searching && (
            <button
              type="button"
              onClick={() => setTonightOpen(true)}
              className="mb-3 flex w-full items-center gap-2 rounded-xl bg-slate-900 dark:bg-slate-100 px-3 py-2.5 text-left text-sm font-semibold text-white dark:text-slate-900 transition-transform duration-200 ease-spring active:scale-[0.99]"
            >
              <CirclePlay className="h-4 w-4 shrink-0" />
              <span className="flex-1">What should I play tonight?</span>
              <ChevronRight className="h-4 w-4 shrink-0 opacity-60" />
            </button>
          )}

          {filters.collection === 'genius' && geniusIsPersonalized && !searching ? (
            <GeniusPanel
              picks={geniusPicks}
              mirror={mirrorPicks}
              newOnly={filters.newOnly}
              openedAt={openedAt}
              unseenAnswers={unseenAnswers}
              answered={answeredChips.length}
              onTune={() => setQuestionsOpen(true)}
              onSheet={() => setSheetOpenCharacter(true)}
              characterTitle={character.title}
              onRefresh={refreshPicks}
              ratings={ratings}
              saved={storeSaved}
              byTitle={byTitle}
              storeRowCache={storeRowCache}
              curatedByName={curatedByName}
              onRate={(row, twin, value, id) =>
                row && !twin ? rateStoreRow(row, value) : rateGame(id, value)
              }
              onOpenCurated={setActiveGameId}
              onOpenStore={setActiveStoreGame}
            />
          ) : storePaged ? (
            <StorePanel
              query={deferredQuery.trim()}
              curatedFirst={portalOnly(
                filters.collection === 'plus' && !searching ? curatedPlusGames : curatedOnlyMatches,
              )}
              platform={filters.portal ? 'PS5' : ''}
              plusOnly={(filters.collection === 'plus' && !searching) || filters.plusOnly}
              familyOnly={filters.kidFriendly && !searching}
              audience={filters.audience}
              noPurchases={filters.noPurchases && !searching}
              newOnly={filters.newOnly && !searching}
              curatedReason={
                filters.collection === 'plus'
                  ? 'In your catalog, covered by Plus'
                  : 'Written up here; the store mirror has no page for it'
              }
              curatedByName={curatedByName}
              saved={storeSaved}
              onOpenCurated={setActiveGameId}
              onOpenStore={setActiveStoreGame}
              // Out of the PS Plus filter as well as into the search. A
              // monthly game is claimed and kept, not part of the catalog,
              // so looking for one inside a list of catalog games finds
              // nothing: tapping "Hunt: Showdown 1896" there returned an
              // empty screen, which reads as the search being broken rather
              // than as the two meanings of "on PS Plus" being different.
              onSearch={(name) =>
                setFilters((previous) => ({ ...previous, q: name, collection: 'all' }))
              }
            />
          ) : (
            <>
          <p className="mb-3 text-xs font-medium text-slate-400 dark:text-slate-500">
            {/* While the store is being searched too, the denominator is
                whatever the search happened to pull back, which is not a
                number that means anything. The count of matches is. */}
            {storeMatches.length > 0
              ? `${filteredGames.length} ${filteredGames.length === 1 ? 'match' : 'matches'}, catalog and store`
              : `${filteredGames.length} of ${visiblePool.length} games`}
            {atFloorCount > 0 && (
              <span className="font-semibold text-emerald-600 dark:text-emerald-300">
                {' '}
                · {atFloorCount} at {atFloorCount === 1 ? 'its' : 'their'} lowest yet
              </span>
            )}
            {COLLECTION_BLURBS[filters.collection] &&
              ` · ${COLLECTION_BLURBS[filters.collection]}`}
            {/* Why the shelf just went from thousands to hundreds. Without
                this the filter looks like it broke the app rather than like
                it asked a question the store mirror cannot answer. */}
            {writeUpOnly && !searching && (
              <span className="mt-1 block">
                {/* Built first, capitalised after. Capitalising only the
                    one-field case left "who you play and art style are"
                    opening the sentence in lower case. */}
                {(() => {
                  const named =
                    writeUpFields.length === 1
                      ? `${writeUpFields[0]} is`
                      : `${writeUpFields.slice(0, -1).join(', ')} and ${writeUpFields.at(-1)} are`;
                  return `${named[0].toUpperCase()}${named.slice(1)}`;
                })()}{' '}
                not something the store mirror records, so this is the written-up games.
              </span>
            )}
          </p>

          {wishlistDrops.length > 0 && !filters.wishlist && (
            <button
              type="button"
              onClick={() => set('wishlist', true)}
              className="mb-3 flex w-full items-center gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-left text-sm font-medium text-rose-800 dark:text-rose-200 ring-1 ring-inset ring-rose-200 dark:ring-rose-800 transition-transform duration-200 ease-spring active:scale-[0.99]"
            >
              <Heart className="h-4 w-4 shrink-0 fill-current" />
              <span className="flex-1">
                {wishlistDrops.length === 1
                  ? `${wishlistDrops[0].game.title} is ${formatSaving(wishlistDrops[0].savedCents)} cheaper than when you added it`
                  : `${wishlistDrops.length} on your wishlist are cheaper than when you added them`}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          )}

          {/* The one place the offer makes sense: you have things you want, and
              they are the things an email would be about. */}
          {(wishlist.size > 0 || dealAlerts.size > 0) && (
            <button
              type="button"
              onClick={() => setAlertsOpen(true)}
              className={`mb-3 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium ring-1 ring-inset transition-transform duration-200 ease-spring active:scale-[0.99] ${
                alerts.pushEnabled || alerts.emailConfirmed
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 ring-emerald-200 dark:ring-emerald-800'
                  : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 ring-indigo-200 dark:ring-indigo-800'
              }`}
            >
              {alerts.pushEnabled || alerts.emailConfirmed ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <Bell className="h-4 w-4 shrink-0" />
              )}
              <span className="flex-1">
                {alerts.pushEnabled || alerts.emailConfirmed
                  ? `Watching ${alerts.watching === 1 ? '1 game' : `${alerts.watching} games`} for price drops`
                  : alerts.token && alerts.email
                    ? 'Confirm your email to start getting drop alerts'
                    : `Tell me when ${alerts.watchable.length === 1 ? 'it goes' : 'these go'} on sale`}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          )}

          {/*
            * Character creation, where a new player actually meets it.
            *
            * The class picker lived inside a sheet behind a button on a
            * panel that only appears once you are already personalized,
            * which is three doors away from the one person it is for. A
            * game asks who you are on the way in.
            *
            * Shown only until a class is chosen, and only on For you, so it
            * is a beginning rather than a thing to dismiss forever.
            */}
          {filters.collection === 'genius' && !heroClass && !searching && (
            <div className="mb-3 pixel-box bg-white dark:bg-slate-900 p-4 text-indigo-600 dark:text-indigo-400">
              <p className="pixel text-sm font-black text-slate-900 dark:text-slate-50">
                Who are you?
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Pick a class and the picks below change to match. It is a shortcut past the cold
                start, it locks nothing, and you can change it any time.
              </p>
              <ClassPicker chosen={heroClass} onPick={pickClass} />
            </div>
          )}

          {filters.collection === 'genius' && !geniusIsPersonalized && (
            <div className="mb-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2.5">
              <p className="flex items-start gap-2 text-sm leading-relaxed text-indigo-700 dark:text-indigo-300">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong className="font-semibold">Starter picks</strong>, highly rated across the
                  catalog. Thumb one up or down and these turn into picks worked out from your
                  own taste, each with the reason it was chosen.
                </span>
              </p>
              {/* The faster way out of a cold start, and the place a reader
                  is actually looking at it. Rating a dozen games one at a
                  time works and takes a dozen games. */}
              <div className="mt-2.5 flex flex-wrap gap-2">
                {/* Covers rather than words, for the same gap. Offered only
                    when there are pairs to put up: a button that opens on
                    "nothing to show" is a button that taught the reader not
                    to press it. */}
                {duelPairs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDuelOpen(true)}
                    className="inline-flex h-9 items-center gap-2 rounded-full bg-indigo-600 px-3.5 text-xs font-semibold text-white sm:h-7 transition-transform duration-200 ease-spring active:scale-95 hover:bg-indigo-500"
                  >
                    <Gamepad2 className="h-3.5 w-3.5" />
                    Rather play?
                  </button>
                )}
                {/* The blunt one beside the sharp one: a stack of covers,
                    yes or no, next. Offered only when there is a stack. */}
                {deckGames.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDeckOpen(true)}
                    className="inline-flex h-9 items-center gap-2 rounded-full bg-white/70 dark:bg-slate-900/50 px-3.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 sm:h-7 transition-transform duration-200 ease-spring active:scale-95 hover:bg-white"
                  >
                    <Rows3 className="h-3.5 w-3.5" />
                    Quick run
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQuestionsOpen(true)}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-white/70 dark:bg-slate-900/50 px-3.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 sm:h-7 transition-transform duration-200 ease-spring active:scale-95 hover:bg-white"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Answer a few questions instead
                </button>
                {/*
                  * Reachable before there is anything on it, which is the
                  * whole point of the quests: the reader with nothing rated
                  * is the one who most needs telling what would help. It was
                  * only on the personalized panel, so the one person it was
                  * written for could not get to it.
                  */}
                <button
                  type="button"
                  onClick={() => setSheetOpenCharacter(true)}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-white/70 dark:bg-slate-900/50 px-3.5 text-xs font-semibold sm:h-7 text-indigo-700 dark:text-indigo-300 transition-transform duration-200 ease-spring active:scale-95 hover:bg-white"
                >
                  <Gamepad2 className="h-3.5 w-3.5" />
                  {character.title}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
            {shownGames.map((game) => (
              <GameCard
                key={game.id}
                game={game}
                live={byTitle.get(game.title) ?? game.storeLive}
                wishlisted={wishlist.has(game.id)}
                owned={library.has(game.id)}
                reason={
                  filters.collection === 'genius'
                    ? geniusReasons.get(game.id)
                    : // Trending says why each game is on it, which is the
                      // whole difference between this shelf and a list of
                      // games that happen to be new.
                      (game.trendingWhy ?? undefined)
                }
                saving={savingsById.get(game.id)}
                onToggleWishlist={() => saveGame(game, 'wishlist')}
                onOpen={() => openGame(game)}
              />
            ))}
          </div>

          {hasMore && <div ref={attachEnd} aria-hidden="true" className="h-8" />}

          {hidden.size > 0 && (
            <p className="mt-6 text-center text-xs text-slate-400 dark:text-slate-500">
              {hidden.size} hidden.{' '}
              <button
                type="button"
                onClick={unhideAll}
                className="font-medium text-indigo-600 dark:text-indigo-300 hover:underline"
              >
                Show them again
              </button>
            </p>
          )}

          {filteredGames.length === 0 && (
            <EmptyState
              filters={filters}
              personalized={geniusIsPersonalized}
              wishlistEmpty={wishlist.size === 0}
              status={status}
              onClear={clearFilters}
              onSearchStore={() => set('collection', 'all')}
            />
          )}

          {/* The curated 298 will not have everything; the mirror will. */}
          {deferredQuery.trim().length > 1 && (
            <div className="mt-8 text-center">
              <button
                type="button"
                onClick={() => set('collection', 'all')}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 dark:text-indigo-300 hover:underline"
              >
                <Search className="h-4 w-4" />
                Look for &ldquo;{deferredQuery.trim()}&rdquo; in the whole store
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>
          )}
            </>
          )}
        </main>
      )}

      {activeGame && (
        <GameModal
          key={activeGame.id}
          game={activeGame}
          onSearchPublisher={searchPublisher}
          live={byTitle.get(activeGame.title)}
          pool={visiblePool}
          byTitle={byTitle}
          onOpen={setActiveGameId}
          favouriteCreators={favouriteCreators}
          onToggleFavouriteCreator={toggleFavouriteCreator}
          wishlisted={wishlist.has(activeGame.id)}
          owned={library.has(activeGame.id)}
          reason={geniusReasons.get(activeGame.id)}
          verdict={ratings.get(activeGame.id)}
          onRate={(value) => rateGame(activeGame.id, value)}
          onHide={() => {
            hideGame(activeGame.id);
            setActiveGameId(null);
          }}
          dealWatched={dealAlerts.has(activeGame.id)}
          alertsArmed={alerts.pushEnabled || alerts.emailConfirmed}
          onToggleDealAlert={() => toggleDealAlert(activeGame.id)}
          onOpenAlerts={() => setAlertsOpen(true)}
          onToggleWishlist={() => toggleWishlist(activeGame.id)}
          onToggleOwned={() => toggleOwned(activeGame.id)}
          playState={backlog.get(activeGame.id) ?? null}
          onSetPlayState={(state) => setPlayState(activeGame.id, state)}
          audience={filters.audience}
          onClose={() => setActiveGameId(null)}
        />
      )}

      {alertsOpen && <AlertsSheet alerts={alerts} onClose={() => setAlertsOpen(false)} />}

      {/*
        * A finished quest, said once and quietly.
        *
        * Not a modal and not a sound. The reader was in the middle of doing
        * something when this became true, and interrupting them to award a
        * point for the thing they chose to do would be the app taking
        * credit for it. It sits above the nav, says what changed, and goes
        * when tapped.
        */}
      {/*
        * Level up. The one moment in this app that is allowed to be loud,
        * and even then it is a card above the nav rather than anything that
        * takes the screen: the reader was in the middle of rating something
        * when it happened.
        */}
      {leveledTo && (
        <button
          type="button"
          onClick={() => setLeveledTo(null)}
          className="animate-rise-in fixed inset-x-3 bottom-[calc(3.5rem+var(--inset-bottom)+0.75rem)] z-40 flex items-center gap-3 bg-indigo-600 px-4 py-3 text-left text-white shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:max-w-sm pixel-box"
        >
          <span className="animate-pixel-pop pixel text-2xl font-black leading-none">
            {leveledTo}
          </span>
          <span className="flex-1">
            <span className="pixel block text-[11px] font-black">Level up</span>
            <span className="mt-0.5 block text-xs leading-snug text-white/80">
              {LEVEL_WORDS[Math.min(leveledTo, LEVEL_WORDS.length - 1)] ??
                'Your picks know you a little better.'}
            </span>
          </span>
          <X className="h-4 w-4 shrink-0 text-white/50" />
        </button>
      )}

      {questDone && (
        <button
          type="button"
          onClick={() => setQuestDone(null)}
          className="animate-rise-in fixed inset-x-3 bottom-[calc(3.5rem+var(--inset-bottom)+0.75rem)] z-40 flex items-center gap-2.5 rounded-2xl bg-slate-900 dark:bg-slate-100 px-4 py-3 text-left shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:max-w-sm"
        >
          <CircleCheck className="h-5 w-5 shrink-0 text-emerald-400 dark:text-emerald-600" />
          <span className="flex-1 text-sm font-medium leading-snug text-white dark:text-slate-900">
            {QUEST_DONE_WORDS[questDone] ?? 'That is one fewer gap in your picks.'}
          </span>
          <X className="h-4 w-4 shrink-0 text-white/50 dark:text-slate-900/50" />
        </button>
      )}

      {sheetOpenCharacter && (
        <CharacterSheet
          rank={character.rank}
          title={character.title}
          stats={character.stats}
          quests={quests}
          coverage={character.coverage}
          hero={hero}
          trophies={hero.trophies}
          codex={hero.codex}
          codexAt={hero.codexAt}
          chosenClass={heroClass}
          onPickClass={pickClass}
          onTune={() => {
            setSheetOpenCharacter(false);
            setQuestionsOpen(true);
          }}
          onGo={() => {
            setSheetOpenCharacter(false);
            set('collection', 'genius');
          }}
          onClose={() => setSheetOpenCharacter(false)}
        />
      )}

      {deckOpen && (
        <SwipeDeck
          games={deckGames}
          onVerdict={(game, kind) => {
            if (kind === 'wishlisted') saveGame(game, 'wishlist');
            else rateGame(game.id, kind === 'liked' ? 'like' : 'dislike');
          }}
          onClose={() => setDeckOpen(false)}
        />
      )}

      {tonightOpen && (
        <TonightSheet
          games={tonightPool}
          taste={geniusResult.taste}
          featuresOf={featuresOf}
          onOpen={(game) => {
            setTonightOpen(false);
            openGame(game);
          }}
          onClose={() => setTonightOpen(false)}
        />
      )}

      {duelOpen && (
        <DuelRound
          pairs={duelPairs}
          onAnswer={answerFeature}
          onClose={() => setDuelOpen(false)}
          describe={describeFeature}
        />
      )}

      {questionsOpen && (
        <GuidedQuestions
          questions={questions}
          answers={answeredChips}
          answered={answeredChips.length}
          onAnswer={answerFeature}
          onClose={() => setQuestionsOpen(false)}
        />
      )}

      {geniusOpen && (
        <GeniusSheet
          picks={geniusPicks.slice(0, 12)}
          taste={geniusResult.taste}
          ratings={ratings}
          mirror={mirrorPicks}
          ruledOut={ruledOutCount}
          unseenAnswers={unseenAnswers}
          answered={answeredChips.length}
          onTune={() => {
            setGeniusOpen(false);
            setQuestionsOpen(true);
          }}
          onRefresh={refreshPicks}
          onRate={rateGame}
          onOpenStore={(row) => {
            setGeniusOpen(false);
            setActiveStoreGame(row);
          }}
          onOpenGame={(id) => {
            setGeniusOpen(false);
            setActiveGameId(id);
          }}
          onClose={() => setGeniusOpen(false)}
        />
      )}

      {activeStoreGame && (
        <StoreGameModal
          key={activeStoreGame.id}
          game={activeStoreGame}
          region={filters.region}
          wishlisted={wishlist.has(storeKey(activeStoreGame))}
          owned={library.has(storeKey(activeStoreGame))}
          dealWatched={dealAlerts.has(storeKey(activeStoreGame))}
          alertsArmed={alerts.pushEnabled || alerts.emailConfirmed}
          onToggleDealAlert={() => watchStoreRow(activeStoreGame)}
          onOpenAlerts={() => setAlertsOpen(true)}
          onToggleWishlist={() => saveStoreRow(activeStoreGame, 'wishlist')}
          onToggleOwned={() => saveStoreRow(activeStoreGame, 'owned')}
          verdict={ratings.get(storeKey(activeStoreGame))}
          onRate={(value) => rateStoreRow(activeStoreGame, value)}
          onSearchPublisher={searchPublisher}
          onClose={() => setActiveStoreGame(null)}
        />
      )}

      <BottomBar
        view={filters.view}
        onView={(view) => set('view', view)}
        onBriefing={(tab) =>
          setBriefing({
            open: true,
            tab: tab ?? (releaseChanges.length > 0 ? 'upcoming' : briefing.tab),
          })
        }
        collection={filters.collection}
        /*
         * Grid as well as the section. The app opens in the feed so the
         * first thing on screen is a game rather than a wall of boxes, and
         * tapping through to For you inherited that: forty-eight picks, one
         * per screen, swiped. The grid is what a list of picks is for.
         */
        onForYou={() => {
          set('collection', 'genius');
          window.scrollTo({ top: 0 });
        }}
        canSurprise
        updates={releaseChanges.length}
      />

      <BriefingDrawer
        open={briefing.open}
        tab={briefing.tab}
        interestIn={gossInterest}
        onTab={(tab) => setBriefing((previous) => ({ ...previous, tab }))}
        onOpenGame={(game) => {
          // Out of the drawer and onto the game: a write-up where there is
          // one, the store view otherwise.
          setBriefing((previous) => ({ ...previous, open: false }));
          if (game.id) setActiveGameId(game.id);
          else if (game.storeId) {
            const row = storeRowCache.find((entry) => entry.id === game.storeId);
            setActiveStoreGame(row ?? { id: game.storeId, name: game.name, art: game.art ?? null });
          }
        }}
        onClose={() => {
          // Closing the panel is the acknowledgement: you have seen the change.
          if (briefing.tab === 'upcoming') clearReleaseChanges();
          setBriefing((previous) => ({ ...previous, open: false }));
        }}
        catalogTitles={catalogTitles}
        upcoming={upcoming}
        saved={savedReleases}
        onToggleSaved={toggleSavedRelease}
        updates={releaseChanges}
      />
    </div>
  );
}

function LiveStatus({ status, progress, updatedAt, onRefresh }) {
  if (status === 'loading') {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading live prices and art... {Math.round(progress * 100)}%
      </span>
    );
  }

  if (status === 'error') {
    return (
      <button
        type="button"
        onClick={onRefresh}
        className="inline-flex items-center gap-2 text-sm font-medium text-amber-600 dark:text-amber-300 hover:underline"
      >
        <ImageIcon className="h-4 w-4" />
        Live data unavailable — retry
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onRefresh}
      className="-my-2 inline-flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-slate-400 transition-colors hover:text-slate-800"
    >
      <RefreshCw className="h-4 w-4" />
      Prices updated{' '}
      {updatedAt?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
    </button>
  );
}
