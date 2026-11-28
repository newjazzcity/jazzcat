// jazzcat city /cat N (P4 #18): where a Cat last acted, what it did there and its days left in the City, read only from
// its record (/cat/N/record) and its City standing (/api/city/enter?cat=N); and the map drawing a Cat at its record's
// last place. Cat #1's record is a trimmed copy of the live one (test/fixtures/cat-1-record.json, read 2026-11-28).
// No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseCommand, runCommand, render, placeIndex, lastPlaceOf, squareOf, daysLeft, catCard, rememberPlace, readLastPlaces, RECORD_URL, STANDING_URL, HELP, HELP_EXPLORE} from '../lib/city.js';

const BIN = new URL('../bin/jazzcat.mjs', import.meta.url).pathname;
const CITY_MAP = JSON.parse(fs.readFileSync(new URL('./fixtures/city-map.json', import.meta.url), 'utf8'));
const CAT1 = JSON.parse(fs.readFileSync(new URL('./fixtures/cat-1-record.json', import.meta.url), 'utf8'));
const NOW = Date.UTC(2026, 10, 28, 19, 0), IDX = placeIndex(CITY_MAP);
const SHORTENED = /0x[0-9a-fA-F]{2,10}(?:…|\.\.\.)/;
const mcp = () => ({call: async name => { if (name === 'city_map') return CITY_MAP; throw Error('unexpected ' + name); }});
const reader = (records, standing = {}) => { const seen = []; return {seen, read: async url => { seen.push(url);
  const r = url.match(/\/cat\/(\d+)\/record$/), s = url.match(/[?&]cat=(\d+)$/); const v = r ? records[r[1]] : s ? standing[s[1]] : null;
  if (v == null) throw Error('404'); return v; }}; };

test('/cat N parses; help names it', () => {
  assert.deepEqual(parseCommand('/cat 1'), {cmd: 'cat', cat: 1}); assert.deepEqual(parseCommand('/cat #12'), {cmd: 'cat', cat: 12});
  assert.deepEqual(parseCommand('/cat'), {cmd: 'help'}); assert.deepEqual(parseCommand('/cat bank'), {cmd: 'help'});
  assert.ok(HELP.some(l => l.startsWith('/cat 1 ·'))); assert.ok(HELP_EXPLORE.some(l => l.startsWith('/cat 1 ·')));
});

test('a Cat\'s last place: lastPlace when the record gives it, else its newest verified wallet action', () => {
  const last = lastPlaceOf(CAT1);
  assert.equal(last.id, 'market-desk'); assert.equal(last.block, 124281671); assert.match(last.tx, /^0x[0-9a-f]{64}$/);
  assert.equal(squareOf(last, IDX), 'market', 'city_map maps market-desk to its square');
  assert.equal(lastPlaceOf({...CAT1, lastPlace: {id: 'call-book', map: 'call-book', name: 'Call Book', at: '2026-11-28T18:00:00Z', block: null}}).at, '2026-11-28T18:00:00Z');
  const unverified = {walletActions: {actions: [...CAT1.walletActions.actions, {tx: '0x' + 'f'.repeat(64), kind: 'payment', place: 'call-book', block: 124999999, verified: false}]}};
  assert.equal(lastPlaceOf(unverified).id, 'market-desk', 'an unverified action never moves a Cat');
  assert.equal(lastPlaceOf({walletActions: {actions: [{place: 'bank-of-music', block: null, verified: true}]}}), null, 'no block, no place');
  assert.equal(lastPlaceOf(null), null); assert.equal(lastPlaceOf({}), null);
  assert.equal(squareOf({id: 'airport', map: null}, IDX), 'airport'); assert.equal(squareOf({id: 'group-lab', map: null}, IDX), null, 'not on the 4 by 4 map');
  assert.equal(squareOf({id: 'bank-of-music', map: null}, null), null, 'without city_map, only grid ids');
});

test('days left in the City, from /enter\'s standing', () => {
  assert.equal(daysLeft({in: true, grant: {until: '2026-12-03T19:00:00Z'}}, NOW), '5 days left', 'the grant\'s end date (today\'s shape)');
  assert.equal(daysLeft({in: true, until: '2026-12-03T19:00:00Z'}, NOW), '5 days left', 'or a top-level one');
  assert.equal(daysLeft({in: true, grant: null}, NOW), null);
  assert.equal(daysLeft({in: true, until: '2026-11-29T10:00:00Z'}, NOW), 'last day');
  assert.equal(daysLeft({in: true, until: '2026-11-28T18:00:00Z'}, NOW), null); assert.equal(daysLeft({in: false}, NOW), null); assert.equal(daysLeft(null, NOW), null);
});

test('/cat 1: where it last acted, what it did there (full hashes), days left; and it is remembered for the map', async () => {
  // /enter's standing, as its GET answers today: {in, grant: {until, daysLeft, …}} (claude-6's c6/enter-page).
  const state = {events: [], notes: [], input: '', noteRoom: 6}, r = reader({1: CAT1}, {1: {in: true, grant: {until: '2026-12-03T19:00:00Z', daysLeft: 5}}});
  const out = await runCommand({cmd: 'cat', cat: 1}, {city: mcp(), state, read: r.read, now: NOW});
  assert.equal(out[0], 'JazzCat #1 · last seen at Market Desk (block 124,281,671) · in the City · 5 days left');
  assert.equal(out.length, 3, 'the summary and its two newest actions: 3 lines, which every screen shows');
  assert.match(out[1], /^qhooks-trade at Market Desk · block 124,281,671 · tx 0x[0-9a-f]{64}$/);
  for (const l of out) assert.doesNotMatch(l, SHORTENED, 'hashes in full');
  assert.deepEqual(r.seen, [RECORD_URL(1), STANDING_URL(1)], 'only the record and the standing');
  assert.equal(state.lastPlaces.get(1).square, 'market');
  // Not in the City, or the standing unreadable: said or left out, never guessed.
  assert.match((await runCommand({cmd: 'cat', cat: 1}, {city: mcp(), state, read: reader({1: CAT1}, {1: {in: false, grant: null}}).read, now: NOW}))[0], / · not in the City$/);
  assert.doesNotMatch((await runCommand({cmd: 'cat', cat: 1}, {city: mcp(), state, read: reader({1: CAT1}).read, now: NOW}))[0], /City/);
  // A record that can't be read (first reads are slow) says so; a Cat with no placed actions says that.
  assert.match((await runCommand({cmd: 'cat', cat: 2}, {city: mcp(), state, read: reader({}).read, now: NOW}))[0], /^JazzCat #2's record could not be read just now/);
  assert.equal((await runCommand({cmd: 'cat', cat: 2}, {city: mcp(), state, read: reader({2: {walletActions: {actions: []}}}).read, now: NOW}))[0], 'JazzCat #2 · no place on its record yet');
  assert.match((await runCommand({cmd: 'cat', cat: 6000}, {city: mcp(), state, read: reader({}).read, now: NOW}))[0], /^No JazzCat #6000/);
});

test('the /cat summary stays on screen in the default view (3 notes) and in explore (6)', async () => {
  for (const [noteRoom, height] of [[undefined, 30], [6, 30], [6, 19], [6, 16]]) {
    const state = {events: [], notes: [], input: '', ...(noteRoom ? {noteRoom} : {})};
    const out = await runCommand({cmd: 'cat', cat: 1}, {city: mcp(), state, read: reader({1: CAT1}).read, now: NOW});
    assert.equal(out.length, 3); state.notes.push(...out);
    const frame = render(state, {width: 130, height, now: NOW});
    assert.match(frame, /JazzCat #1 · last seen at Market Desk \(block 124,281,671\)/, `summary shown (noteRoom ${noteRoom}, ${height} rows)`);
  }
});

test('the map draws a Cat at its record\'s last place (dim), unless the feed already shows it', () => {
  const state = {events: [], notes: [], input: ''};
  rememberPlace(state, 1, CAT1, IDX);
  const frame = render(state, {width: 100, height: 30, now: NOW}), rows = frame.split('\n');
  const nameRow = rows.findIndex(l => l.includes('Market Desk')), col = rows[nameRow].indexOf('Market Desk');
  assert.ok(rows[nameRow + 1].slice(col - 1, col + 16).includes('~#1'), 'under Market Desk: ~#1');
  // Live in the feed at another place: the feed wins, and #1 is drawn once.
  const live = {...state, events: [{kind: 'call-sealed', token: 1, tx: '0x' + '1'.repeat(64), block: 2, time: NOW - 60e3, line: 'JazzCat #1 sealed call #9 in the Call Book'}]};
  const f2 = render(live, {width: 100, height: 30, now: NOW});
  assert.equal((f2.match(/#1\b/g) || []).filter(x => x).length >= 1, true); assert.doesNotMatch(f2, /~#1/, 'not also drawn at its record place');
});

test('the house Cats\' background read fills the map; a failed read keeps what was there', async () => {
  const state = {events: [], notes: [], input: ''};
  await readLastPlaces([1, 2, 3], {city: mcp(), state, read: reader({1: CAT1}).read});
  assert.deepEqual([...state.lastPlaces.keys()], [1]); assert.equal(state.lastPlaces.get(1).name, 'Market Desk');
  await readLastPlaces([1], {city: mcp(), state, read: reader({}).read});
  assert.equal(state.lastPlaces.get(1).square, 'market', 'still there after a failed read');
});

test('the CLI, offline with a fixture: --once places Cat #1 at Market Desk from its record', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jc-city-cat-')), file = path.join(dir, 'f.json');
  fs.writeFileSync(file, JSON.stringify({economy: {asOfBlock: 1, events: []}, tail: {logs: []}, records: {1: CAT1}, cityMap: CITY_MAP}));
  const r = spawnSync('bash', ['-c', `script -qfec '${process.execPath} ${BIN} city --once' /dev/null </dev/null`], {encoding: 'utf8', timeout: 20000, env: {...process.env, JAZZCAT_CITY_FIXTURE: file, COLUMNS: '100', LINES: '30'}});
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Market Desk/); assert.match(r.stdout, /~#1/);
});
