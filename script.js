
/* ==========================================
   DRAW & GUESS
   Firebase Multiplayer Game
   ========================================== */

// 1. FIREBASE CONFIGURATION
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyBHxSy9c6w6CTFOUizSVJNYbHdQN1tAu_0",
  authDomain: "draw-and-guess-a0378.firebaseapp.com",
  databaseURL: "https://draw-and-guess-a0378-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "draw-and-guess-a0378",
  storageBucket: "draw-and-guess-a0378.firebasestorage.app",
  messagingSenderId: "562934714401",
  appId: "1:562934714401:web:93af1380864611bea89360",
  measurementId: "G-CFCYZN4Z1K"
}; 

firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const db = firebase.database();
// Firebase Anonymous Authentication
auth.onAuthStateChanged(user => {
    if (user) {
        uid = user.uid;
        console.log("Firebase connected:", uid);
    } else {
        auth.signInAnonymously().catch(error => {
            console.error("Firebase login error:", error);
            toast("Authentication failed: " + error.message);
        });
    }
});
// 2. HELPERS
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[c]));

const COLORS = [
  "#111111", "#e53935", "#1e66f5",
  "#2e9e44", "#f5c400", "#fb8500",
  "#8e44ad", "#ec5fa0", "#8b5a2b"
];

const AVATARS = [..."🐱🐶🦊🐼🐸🐵🦁🐙🦄🐧"];

const WORDS = {
  easy: [
    "Apple", "Ball", "Cat", "Dog", "House", "Car",
    "Sun", "Moon", "Chair", "Table", "Book", "Pencil",
    "Phone", "Pizza", "Ice Cream", "Tree", "Flower",
    "Fish", "Clock", "Shoes", "Bottle", "Cup", "Banana",
    "Umbrella", "Bicycle", "Key", "Bed", "Door", "Star",
    "Cloud", "Cake", "Shirt", "Train", "Bus", "Bird",
    "Rabbit", "Football", "Glasses", "Camera", "Mountain",
    "Heart", "Crown", "School", "Hat", "Candle", "Spoon",
    "Egg", "Guitar", "Boat"
  ],

  medium: [
    "Airplane", "Rainbow", "Elephant", "Kangaroo", "Robot",
    "Castle", "Dinosaur", "Helicopter", "Snowman", "Backpack",
    "Lighthouse", "Volcano", "Football Stadium", "Skateboard",
    "Washing Machine", "Toothbrush", "Parachute", "Telescope",
    "Aquarium", "Firefighter", "Traffic Light", "Windmill",
    "Roller Coaster", "Octopus", "Astronaut", "Shopping Cart",
    "Treasure Chest", "Dragon", "Police Car", "Water Bottle",
    "Camping Tent", "Popcorn Machine", "Coffee Machine",
    "Spider Web", "Bowling Alley", "Birthday Party",
    "Ice Skating", "Scarecrow", "Hot Air Balloon", "Pirate Ship",
    "Snowboard", "Chessboard", "Fireworks"
  ],

  hard: [
    "Microscope", "Submarine", "Saxophone", "Pyramid",
    "Spaceship", "Hourglass", "Chandelier", "Stethoscope",
    "Excavator", "Typewriter", "Jellyfish", "Accordion",
    "Printing Machine", "Rattlesnake", "Dragonfly",
    "Dreamcatcher", "Escalator", "Camouflage",
    "Mechanical Clock", "Observatory", "Thermometer",
    "Compass", "Skeleton", "Satellite", "Waterfall",
    "Xylophone", "Astronomer", "Laboratory", "Archaeologist",
    "Magnifying Glass", "Sewing Machine", "Electric Guitar",
    "Planetarium", "Periscope", "Construction Crane",
    "Robot Vacuum", "Wind Turbine", "Fire Extinguisher"
  ]
};

// 3. GAME STATE
let uid = null;
let code = null;
let roomRef = null;
let roomData = null;
let avatar = "🐱";
let page = "home";

let strokes = {};
let currentStroke = null;
let redoStack = [];

let color = COLORS[0];
let size = 10;
let tool = "pen";

let timer = null;
let gameInterval = null;
let typingTime = 0;
let lastTurn = 0;
let lastPhase = "";
let currentStrokeRef = null;

let connected = false;
let changingRoom = false;

// 4. NOTIFICATIONS
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("on");

  clearTimeout(el.t);
  el.t = setTimeout(() => el.classList.remove("on"), 2500);
}

// 5. NAVIGATION
function go(id) {
  if (id === page) return;

  const old = $("#" + page);
  page = id;

  old?.classList.add("out");

  setTimeout(() => {
    $$(".page").forEach(p =>
      p.classList.remove("on", "out")
    );

    $("#" + page)?.classList.add("on");
    window.scrollTo(0, 0);
  }, 200);

  if (id === "board") hall();
}

// 6. RANDOM ROOM CODE
function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";

  for (let i = 0; i < 5; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }

  return result;
}

// 7. RANDOM WORD
function randomWord(difficulty, used = []) {
  let pool = difficulty === "surprise"
    ? Object.values(WORDS).flat()
    : WORDS[difficulty];

  let available = pool.filter(w => !used.includes(w));

  if (!available.length) available = pool;

  return available[Math.floor(Math.random() * available.length)];
}

// 8. PLAYER LIST
function getPlayers() {
  return Object.entries(roomData?.players || {})
    .map(([id, p]) => ({ ...p, uid: id }))
    .sort((a, b) => a.seat - b.seat);
}

function isHost() {
  return roomData?.host === uid;
}

function isDrawer() {
  return roomData?.drawer === uid;
}

// 9. ROOM CREATION AND JOINING
async function enter(requestedCode, button) {
  if (!uid) {
  try {
    const result = await auth.signInAnonymously();
    uid = result.user.uid;
  } catch (error) {
    console.error(error);
    return toast("Firebase login failed: " + error.message);
  }
}

  const name = $("#" + page + " .name").value.trim();

  if (!name) return toast("Enter your player name.");

  if (requestedCode === "") {
    return toast("Enter the room code.");
  }

  button?.classList.add("busy");

  try {
    let roomCode = requestedCode;

    // Create a new room
    if (roomCode === null) {
      let created = false;

      for (let i = 0; i < 10; i++) {
        roomCode = generateCode();

        const ref = db.ref("rooms/" + roomCode);

        const result = await ref.transaction(current => {
          if (current !== null) return;

          return {
            host: uid,
            phase: "lobby",
            secs: 60,
            rounds: 3,
            diff: "easy",
            round: 0,
            turn: -1,
            drawer: null,
            word: "",
            used: [],
            endsAt: 0,
            turnId: 0,
            banned: {},
            players: {},
            msgs: {},
            strokes: {}
          };
        });

        if (result.committed) {
          created = true;
          break;
        }
      }

      if (!created) throw Error("Could not create a room. Try again.");

      for (const el of $$("#create select")) {
        await db.ref(`rooms/${roomCode}/${el.dataset.k}`)
          .set(el.value === "surprise" ? "surprise" : Number(el.value));
      }
    }

    roomCode = roomCode.toUpperCase();

    const ref = db.ref("rooms/" + roomCode);

    // Join room transaction
    const result = await ref.transaction(room => {
      if (!room) return;

      if (room.banned?.[uid]) return;

      room.players ||= {};

      const existing = room.players[uid];

      if (existing) {
        existing.name = name.slice(0, 16);
        existing.avatar = avatar;
        existing.online = true;
        return room;
      }

      if (room.phase !== "lobby") return;

      const players = Object.values(room.players);

      if (players.length >= 10) return;

      const usedSeats = players.map(p => p.seat);

      let seat = 0;
      while (usedSeats.includes(seat)) seat++;

      room.players[uid] = {
        name: name.slice(0, 16),
        avatar,
        seat,
        score: 0,
        correct: 0,
        gained: 0,
        guessed: false,
        online: true,
        lastGuess: 0
      };

      return room;
    });

    if (!result.committed) {
      throw Error("Room unavailable, full, or game already started.");
    }

    code = roomCode;

    localStorage.setItem("dg", JSON.stringify({
      code,
      name
    }));

    connect();

  } catch (error) {
    toast(error.message);
  }

  button?.classList.remove("busy");
}

// 10. CONNECT TO ROOM
function connect() {
  if (!code || changingRoom) return;

  changingRoom = true;

  roomRef = db.ref("rooms/" + code);

  // Mark player online
  const playerRef = roomRef.child("players/" + uid);

  playerRef.child("online").onDisconnect().set(false);

  playerRef.child("online").set(true);

  // Listen to complete room state
  roomRef.on("value", snapshot => {
    const data = snapshot.val();

    if (!data) {
      leave(false);
      toast("Room no longer exists.");
      return;
    }

    roomData = data;
    render(data);
  });

  // Listen to drawing updates
  roomRef.child("strokes").on("value", snapshot => {
    strokes = snapshot.val() || {};
    redraw();
  });

  // Keep player presence alive
  clearInterval(timer);

  timer = setInterval(() => {
    playerRef.child("online").set(true).catch(() => {});
    syncGame();
  }, 2000);

  changingRoom = false;
}

// 11. ROOM SYNCHRONIZATION
async function syncGame() {
  if (!roomRef || !roomData || !isHost()) return;

  const phase = roomData.phase;
  const now = Date.now();

  if (now < roomData.endsAt) return;

  try {
    if (phase === "choose") {
      await roomRef.child("phase").transaction(v =>
        v === "choose" ? "draw" : v
      );

      await roomRef.update({
        endsAt: now + roomData.secs * 1000
      });

    } else if (phase === "draw") {
      await roomRef.child("phase").transaction(v =>
        v === "draw" ? "results" : v
      );

      await roomRef.update({
        endsAt: now + 12000
      });

    } else if (phase === "results") {
      await nextTurn();
    }

  } catch (error) {
    console.error(error);
  }
}

// 12. LEAVE ROOM
async function leave(tell = true) {
  clearInterval(timer);
  clearInterval(gameInterval);

  if (roomRef) {
    roomRef.off();

    if (tell && uid) {
      await roomRef.child("players/" + uid).remove().catch(() => {});
    }

    if (roomData?.host === uid) {
      const players = getPlayers().filter(p => p.uid !== uid && p.online);

      if (players.length) {
        await roomRef.child("host").set(players[0].uid);
      }
    }

    if (!Object.keys(roomData?.players || {}).filter(id => id !== uid).length) {
      await roomRef.remove().catch(() => {});
    }
  }

  code = null;
  roomRef = null;
  roomData = null;
  strokes = {};
  currentStroke = null;

  localStorage.removeItem("dg");

  document.body.className = "";
  go("home");
}

// 13. GAME ACTIONS
async function act(action, value = "") {
  if (!roomRef || !roomData) return;

  try {
    const ref = roomRef;

    if (action === "draw") {
      if (!isDrawer() || roomData.phase !== "choose") return;

      await ref.update({
        phase: "draw",
        endsAt: Date.now() + roomData.secs * 1000
      });

    } else if (action === "shuffle") {
      if (!isDrawer() || roomData.phase !== "choose") return;

      const word = randomWord(roomData.diff, roomData.used || []);

      await ref.update({
        word,
        used: [...(roomData.used || []), word]
      });

    } else if (action === "start") {
      if (!isHost()) return;

      const players = getPlayers().filter(p => p.online);

      if (players.length < 2) {
        return toast("You need at least 2 players.");
      }

      await ref.update({
        phase: "lobby",
        round: 0,
        turn: -1
      });

      await nextTurn(true);

    } else if (action === "next") {
      if (!isHost()) return;
      await nextTurn();

    } else if (action === "lobby") {
      if (!isHost()) return;

      await ref.update({
        phase: "lobby",
        round: 0,
        turn: -1,
        drawer: null
      });

    } else if (["secs", "rounds", "diff"].includes(action)) {
      if (!isHost() || roomData.phase !== "lobby") return;

      const allowed = {
        secs: [30, 60, 90, 120],
        rounds: [1, 2, 3, 5, 10],
        diff: ["easy", "medium", "hard", "surprise"]
      };

      const val = action === "diff" ? value : Number(value);

      if (!allowed[action].includes(val)) return;

      await ref.child(action).set(val);

    } else if (action === "kick") {
      if (!isHost() || value === uid) return;

      await ref.update({
        ["players/" + value]: null,
        ["banned/" + value]: true
      });

    } else if (action === "leave") {
      await leave();

    }

  } catch (error) {
    toast(error.message);
  }
}

// 14. NEXT DRAWER
async function nextTurn(first = false) {
  if (!roomRef || !roomData || !isHost()) return;

  const players = getPlayers()
    .filter(p => p.online)
    .sort((a, b) => a.seat - b.seat);

  if (players.length < 2) {
    await roomRef.update({ phase: "over", endsAt: 0 });
    return;
  }

  let round = first ? 1 : roomData.round;
  let index = first ? -1 : players.findIndex(p => p.uid === roomData.drawer);

  if (!first && index >= players.length - 1) {
    round++;
    index = -1;
  }

  if (round > roomData.rounds) {
    const ranked = [...getPlayers()].sort((a, b) => b.score - a.score);

    await roomRef.update({
      phase: "over",
      winner: ranked[0]?.uid || null,
      endsAt: 0
    });

    return;
  }

  const drawer = players[index + 1];

  if (!drawer) return;

  const word = randomWord(roomData.diff, roomData.used || []);

  const updates = {
    phase: "choose",
    round,
    turn: drawer.seat,
    drawer: drawer.uid,
    word,
    used: [...(roomData.used || []), word],
    endsAt: Date.now() + 15000,
    turnId: (roomData.turnId || 0) + 1,
    strokes: {}
  };

  for (const p of players) {
    updates["players/" + p.uid + "/guessed"] = false;
    updates["players/" + p.uid + "/gained"] = 0;
  }

  await roomRef.update(updates);
}

// 15. GUESSING
async function guess() {
  const input = $("#guess");
  const answer = input.value.trim();

  if (!answer) return toast("Type a guess first.");

  input.value = "";

  if (!roomRef || !roomData || roomData.phase !== "draw") return;

  if (isDrawer()) return;

  const player = roomData.players?.[uid];

  if (!player || player.guessed) return;

  const now = Date.now();

  if (now - (player.lastGuess || 0) < 700) {
    return toast("Slow down a little.");
  }

  const clean = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");

  const a = clean(answer);
  const b = clean(roomData.word || "");

  if (!a) return;

  if (a === b) {
    const points = Math.round(
      50 + 150 * Math.max(0, roomData.endsAt - now) /
      (roomData.secs * 1000)
    );

    const updates = {};

    updates["players/" + uid + "/guessed"] = true;
    updates["players/" + uid + "/score"] =
      (player.score || 0) + points;
    updates["players/" + uid + "/gained"] = points;
    updates["players/" + uid + "/correct"] =
      (player.correct || 0) + 1;
    updates["players/" + uid + "/lastGuess"] = now;

    const drawer = roomData.players?.[roomData.drawer];

    if (drawer) {
      updates["players/" + roomData.drawer + "/score"] =
        (drawer.score || 0) + 40;

      updates["players/" + roomData.drawer + "/gained"] =
        (drawer.gained || 0) + 40;
    }

    await roomRef.update(updates);

    await roomRef.child("msgs").push({
      body: player.name + " guessed correctly!",
      time: now
    });

    toast("Correct! 🎉");
    confetti();

  } else {
    await roomRef.child("players/" + uid + "/lastGuess").set(now);

    if (b.includes(a) || a.includes(b) ||
        (a.length > 3 && b.length > 3 &&
         levenshtein(a, b) <= 2)) {
      toast("Almost! Try again.");
    } else {
      await roomRef.child("msgs").push({
        body: player.name + ": " + answer.slice(0, 40),
        time: now
      });
    }
  }
}

// 16. LEVENSHTEIN DISTANCE
function levenshtein(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => [i]);

  for (let j = 1; j <= a.length; j++) dp[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (b[i - 1] === a[j - 1] ? 0 : 1)
      );
    }
  }

  return dp[b.length][a.length];
}

// 17. RENDER GAME
function render(s) {
  const previous = roomData;
  roomData = s;

  const host = isHost();
  const mine = isDrawer();

  const players = getPlayers();
  const ranked = [...players].sort((a, b) => b.score - a.score);

  const me = s.players?.[uid];
  const artist = s.players?.[s.drawer];

  document.body.className = host ? "host-view" : "guest-view";

  if (s.turnId !== lastTurn) {
    lastTurn = s.turnId;
    redoStack = [];
    $("#guess").value = "";
    strokes = {};
    redraw();
  }

  const changed = s.phase !== lastPhase;
  lastPhase = s.phase;

  // Settings
  $$("#lobbySet select, #nextDiff").forEach(el => {
    const key = el.dataset.k || "diff";
    el.value = s[key];
    el.disabled = !host;
  });

  // Lobby
  if (s.phase === "lobby") {
    go("lobby");

    $("#code").textContent = s.code || code;
    $("#count").textContent = `${players.length}/10 players`;

    $("#slots").innerHTML = Array.from({ length: 10 }, (_, i) => {
      const p = players.find(x => x.seat === i);

      if (p) {
        return `
          <div class="slot">
            <i>${esc(p.avatar)}</i>
            <b>${esc(p.name)}</b>
            <p>${p.uid === s.host ? "Host, " : ""}
            ${p.online ? "connected" : "disconnected"}</p>
            ${host && p.uid !== uid
              ? `<button class="link" data-kick="${p.uid}">Remove</button>`
              : ""}
          </div>`;
      }

      return `<div class="slot empty">Open seat ${i + 1}</div>`;
    }).join("");

    return;
  }

  // Game
  if (s.phase === "choose" || s.phase === "draw") {
    go("game");

    $("#round").textContent = `ROUND ${s.round}/${s.rounds}`;

    $("#drawer").textContent = mine
      ? "You are drawing"
      : `${artist?.name || "Someone"} is ${
          s.phase === "draw" ? "drawing" : "getting ready"
        }`;

    $("#num").textContent = `${players.length} players`;

    $("#secret").hidden = !mine;
    $("#secret h2").textContent = mine ? (s.word || "").toUpperCase() : "";

    $("#pre").hidden = s.phase !== "choose";

    $("#tools").style.visibility = mine ? "visible" : "hidden";

    $("#guessBar").hidden =
      mine || me?.guessed || s.phase !== "draw";

    $("#side").open = window.innerWidth > 800;

    html($(".live"), rows(ranked));

    const correct = players.filter(p => p.guessed).length;

    const messages = Object.values(s.msgs || {})
      .sort((a, b) => a.time - b.time)
      .slice(-20);

    html($("#chat"),
      (correct > 1
        ? `<li><b>${correct} players got it right!</b></li>`
        : "") +
      messages.map(m => `<li>${esc(m.body)}</li>`).join("")
    );

    return;
  }

  // Results
  if (s.phase === "results") {
    go("results");

    $("#answer").textContent = (s.word || "").toUpperCase();

    $("#artist").textContent =
      `Drawn by ${artist?.name || "a player who left"}. ` +
      `${players.filter(p => p.guessed).map(p => p.name).join(", ") ||
      "Nobody"} guessed correctly.`;

    html($(".res"), rows(ranked, true));

    return;
  }

  // Game over
  if (s.phase === "over") {
    go("over");

    $("#winner").textContent = ranked[0]?.name || "No winner";

    html($(".podium"), rows(ranked.slice(0, 3)));

    if (changed) confetti();
  }
}

function html(el, content) {
  if (el && el._h !== content) {
    el._h = content;
    el.innerHTML = content;
  }
}

function rows(list, gained = false) {
  return list.map((p, i) => `
    <li>
      <b>${i + 1}</b>
      <span>
        ${esc(p.avatar)} ${esc(p.name)}
        ${p.uid === roomData.drawer && !gained ? " ✏️" : ""}
        <small>${p.correct || 0} correct${p.online ? "" : ", disconnected"}</small>
      </span>
      ${gained ? `<em>+${p.gained || 0}</em>` : ""}
      <b>${p.score || 0}</b>
    </li>
  `).join("");
}

// 18. TIMER
setInterval(() => {
  if (!roomData) return;

  const left = Math.max(
    0,
    Math.ceil((roomData.endsAt - Date.now()) / 1000)
  );

  const total = roomData.phase === "draw"
    ? roomData.secs
    : 15;

  $("#time").textContent = left;

  $("#arc").style.strokeDashoffset =
    100 - 100 * Math.min(1, left / total);

  $(".ring").classList.toggle(
    "low",
    roomData.phase === "draw" && left <= 10
  );

}, 250);

// 19. LEADERBOARD
async function hall() {
  try {
    const snapshot = await db.ref("leaderboard")
      .orderByChild("score")
      .limitToLast(10)
      .once("value");

    const list = [];

    snapshot.forEach(child => list.push(child.val()));

    list.reverse();

    $("#hall").innerHTML = list.map((p, i) => `
      <li>
        <b>${i + 1}</b>
        <span>${esc(p.name)}</span>
        <b>${p.score}</b>
      </li>
    `).join("") || "<li>No finished games yet.</li>";

  } catch (error) {
    toast(error.message);
  }
}

// 20. SAVE LEADERBOARD
async function saveLeaderboard() {
  if (!isHost()) return;

  const players = [...getPlayers()]
    .sort((a, b) => b.score - a.score);

  const winner = players[0];

  if (!winner) return;

  const key = code + "_" + roomData.turnId;

  await db.ref("leaderboard/" + key).set({
    name: winner.name,
    score: winner.score
  });
}

// 21. CANVAS
const cv = $("canvas");
const ctx = cv.getContext("2d");

function point(e) {
  const r = cv.getBoundingClientRect();

  return [
    Math.round((e.clientX - r.left) * 800 / r.width),
    Math.round((e.clientY - r.top) * 600 / r.height)
  ];
}

function drawStroke(s) {
  if (!s) return;

  if (s.clear) {
    ctx.clearRect(0, 0, 800, 600);
    return;
  }

  const p = s.points || [];

  if (p.length < 2) return;

  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);

  for (let i = 2; i < p.length; i += 2) {
    ctx.lineTo(p[i], p[i + 1]);
  }

  ctx.stroke();
}

function redraw() {
  ctx.clearRect(0, 0, 800, 600);

  Object.values(strokes).forEach(drawStroke);
}

// 22. START DRAWING
cv.onpointerdown = async e => {
  if (!roomData || !isDrawer() || roomData.phase !== "draw") return;

  cv.setPointerCapture(e.pointerId);

  redoStack = [];

  const p = point(e);

  currentStroke = {
    color: tool === "eraser" ? "#ffffff" : color,
    width: size,
    points: [...p, ...p]
  };

  currentStrokeRef = roomRef.child("strokes").push();

  drawStroke(currentStroke);

  await currentStrokeRef.set(currentStroke);
};

// 23. LIVE DRAWING
let lastWrite = 0;

cv.onpointermove = e => {
  if (!currentStroke || !currentStrokeRef) return;

  currentStroke.points.push(...point(e));

  redraw();

  const now = Date.now();

  if (now - lastWrite > 60) {
    lastWrite = now;

    currentStrokeRef.set(currentStroke).catch(console.error);
  }
};

cv.onpointerup = async () => {
  if (!currentStroke || !currentStrokeRef) return;

  await currentStrokeRef.set(currentStroke);

  currentStroke = null;
  currentStrokeRef = null;
};

cv.onpointercancel = cv.onpointerup;

// 24. UNDO / REDO / CLEAR
async function edit(action) {
  if (!roomData || !isDrawer() || roomData.phase !== "draw") return;

  const keys = Object.keys(strokes);

  if (action === "undo" && keys.length) {
    const key = keys[keys.length - 1];

    redoStack.push(strokes[key]);

    await roomRef.child("strokes/" + key).remove();

  } else if (action === "redo" && redoStack.length) {
    const stroke = redoStack.pop();

    await roomRef.child("strokes").push(stroke);

  } else if (action === "clear") {
    redoStack = [];
    await roomRef.child("strokes").remove();
  }
}

// 25. COLOUR BUTTONS
$("#colors").innerHTML = COLORS.map((c, i) => `
  <button
    data-color="${c}"
    style="background:${c}"
    class="${i === 0 ? "sel" : ""}"
    aria-label="Colour ${i + 1}">
  </button>
`).join("");

// 26. SETTINGS
const OPTS = {
  secs: ["Drawing time", [30, 60, 90, 120], 60],
  rounds: ["Rounds", [1, 2, 3, 5, 10], 3],
  diff: ["Difficulty", ["easy", "medium", "hard", "surprise"], "easy"]
};

const options = key => OPTS[key][1].map(v => `
  <option value="${v}" ${v === OPTS[key][2] ? "selected" : ""}>
    ${v}${key === "secs" ? " seconds" : ""}
  </option>
`).join("");

$$(".settings").forEach(box => {
  box.innerHTML = Object.keys(OPTS).map(key => `
    <label>
      ${OPTS[key][0]}
      <select data-k="${key}">${options(key)}</select>
    </label>
  `).join("");
});

$("#nextDiff").innerHTML = options("diff");

// 27. AVATARS
$$(".avatars").forEach(box => {
  box.innerHTML = AVATARS.map(a => `
    <button data-av="${a}" class="${a === avatar ? "sel" : ""}">
      ${a}
    </button>
  `).join("");
});

// 28. GUESS INPUT
$("#send").onclick = guess;

$("#guess").onkeydown = e => {
  if (e.key === "Enter") guess();
};

$("#guess").oninput = () => {
  if (Date.now() - typingTime > 1000) {
    typingTime = Date.now();

    if (roomData) {
      roomRef.child("typing/" + uid).set(Date.now());
    }
  }
};

// 29. BUTTON CONTROLS
document.addEventListener("click", e => {
  const b = e.target.closest("button");

  if (!b) return;

  if (b.classList.contains("btn")) {
    const r = b.getBoundingClientRect();
    const ripple = document.createElement("span");

    ripple.className = "ripple";

    ripple.style.cssText =
      `left:${e.clientX - r.left - 10}px;top:${e.clientY - r.top - 10}px`;

    b.append(ripple);

    setTimeout(() => ripple.remove(), 600);
  }

  const d = b.dataset;

  const pick = selector => {
    $$(selector).forEach(x => x.classList.remove("sel"));
    b.classList.add("sel");
  };

  if (d.go) {
    code ? toast("Exit the room first.") : go(d.go);
  }

  if (d.scroll) {
    go("home");
    setTimeout(() => $("#" + d.scroll).scrollIntoView(), 260);
  }

  if (d.act) act(d.act);

  if (d.kick) act("kick", d.kick);

  if (d.leave !== undefined) leave();

  if (d.av) {
    avatar = d.av;

    $$(".avatars button").forEach(x =>
      x.classList.toggle("sel", x.dataset.av === avatar)
    );
  }

  if (d.tool) {
    tool = d.tool;
    pick("[data-tool]");
  }

  if (d.color) {
    color = d.color;
    tool = "pen";
    pick("[data-color]");
  }

  if (d.size) {
    size = Number(d.size);
    pick("[data-size]");
  }

  if (d.edit) edit(d.edit);
});

// 30. CREATE AND JOIN BUTTONS
$("#createBtn").onclick = e =>
  enter(null, e.currentTarget);

$("#joinBtn").onclick = e =>
  enter($("#codeIn").value.trim().toUpperCase(), e.currentTarget);

// 31. COPY ROOM CODE AND INVITATION
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied!");
  } catch {
    toast(text);
  }
}

$("#copyCode").onclick = () => copy(code);

$("#copyLink").onclick = () =>
  copy(`${location.origin}${location.pathname}?room=${code}`);

// 32. CONFETTI
function confetti() {
  for (let i = 0; i < 90; i++) {
    const c = document.createElement("i");

    c.className = "confetti";

    c.style.cssText = `
      left:${Math.random() * 100}vw;
      background:${COLORS[i % COLORS.length]};
      animation-delay:${Math.random()}s
    `;

    document.body.append(c);

    setTimeout(() => c.remove(), 4500);
  }
}

// 33. INITIAL LOADER
$("#loader h1").innerHTML = [..."DRAW & GUESS"]
  .map((c, i) => `
    <span style="animation-delay:${i * 0.07}s">${esc(c)}</span>
  `).join("");

setTimeout(() => {
  $("#loader").style.opacity = 0;

  setTimeout(() => $("#loader")?.remove(), 500);
}, 1700);

// 34. FIREBASE AUTHENTICATION
auth.signInAnonymously().then(async result => {
  uid = result.user.uid;

  const saved = JSON.parse(localStorage.getItem("dg") || "null");

  const invite = new URLSearchParams(location.search).get("room");

  if (saved) {
    $$(".name").forEach(input => input.value = saved.name);
  }

  if (saved && (!invite || invite === saved.code)) {
    code = saved.code;

    const snapshot = await db.ref("rooms/" + code).once("value");

    if (snapshot.exists() && snapshot.val().players?.[uid]) {
      connect();
    } else {
      code = null;
      localStorage.removeItem("dg");
    }

  } else if (invite) {
    $("#codeIn").value = invite.toUpperCase();
    go("join");
  }

}).catch(error => {
  console.error(error);
  toast("Firebase authentication failed: " + error.message);
});

// 35. CURSOR EFFECT
addEventListener("pointermove", e => {
  $("#dot").style.left = e.clientX + "px";
  $("#dot").style.top = e.clientY + "px";
});

if (innerWidth <= 800) {
  $("#side").open = false;
}
