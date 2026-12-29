'use strict';
// Looks up a freely licensed Wikipedia photo for every player and saves the links
// (not the images) with their credit to server/photos.json. Usage: node tools/find-photos.js
const fs = require('fs');
const path = require('path');
const { PLAYERS } = require('../server/players');

const API = 'https://en.wikipedia.org/w/api.php';
const HEADERS = { 'User-Agent': 'DraftNightGame/1.0 (player photo lookup)' };
const sleep = (n) => new Promise((r) => setTimeout(r, n));

// Where the plain name is not the basketball player's article.
const TITLES = require('./photo-titles.json');

async function query(params) {
  const url = `${API}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) return res.json();
    if (attempt > 6) throw new Error(`Wikipedia answered ${res.status}`);
    // wait as long as Wikipedia asks us to
    const wait = Number(res.headers.get('retry-after')) || 10 * (attempt + 1);
    console.log(`Wikipedia asked us to wait ${wait}s`);
    await sleep(wait * 1000 + 500);
  }
}
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));
const plain = (html) => String(html || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

(async () => {
  const found = new Map(); // player name -> file name
  const problems = [];
  for (const group of chunks(PLAYERS.map((p) => p.name), 20)) {
    const wanted = new Map(group.map((n) => [TITLES[n] || n, n]));
    const data = await query({
      titles: [...wanted.keys()].join('|'), redirects: '1', prop: 'pageimages|description',
      piprop: 'thumbnail|name', pithumbsize: '500', pilicense: 'free', pilimit: '50',
    });
    // follow title normalisation and redirects back to our names
    const back = new Map(wanted);
    for (const step of [...(data.query.normalized || []), ...(data.query.redirects || [])]) {
      if (back.has(step.from)) back.set(step.to, back.get(step.from));
    }
    for (const page of data.query.pages) {
      const name = back.get(page.title);
      if (!name) continue;
      // Only accept the article if it is clearly about a basketball person.
      // (Dave DeBusschere also played baseball, so his description just says athlete.)
      if (!/basketball|NBA/i.test(page.description || '') && name !== 'Dave DeBusschere') problems.push(`${name}: wrong article (${page.description || 'missing'})`);
      else if (!page.pageimage) problems.push(`${name}: no free photo`);
      else found.set(name, page.pageimage);
    }
    await sleep(2500);
  }

  const info = new Map();
  for (const group of chunks([...new Set(found.values())], 20)) {
    const data = await query({
      titles: group.map((f) => `File:${f}`).join('|'), prop: 'imageinfo',
      iiprop: 'url|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'Artist|LicenseShortName|NonFree',
    });
    const renamed = new Map((data.query.normalized || []).map((n) => [n.to, n.from]));
    for (const page of data.query.pages) {
      const image = page.imageinfo && page.imageinfo[0];
      if (image) info.set((renamed.get(page.title) || page.title).replace(/^File:/, ''), image);
    }
    await sleep(2500);
  }

  const photos = {};
  for (const [name, file] of found) {
    const image = info.get(file);
    const meta = image && image.extmetadata;
    const license = plain(meta && meta.LicenseShortName && meta.LicenseShortName.value);
    if (!image || !license || (meta.NonFree && meta.NonFree.value)) {
      problems.push(`${name}: license unclear`);
      continue;
    }
    photos[name] = {
      url: image.thumburl,
      page: image.descriptionurl,
      artist: plain(meta.Artist && meta.Artist.value).slice(0, 60) || 'Unknown',
      license,
    };
  }
  const sorted = Object.fromEntries(Object.entries(photos).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(path.join(__dirname, '..', 'server', 'photos.json'), `${JSON.stringify(sorted, null, 1)}\n`);
  console.log(`${Object.keys(sorted).length} of ${PLAYERS.length} players have a photo`);
  console.log(problems.sort().join('\n'));
})();
