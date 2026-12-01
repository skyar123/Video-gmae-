import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  voiceOf,
  voiceName,
  affinityFrom,
  freshness,
  scoreBurst,
  reasonFor,
  rankForYou,
  rankWithReasons,
  INTEREST,
  PER_VOICE,
  READ_PENALTY,
} from '../src/goss-rank.js';

const at = (hoursAgo, now = Date.now()) => new Date(now - hoursAgo * 3600_000).toISOString();

test('a voice is the person on bluesky and the outlet everywhere else', () => {
  assert.equal(
    voiceOf({ channel: 'bluesky', source: 'Bluesky', author: 'jason.bsky.social' }),
    'bluesky:jason.bsky.social',
  );
  assert.equal(voiceOf({ channel: 'youtube', source: 'PlayStation' }), 'youtube:PlayStation');
  assert.equal(voiceOf({ channel: 'press', source: 'Aftermath' }), 'press:Aftermath');
  // Every bluesky post shares one source name, so it cannot be the voice.
  const a = voiceOf({ channel: 'bluesky', source: 'Bluesky', author: 'one.bsky.social' });
  const b = voiceOf({ channel: 'bluesky', source: 'Bluesky', author: 'two.bsky.social' });
  assert.notEqual(a, b);
});

test('a voice with nothing to identify it is not a voice', () => {
  assert.equal(voiceOf(null), null);
  assert.equal(voiceOf({ channel: 'bluesky', source: 'Bluesky' }), null);
  assert.equal(voiceOf({ channel: 'press' }), null);
});

test('a voice is named the way a reader would say it', () => {
  assert.equal(voiceName({ channel: 'bluesky', author: 'j.bsky.social', authorName: 'Jason' }), 'Jason');
  assert.equal(voiceName({ channel: 'youtube', source: 'PlayStation' }), 'PlayStation');
});

test('affinity is relative to the busiest voice, not the total', () => {
  const few = affinityFrom({ a: 4, b: 1 });
  const many = affinityFrom({ a: 40, b: 10 });
  // Ten times the reading, the same shape of preference.
  assert.equal(few.get('a'), 1);
  assert.equal(many.get('a'), 1);
  assert.ok(Math.abs(few.get('b') - many.get('b')) < 1e-9);
});

test('affinity pulls in the gap rather than letting one binge rule', () => {
  const affinity = affinityFrom({ binged: 100, steady: 25 });
  // Four times the opens is twice the pull, not four times.
  assert.ok(Math.abs(affinity.get('steady') - 0.5) < 1e-9);
});

test('affinity ignores nonsense in storage', () => {
  const affinity = affinityFrom({ good: 3, zero: 0, negative: -5, text: 'lots' });
  assert.deepEqual([...affinity.keys()], ['good']);
  assert.equal(affinityFrom({}).size, 0);
  assert.equal(affinityFrom().size, 0);
});

test('freshness decays but never inverts', () => {
  const now = Date.now();
  const hour = freshness(at(1, now), now);
  const day = freshness(at(24, now), now);
  const week = freshness(at(24 * 7, now), now);
  assert.ok(hour > day && day > week);
  assert.ok(week > 0, 'old news is still news');
  assert.equal(freshness(null, now), 0);
  assert.equal(freshness('not a date', now), 0);
});

test('a wishlisted game outranks a fresher story about nothing you care about', () => {
  const now = Date.now();
  const context = { now, interestIn: (b) => (b.id === 'want' ? 'wishlisted' : null) };
  const want = scoreBurst({ id: 'want', publishedAt: at(30, now) }, context);
  const other = scoreBurst({ id: 'other', publishedAt: at(1, now) }, context);
  assert.ok(want.score > other.score);
});

test('a game you thumbed down drags its news down with it', () => {
  const now = Date.now();
  const context = { now, interestIn: () => 'disliked' };
  const parts = scoreBurst({ publishedAt: at(1, now) }, context);
  assert.ok(parts.score < 0, 'saying no should mean no, by whichever door');
  assert.equal(INTEREST.disliked < 0, true);
  assert.equal(INTEREST.bounced < 0, true);
});

test('a read story falls behind an unread one it would otherwise beat', () => {
  const now = Date.now();
  const read = new Set(['seen']);
  const context = { now, read };
  const before = scoreBurst({ link: 'seen', publishedAt: at(1, now) }, { now });
  const after = scoreBurst({ link: 'seen', publishedAt: at(1, now) }, context);
  assert.ok(Math.abs(before.score - after.score - READ_PENALTY) < 1e-9);
  assert.equal(after.alreadyRead, true);
});

test('the voice you open is worth something, capped', () => {
  const now = Date.now();
  const affinity = affinityFrom({ 'press:Aftermath': 9 });
  const loved = scoreBurst(
    { channel: 'press', source: 'Aftermath', publishedAt: at(5, now) },
    { now, affinity },
  );
  const stranger = scoreBurst(
    { channel: 'press', source: 'Nobody', publishedAt: at(5, now) },
    { now, affinity },
  );
  assert.ok(loved.score > stranger.score);
  assert.equal(stranger.voiceScore, 0);
});

test('no voice takes a run of the feed', () => {
  const now = Date.now();
  const bursts = Array.from({ length: 8 }, (_, i) => ({
    link: `loud-${i}`,
    channel: 'youtube',
    source: 'Loud',
    publishedAt: at(i, now),
  }));
  bursts.push({ link: 'quiet', channel: 'press', source: 'Quiet', publishedAt: at(40, now) });
  const order = rankForYou(bursts, { now, affinity: affinityFrom({ 'youtube:Loud': 20 }) });
  const firstQuiet = order.findIndex((b) => b.link === 'quiet');
  assert.ok(firstQuiet > 0 && firstQuiet <= PER_VOICE, `quiet landed at ${firstQuiet}`);
  // Held back, never dropped.
  assert.equal(order.length, bursts.length);
  assert.equal(new Set(order.map((b) => b.link)).size, bursts.length);
});

test('the reason names the game when there is one', () => {
  const burst = { game: { name: 'Hollow Knight' }, publishedAt: new Date().toISOString() };
  const parts = scoreBurst(burst, { interestIn: () => 'wishlisted' });
  assert.equal(reasonFor(burst, parts), 'Hollow Knight is on your wishlist');
  // And it still reads as a sentence when the game has no name to use.
  const nameless = { publishedAt: new Date().toISOString() };
  assert.equal(
    reasonFor(nameless, scoreBurst(nameless, { interestIn: () => 'playing' })),
    'A game you are playing',
  );
});

test('the reason names the voice when that is why', () => {
  const burst = { channel: 'press', source: 'Aftermath', publishedAt: new Date().toISOString() };
  const parts = scoreBurst(burst, { affinity: affinityFrom({ 'press:Aftermath': 10 }) });
  assert.equal(reasonFor(burst, parts), 'You open Aftermath a lot');
});

test('most of a feed has no reason worth printing', () => {
  const burst = { channel: 'press', source: 'Somebody', publishedAt: new Date().toISOString() };
  assert.equal(reasonFor(burst, scoreBurst(burst, {})), null);
  assert.equal(reasonFor(burst, null), null);
  // A game you disliked is not a reason to show it, so it does not claim one.
  const down = scoreBurst(burst, { interestIn: () => 'disliked' });
  assert.equal(reasonFor(burst, down), null);
});

test('ranking an empty feed is an empty feed, not a crash', () => {
  assert.deepEqual(rankForYou([], {}), []);
  assert.deepEqual(rankForYou(), []);
  assert.deepEqual(rankWithReasons([], {}), []);
});

test('with nothing known about the reader it still reads newest first', () => {
  const now = Date.now();
  const bursts = [
    { link: 'old', channel: 'press', source: 'A', publishedAt: at(50, now) },
    { link: 'new', channel: 'press', source: 'B', publishedAt: at(1, now) },
    { link: 'mid', channel: 'press', source: 'C', publishedAt: at(10, now) },
  ];
  assert.deepEqual(
    rankForYou(bursts, { now }).map((b) => b.link),
    ['new', 'mid', 'old'],
  );
});

test('rankWithReasons keeps the order and attaches the words', () => {
  const now = Date.now();
  const bursts = [
    { link: 'a', channel: 'press', source: 'A', publishedAt: at(9, now) },
    { link: 'b', channel: 'press', source: 'B', game: { name: 'Dredge' }, publishedAt: at(9, now) },
  ];
  const context = { now, interestIn: (x) => (x.link === 'b' ? 'playing' : null) };
  const rows = rankWithReasons(bursts, context);
  assert.equal(rows[0].burst.link, 'b');
  assert.equal(rows[0].reason, 'Dredge is one you are playing');
  assert.equal(rows[1].reason, null);
});
