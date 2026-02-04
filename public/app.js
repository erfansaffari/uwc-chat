const statusEl = document.getElementById("status");
const roomListEl = document.getElementById("room-list");
const logEl = document.getElementById("log");
const logLinesEl = document.getElementById("log-lines");
const nameInput = document.getElementById("name");
const roomInput = document.getElementById("room");
const publicInput = document.getElementById("public-room");
const setNameBtn = document.getElementById("set-name");
const joinBtn = document.getElementById("join-room");
const controlsEl = document.getElementById("controls");
const toggleControlsBtn = document.getElementById("toggle-controls");
const form = document.getElementById("chat-form");
const messageInput = document.getElementById("message");
const fakeCaret = document.getElementById("fake-caret");

let ws;
let currentRoom = null;
let currentName = null;
let pendingJoin = null;
let controlsCollapsed = false;
let reconnectTimer;

function connect() {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${protocol}://${location.host}`);

  ws.addEventListener("open", () => {
    statusEl.textContent = "online";
    statusEl.style.color = "var(--accent)";
    restoreSession();
  });

  ws.addEventListener("close", () => {
    statusEl.textContent = "offline";
    statusEl.style.color = "var(--muted)";
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 1500);
  });

  ws.addEventListener("message", (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }

    if (data.type === "rooms") {
      renderRooms(data.rooms || []);
      return;
    }

    if (data.type === "welcome") {
      appendLine("system", data.message);
      return;
    }

    if (data.type === "hello") {
      currentName = data.name;
      localStorage.setItem("uwc_name", currentName);
      appendLine("system", `name set to ${currentName}`);
      if (pendingJoin) {
        const room = pendingJoin;
        pendingJoin = null;
        send({ type: "join", room, publicRoom: publicInput.checked });
      }
      setControlsCollapsed(true);
      return;
    }

    if (data.type === "joined") {
      currentRoom = data.room;
      localStorage.setItem("uwc_room", currentRoom);
      localStorage.setItem("uwc_public", String(data.publicRoom));
      appendLine("system", `you are now in ${currentRoom}`);
      setControlsCollapsed(true);
      return;
    }

    if (data.type === "history") {
      logLinesEl.innerHTML = "";
      (data.items || []).forEach((item) => appendPayload(item));
      scrollLog(true);
      return;
    }

    if (data.type === "message" || data.type === "system") {
      appendPayload(data);
      scrollLog();
      return;
    }

    if (data.type === "error") {
      appendLine("error", data.message || "error");
    }
  });
}

function send(data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function appendPayload(payload) {
  if (payload.type === "message") {
    appendLine("message", `${payload.name}: ${payload.text}`, payload.timestamp);
  } else if (payload.type === "system") {
    appendLine("system", payload.text, payload.timestamp);
  }
}

function appendLine(kind, text, timestamp = Date.now()) {
  const line = document.createElement("div");
  line.className = `log-line ${kind}`;
  const time = new Date(timestamp).toLocaleTimeString();
  line.innerHTML = `<span class="timestamp">[${time}]</span> ${escapeHtml(text)}`;
  logLinesEl.appendChild(line);
}

function renderRooms(rooms) {
  roomListEl.innerHTML = "";
  if (rooms.length === 0) {
    const li = document.createElement("li");
    li.textContent = "no public rooms";
    roomListEl.appendChild(li);
    return;
  }
  rooms.forEach((room) => {
    const li = document.createElement("li");
    li.innerHTML = `${escapeHtml(room.name)} <span class="count">${room.count}</span>`;
    li.addEventListener("click", () => {
      roomInput.value = room.name;
      publicInput.checked = true;
      requestJoin(room.name);
    });
    roomListEl.appendChild(li);
  });
}

function scrollLog(force = false) {
  if (!force && !isNearBottom()) return;
  logEl.scrollTop = logEl.scrollHeight;
}

function isNearBottom() {
  const threshold = 80;
  return logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < threshold;
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function setControlsCollapsed(value) {
  controlsCollapsed = value;
  if (controlsCollapsed) {
    controlsEl.classList.add("is-collapsed");
    toggleControlsBtn.textContent = "show";
  } else {
    controlsEl.classList.remove("is-collapsed");
    toggleControlsBtn.textContent = "hide";
  }
}

function listRooms() {
  const items = Array.from(roomListEl.querySelectorAll("li"))
    .map((li) => li.textContent)
    .filter((text) => text && text !== "no public rooms");
  if (items.length === 0) {
    appendLine("system", "no public rooms");
    return;
  }
  appendLine("system", `public rooms: ${items.join(" · ")}`);
}

function requestJoin(roomName) {
  const room = String(roomName || "").trim();
  if (!room) {
    appendLine("error", "enter a room");
    return;
  }

  if (!currentName) {
    const name = nameInput.value.trim();
    if (!name) {
      appendLine("error", "enter a name");
      return;
    }
    pendingJoin = room;
    send({ type: "hello", name });
    return;
  }

  send({ type: "join", room, publicRoom: publicInput.checked });
}

function restoreSession() {
  const savedName = localStorage.getItem("uwc_name");
  const savedRoom = localStorage.getItem("uwc_room");
  const savedPublic = localStorage.getItem("uwc_public");

  if (savedName) {
    nameInput.value = savedName;
    currentName = savedName;
    send({ type: "hello", name: savedName });
  }

  if (savedRoom) {
    roomInput.value = savedRoom;
    if (savedPublic !== null) {
      publicInput.checked = savedPublic === "true";
    }
    pendingJoin = savedRoom;
    if (savedName) {
      send({ type: "join", room: savedRoom, publicRoom: publicInput.checked });
      pendingJoin = null;
    }
  }
}

function handleCommand(raw) {
  const [cmd, ...rest] = raw.slice(1).split(" ");
  const arg = rest.join(" ").trim();
  const command = cmd.toLowerCase();

  if (command === "help") {
    appendLine(
      "system",
      "commands: /help, /join <room>, /name <handle>, /public on|off, /rooms, /clear, /forget"
    );
    return true;
  }

  if (command === "join") {
    requestJoin(arg);
    return true;
  }

  if (command === "name") {
    if (!arg) {
      appendLine("error", "usage: /name your_handle");
      return true;
    }
    nameInput.value = arg;
    send({ type: "hello", name: arg });
    return true;
  }

  if (command === "public") {
    if (arg === "on" || arg === "true") {
      publicInput.checked = true;
      appendLine("system", "public room enabled");
      return true;
    }
    if (arg === "off" || arg === "false") {
      publicInput.checked = false;
      appendLine("system", "public room disabled");
      return true;
    }
    appendLine("error", "usage: /public on|off");
    return true;
  }

  if (command === "rooms") {
    listRooms();
    return true;
  }

  if (command === "clear") {
    logLinesEl.innerHTML = "";
    return true;
  }

  if (command === "forget") {
    localStorage.removeItem("uwc_name");
    localStorage.removeItem("uwc_room");
    localStorage.removeItem("uwc_public");
    currentName = null;
    currentRoom = null;
    appendLine("system", "saved session cleared");
    return true;
  }

  appendLine("error", `unknown command: /${command}`);
  return true;
}

setNameBtn.addEventListener("click", () => {
  const name = nameInput.value.trim();
  if (!name) {
    appendLine("error", "enter a name");
    return;
  }
  send({ type: "hello", name });
});

joinBtn.addEventListener("click", () => {
  requestJoin(roomInput.value);
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = messageInput.textContent.trim();
  if (!text) return;
  if (text.startsWith("/")) {
    handleCommand(text);
    messageInput.textContent = "";
    updateCaret();
    return;
  }
  send({ type: "message", text });
  messageInput.textContent = "";
  updateCaret();
});

messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

nameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    setNameBtn.click();
  }
});

roomInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    joinBtn.click();
  }
});

toggleControlsBtn.addEventListener("click", () => {
  setControlsCollapsed(!controlsCollapsed);
});

messageInput.addEventListener("input", updateCaret);
messageInput.addEventListener("keyup", updateCaret);
messageInput.addEventListener("click", updateCaret);
messageInput.addEventListener("focus", () => {
  fakeCaret.style.opacity = "1";
  updateCaret();
});
messageInput.addEventListener("blur", () => {
  fakeCaret.style.opacity = "0";
});

document.addEventListener("selectionchange", () => {
  if (document.activeElement === messageInput) {
    updateCaret();
  }
});

function updateCaret() {
  if (!fakeCaret) return;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;

  const range = selection.getRangeAt(0);
  if (!messageInput.contains(range.startContainer)) return;

  const startContainer = range.startContainer;
  const startOffset = range.startOffset;

  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  marker.className = "caret-marker";

  const markerRange = range.cloneRange();
  markerRange.collapse(true);
  markerRange.insertNode(marker);

  const markerRect = marker.getBoundingClientRect();
  const inputRect = messageInput.getBoundingClientRect();

  fakeCaret.style.left = `${markerRect.left - inputRect.left}px`;
  fakeCaret.style.top = `${markerRect.top - inputRect.top}px`;

  marker.parentNode.removeChild(marker);

  const restoredRange = document.createRange();
  restoredRange.setStart(startContainer, startOffset);
  restoredRange.collapse(true);
  selection.removeAllRanges();
  selection.addRange(restoredRange);
}

connect();
