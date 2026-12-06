
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const API_BASE = "https://backend-pi-dun-74.vercel.app";

let me = null;
let authMode = "login";
let challenges = [];
let filter = "All";
let adminTab = "overview";

// API CONNECTION
const api = async (path, opts = {}) => {
  const r = await fetch(`${API_BASE}/api${path}`, {
    ...opts,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {})
    }
  });

  let data = {};

  try {
    data = await r.json();
  } catch {}

  if (!r.ok) {
    throw new Error(
      data.detail || `Request failed (${r.status})`
    );
  }

  return data;
};

// NOTIFICATIONS
const toast = message => {
  const t = $("#toast");
  t.textContent = message;
  t.classList.add("show");

  setTimeout(() => {
    t.classList.remove("show");
  }, 2600);
};

// AUTHENTICATION MODAL
function modal(mode) {
  authMode = mode;

  $("#modal").classList.remove("hidden");
  $("#modalError").textContent = "";

  $("#modalTitle").textContent =
    mode === "login"
      ? "ACCESS THE ARENA"
      : "CREATE YOUR OPERATOR ID";

  $("#usernameWrap").classList.toggle(
    "hidden",
    mode !== "register"
  );

  $("#emailWrap").classList.toggle(
    "hidden",
    mode !== "register"
  );

  $("#authForm [name=identity]")
    .parentElement
    .classList.toggle("hidden", mode !== "login");

  $("#authForm [name=password]").autocomplete =
    mode === "login" ? "current-password" : "new-password";

  $("#authForm [name=password]").minLength = 12;

  $("#authSwitch").textContent =
    mode === "login"
      ? "New operator? Create an account."
      : "Already registered? Log in.";

  $("#authSubmit").textContent =
    mode === "login" ? "LOGIN" : "CREATE ACCOUNT";
}

// AUTH MODAL BUTTONS
$("#loginOpen").onclick = () => modal("login");
$("#registerOpen").onclick = () => modal("register");
$("#footerJoin").onclick = () => modal("register");

$("#modalClose").onclick = () => {
  $("#modal").classList.add("hidden");
};

$("#authSwitch").onclick = () => {
  modal(authMode === "login" ? "register" : "login");
};

// LOGIN AND REGISTRATION
$("#authForm").onsubmit = async e => {
  e.preventDefault();

  const f = new FormData(e.target);

  $("#authSubmit").disabled = true;
  $("#modalError").textContent = "";

  try {
    if (authMode === "login") {
      me = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          identity: f.get("identity"),
          password: f.get("password")
        })
      });

    } else {
      await api("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          username: f.get("username"),
          email: f.get("email"),
          password: f.get("password")
        })
      });

      toast("Account created successfully. Please log in.");

      e.target.reset();
      modal("login");
      return;
    }

    $("#modal").classList.add("hidden");

    await refresh();

    toast("Welcome, " + me.username);

  } catch (err) {
    $("#modalError").textContent = err.message;

  } finally {
    $("#authSubmit").disabled = false;
  }
};

// LOGOUT
$("#logout").onclick = async () => {
  try {
    await api("/auth/logout", {
      method: "POST"
    });

    me = null;

    await refresh();

    toast("Logged out");

  } catch (e) {
    toast(e.message);
  }
};

// REFRESH USER SESSION
async function refresh() {
  try {
    me = await api("/auth/me");
  } catch {
    me = null;
  }

  $("#whoami").textContent =
    me ? me.username.toUpperCase() : "";

  $("#loginOpen").classList.toggle("hidden", !!me);
  $("#registerOpen").classList.toggle("hidden", !!me);
  $("#logout").classList.toggle("hidden", !me);

  $("#admin").classList.toggle(
    "hidden",
    !me || me.role === "player"
  );

  if (me && me.role !== "player") {
    $("#adminRole").textContent = me.role.toUpperCase();

    $(".super-only").classList.toggle(
      "hidden",
      me.role !== "super_admin"
    );
  }

  await loadChallenges();
  await loadLeaderboard();

  if (me && me.role !== "player") {
    await loadAdmin();
  }
}

// LOAD CHALLENGES
async function loadChallenges() {
  if (!me) {
    $("#challengeGrid").innerHTML =
      '<div class="empty">Log in to access active missions.</div>';

    $("#missionCount").textContent =
      "AUTHENTICATE TO ACCESS";

    return;
  }

  try {
    challenges = await api("/challenges");
    renderChallenges();

  } catch (e) {
    $("#challengeGrid").innerHTML =
      `<div class="empty">${esc(e.message)}</div>`;
  }
}

// SAFE HTML OUTPUT
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

// RENDER CHALLENGES
function renderChallenges() {
  const list = challenges.filter(c =>
    filter === "All" ||
    c.category.toLowerCase() === filter.toLowerCase()
  );

  $("#missionCount").textContent =
    list.length + " MISSIONS AVAILABLE";

  $("#challengeGrid").innerHTML = list.length
    ? list.map(c => `
      <article class="challenge-card">
        <div class="card-top">
          <span>
            ${esc(c.category.toUpperCase())}
            /
            ${esc(c.difficulty.toUpperCase())}
          </span>

          <span>${c.points} XP</span>
        </div>

        <h3>${esc(c.title)}</h3>

        <p>${esc(c.description)}</p>

        <div class="card-bottom">
          <span>
            ${
              c.solved
                ? '<b class="solved">✓ CAPTURED</b>'
                : 'MISSION OPEN'
            }
          </span>

          ${
            c.solved
              ? ""
              : `<button class="filter"
                  onclick="submitFlag(${c.id})">
                  SUBMIT FLAG ↗
                </button>`
          }
        </div>
      </article>
    `).join("")
    : '<div class="empty">No missions in this sector yet.</div>';
}

// SUBMIT FLAG
window.submitFlag = async id => {
  const flag = prompt("Enter captured flag:");

  if (!flag) return;

  try {
    const r = await api(`/challenges/${id}/submit`, {
      method: "POST",
      body: JSON.stringify({ flag })
    });

    toast(
      r.message +
      (r.points ? " · +" + r.points + " XP" : "")
    );

    await loadChallenges();
    await loadLeaderboard();

  } catch (e) {
    toast(e.message);
  }
};

// LEADERBOARD
async function loadLeaderboard() {
  try {
    const rows = await api("/leaderboard");

    $("#leaderboard").innerHTML = rows.length
      ? `
        <div class="rank-row">
          <b>RANK</b>
          <b>OPERATOR</b>
          <b>SCORE</b>
          <b>SOLVES</b>
        </div>
        ${
          rows.slice(0, 20).map(x => `
            <div class="rank-row">
              <span>#${x.rank}</span>
              <b>${esc(x.username)}</b>
              <span>${x.score}</span>
              <span>${x.solves}</span>
            </div>
          `).join("")
        }
      `
      : '<div class="empty">No scores yet. Be the first operator.</div>';

  } catch {
    $("#leaderboard").innerHTML =
      '<div class="empty">Leaderboard unavailable.</div>';
  }
}

// CATEGORY FILTERS
$$(".filter[data-filter]").forEach(b => {
  b.onclick = () => {
    $$(".filter[data-filter]").forEach(x =>
      x.classList.remove("active")
    );

    b.classList.add("active");

    filter = b.dataset.filter;

    renderChallenges();
  };
});

// WORLD NODES
$$(".world-nodes button").forEach(b => {
  b.onclick = () => {
    $("#missions").scrollIntoView({
      behavior: "smooth"
    });

    filter = b.dataset.category;

    $$(".filter[data-filter]").forEach(x => {
      x.classList.toggle(
        "active",
        x.dataset.filter === filter
      );
    });

    renderChallenges();
  };
});

// ENTER WORLD
$("#enterWorld").onclick = () => {
  $("#worldPanel").scrollIntoView({
    behavior: "smooth"
  });
};

// ADMIN TABS
$$("[data-admin]").forEach(b => {
  b.onclick = () => {
    adminTab = b.dataset.admin;

    $$("[data-admin]").forEach(x =>
      x.classList.toggle("active", x === b)
    );

    loadAdmin();
  };
});

// ADMIN DASHBOARD
async function loadAdmin() {
  if (!me || me.role === "player") return;

  const box = $("#adminContent");

  try {
    // OVERVIEW
    if (adminTab === "overview") {
      const d = await api("/admin/overview");

      box.innerHTML = `
        <div class="stats">
          ${
            Object.entries(d).map(([k, v]) => `
              <div class="stat">
                <strong>${v}</strong>
                <span>${k.toUpperCase()}</span>
              </div>
            `).join("")
          }
        </div>

        <div class="panel">
          <h3>Platform status</h3>
          <p class="muted">
            Core API online · Database connected · Challenge engine active
          </p>
        </div>
      `;
    }

    // CHALLENGES
    else if (adminTab === "challenges") {
      box.innerHTML = `
        <div class="panel">
          <h3>Create challenge</h3>

          <form id="challengeForm" class="admin-form">

            <label>
              SLUG
              <input name="slug"
                pattern="[a-z0-9-]+"
                required>
            </label>

            <label>
              TITLE
              <input name="title" required>
            </label>

            <label>
              CATEGORY
              <input name="category"
                placeholder="Web, Crypto, Forensics..."
                required>
            </label>

            <label>
              DIFFICULTY
              <select name="difficulty">
                <option>easy</option>
                <option>medium</option>
                <option>hard</option>
                <option>insane</option>
              </select>
            </label>

            <label>
              POINTS
              <input name="points"
                type="number"
                min="1"
                max="10000"
                value="100">
            </label>

            <label>
              FLAG
              <input name="flag"
                required
                placeholder="FLAG{...}">
            </label>

            <label class="span2">
              DESCRIPTION
              <textarea name="description" required></textarea>
            </label>

            <label>
              <input type="checkbox" name="published">
              PUBLISH IMMEDIATELY
            </label>

            <button class="btn primary">
              CREATE CHALLENGE
            </button>

          </form>
        </div>

        <div class="panel">
          <h3>Existing challenges</h3>
          <div id="adminChallengeList"></div>
        </div>
      `;

      $("#challengeForm").onsubmit = async e => {
        e.preventDefault();

        const f = new FormData(e.target);

        try {
          await api("/admin/challenges", {
            method: "POST",
            body: JSON.stringify({
              slug: f.get("slug"),
              title: f.get("title"),
              category: f.get("category"),
              difficulty: f.get("difficulty"),
              points: +f.get("points"),
              flag: f.get("flag"),
              description: f.get("description"),
              published: f.has("published")
            })
          });

          toast("Challenge created");

          await loadChallenges();
          await loadAdmin();

        } catch (x) {
          toast(x.message);
        }
      };

      $("#adminChallengeList").innerHTML =
        challenges.map(c => `
          <p class="muted">
            ${esc(c.slug)} · ${esc(c.title)} · ${c.points} XP
          </p>
        `).join("") || "No published challenges yet.";
    }

    // USERS
    else if (adminTab === "users") {
      const rows = await api("/admin/users");

      box.innerHTML = `
        <div class="panel">
          <h3>Registered accounts</h3>

          <table class="data-table">
            <thead>
              <tr>
                <th>USER</th>
                <th>EMAIL</th>
                <th>ROLE</th>
                <th>STATUS</th>
              </tr>
            </thead>

            <tbody>
              ${
                rows.map(u => `
                  <tr>
                    <td>${esc(u.username)}</td>
                    <td>${esc(u.email)}</td>
                    <td>${esc(u.role)}</td>
                    <td>${u.active ? "ACTIVE" : "DISABLED"}</td>
                  </tr>
                `).join("")
              }
            </tbody>
          </table>

          <p class="muted">
            Role and account status changes are reserved for Super Admin.
          </p>
        </div>
      `;
    }

    // SETTINGS
    else if (adminTab === "settings") {
      if (!["super_admin", "admin"].includes(me.role)) {
        box.textContent =
          "You do not have permission to edit global settings.";
        return;
      }

      const s = await api("/admin/settings");

      box.innerHTML = `
        <div class="panel">
          <h3>Brand & appearance</h3>

          <form id="settingsForm" class="admin-form">

            <label>
              PLATFORM NAME
              <input name="name"
                value="${esc(s.brand.name)}"
                maxlength="50">
            </label>

            <label>
              TAGLINE
              <input name="tagline"
                value="${esc(s.brand.tagline)}">
            </label>

            <label>
              PRIMARY COLOR
              <input name="primary"
                type="color"
                value="${esc(s.brand.primary)}">
            </label>

            <label>
              ACCENT COLOR
              <input name="accent"
                type="color"
                value="${esc(s.brand.accent)}">
            </label>

            <label>
              BACKGROUND COLOR
              <input name="background"
                type="color"
                value="${esc(s.brand.background)}">
            </label>

            <label>
              WORLD ENVIRONMENT
              <select name="environment">
                <option value="neon-frontier">Neon Frontier</option>
                <option value="void-grid">Void Grid</option>
                <option value="data-core">Data Core</option>
              </select>
            </label>

            <label>
              <input type="checkbox" name="enabled"
                ${s.world.enabled ? "checked" : ""}>
              ENABLE 3D WORLD
            </label>

            <label>
              <input type="checkbox" name="particles"
                ${s.world.particles ? "checked" : ""}>
              PARTICLE EFFECTS
            </label>

            <label>
              <input type="checkbox" name="registration_open"
                ${s.site.registration_open ? "checked" : ""}>
              PUBLIC REGISTRATION
            </label>

            <label>
              <input type="checkbox" name="maintenance_mode"
                ${s.site.maintenance_mode ? "checked" : ""}>
              MAINTENANCE MODE
            </label>

            <button class="btn primary span2">
              SAVE CONFIGURATION
            </button>

          </form>
        </div>
      `;

      $("#settingsForm").onsubmit = async e => {
        e.preventDefault();

        const f = new FormData(e.target);

        try {
          await Promise.all([
            api("/admin/settings/brand", {
              method: "PUT",
              body: JSON.stringify({
                value: {
                  name: f.get("name"),
                  tagline: f.get("tagline"),
                  primary: f.get("primary"),
                  accent: f.get("accent"),
                  background: f.get("background")
                }
              })
            }),

            api("/admin/settings/world", {
              method: "PUT",
              body: JSON.stringify({
                value: {
                  enabled: f.has("enabled"),
                  particles: f.has("particles"),
                  environment: f.get("environment"),
                  camera_speed: 1
                }
              })
            }),

            api("/admin/settings/site", {
              method: "PUT",
              body: JSON.stringify({
                value: {
                  registration_open: f.has("registration_open"),
                  maintenance_mode: f.has("maintenance_mode")
                }
              })
            })
          ]);

          toast("Configuration saved");

          await applyConfig();

        } catch (x) {
          toast(x.message);
        }
      };
    }

    // AUDIT LOG
    else if (adminTab === "audit") {
      const rows = await api("/admin/audit");

      box.innerHTML = `
        <div class="panel">
          <h3>Recent administrative and security events</h3>

          <table class="data-table">
            <thead>
              <tr>
                <th>TIME</th>
                <th>ACTOR</th>
                <th>ACTION</th>
                <th>TARGET</th>
              </tr>
            </thead>

            <tbody>
              ${
                rows.map(x => `
                  <tr>
                    <td>${esc(new Date(x.created_at).toLocaleString())}</td>
                    <td>${x.actor_id ?? "SYSTEM"}</td>
                    <td>${esc(x.action)}</td>
                    <td>${esc(x.target)}</td>
                  </tr>
                `).join("")
              }
            </tbody>
          </table>
        </div>
      `;
    }

    // ADMIN MANAGEMENT
    else if (adminTab === "admins") {
      if (me.role !== "super_admin") {
        box.textContent = "Super Admin only.";
        return;
      }

      const rows = await api("/admin/admins");

      box.innerHTML = `
        <div class="panel">
          <h3>Create restricted administrator</h3>

          <form id="adminForm" class="admin-form">

            <label>
              USERNAME
              <input name="username"
                required
                minlength="3">
            </label>

            <label>
              EMAIL
              <input name="email"
                type="email"
                required>
            </label>

            <label class="span2">
              TEMPORARY PASSWORD
              <input name="password"
                type="password"
                minlength="12"
                required>
            </label>

            <button class="btn primary">
              CREATE ADMIN
            </button>

          </form>
        </div>

        <div class="panel">
          <h3>Administrators</h3>

          ${
            rows.map(x => `
              <p class="muted">
                ${esc(x.username)} ·
                ${esc(x.role)} ·
                ${x.active ? "ACTIVE" : "DISABLED"}
              </p>
            `).join("")
          }
        </div>
      `;

      $("#adminForm").onsubmit = async e => {
        e.preventDefault();

        const f = new FormData(e.target);

        try {
          await api("/admin/admins", {
            method: "POST",
            body: JSON.stringify({
              username: f.get("username"),
              email: f.get("email"),
              password: f.get("password")
            })
          });

          toast("Restricted admin created");

          await loadAdmin();

        } catch (x) {
          toast(x.message);
        }
      };
    }

  } catch (e) {
    box.innerHTML =
      `<div class="empty">${esc(e.message)}</div>`;
  }
}

// APPLY PUBLIC CONFIGURATION
async function applyConfig() {
  try {
    const c = await api("/public/config");

    document.documentElement.style.setProperty(
      "--lime",
      c.brand.primary || "#B7FF00"
    );

    document.documentElement.style.setProperty(
      "--purple",
      c.brand.accent || "#5B18FF"
    );

    document.documentElement.style.setProperty(
      "--bg",
      c.brand.background || "#050505"
    );

    $("#brandName").textContent =
      c.brand.name || "PSYCHOMODS";

    $("#tagline").textContent =
      c.brand.tagline || "ENTER. EXPLORE. EXPLOIT.";

    $("#worldPanel").classList.toggle(
      "hidden",
      c.world.enabled === false
    );

    $("#worldStatus").textContent =
      c.world.enabled === false
        ? "WORLD ENGINE / OFFLINE"
        : "WORLD ENGINE / ACTIVE";

  } catch (e) {
    console.error("Configuration loading failed:", e);
  }
}

// FOOTER YEAR
$("#year").textContent = new Date().getFullYear();

// ANIMATED WORLD BACKGROUND
const canvas = $("#world");
const ctx = canvas.getContext("2d");

let W, H;
let pts = [];

let pointer = {
  x: -999,
  y: -999
};

function resize() {
  W = canvas.width = innerWidth * devicePixelRatio;
  H = canvas.height = innerHeight * devicePixelRatio;

  canvas.style.width = innerWidth + "px";
  canvas.style.height = innerHeight + "px";

  pts = Array.from(
    {
      length: Math.min(85, Math.floor(innerWidth / 15))
    },
    () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      vx: (Math.random() - 0.5) * 0.24,
      vy: (Math.random() - 0.5) * 0.24,
      r: Math.random() * 1.6 + 0.4
    })
  );
}

function draw() {
  ctx.clearRect(0, 0, W, H);

  for (const p of pts) {
    p.x += p.vx * devicePixelRatio;
    p.y += p.vy * devicePixelRatio;

    if (p.x < 0 || p.x > W) p.vx *= -1;
    if (p.y < 0 || p.y > H) p.vy *= -1;

    const dx =
      p.x - pointer.x * devicePixelRatio;

    const dy =
      p.y - pointer.y * devicePixelRatio;

    const d = Math.hypot(dx, dy);

    if (d < 110 * devicePixelRatio && d > 0) {
      p.x += dx / d * 0.18;
      p.y += dy / d * 0.18;
    }

    ctx.beginPath();

    ctx.arc(
      p.x,
      p.y,
      p.r * devicePixelRatio,
      0,
      Math.PI * 2
    );

    ctx.fillStyle = "#b7ff0080";
    ctx.fill();
  }

  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i];
      const b = pts[j];

      const d = Math.hypot(
        a.x - b.x,
        a.y - b.y
      );

      if (d < 115 * devicePixelRatio) {
        ctx.strokeStyle =
          `rgba(183,255,0,${(1 - d / (115 * devicePixelRatio)) * 0.13})`;

        ctx.lineWidth = devicePixelRatio;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }

  requestAnimationFrame(draw);
}

addEventListener("resize", resize);

addEventListener("pointermove", e => {
  pointer = {
    x: e.clientX,
    y: e.clientY
  };
});

resize();
draw();

// INITIALIZE APPLICATION
applyConfig();
refresh();
