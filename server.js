const path = require("path");
const express = require("express");
const http = require("http");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;
const MAX_HISTORY = 50;

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

function getRoom(roomName) {
  if (!rooms.has(roomName)) return null;
  return rooms.get(roomName);
}

function ensureRoom(roomName, isPublic) {
  if (!rooms.has(roomName)) {
    rooms.set(roomName, {
      name: roomName,
      public: Boolean(isPublic),
      clients: new Set(),
      history: []
    });
  }
  return rooms.get(roomName);
}

function publicRoomsPayload() {
  const list = [];
  for (const room of rooms.values()) {
    if (room.public) {
      list.push({
        name: room.name,
        count: room.clients.size
      });
    }
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

function broadcastRoomList() {
  const payload = JSON.stringify({ type: "rooms", rooms: publicRoomsPayload() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function addHistory(room, entry) {
  room.history.push(entry);
  if (room.history.length > MAX_HISTORY) {
    room.history.shift();
  }
}

function broadcastToRoom(room, data) {
  const payload = JSON.stringify(data);
  for (const client of room.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function leaveRoom(ws) {
  const currentRoom = ws.meta?.room;
  if (!currentRoom) return;
  const room = getRoom(currentRoom);
  if (!room) return;

  room.clients.delete(ws);
  const name = ws.meta?.name || "anonymous";
  const systemMsg = {
    type: "system",
    room: currentRoom,
    text: `${name} left ${currentRoom}`,
    timestamp: Date.now()
  };
  addHistory(room, systemMsg);
  broadcastToRoom(room, systemMsg);

  ws.meta.room = null;
  broadcastRoomList();
}

wss.on("connection", (ws) => {
  ws.meta = { name: null, room: null };

  send(ws, { type: "welcome", message: "Connected." });
  send(ws, { type: "rooms", rooms: publicRoomsPayload() });

  ws.on("message", (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (data.type === "hello") {
      const name = String(data.name || "").trim().slice(0, 24);
      if (!name) {
        send(ws, { type: "error", message: "Name required." });
        return;
      }
      ws.meta.name = name;
      send(ws, { type: "hello", name });
      return;
    }

    if (data.type === "join") {
      const roomName = String(data.room || "").trim().slice(0, 32);
      if (!roomName) {
        send(ws, { type: "error", message: "Room name required." });
        return;
      }
      if (!ws.meta.name) {
        send(ws, { type: "error", message: "Set a name first." });
        return;
      }

      leaveRoom(ws);

      const room = ensureRoom(roomName, data.publicRoom);
      if (typeof data.publicRoom === "boolean") {
        room.public = data.publicRoom;
      }
      room.clients.add(ws);
      ws.meta.room = roomName;

      const systemMsg = {
        type: "system",
        room: roomName,
        text: `${ws.meta.name} joined ${roomName}`,
        timestamp: Date.now()
      };
      addHistory(room, systemMsg);
      broadcastToRoom(room, systemMsg);

      send(ws, { type: "history", room: roomName, items: room.history });
      send(ws, { type: "joined", room: roomName, publicRoom: room.public });

      broadcastRoomList();
      return;
    }

    if (data.type === "message") {
      const text = String(data.text || "").trim();
      if (!text) return;
      if (!ws.meta.name || !ws.meta.room) {
        send(ws, { type: "error", message: "Join a room first." });
        return;
      }
      const room = getRoom(ws.meta.room);
      if (!room) return;

      const message = {
        type: "message",
        room: ws.meta.room,
        name: ws.meta.name,
        text: text.slice(0, 500),
        timestamp: Date.now()
      };
      addHistory(room, message);
      broadcastToRoom(room, message);
      return;
    }
  });

  ws.on("close", () => {
    leaveRoom(ws);
  });
});

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
