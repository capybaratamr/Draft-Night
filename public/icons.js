'use strict';
// Original icon set, card poses and the arena backdrop. Looks only: nothing here affects the game.
window.Art = (() => {
  const svg = (body, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

  // One per category, in the server's category order.
  const CATS = [
    '<path d="M9 21v-3H6v-3L4 14l2-4c0-4 3-7 7-7s7 3 7 7c0 3-2 4-3 6v5"/><path d="M13 7l-2 4h4l-2 4"/>', // mentality
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>', // scoring
    '<path d="M8 3h8v18H8zM8 7h3M8 11h5M8 15h3M8 19h5"/>', // height
    '<circle cx="6" cy="17" r="3"/><path d="M8 14C10 5 16 4 19 10M14 12h8M15.500 12l1 5h3l1-5"/>', // shooting
    '<circle cx="12" cy="7" r="4"/><path d="M12 11v4M8 21c0-3 8-3 8 0M5 15l3 2M19 15l-3 2"/>', // handles
    '<path d="M3 8h14l-3-4M21 16H7l3 4"/>', // passing
    '<circle cx="11" cy="6" r="3.500"/><path d="M4 12h16M6 12l2 8h8l2-8M12 12v8"/>', // dunking
    '<path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12"/>', // build
    '<path d="M13 2L5 13h6l-1 9 9-12h-6z"/>', // athleticism
    '<circle cx="12" cy="14" r="7.500"/><path d="M12 10v4l3 2M9 2h6M12 2v4"/>', // clutchness
    '<path d="M12 3l8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>', // defense
    '<circle cx="12" cy="7" r="3"/><circle cx="4.500" cy="10" r="2.200"/><circle cx="19.500" cy="10" r="2.200"/><path d="M7 20c0-7 10-7 10 0M2 19c0-4 3-5 5-4M22 19c0-4-3-5-5-4"/>', // teammates
  ];

  // One shape per seat, so colour is never the only clue.
  const SEATS = [
    '<path d="M12 2c1 5 7 7 7 13a7 7 0 01-14 0c0-3 2-4 3-7 1 2 2 3 3 3 1-3 0-6 1-9z"/>', // flame
    '<path d="M14 1L4 14h7l-2 9 11-14h-7z"/>', // bolt
    '<path d="M12 2l3 6.500 7 .8-5 4.800 1.400 7-6.400-3.500-6.400 3.500 1.400-7-5-4.800 7-.8z"/>', // star
    '<path d="M12 2l9 10-9 10-9-10z"/>', // diamond
    '<path d="M15 2a10 10 0 100 20 12 12 0 010-20z"/>', // moon
    '<path d="M12 3l10 18H2z"/>', // triangle
    '<path d="M12 2l8.700 5v10L12 22l-8.700-5V7z"/>', // hexagon
    '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>', // cross
  ];
  const SEAT_HEX = ['#ff5a36', '#2fb4ff', '#38d97a', '#ffc93c', '#b274ff', '#ff5fa8', '#21e0d0', '#f2f2f2']; // as the server sends them

  const UI = {
    sound: '<path d="M4 9v6h4l5 4V5L8 9zM16 9c1.500 1.500 1.500 4.500 0 6M19 6c3 3 3 9 0 12"/>',
    muted: '<path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/>',
    horn: '<path d="M3 10v4h4l10 5V5L7 10zM7 14l1 6h3l-1-5M20 9c1 2 1 4 0 6"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    lock: '<path d="M6 11h12v9H6zM9 11V8a3 3 0 016 0v3"/>',
    search: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/>',
    crown: '<path d="M3 18h18M4 15L3 6l5 4 4-6 4 6 5-4-1 9z"/>',
    plunger: '<path d="M12 2v11M6 20c0-9 12-9 12 0zM5 21h14"/>',
    bot: '<path d="M5 8h14v11H5zM12 8V4M9 13h.01M15 13h.01M9 17h6"/>',
    wait: '<path d="M6 3h12M6 21h12M8 3c0 8 8 10 8 18M16 3c0 8-8 10-8 18"/>',
  };

  const cat = (i) => svg(CATS[i]);
  const seatOf = (color) => SEAT_HEX.indexOf(color);
  const seat = (i) => svg(SEATS[i] || SEATS[0], 'solid');
  const ui = (name) => svg(UI[name]);
  const colorOf = (i) => getComputedStyle(document.documentElement).getPropertyValue(`--p${i}`).trim();

  // ---------- card poses ----------
  // Chosen from a player's playing style, or their position. It says nothing about how good they are.
  const STYLE = {
    jumper: 'Stephen Curry,Klay Thompson,Ray Allen,Reggie Miller,Dirk Nowitzki,Kevin Durant,Larry Bird,JJ Redick,Kyle Korver,Peja Stojakovic,Steve Kerr,Glen Rice,Seth Curry,Buddy Hield,Devin Booker,Karl-Anthony Towns',
    dunk: 'Michael Jordan,Vince Carter,Dominique Wilkins,Julius Erving,Zion Williamson,Blake Griffin,Shawn Kemp,Dwight Howard,Aaron Gordon,Zach LaVine,Clyde Drexler,Anthony Edwards,LeBron James,Amar\'e Stoudemire',
    pass: 'Magic Johnson,John Stockton,Steve Nash,Jason Kidd,Chris Paul,Rajon Rondo,Nikola Jokic,Oscar Robertson,Tyrese Haliburton,Trae Young,LaMelo Ball,Mark Jackson',
    dribble: 'Allen Iverson,Kyrie Irving,Isiah Thomas,Pete Maravich,Jamal Crawford,James Harden,Stephon Castle,Muggsy Bogues',
    block: 'Bill Russell,Dikembe Mutombo,Ben Wallace,Rudy Gobert,Victor Wembanyama,Alonzo Mourning,Marcus Camby,Mark Eaton,Manute Bol',
    hook: 'Kareem Abdul-Jabbar,Hakeem Olajuwon,Tim Duncan,George Mikan,Kevin McHale,Joel Embiid',
    rebound: 'Dennis Rodman,Moses Malone,Charles Barkley,Wilt Chamberlain,Shaquille O\'Neal,Kevin Love,Andre Drummond',
  };
  const BY_NAME = new Map(Object.entries(STYLE).flatMap(([pose, names]) => names.split(',').map((n) => [n, pose])));
  const BY_POS = { PG: ['dribble', 'pass'], SG: ['jumper', 'drive'], SF: ['drive', 'jumper'], PF: ['rebound', 'hook'], C: ['hook', 'block', 'rebound'] };
  function pose(player) {
    if (BY_NAME.has(player.name)) return BY_NAME.get(player.name);
    const list = BY_POS[player.pos] || BY_POS.SF;
    let h = 0;
    for (const ch of player.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return list[h % list.length];
  }
  const LINEUP = ['jumper', 'dribble', 'dunk', 'pass', 'drive', 'hook', 'block', 'rebound']; // one figure per seat in the lobby
  const figure = (i) => `art/${LINEUP[i]}.png`;
  const art = (player) => `art/${pose(player)}.png`;
  ['jumper', 'dunk', 'dribble', 'pass', 'block', 'drive', 'rebound', 'hook'].forEach((n) => { new Image().src = `art/${n}.png`; });

  // Shrink text until it fits its box.
  function fit(el, min = 9) {
    el.style.fontSize = '';
    if (!el.clientWidth) return;
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (size > min && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 4)) el.style.fontSize = `${--size}px`;
  }

  // ---------- arena: slow dust in the spotlights ----------
  function arena() {
    const canvas = document.querySelector('#arena canvas');
    const g = canvas.getContext('2d');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const motes = Array.from({ length: 36 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.7, v: 0.004 + Math.random() * 0.01, p: Math.random() * 7 }));
    let last = 0;
    function draw(ms) {
      requestAnimationFrame(draw);
      if (ms - last < 40 || !document.querySelector('#show').hidden) return; // 25 frames a second is plenty
      last = ms;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      g.clearRect(0, 0, w, h);
      if (calm.matches) return;
      g.fillStyle = '#ffe2b8';
      for (const m of motes) {
        const y = (m.y - (ms / 1000) * m.v + 10) % 1;
        g.globalAlpha = 0.12 + 0.18 * Math.abs(Math.sin(ms / 1800 + m.p));
        g.beginPath();
        g.arc((m.x + Math.sin(ms / 5000 + m.p) * 0.02) * w, y * h, m.r, 0, 7);
        g.fill();
      }
    }
    requestAnimationFrame(draw);
  }
  arena();

  return { cat, seat, seatOf, ui, colorOf, pose, art, figure, fit };
})();
