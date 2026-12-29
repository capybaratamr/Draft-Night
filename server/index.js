'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { Room } = require('./room');

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

// Only files listed in public/ are ever served; server code and ratings are not reachable.
const FILES = new Map(fs.readdirSync(PUBLIC, { recursive: true })
  .map((f) => [`/${f.replace(/\\/g, '/')}`, path.join(PUBLIC, f)])
  .filter(([, file]) => fs.statSync(file).isFile()));

function createServer() {
  const rooms = new Map();

  const server = http.createServer((req, res) => {
    let url = req.url.split('?')[0];
    if (url === '/healthz') return res.end('ok');
    if (url === '/') url = '/index.html';
    const file = FILES.get(url);
    if (!file) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type.startsWith('image/png') ? type : `${type}; charset=utf-8`,
      'Cache-Control': type === 'image/png' ? 'public, max-age=86400' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(file).pipe(res);
  });

  const io = new Server(server, { maxHttpBufferSize: 4096, pingInterval: 8000, pingTimeout: 8000 });

  function newCode() {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code;
    do {
      code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
    } while (rooms.has(code));
    return code;
  }

  const roomOf = (socket) => (socket.data.room ? rooms.get(socket.data.room) : null);

  // A socket can only sit in one room at a time.
  function detach(socket) {
    const room = roomOf(socket);
    if (room) {
      socket.leave(room.code);
      room.unwatch(socket.id);
      room.disconnect(socket.data.playerId, socket.id);
    }
    socket.data.room = null;
  }

  io.on('connection', (socket) => {
    const on = (event, handler) => {
      socket.on(event, (data, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
          reply(handler(data && typeof data === 'object' ? data : {}) || { ok: true });
        } catch (err) {
          console.error(event, err);
          reply({ error: 'Something went wrong.' });
        }
      });
    };
    const inRoom = (fn) => (data) => {
      const room = roomOf(socket);
      if (!room) return { error: 'You are not in a room.' };
      return fn(room, socket.data.playerId, data);
    };

    on('time', () => ({ now: Date.now() }));

    on('create', ({ name }) => {
      if (rooms.size >= 500) return { error: 'The server is full. Try again soon.' };
      detach(socket);
      const code = newCode();
      const room = new Room(code, io, (c) => rooms.delete(c));
      rooms.set(code, room);
      return room.join(socket, name);
    });

    // Hidden test mode (add ?test=1 to the address): 8 pretend players, straight to the tournament.
    on('test', ({ from }) => {
      if (rooms.size >= 500) return { error: 'The server is full. Try again soon.' };
      detach(socket);
      const code = newCode();
      const room = new Room(code, io, (c) => rooms.delete(c));
      rooms.set(code, room);
      const res = room.join(socket, 'You');
      room.startTest(['final', 'champion'].includes(from) ? from : 'start');
      return res;
    });

    // TV mode: watch a room without taking a seat.
    on('watch', ({ code }) => {
      const room = rooms.get(String(code || '').toUpperCase().trim());
      if (!room) return { error: 'No room with that code.' };
      detach(socket);
      return room.watch(socket);
    });

    on('join', ({ code, name }) => {
      const room = rooms.get(String(code || '').toUpperCase().trim());
      if (!room) return { error: 'No room with that code.' };
      if (roomOf(socket) !== room) detach(socket);
      else return { error: 'You are already in this room.' };
      return room.join(socket, name);
    });

    on('rejoin', ({ code, token, strong }) => {
      const room = rooms.get(String(code || '').toUpperCase());
      if (!room) return { error: 'That room has closed.' };
      if (roomOf(socket) !== room) detach(socket);
      return room.rejoin(socket, String(token || ''), !!strong);
    });

    on('start', inRoom((room, id) => room.start(id)));
    on('bid', inRoom((room, id, d) => room.bid(id, d.seq, d.amount)));
    on('pass', inRoom((room, id, d) => room.pass(id, d.seq)));
    on('assign', inRoom((room, id, d) => room.assign(id, d.seq, d.category)));
    on('skip', inRoom((room, id) => room.skip(id)));
    on('settings', inRoom((room, id, d) => room.configure(id, d)));
    on('persona', inRoom((room, id, d) => room.persona(id, d)));
    on('pause', inRoom((room, id, d) => room.pause(id, !!d.on)));
    on('scout', inRoom((room, id, d) => room.scout(id, d.seq, d.category)));
    on('steal', inRoom((room, id, d) => room.steal(id, d.seq)));
    on('keep', inRoom((room, id, d) => room.keep(id, d.seq)));
    on('snake', inRoom((room, id, d) => room.snakePick(id, d.seq, d.choice, d.category)));
    on('heckle', inRoom((room, id, d) => room.heckle(id, d.i)));
    on('taunt', inRoom((room, id, d) => room.taunt(id, d.i)));
    on('predict', inRoom((room, id, d) => room.predict(id, d)));
    on('hype', inRoom((room, id, d) => room.hype(id, d.id)));
    on('again', inRoom((room, id) => room.again(id)));
    on('leave', inRoom((room, id) => {
      socket.leave(room.code);
      socket.data.room = null;
      room.quit(id, socket.id);
    }));

    socket.on('disconnect', () => detach(socket));
  });

  return { server, io, rooms };
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  createServer().server.listen(port, () => console.log(`Draft night is live on http://localhost:${port}`));
}

module.exports = { createServer };
