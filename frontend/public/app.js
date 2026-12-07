
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const PREVIEW_API_BY_HOST = {
  "ctf-frontend-git-upgrade-psy-746bd4-ashwinjm2005-4318s-projects.vercel.app":
    "https://backend-git-upgrade-psychomo-2775c0-ashwinjm2005-4318s-projects.vercel.app",
  "ctf-frontend-git-upgrade-psy-7a7aa7-ashwinjm2005-4318s-projects.vercel.app":
    "https://backend-git-upgrade-psychomo-e58e6f-ashwinjm2005-4318s-projects.vercel.app"
};
const API_BASE = PREVIEW_API_BY_HOST[location.hostname] || "https://backend-pi-dun-74.vercel.app";
window.PSYCHOMODS_API_BASE = API_BASE;

let me = null;
let authMode = "login";
let challenges = [];
let filter = "All";
let adminTab = "overview";
let publicConfig = null;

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
  $("#verifyResend").classList.toggle("hidden", mode !== "login");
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

      toast("Account created. Check your email to verify your account.");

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

// RESEND EMAIL VERIFICATION
$("#verifyResend").onclick = async () => {
  const identity = $("#authForm [name=identity]").value.trim();
  if (!identity) { $("#modalError").textContent = "Enter your email or username first."; return; }
  $("#verifyResend").disabled = true;
  try {
    const result = await api("/auth/verification/resend", {method:"POST", body:JSON.stringify({identity})});
    $("#modalError").textContent = result.message;
  } catch (error) { $("#modalError").textContent = error.message; }
  finally { $("#verifyResend").disabled = false; }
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
  $("#profileOpen").classList.toggle("hidden", !me || me.role !== "player");
  $("#accountOpen").classList.toggle("hidden", !me);
  $("#accountSettings").classList.add("hidden");
  $("#accountOpen").setAttribute("aria-expanded", "false");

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

  $("#operatorDashboard").classList.toggle("hidden", !me || me.role !== "player");
  await loadChallenges();
  await loadLeaderboard();

  if (me) await loadAccountSettings();
  if (me && me.role === "player") await loadPlayerDashboard();
  if (me && me.role !== "player") await loadAdmin();
}


$("#profileOpen").onclick = () => {
  const section = $("#operatorDashboard");
  if (!section || section.classList.contains("hidden")) return;
  section.scrollIntoView({behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block:"start"});
};

async function loadAccountSettings() {
  try {
    const profile = await api("/me/profile");
    const form = $("#profileSettingsForm");
    if (form) { form.elements.username.value = profile.username || ""; form.elements.email.value = profile.email || ""; }
  } catch (error) { console.warn("Account settings could not be loaded:", error); }
}

$("#accountOpen").onclick = () => {
  const section = $("#accountSettings");
  const opening = section.classList.contains("hidden");
  section.classList.toggle("hidden", !opening);
  $("#accountOpen").setAttribute("aria-expanded", String(opening));
  if (opening) {
    loadAccountSettings();
    section.scrollIntoView({behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block:"start"});
  }
};

// PLAYER PROFILE AND ACTIVITY
async function loadPlayerDashboard() {
  try {
    const result = await Promise.all([api("/me/profile"), api("/me/activity?limit=12")]);
    const profile = result[0], activity = result[1];
    const profileForm = $("#profileSettingsForm");
    if (profileForm) { profileForm.elements.username.value = profile.username || ""; profileForm.elements.email.value = profile.email || ""; }
    const rank = Number.isFinite(Number(profile.rank)) && Number(profile.rank) > 0 ? Number(profile.rank) : null;
    const score = Number(profile.score ?? 0);
    const solves = Number(profile.solves ?? 0);
    const available = Number(profile.published_challenges ?? 0);
    $("#profileRank").textContent = rank ? "GLOBAL RANK #" + rank : "GLOBAL RANK / UNRANKED";
    const metrics = [["TOTAL SCORE", score + " XP"], ["MISSIONS CAPTURED", solves], ["GLOBAL RANK", rank ? "#" + rank : "UNRANKED"], ["MISSIONS AVAILABLE", available]];
    $("#profileStats").innerHTML = metrics.map(x => '<div class="stat"><strong>' + esc(x[1]) + '</strong><span>' + esc(x[0]) + '</span></div>').join("");
    $("#profileActivity").innerHTML = activity.length ? activity.map(item => '<div class="activity-item"><div><b>' + esc(item.challenge) + '</b><small>' + esc(item.category) + ' · +' + Number(item.points) + ' XP</small></div><time>' + esc(new Date(item.created_at).toLocaleString()) + '</time></div>').join("") : '<div class="empty">No captures yet. Complete your first mission to start your operator record.</div>';
  } catch (error) { $("#profileStats").innerHTML = '<div class="empty">' + esc(error.message) + '</div>'; }
}

const profileSettingsForm = $("#profileSettingsForm");
if (profileSettingsForm) profileSettingsForm.onsubmit = async event => {
  event.preventDefault();
  const form = new FormData(profileSettingsForm);
  const payload = {current_password: form.get("current_password"), username: form.get("username"), email: form.get("email")};
  if (form.get("new_password")) payload.new_password = form.get("new_password");
  const status = $("#profileSettingsStatus");
  status.textContent = "SAVING…";
  try {
    const result = await api("/me/profile", {method:"PUT", body:JSON.stringify(payload)});
    status.textContent = result.message;
    profileSettingsForm.elements.current_password.value = "";
    profileSettingsForm.elements.new_password.value = "";
    await refresh();
  } catch (error) { status.textContent = error.message; }
};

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

function localDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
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
        ${c.tags?.length ? `<div class="challenge-tags">${c.tags.map(tag => `<span>${esc(tag)}</span>`).join("")}</div>` : ""}
        ${c.hints_available ? `<div class="hint-actions">${Array.from({length:c.hints_available},(_,i)=>`<button class="filter" onclick="unlockHint(${c.id},${i})">HINT ${i+1}</button>`).join("")}</div>` : ""}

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
    const comp = publicConfig?.competition || {};
    const showScore = comp.show_scores !== false;
    const showSolves = comp.show_solves !== false;
    const columns = showScore && showSolves ? "70px minmax(0,1fr) 100px 90px" : (showScore || showSolves ? "70px minmax(0,1fr) 100px" : "70px minmax(0,1fr)");
    $("#leaderboard").style.setProperty("--leaderboard-columns", columns);
    $("#leaderboard").innerHTML = rows.length
      ? `
        <div class="rank-row">
          <b>RANK</b><b>OPERATOR</b>
          ${showScore ? "<b>SCORE</b>" : ""}
          ${showSolves ? "<b>SOLVES</b>" : ""}
        </div>
        ${rows.map(x => `
          <div class="rank-row ${comp.highlight_top_three !== false && x.rank <= 3 ? "top-three" : ""}">
            <span>${comp.highlight_top_three !== false && x.rank <= 3 ? ["①","②","③"][x.rank-1] : "#"+x.rank}</span>
            <b>${esc(x.username)}</b>
            ${showScore ? `<span>${x.score}</span>` : ""}
            ${showSolves ? `<span>${x.solves}</span>` : ""}
          </div>
        `).join("")}
      `
      : '<div class="empty">No scores yet. Be the first operator.</div>';
  } catch {
    $("#leaderboard").innerHTML = '<div class="empty">Leaderboard unavailable.</div>';
  }
}

// UNLOCK A CHALLENGE HINT
window.unlockHint = async (challengeId, hintIndex) => {
  if (!confirm("Unlock this hint? The displayed XP penalty will be applied if you solve this challenge.")) return;
  try {
    const result = await api("/challenges/" + challengeId + "/hints/" + hintIndex + "/unlock", {method:"POST"});
    toast("HINT: " + result.hint + " · -" + result.penalty + " XP");
  } catch (error) { toast(error.message); }
};

// CATEGORY FILTERS
$(".filter[data-filter]").forEach(b => {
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

    // ANALYTICS
    else if (adminTab === "analytics") {
      const data = await api("/admin/analytics?days=30");
      const t = data.totals || {};
      const maxValue = Math.max(1, ...data.daily.map(d => Math.max(d.signups, d.solves)));
      const cards = [["TOTAL OPERATORS",t.users],["VERIFIED ACCOUNTS",t.verified_users],["ACTIVE PLAYERS · 7D",t.active_players_7d],["TOTAL SOLVES",t.solves],["NEW OPERATORS · 30D",t.new_users_in_period],["SOLVES · 30D",t.solves_in_period]];
      const bars = data.daily.map(d => '<div class="activity-day" title="' + d.date + ': ' + d.signups + ' signups, ' + d.solves + ' solves"><div class="bar-pair"><i class="signup-bar" style="height:' + Math.max(2,d.signups/maxValue*100) + '%"></i><i class="solve-bar" style="height:' + Math.max(2,d.solves/maxValue*100) + '%"></i></div><small>' + esc(d.date.slice(5)) + '</small></div>').join("");
      box.innerHTML = '<div class="stats">' + cards.map(x => '<div class="stat"><strong>' + Number(x[1] || 0).toLocaleString() + '</strong><span>' + x[0] + '</span></div>').join("") + '</div><div class="panel"><div class="admin-panel-head"><div><h3>Platform activity · 30 days</h3><p class="muted">Daily account registrations and successful challenge captures.</p></div><span class="muted">LIVE DATABASE AGGREGATES</span></div><div class="analytics-legend"><span><i class="signup-key"></i> SIGNUPS</span><span><i class="solve-key"></i> SOLVES</span></div><div class="activity-chart">' + bars + '</div></div><div class="panel"><h3>Platform inventory</h3><p class="muted">' + Number(t.published_challenges || 0) + ' published missions out of ' + Number(t.challenges || 0) + ' total challenge records. Activity counts are based on actual account and solve timestamps.</p></div>';
    }

    // CHALLENGES
    else if (adminTab === "challenges") {
      const rows = await api("/admin/challenges");

      box.innerHTML = `
        <div class="panel">
          <div class="admin-panel-head">
            <div><h3>Challenge control</h3><p class="muted">Create, edit, publish, unpublish or restore missions. Archived challenges keep their solve history.</p></div>
            <button class="btn primary" id="newChallenge">+ NEW CHALLENGE</button>
          </div>
          <div id="challengeEditor"></div>
        </div>
        <div class="panel">
          <h3>Challenge inventory <span class="muted">/${rows.length}</span></h3>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>MISSION</th><th>TYPE</th><th>POINTS</th><th>SOLVES</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
              <tbody>
                ${rows.map(c => `
                  <tr>
                    <td><b>${esc(c.title)}</b><small class="muted block">${esc(c.slug)}</small></td>
                    <td>${esc(c.category)} / ${esc(c.difficulty)}</td>
                    <td>${c.points} XP</td>
                    <td>${c.solve_count}</td>
                    <td>${c.published ? "PUBLISHED" : "UNPUBLISHED"}</td>
                    <td class="action-cell">
                      <button class="filter" data-edit-challenge="${c.id}">EDIT</button>
                      <button class="filter" data-toggle-challenge="${c.id}" data-published="${c.published ? "1" : "0"}">${c.published ? "ARCHIVE" : "PUBLISH"}</button>${me.role === "super_admin" && Number(c.solve_count) === 0 ? `<button class="filter danger" data-hard-delete-challenge="${c.id}">DELETE</button>` : ""}
                    </td>
                  </tr>
                `).join("") || '<tr><td colspan="6">No challenges created yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;

      const editor = $("#challengeEditor");
      const renderEditor = challenge => {
        const editing = !!challenge;
        editor.innerHTML = `
          <form id="challengeForm" class="admin-form challenge-editor">
            <label>SLUG<input name="slug" pattern="[a-z0-9-]+" required value="${esc(challenge?.slug || "")}"></label>
            <label>TITLE<input name="title" required maxlength="120" value="${esc(challenge?.title || "")}"></label>
            <label>CATEGORY<input name="category" required value="${esc(challenge?.category || "")}"></label>
            <label>DIFFICULTY<select name="difficulty">
              ${["easy","medium","hard","insane"].map(x => `<option ${challenge?.difficulty === x ? "selected" : ""}>${x}</option>`).join("")}
            </select></label>
            <label>POINTS<input name="points" type="number" min="1" max="10000" required value="${challenge?.points ?? 100}"></label>
            <label>FLAG ${editing ? '<span class="muted">(leave blank to keep current)</span>' : ""}
              <input name="flag" ${editing ? "" : "required"} minlength="4" placeholder="${editing ? "Unchanged if blank" : "FLAG{...}"}">
            </label>
            <label class="span2">DESCRIPTION<textarea name="description" minlength="5" maxlength="10000" required>${esc(challenge?.description || "")}</textarea></label>
            <label class="span2">TAGS <small class="muted">Comma-separated, up to 20</small><input name="tags" value="${esc((challenge?.tags || []).join(", "))}" placeholder="web, beginner, linux"></label>
            <label class="span2">HINTS <small class="muted">One per line: hint text | XP penalty</small><textarea name="hints" placeholder="Look at the response headers | 10">${esc((challenge?.hints || []).map(h => h.text + " | " + h.penalty).join("\n"))}</textarea></label>
            <label><input type="checkbox" name="published" ${challenge?.published ? "checked" : ""}> PUBLISH</label>
            <div class="form-actions span2">
              <button class="btn primary">${editing ? "SAVE CHANGES" : "CREATE CHALLENGE"}</button>
              <button class="btn ghost" type="button" id="cancelChallengeEdit">CANCEL</button>
            </div>
          </form>
        `;
        $("#cancelChallengeEdit").onclick = () => { editor.innerHTML = ""; };
        $("#challengeForm").onsubmit = async e => {
          e.preventDefault();
          const f = new FormData(e.target);
          const payload = {
            slug: f.get("slug"), title: f.get("title"), category: f.get("category"),
            difficulty: f.get("difficulty"), points: Number(f.get("points")),
            description: f.get("description"), flag: f.get("flag") || null,
            published: f.has("published")
          };
          try {
            const saved = await api(editing ? `/admin/challenges/${challenge.id}` : "/admin/challenges", {
              method: editing ? "PUT" : "POST",
              body: JSON.stringify(payload)
            });
            const challengeId = editing ? challenge.id : saved.id;
            const tags = String(f.get("tags") || "").split(",").map(x => x.trim()).filter(Boolean);
            const hints = String(f.get("hints") || "").split("\n").map(line => {
              const parts = line.split("|");
              const text = parts.slice(0, -1).join("|").trim();
              const penaltyText = parts.length > 1 ? parts[parts.length - 1].trim() : "0";
              if (!text) return null;
              return {text, penalty: Number(penaltyText || 0)};
            }).filter(Boolean);
            await api(`/admin/challenges/${challengeId}/metadata`, {
              method: "PUT",
              body: JSON.stringify({value:{tags,hints}})
            });
            toast(editing ? "Challenge updated" : "Challenge created");
            await loadChallenges();
            await loadAdmin();
          } catch (err) { toast(err.message); }
        };
      };

      $("#newChallenge").onclick = () => renderEditor(null);
      box.querySelectorAll("[data-edit-challenge]").forEach(btn => {
        btn.onclick = () => renderEditor(rows.find(c => c.id === Number(btn.dataset.editChallenge)));
      });
      box.querySelectorAll("[data-hard-delete-challenge]").forEach(btn => {
        btn.onclick = async () => {
          const challenge = rows.find(c => c.id === Number(btn.dataset.hardDeleteChallenge));
          if (!challenge || Number(challenge.solve_count) > 0) return;
          if (!confirm("Permanently delete this challenge? This cannot be undone.")) return;
          try {
            await api("/admin/challenges/" + challenge.id + "/permanent", {method:"DELETE"});
            toast("Challenge permanently deleted");
            await loadAdmin();
          } catch (err) { toast(err.message); }
        };
      });
      box.querySelectorAll("[data-toggle-challenge]").forEach(btn => {
        btn.onclick = async () => {
          const challenge = rows.find(c => c.id === Number(btn.dataset.toggleChallenge));
          if (!challenge) return;
          const publish = btn.dataset.published !== "1";
          if (!publish && !confirm("Archive this challenge? Its solve history will be preserved.")) return;
          try {
            if (publish) {
              await api(`/admin/challenges/${challenge.id}`, {
                method: "PUT",
                body: JSON.stringify({
                  slug: challenge.slug, title: challenge.title, category: challenge.category,
                  difficulty: challenge.difficulty, points: challenge.points,
                  description: challenge.description, flag: null, published: true
                })
              });
            } else {
              await api(`/admin/challenges/${challenge.id}`, {method:"DELETE"});
            }
            toast(publish ? "Challenge published" : "Challenge archived");
            await loadChallenges();
            await loadAdmin();
          } catch (err) { toast(err.message); }
        };
      });
    }

    // USERS
    else if (adminTab === "users") {
      const rows = await api("/admin/users");
      const canManage = me.role === "super_admin";
      const roles = ["player","admin","ctf_manager","challenge_author","moderator","support"];

      const activeCount = rows.filter(u => u.active).length;
      box.innerHTML = `
        <div class="admin-summary"><div><span>REGISTERED OPERATORS</span><strong>${rows.length}</strong></div><div><span>ACTIVE ACCOUNTS</span><strong>${activeCount}</strong></div><div><span>SUSPENDED</span><strong>${rows.length-activeCount}</strong></div></div>
        <div class="panel">
          <div class="admin-panel-head"><div><h3>Operator directory</h3><p class="muted">Role changes, access control and account lifecycle.</p></div><label class="admin-search">SEARCH OPERATORS<input id="userSearch" type="search" placeholder="Username, email or ID…"></label></div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>OPERATOR</th><th>EMAIL</th><th>ROLE</th><th>VERIFICATION</th><th>STATUS</th>${canManage ? "<th>ACTION</th>" : ""}</tr></thead>
              <tbody>
                ${rows.map(u => `
                  <tr data-user-row="${u.id}" data-search="${esc((u.username+" "+u.email+" "+u.id).toLowerCase())}">
                    <td><b>${esc(u.username)}</b><small class="muted block">OPERATOR #${u.id}</small></td>
                    <td>${esc(u.email)}</td>
                    <td>${canManage && u.role !== "super_admin" ? `
                      <select data-user-role="${u.id}">
                        ${roles.map(role => `<option value="${role}" ${u.role === role ? "selected" : ""}>${role}</option>`).join("")}
                      </select>` : esc(u.role)}
                    </td>
                    <td>${u.verified ? "VERIFIED" : "UNVERIFIED"}</td>
                    <td>${canManage && u.role !== "super_admin" ? `
                      <label class="inline-check"><input type="checkbox" data-user-active="${u.id}" ${u.active ? "checked" : ""}> ACTIVE</label>
                    ` : (u.active ? "ACTIVE" : "SUSPENDED")}</td>
                    ${canManage ? `<td>${u.role !== "super_admin" ? `<button class="filter" data-save-user="${u.id}">SAVE</button><button class="filter danger" data-delete-user="${u.id}">DELETE</button>` : "PROTECTED"}</td>` : ""}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;

      $("#userSearch").oninput = e => {
        const q = e.target.value.trim().toLowerCase();
        box.querySelectorAll("[data-user-row]").forEach(row => row.hidden = !row.dataset.search.includes(q));
      };
      box.querySelectorAll("[data-save-user]").forEach(btn => {
        btn.onclick = async () => {
          const id = Number(btn.dataset.saveUser);
          const role = box.querySelector(`[data-user-role="${id}"]`)?.value;
          const active = box.querySelector(`[data-user-active="${id}"]`)?.checked;
          if (!role || typeof active !== "boolean") return;
          try {
            await api(`/admin/users/${id}`, {
              method:"PATCH", body:JSON.stringify({role,is_active:active})
            });
            toast("Account permissions updated");
            await loadAdmin();
          } catch (err) { toast(err.message); }
        };
      });

      box.querySelectorAll("[data-delete-user]").forEach(btn => {
        btn.onclick = async () => {
          const id = Number(btn.dataset.deleteUser);
          const target = rows.find(u => u.id === id);
          if (!target) return;
          if (!confirm("Anonymize and disable @" + target.username + "? Their login will be permanently disabled, while verified captures, leaderboard history and audit records are preserved.")) return;
          const confirmation = prompt("Type the exact username to confirm anonymization: " + target.username);
          if (confirmation !== target.username) {
            toast("Action cancelled — username did not match");
            return;
          }
          try {
            await api("/admin/users/" + id, {method:"DELETE"});
            toast("Account anonymized; historical captures preserved");
            await loadAdmin();
            await loadLeaderboard();
          } catch (err) { toast(err.message); }
        };
      });
    }

    // SETTINGS
    else if (adminTab === "settings") {
      if (!["super_admin", "admin"].includes(me.role)) {
        box.textContent =
          "You do not have permission to edit global settings.";
        return;
      }

      const s = await api("/admin/settings");
      const comp = s.competition || {};
      const ui = s.interface || {};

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

            <label><input type="checkbox" name="show_logo" ${s.brand.show_logo !== false ? "checked" : ""}> SHOW BRAND LOGO</label>

            <label>
              WORLD ENVIRONMENT
              <select name="environment">
                <option value="neon-frontier" ${s.world.environment === "neon-frontier" ? "selected" : ""}>Neon Frontier</option>
                <option value="void-grid" ${s.world.environment === "void-grid" ? "selected" : ""}>Void Grid</option>
                <option value="data-core" ${s.world.environment === "data-core" ? "selected" : ""}>Data Core</option>
              </select>
            </label>

            <label>ANIMATION INTENSITY <input name="motion_intensity" type="range" min="0" max="100" value="${Number(ui.motion_intensity ?? 75)}"></label>
            <label>GLOW INTENSITY <input name="glow_intensity" type="range" min="0" max="100" value="${Number(ui.glow_intensity ?? 45)}"></label>
            <label>INTERFACE DENSITY<select name="density"><option value="comfortable" ${ui.density !== "compact" ? "selected" : ""}>Comfortable</option><option value="compact" ${ui.density === "compact" ? "selected" : ""}>Compact</option></select></label>
            <label>CAMERA SPEED<input name="camera_speed" type="number" min="0.2" max="3" step="0.1" value="${Number(s.world.camera_speed ?? 1)}"></label>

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
              <input type="checkbox" name="boot_intro"
                ${ui.boot_intro !== false ? "checked" : ""}>
              CINEMATIC BOOT INTRO
            </label>

            <label>
              <input type="checkbox" name="ui_particles"
                ${ui.particles !== false ? "checked" : ""}>
              INTERFACE PARTICLES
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

            <div class="settings-subhead span2"><span>GLOBAL COMPETITION / TOP OPERATORS</span><small>Public scoreboard configuration</small></div>
            <label>COMPETITION TITLE<input name="comp_title" maxlength="80" value="${esc(comp.title || "GLOBAL COMPETITION")}"></label>
            <label>SEASON LABEL<input name="comp_season" maxlength="80" value="${esc(comp.season || "SEASON 01")}"></label>
            <label>SECTION HEADING<input name="comp_subtitle" maxlength="80" value="${esc(comp.subtitle || "TOP OPERATORS")}"></label>
            <label>STATUS<select name="comp_status">${["upcoming","live","paused","completed"].map(x => `<option value="${x}" ${(comp.status || "live") === x ? "selected" : ""}>${x.toUpperCase()}</option>`).join("")}</select></label>
            <label class="span2">DESCRIPTION<textarea name="comp_description" maxlength="500">${esc(comp.description || "The operators leading the arena.")}</textarea></label>
            <label>START DATE / TIME<input name="comp_starts" type="datetime-local" value="${esc(localDateTime(comp.starts_at))}"></label>
            <label>END DATE / TIME<input name="comp_ends" type="datetime-local" value="${esc(localDateTime(comp.ends_at))}"></label>
            <label>TOP OPERATORS TO DISPLAY<input name="comp_max" type="number" min="3" max="100" value="${Number(comp.max_operators || 20)}"></label>
            <label><input type="checkbox" name="comp_visible" ${comp.leaderboard_visible !== false ? "checked" : ""}> SHOW PUBLIC LEADERBOARD</label>
            <label><input type="checkbox" name="comp_scores" ${comp.show_scores !== false ? "checked" : ""}> SHOW SCORES</label>
            <label><input type="checkbox" name="comp_solves" ${comp.show_solves !== false ? "checked" : ""}> SHOW SOLVE COUNTS</label>
            <label><input type="checkbox" name="comp_top3" ${comp.highlight_top_three !== false ? "checked" : ""}> HIGHLIGHT TOP THREE</label>

            <button class="btn primary span2">
              SAVE ALL CONFIGURATION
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
                  background: f.get("background"),
                  show_logo: f.has("show_logo")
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
                  camera_speed: Number(f.get("camera_speed"))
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
            }),
            api("/admin/settings/competition", {
              method: "PUT",
              body: JSON.stringify({
                value: {
                  title: f.get("comp_title"),
                  season: f.get("comp_season"),
                  subtitle: f.get("comp_subtitle"),
                  description: f.get("comp_description"),
                  status: f.get("comp_status"),
                  starts_at: f.get("comp_starts") ? new Date(f.get("comp_starts")).toISOString() : "",
                  ends_at: f.get("comp_ends") ? new Date(f.get("comp_ends")).toISOString() : "",
                  max_operators: Number(f.get("comp_max")),
                  leaderboard_visible: f.has("comp_visible"),
                  show_scores: f.has("comp_scores"),
                  show_solves: f.has("comp_solves"),
                  highlight_top_three: f.has("comp_top3")
                }
              })
            }),
            api("/admin/settings/interface", {
              method: "PUT",
              body: JSON.stringify({
                value: {
                  motion_intensity: Number(f.get("motion_intensity")),
                  glow_intensity: Number(f.get("glow_intensity")),
                  density: f.get("density"),
                  boot_intro: f.has("boot_intro"),
                  particles: f.has("ui_particles")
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
      const query = new URLSearchParams();
      const rows = await api("/admin/audit");
      const renderAudit = async (params = new URLSearchParams()) => {
        const data = await api("/admin/audit" + (params.toString() ? "?" + params.toString() : ""));
        const items = data.items || [];
        box.querySelector("#auditRows").innerHTML = items.map(x => `
          <tr>
            <td>${esc(new Date(x.created_at).toLocaleString())}</td>
            <td>${esc(x.actor || ("USER #" + (x.actor_id ?? "SYSTEM")))}</td>
            <td>${esc(x.action)}</td>
            <td>${esc(x.target)}</td>
            <td>${esc(x.ip || "—")}</td>
          </tr>
        `).join("") || '<tr><td colspan="5">No events match these filters.</td></tr>';
        box.querySelector("#auditPage").textContent = `PAGE ${data.page} / ${Math.max(1,data.pages)} · ${data.total} EVENTS`;
        box.querySelector("#auditPrev").disabled = data.page <= 1;
        box.querySelector("#auditNext").disabled = data.page >= data.pages;
        box.dataset.auditPage = data.page;
        box.dataset.auditParams = params.toString();
      };

      box.innerHTML = `
        <div class="panel">
          <h3>Security & activity audit</h3>
          <form id="auditFilters" class="admin-form audit-filters">
            <label>FROM DATE & TIME<input name="date_from" type="datetime-local"></label>
            <label>TO DATE & TIME<input name="date_to" type="datetime-local"></label>
            <label>ACTOR<input name="actor_name" placeholder="Username"></label>
            <label>ACTION<input name="action" placeholder="e.g. admin.created"></label>
            <label>TARGET<input name="target" placeholder="Username or challenge"></label>
            <button class="btn primary">FILTER LOGS</button>
          </form>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>DATE / TIME</th><th>ACTOR</th><th>ACTION</th><th>TARGET</th><th>IP</th></tr></thead>
              <tbody id="auditRows"></tbody>
            </table>
          </div>
          <div class="audit-pagination"><button class="filter" id="auditPrev">← PREVIOUS</button><span id="auditPage"></span><button class="filter" id="auditNext">NEXT →</button></div>
        </div>
      `;

      let currentParams = query;
      await renderAudit(currentParams);
      $("#auditFilters").onsubmit = async e => {
        e.preventDefault();
        const f = new FormData(e.target);
        const params = new URLSearchParams();
        for (const key of ["actor_name","action","target"]) {
          const value = String(f.get(key) || "").trim();
          if (value) params.set(key,value);
        }
        const from = f.get("date_from");
        const to = f.get("date_to");
        if (from) params.set("date_from", new Date(from).toISOString());
        if (to) params.set("date_to", new Date(to).toISOString());
        currentParams = params;
        await renderAudit(currentParams);
      };
      $("#auditPrev").onclick = async () => {
        const p = Math.max(1, Number(box.dataset.auditPage || 1) - 1);
        currentParams.set("page",p);
        await renderAudit(currentParams);
      };
      $("#auditNext").onclick = async () => {
        const p = Number(box.dataset.auditPage || 1) + 1;
        currentParams.set("page",p);
        await renderAudit(currentParams);
      };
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
          <p class="muted">Create an account for a trusted operator. Never reuse your own password.</p>
          <form id="adminForm" class="admin-form">
            <label>USERNAME<input name="username" required minlength="3" maxlength="32"></label>
            <label>EMAIL<input name="email" type="email" required></label>
            <label class="span2">TEMPORARY PASSWORD<input name="password" type="password" minlength="12" required></label>
            <button class="btn primary">CREATE ADMIN</button>
          </form>
        </div>
        <div class="panel">
          <h3>Administrator access</h3>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>ADMIN</th><th>EMAIL</th><th>ROLE</th><th>STATUS</th><th>ACCESS</th></tr></thead>
              <tbody>
                ${rows.map(x => `
                  <tr>
                    <td><b>${esc(x.username)}</b></td>
                    <td>${esc(x.email)}</td>
                    <td>${esc(x.role)}</td>
                    <td>${x.active ? "ACTIVE" : "DISABLED"}</td>
                    <td>${x.role === "super_admin" ? '<span class="muted">PROTECTED</span>' : '<button class="filter danger" data-revoke-admin="' + x.id + '">REVOKE ADMIN</button>'}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;

      $("#adminForm").onsubmit = async e => {
        e.preventDefault();
        const f = new FormData(e.target);
        try {
          await api("/admin/admins", {
            method: "POST",
            body: JSON.stringify({
              username: f.get("username"), email: f.get("email"), password: f.get("password")
            })
          });
          toast("Restricted admin created");
          await loadAdmin();
        } catch (x) { toast(x.message); }
      };

      box.querySelectorAll("[data-revoke-admin]").forEach(btn => {
        btn.onclick = async () => {
          if (!confirm("Revoke this administrator's elevated access? Their account will remain as a player.")) return;
          try {
            await api("/admin/admins/" + btn.dataset.revokeAdmin, {method:"DELETE"});
            toast("Administrator access revoked");
            await loadAdmin();
          } catch (err) { toast(err.message); }
        };
      });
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
    publicConfig = c;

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
    document.body.classList.toggle("logo-hidden", c.brand.show_logo === false);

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

    const comp = c.competition || {};
    const eyebrow = $("#competitionEyebrow");
    const heading = $("#competitionHeading");
    const subtitle = $("#competitionSubheading");
    const status = $("#competitionStatus");
    if (eyebrow) eyebrow.textContent = (comp.title || "GLOBAL COMPETITION") + " / " + (comp.season || "SEASON 01");
    if (heading) heading.textContent = comp.subtitle || "TOP OPERATORS";
    if (subtitle) subtitle.textContent = comp.description || "The operators leading the arena.";
    if (status) status.textContent = (comp.status || "LIVE").toUpperCase();
    $("#rankings").classList.toggle("hidden", comp.leaderboard_visible === false);
    const motionLevel = Number(c.interface?.motion_intensity ?? 75) / 100;
    const glowLevel = Number(c.interface?.glow_intensity ?? 45) / 100;
    document.documentElement.style.setProperty("--motion-intensity", String(motionLevel));
    document.documentElement.style.setProperty("--motion-grid-duration", (9 * (2 - motionLevel)) + "s");
    document.documentElement.style.setProperty("--motion-logo-duration", (4 * (2 - motionLevel)) + "s");
    document.documentElement.style.setProperty("--glow-intensity", String(glowLevel));
    document.documentElement.style.setProperty("--glow-blur", (16 * glowLevel / 0.45) + "px");
    document.documentElement.style.setProperty("--glow-blur-secondary", (38 * glowLevel / 0.45) + "px");
    document.documentElement.style.setProperty("--glow-opacity", String(0.08 + glowLevel * 0.45));
    document.documentElement.dataset.density = c.interface?.density || "comfortable";
    document.documentElement.dataset.environment = c.world?.environment || "neon-frontier";
    worldCameraSpeed = Number(c.world?.camera_speed || 1);
    document.documentElement.style.setProperty("--world-camera-speed", String(worldCameraSpeed));
    document.body.classList.toggle("ui-particles-off", c.interface?.particles === false);
    const motion = Number(c.interface?.motion_intensity ?? 75);
    document.body.classList.toggle("motion-off", motion === 0 || worldReducedMotion);
    document.body.classList.toggle("world-particles-off", c.world?.particles === false);
    if (motion === 0 || worldReducedMotion) {
      draw();
    } else if (!worldFrameActive) {
      worldFrameActive = true;
      requestAnimationFrame(draw);
    }
    if (c.interface?.boot_intro === false) {
      const boot = $("#bootScreen");
      if (boot) boot.remove();
      document.body.classList.remove("is-booting");
      document.body.classList.add("boot-reveal");
    }
    await loadLeaderboard();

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
let worldCameraSpeed = 1;
let worldPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
const worldReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let pts = [];
let worldFrameActive = false;

let pointer = {
  x: -999,
  y: -999
};

function resize() {
  worldPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  W = canvas.width = innerWidth * worldPixelRatio;
  H = canvas.height = innerHeight * worldPixelRatio;

  canvas.style.width = innerWidth + "px";
  canvas.style.height = innerHeight + "px";

  pts = Array.from(
    {
      length: Math.min(innerWidth < 600 ? 42 : 72, Math.floor(innerWidth / 17))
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
    const movement = document.body.classList.contains("motion-off") ? 0 : 1;
    p.x += p.vx * worldPixelRatio * worldCameraSpeed * movement;
    p.y += p.vy * worldPixelRatio * worldCameraSpeed * movement;

    if (p.x < 0 || p.x > W) p.vx *= -1;
    if (p.y < 0 || p.y > H) p.vy *= -1;

    const dx =
      p.x - pointer.x * worldPixelRatio;

    const dy =
      p.y - pointer.y * worldPixelRatio;

    const d = Math.hypot(dx, dy);

    if (d < 110 * worldPixelRatio && d > 0) {
      p.x += dx / d * 0.18;
      p.y += dy / d * 0.18;
    }

    ctx.beginPath();

    ctx.arc(
      p.x,
      p.y,
      p.r * worldPixelRatio,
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

      if (d < 115 * worldPixelRatio) {
        ctx.strokeStyle =
          `rgba(183,255,0,${(1 - d / (115 * worldPixelRatio)) * 0.13})`;

        ctx.lineWidth = worldPixelRatio;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }

  if (!worldReducedMotion && !document.body.classList.contains("motion-off")) {
    worldFrameActive = true;
    requestAnimationFrame(draw);
  } else {
    worldFrameActive = false;
  }
}

addEventListener("resize", () => {
  resize();
  if (worldReducedMotion || document.body.classList.contains("motion-off")) draw();
});

addEventListener("pointermove", e => {
  pointer = {
    x: e.clientX,
    y: e.clientY
  };
});

resize();
draw();

// INITIALIZE APPLICATION
window.PSYCHOMODS_APP_READY = Promise.all([applyConfig(), refresh()]).then(() => {
  window.dispatchEvent(new Event("psychomods:app-ready"));
});
