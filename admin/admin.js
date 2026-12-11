/* =========================================================
   Portfolio dashboard
   Talks to Supabase (database + file storage + login).
   Settings live in ../config.js, database setup in ../supabase/setup.sql
   ========================================================= */
(() => {
  "use strict";

  /* ---------------- helpers ---------------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isVideo = u => /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u || "");
  const slug = s => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "file";
  const fmtBytes = b => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`;
  const fmtDur = s => { s = Math.round(s || 0); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`; };
  const fmtNum = n => Number(n || 0).toLocaleString();
  const ago = d => {
    const s = (Date.now() - new Date(d)) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
    return new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  };
  const thumbHtml = (url, color) => url
    ? (isVideo(url) ? `<video src="${esc(url)}" muted playsinline preload="metadata"></video>` : `<img src="${esc(url)}" alt="" loading="lazy">`)
    : `<span class="swatch" style="background:${esc(/^#[0-9a-f]{3,8}$/i.test(color || "") ? color : "#222")}"></span>`;

  function toast(msg, err = false) {
    const t = document.createElement("div");
    t.className = `toast${err ? " toast--err" : ""}`;
    t.textContent = msg;
    $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), err ? 6000 : 3200);
  }
  const fail = (e, what = "Something went wrong") => { console.error(e); toast(`${what}: ${e?.message || e}`, true); };

  function modal(html, { small = false } = {}) {
    const wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = `<div class="modal__box${small ? " modal__box--sm" : ""}" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(wrap);
    document.body.style.overflow = "hidden";
    const close = () => { wrap.remove(); if (!$(".modal")) document.body.style.overflow = ""; document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape" && wrap === $$(".modal").pop()) close(); };
    document.addEventListener("keydown", onKey);
    wrap.addEventListener("mousedown", e => { if (e.target === wrap) close(); });
    $$("[data-close]", wrap).forEach(b => b.addEventListener("click", close));
    return { el: wrap, close };
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast("Link copied"); }
    catch { prompt("Copy this link:", text); }
  }

  /* ---------------- connection ---------------- */
  const CFG = window.SITE_CONFIG || {};
  const gate = $("#gate"), gateCard = $("#gateCard"), app = $("#app"), view = $("#view");

  if (!CFG.supabaseUrl || !CFG.supabaseKey || !window.supabase) {
    gate.hidden = false;
    gateCard.innerHTML = `
      <h1>Almost there</h1>
      <p>The dashboard isn't connected to a database yet.</p>
      <p>Follow the steps in <code>SETUP.md</code> (about 10 minutes), then paste your Supabase URL and publishable key into <code>config.js</code>.</p>`;
    return;
  }

  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const BUCKET = "media";
  let user = null;
  const cache = { projects: null, media: null, settings: null };

  /* ---------------- login ---------------- */
  function showLogin(note = "") {
    app.hidden = true; gate.hidden = false;
    gateCard.innerHTML = `
      <h1>Dashboard</h1>
      <p>Log in to manage your portfolio.</p>
      <form id="loginForm" class="stack">
        <label class="field"><span>Email</span><input type="email" name="email" required autocomplete="username"></label>
        <label class="field"><span>Password</span><input type="password" name="password" required autocomplete="current-password"></label>
        <p class="gate__err" id="loginErr">${esc(note)}</p>
        <button class="btn btn--primary" type="submit">Log in</button>
        <button class="btn btn--ghost btn--sm" type="button" id="forgot">Forgot password?</button>
      </form>`;
    const form = $("#loginForm");
    form.addEventListener("submit", async e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      const btn = $("button[type=submit]", form); btn.disabled = true; $("#loginErr").textContent = "";
      const { error } = await sb.auth.signInWithPassword({ email: d.email.trim(), password: d.password });
      btn.disabled = false;
      if (error) $("#loginErr").textContent = error.message === "Invalid login credentials" ? "Wrong email or password." : error.message;
    });
    $("#forgot").addEventListener("click", async () => {
      const email = form.email.value.trim();
      if (!email) { $("#loginErr").textContent = "Type your email above first."; return; }
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0] });
      $("#loginErr").className = error ? "gate__err" : "gate__ok";
      $("#loginErr").textContent = error ? error.message : "Check your inbox for a reset link.";
    });
  }

  function showNewPassword() {
    app.hidden = true; gate.hidden = false;
    gateCard.innerHTML = `
      <h1>New password</h1>
      <form id="pwForm" class="stack">
        <label class="field"><span>New password</span><input type="password" name="pw" minlength="8" required autocomplete="new-password"></label>
        <p class="gate__err" id="pwErr"></p>
        <button class="btn btn--primary" type="submit">Save password</button>
      </form>`;
    $("#pwForm").addEventListener("submit", async e => {
      e.preventDefault();
      const { error } = await sb.auth.updateUser({ password: e.target.pw.value });
      if (error) { $("#pwErr").textContent = error.message; return; }
      toast("Password updated"); start();
    });
  }

  async function start() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { user = null; return showLogin(); }
    if (user && user.id === session.user.id && !app.hidden) return; // already running
    user = session.user;
    const { data: ok, error } = await sb.rpc("is_admin");
    if (error) {
      gate.hidden = false; app.hidden = true;
      gateCard.innerHTML = `<h1>Database not set up</h1><p>Logged in, but the dashboard tables are missing. Run <code>supabase/setup.sql</code> in the Supabase SQL Editor (see SETUP.md), then reload.</p><p class="gate__err">${esc(error.message)}</p><button class="btn" id="out">Log out</button>`;
      $("#out").onclick = () => sb.auth.signOut();
      return;
    }
    if (!ok) {
      await sb.auth.signOut();
      return showLogin(`${user.email} isn't on the admin list. Add it in supabase/setup.sql and run it again.`);
    }
    try { localStorage.setItem("hb_admin", "1"); } catch {} // don't count your own visits
    gate.hidden = true; app.hidden = false;
    refreshBadge();
    route();
  }

  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") return showNewPassword();
    // run outside this callback: Supabase calls made inside it can stall
    if (event === "SIGNED_IN" && !user) setTimeout(start, 0);
    if (event === "SIGNED_OUT") { user = null; Object.keys(cache).forEach(k => (cache[k] = null)); showLogin(); }
  });
  $("#logout").addEventListener("click", () => sb.auth.signOut());

  /* ---------------- router ---------------- */
  const views = { overview, projects, project: projectEditor, media, messages, analytics, settings };
  let leaveGuard = null;
  function route() {
    if (!user) return;
    const [name, arg] = location.hash.replace(/^#/, "").split("/");
    const fn = views[name] || overview;
    $$("#sideNav a").forEach(a => a.classList.toggle("is-active", a.dataset.view === (name === "project" ? "projects" : (views[name] ? name : "overview"))));
    view.innerHTML = `<p class="loading">Loading…</p>`;
    leaveGuard = null;
    window.scrollTo(0, 0);
    Promise.resolve(fn(arg ? decodeURIComponent(arg) : undefined)).catch(e => {
      view.innerHTML = `<div class="empty"><b>Couldn't load this page</b>${esc(e?.message || e)}</div>`;
      console.error(e);
    });
  }
  window.addEventListener("hashchange", () => {
    if (leaveGuard && leaveGuard() && !confirm("You have unsaved changes. Leave anyway?")) {
      history.replaceState(null, "", leaveGuard.hash); return;
    }
    route();
  });
  window.addEventListener("beforeunload", e => { if (leaveGuard && leaveGuard()) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------------- data ---------------- */
  async function getProjects(force) {
    if (cache.projects && !force) return cache.projects;
    const { data, error } = await sb.from("projects").select("*").order("sort_order").order("created_at", { ascending: false });
    if (error) throw error;
    return (cache.projects = data);
  }
  async function getMedia(force) {
    if (cache.media && !force) return cache.media;
    const { data, error } = await sb.from("media").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return (cache.media = data);
  }
  async function getSettings(force) {
    if (cache.settings && !force) return cache.settings;
    const { data, error } = await sb.from("site_settings").select("data").eq("id", 1).maybeSingle();
    if (error) throw error;
    return (cache.settings = data?.data || {});
  }
  async function refreshBadge() {
    const { count } = await sb.from("messages").select("id", { count: "exact", head: true }).eq("is_read", false).eq("archived", false);
    const b = $("#msgBadge");
    b.hidden = !count; b.textContent = count > 99 ? "99+" : count;
    return count || 0;
  }
  // every URL currently used by the site
  async function usedUrls() {
    const [ps, s] = await Promise.all([getProjects(), getSettings()]);
    const set = new Set();
    ps.forEach(p => [p.cover_url, p.thumbnail_url, ...(p.images || [])].forEach(u => u && set.add(u)));
    [s.profile_image_url, s.seo_image].forEach(u => u && set.add(u));
    return set;
  }

  /* ---------------- uploads (with image optimisation) ---------------- */
  const MAX_DIM = 2400, QUALITY = 0.85, MAX_FILE = 50 * 1024 * 1024;
  async function optimise(file) {
    if (!/^image\/(jpeg|png|webp|bmp)$/.test(file.type)) return { blob: file, ext: (file.name.split(".").pop() || "bin").toLowerCase() };
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_DIM / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
    bmp.close && bmp.close();
    const blob = await new Promise(r => canvas.toBlob(r, "image/webp", QUALITY));
    // keep the original if the browser can't make WebP or it isn't smaller
    if (!blob || blob.type !== "image/webp" || (blob.size >= file.size && scale === 1)) return { blob: file, ext: (file.name.split(".").pop() || "jpg").toLowerCase(), width: w, height: h };
    return { blob, ext: "webp", width: w, height: h };
  }
  const dims = file => new Promise(res => {
    if (file.type.startsWith("image/")) { const i = new Image(); i.onload = () => { res({ width: i.naturalWidth, height: i.naturalHeight }); URL.revokeObjectURL(i.src); }; i.onerror = () => res({}); i.src = URL.createObjectURL(file); }
    else if (file.type.startsWith("video/")) { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => { res({ width: v.videoWidth, height: v.videoHeight }); URL.revokeObjectURL(v.src); }; v.onerror = () => res({}); v.src = URL.createObjectURL(file); }
    else res({});
  });

  async function uploadFiles(files, { folder = "General", optimize = true, onProgress } = {}) {
    const out = [];
    files = [...files];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      onProgress && onProgress(i, files.length, f.name);
      const kind = f.type.startsWith("image/") ? "image" : f.type.startsWith("video/") ? "video" : "other";
      if (kind === "other") { toast(`${f.name}: only images and videos can be uploaded`, true); continue; }
      if (f.size > MAX_FILE) { toast(`${f.name} is over 50 MB. Compress it first.`, true); continue; }
      try {
        let blob = f, ext = (f.name.split(".").pop() || "bin").toLowerCase(), size = {};
        if (kind === "image" && optimize) { const o = await optimise(f); blob = o.blob; ext = o.ext; size = { width: o.width, height: o.height }; }
        if (!size.width) size = await dims(f);
        const base = f.name.replace(/\.[^.]+$/, "");
        const path = `${slug(folder)}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}-${slug(base)}.${ext}`;
        const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || f.type, cacheControl: "31536000", upsert: false });
        if (error) throw error;
        const url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
        const row = { path, url, name: `${base}.${ext}`, folder: folder || "General", kind, mime: blob.type || f.type, size_bytes: blob.size, width: size.width || null, height: size.height || null };
        const { data, error: e2 } = await sb.from("media").insert(row).select().single();
        if (e2) throw e2;
        out.push(data);
        if (cache.media) cache.media.unshift(data);
      } catch (e) { fail(e, `Couldn't upload ${f.name}`); }
    }
    onProgress && onProgress(files.length, files.length);
    return out;
  }

  function dropzone(el, onFiles) {
    ["dragenter", "dragover"].forEach(t => el.addEventListener(t, e => { e.preventDefault(); el.classList.add("is-over"); }));
    ["dragleave", "drop"].forEach(t => el.addEventListener(t, e => { e.preventDefault(); el.classList.remove("is-over"); }));
    el.addEventListener("drop", e => e.dataTransfer.files.length && onFiles(e.dataTransfer.files));
  }
  function filePicker(onFiles, multiple = true) {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*,video/*"; inp.multiple = multiple;
    inp.onchange = () => inp.files.length && onFiles(inp.files);
    inp.click();
  }
  const folderList = items => [...new Set(["General", ...items.map(m => m.folder)])].sort((a, b) => a === "General" ? -1 : b === "General" ? 1 : a.localeCompare(b));

  /* ---------------- media picker (used by projects & settings) ---------------- */
  async function pickMedia({ multiple = false, title = "Choose from media library", imagesOnly = false } = {}) {
    let items = await getMedia();
    return new Promise(resolve => {
      const picked = [];
      let folder = "", q = "";
      const m = modal(`
        <div class="modal__head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>
        <div class="dropzone" id="pDrop">Drag files here or <button type="button" id="pUp">upload new</button>
          <div class="row" style="justify-content:center;margin-top:10px">
            <input id="pFolder" list="pFolders" placeholder="Folder" style="max-width:180px" value="General">
            <datalist id="pFolders"></datalist>
            <label class="check"><input type="checkbox" id="pOpt" checked> Optimize images</label>
          </div>
          <div class="progress" id="pProg" hidden><i></i></div>
        </div>
        <div class="toolbar" style="margin:0">
          <input type="search" id="pSearch" placeholder="Search files">
          <select id="pFilter"></select>
        </div>
        <div class="mgrid" id="pGrid"></div>
        <div class="modal__foot"><span class="muted small spacer" id="pCount"></span><button class="btn" data-close>Cancel</button><button class="btn btn--primary" id="pUse" disabled>Use selected</button></div>`);
      const el = m.el;
      const close = m.close;
      // resolve with nothing if dismissed
      const obs = new MutationObserver(() => { if (!document.body.contains(el)) { obs.disconnect(); resolve(done ? picked.slice() : []); } });
      let done = false;
      obs.observe(document.body, { childList: true });

      const fillFolders = () => {
        const f = folderList(items);
        $("#pFilter", el).innerHTML = `<option value="">All folders</option>` + f.map(x => `<option ${x === folder ? "selected" : ""}>${esc(x)}</option>`).join("");
        $("#pFolders", el).innerHTML = f.map(x => `<option value="${esc(x)}">`).join("");
      };
      const draw = () => {
        const list = items.filter(i => (!folder || i.folder === folder) && (!q || i.name.toLowerCase().includes(q)) && (!imagesOnly || i.kind === "image"));
        $("#pGrid", el).innerHTML = list.length ? list.map(i => `
          <button class="mcard${picked.includes(i.url) ? " is-picked" : ""}" data-url="${esc(i.url)}" type="button">
            <div class="mcard__img">${thumbHtml(i.url)}</div>
            <span class="mcard__tick">${picked.includes(i.url) ? (multiple ? picked.indexOf(i.url) + 1 : "✓") : ""}</span>
            <div class="mcard__info"><div class="mcard__name">${esc(i.name)}</div><div class="mcard__meta">${esc(i.folder)}</div></div>
          </button>`).join("") : `<div class="empty" style="grid-column:1/-1"><b>No files here yet</b>Upload some above.</div>`;
        $("#pCount", el).textContent = picked.length ? `${picked.length} selected` : "";
        $("#pUse", el).disabled = !picked.length;
      };
      fillFolders(); draw();
      $("#pGrid", el).addEventListener("click", e => {
        const c = e.target.closest(".mcard"); if (!c) return;
        const u = c.dataset.url;
        if (!multiple) { picked.length = 0; picked.push(u); }
        else if (picked.includes(u)) picked.splice(picked.indexOf(u), 1); else picked.push(u);
        draw();
      });
      $("#pGrid", el).addEventListener("dblclick", e => { if (!multiple && e.target.closest(".mcard")) { done = true; close(); } });
      $("#pSearch", el).addEventListener("input", e => { q = e.target.value.toLowerCase().trim(); draw(); });
      $("#pFilter", el).addEventListener("change", e => { folder = e.target.value; draw(); });
      $("#pUse", el).addEventListener("click", () => { done = true; close(); });
      const doUpload = async files => {
        const prog = $("#pProg", el); prog.hidden = false;
        const rows = await uploadFiles(files, {
          folder: $("#pFolder", el).value.trim() || "General",
          optimize: $("#pOpt", el).checked,
          onProgress: (i, n) => ($("i", prog).style.width = `${(i / n) * 100}%`)
        });
        prog.hidden = true;
        items = cache.media || items;
        rows.forEach(r => { if (!multiple) picked.length = 0; if (!picked.includes(r.url)) picked.push(r.url); });
        if (rows.length) toast(`${rows.length} file${rows.length > 1 ? "s" : ""} uploaded`);
        fillFolders(); draw();
      };
      $("#pUp", el).addEventListener("click", () => filePicker(doUpload, multiple));
      dropzone($("#pDrop", el), doUpload);
    });
  }

  /* =========================================================
     OVERVIEW
     ========================================================= */
  async function overview() {
    const [ps, stats, msgs, evs, unread] = await Promise.all([
      getProjects(true),
      sb.rpc("analytics_summary", { days: 36500 }).then(r => r.data || {}),
      sb.from("messages").select("id,name,body,created_at,status").order("created_at", { ascending: false }).limit(6).then(r => r.data || []),
      sb.from("events").select("kind,created_at,project_id,device,source,referrer").in("kind", ["pageview", "project_view"]).order("created_at", { ascending: false }).limit(12).then(r => r.data || []),
      refreshBadge()
    ]);
    const byId = Object.fromEntries(ps.map(p => [p.id, p]));
    const published = ps.filter(p => p.status === "published").length;
    const newMsgs = (await sb.from("messages").select("id", { count: "exact", head: true }).eq("status", "new").eq("archived", false)).count || 0;

    const activity = [
      ...msgs.map(m => ({ t: m.created_at, i: "✉", h: `<b>${esc(m.name)}</b> sent a message`, href: `#messages/${m.id}` })),
      ...evs.map(e => e.kind === "project_view"
        ? { t: e.created_at, i: "◉", h: `Someone on ${esc(e.device.toLowerCase())} viewed <b>${esc(byId[e.project_id]?.title || "a project")}</b>` }
        : { t: e.created_at, i: "→", h: `New visit from ${esc(e.referrer || e.source.toLowerCase())} on ${esc(e.device.toLowerCase())}` }),
      ...ps.slice().sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)).slice(0, 4)
        .map(p => ({ t: p.updated_at, i: "✎", h: `Project <b>${esc(p.title)}</b> updated`, href: `#project/${p.id}` }))
    ].sort((a, b) => new Date(b.t) - new Date(a.t)).slice(0, 12);

    const hour = new Date().getHours();
    view.innerHTML = `
      <div class="head"><div><h1>Good ${hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}</h1><p>Here's how your portfolio is doing.</p></div></div>
      <div class="stats">
        <a class="stat" href="#analytics"><span>Total visitors</span><b>${fmtNum(stats.unique_visitors)}</b><small>${fmtNum(stats.visits)} visits all time</small></a>
        <a class="stat" href="#analytics"><span>Project views</span><b>${fmtNum(stats.project_views)}</b><small>times a project was opened</small></a>
        <a class="stat" href="#projects"><span>Published projects</span><b>${published}</b><small>${ps.length - published} draft${ps.length - published === 1 ? "" : "s"}</small></a>
        <a class="stat" href="#messages"><span>New messages</span><b>${newMsgs}</b><small>${unread} unread</small></a>
      </div>
      <div class="grid2">
        <section class="card"><h2>Recent activity</h2>
          ${activity.length ? `<ul class="activity">${activity.map(a => `<li><i>${a.i}</i><span>${a.href ? `<a href="${a.href}">${a.h}</a>` : a.h}</span><time>${ago(a.t)}</time></li>`).join("")}</ul>`
            : `<div class="empty"><b>Nothing yet</b>Visits, messages and edits will show up here.</div>`}
        </section>
        <section class="card"><h2>Quick actions</h2>
          <div class="quick">
            <a class="btn btn--primary" href="#project/new">＋ Add a project</a>
            <button class="btn" id="qUpload">⇪ Upload images</button>
            <a class="btn" href="#messages">✉ Read messages</a>
            <a class="btn" href="#settings">⚙ Edit About &amp; contact</a>
            <a class="btn" href="#analytics">▦ See analytics</a>
            <a class="btn" href="../" target="_blank" rel="noopener">↗ Open website</a>
          </div>
        </section>
      </div>`;
    $("#qUpload").addEventListener("click", () => filePicker(async files => {
      const rows = await uploadFiles(files, { onProgress: (i, n) => i < n && toast(`Uploading ${i + 1} of ${n}…`) });
      if (rows.length) { toast(`${rows.length} file${rows.length > 1 ? "s" : ""} added to Media`); location.hash = "#media"; }
    }));
  }

  /* =========================================================
     PROJECTS
     ========================================================= */
  let projFilter = { status: "", cat: "", q: "" };
  async function projects() {
    const ps = await getProjects(true);
    const cats = [...new Set(ps.map(p => p.category).filter(Boolean))].sort();
    view.innerHTML = `
      <div class="head"><div><h1>Projects</h1><p>Order here is the order on your website. Drafts are hidden from visitors.</p></div>
        <div class="head__actions"><a class="btn btn--primary" href="#project/new">＋ New project</a></div></div>
      <div class="toolbar">
        <div class="tabs" id="stTabs">
          <button data-s="">All <span class="muted">${ps.length}</span></button>
          <button data-s="published">Published <span class="muted">${ps.filter(p => p.status === "published").length}</span></button>
          <button data-s="draft">Drafts <span class="muted">${ps.filter(p => p.status === "draft").length}</span></button>
        </div>
        <select id="catSel"><option value="">All categories</option>${cats.map(c => `<option ${c === projFilter.cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <input type="search" id="pq" placeholder="Search projects" value="${esc(projFilter.q)}">
      </div>
      <div class="plist" id="plist"></div>`;

    const draw = () => {
      $$("#stTabs button").forEach(b => b.classList.toggle("is-active", b.dataset.s === projFilter.status));
      const filtering = projFilter.status || projFilter.cat || projFilter.q;
      const list = ps.filter(p => (!projFilter.status || p.status === projFilter.status) && (!projFilter.cat || p.category === projFilter.cat) && (!projFilter.q || `${p.title} ${p.category} ${p.description}`.toLowerCase().includes(projFilter.q)));
      $("#plist").innerHTML = list.length ? list.map(p => {
        const idx = ps.indexOf(p);
        return `
        <div class="pitem" data-id="${p.id}">
          <a class="thumb" href="#project/${p.id}">${thumbHtml(p.thumbnail_url || p.cover_url || (p.images || [])[0], p.color)}</a>
          <div style="min-width:0">
            <a class="pitem__title" href="#project/${p.id}">${esc(p.title)}</a>
            <div class="pitem__meta">
              <span class="pill ${p.status === "published" ? "pill--on" : "pill--draft"}">${p.status === "published" ? "Published" : "Draft"}</span>
              ${p.category ? `<span>${esc(p.category)}</span>` : ""}
              <span>${(p.images || []).length} image${(p.images || []).length === 1 ? "" : "s"}</span>
              <span>Edited ${ago(p.updated_at)}</span>
            </div>
          </div>
          <div class="pitem__actions">
            ${filtering ? "" : `<button class="icon-btn" data-act="up" title="Move up" ${idx === 0 ? "disabled" : ""}>↑</button>
            <button class="icon-btn" data-act="down" title="Move down" ${idx === ps.length - 1 ? "disabled" : ""}>↓</button>`}
            <button class="btn btn--sm" data-act="toggle">${p.status === "published" ? "Unpublish" : "Publish"}</button>
            <a class="btn btn--sm" href="#project/${p.id}">Edit</a>
            <button class="btn btn--sm btn--danger" data-act="del">Delete</button>
          </div>
        </div>`;
      }).join("") : `<div class="empty"><b>${ps.length ? "No projects match" : "No projects yet"}</b>${ps.length ? "Try a different filter." : `<a href="#project/new" style="color:var(--accent)">Add your first project →</a>`}</div>`;
    };
    draw();

    $("#stTabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { projFilter.status = b.dataset.s; draw(); } });
    $("#catSel").addEventListener("change", e => { projFilter.cat = e.target.value; draw(); });
    $("#pq").addEventListener("input", e => { projFilter.q = e.target.value.toLowerCase().trim(); draw(); });
    $("#plist").addEventListener("click", async e => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      const id = b.closest(".pitem").dataset.id;
      const p = ps.find(x => x.id === id);
      b.disabled = true;
      try {
        if (b.dataset.act === "toggle") {
          const status = p.status === "published" ? "draft" : "published";
          const { error } = await sb.from("projects").update({ status }).eq("id", id);
          if (error) throw error;
          p.status = status; p.updated_at = new Date().toISOString();
          toast(status === "published" ? `"${p.title}" is live` : `"${p.title}" is hidden from the site`);
          return projects();
        }
        if (b.dataset.act === "del") {
          if (!confirm(`Delete "${p.title}"? This can't be undone. (Its images stay in your Media library.)`)) return;
          const { error } = await sb.from("projects").delete().eq("id", id);
          if (error) throw error;
          toast("Project deleted"); return projects();
        }
        if (b.dataset.act === "up" || b.dataset.act === "down") {
          const i = ps.indexOf(p), j = b.dataset.act === "up" ? i - 1 : i + 1;
          if (j < 0 || j >= ps.length) return;
          [ps[i], ps[j]] = [ps[j], ps[i]];
          const updates = ps.map((x, k) => ({ x, k: k + 1 })).filter(({ x, k }) => x.sort_order !== k);
          await Promise.all(updates.map(({ x, k }) => sb.from("projects").update({ sort_order: k }).eq("id", x.id).then(r => { if (r.error) throw r.error; x.sort_order = k; })));
          draw();
        }
      } catch (err) { fail(err, "Couldn't update project"); }
      finally { b.disabled = false; }
    });
  }

  async function projectEditor(id) {
    const ps = await getProjects();
    const isNew = !id || id === "new";
    let p = isNew ? null : ps.find(x => x.id === id);
    if (!isNew && !p) { const r = await sb.from("projects").select("*").eq("id", id).maybeSingle(); p = r.data; }
    if (!isNew && !p) { view.innerHTML = `<div class="empty"><b>Project not found</b><a href="#projects">Back to projects</a></div>`; return; }
    const d = p ? JSON.parse(JSON.stringify(p)) : { title: "", category: "", description: "", tools: [], cover_url: "", thumbnail_url: "", images: [], link: "", size: "md", color: "#00e5ff", status: "draft" };
    const cats = [...new Set(ps.map(x => x.category).filter(Boolean))].sort();
    const toolSugg = [...new Set(ps.flatMap(x => x.tools || []).concat(["Photoshop", "Illustrator", "Blender", "After Effects", "Premiere Pro", "DaVinci Resolve", "Figma", "Cinema 4D", "Lightroom", "InDesign"]))].sort();
    const initial = JSON.stringify(d);

    view.innerHTML = `
      <div class="head"><div><a href="#projects" class="muted small">← All projects</a><h1 style="margin-top:6px">${isNew ? "New project" : esc(d.title)}</h1></div>
        <div class="head__actions">
          ${isNew ? "" : `<button class="btn btn--danger" id="del">Delete</button>`}
          <button class="btn" id="saveDraft">${d.status === "published" ? "Unpublish & save" : "Save draft"}</button>
          <button class="btn btn--primary" id="savePub">${d.status === "published" ? "Save changes" : "Publish"}</button>
        </div></div>
      <form class="editor" id="pform" autocomplete="off">
        <div class="stack">
          <section class="card">
            <label class="field"><span>Title</span><input name="title" required maxlength="200" value="${esc(d.title)}" placeholder="e.g. Island Café rebrand"></label>
            <label class="field"><span>Category</span><input name="category" list="cats" maxlength="80" value="${esc(d.category)}" placeholder="e.g. Brand Identity, 3D Render"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join("")}</datalist><small>Shown as the small label on the card. Pick one you've used or type a new one.</small></label>
            <label class="field"><span>Description</span><textarea name="description" rows="6" maxlength="5000" placeholder="What was the brief, what did you make, what was the result?">${esc(d.description)}</textarea></label>
            <label class="field"><span>Tools &amp; technologies</span><input name="tools" list="toolsl" value="${esc((d.tools || []).join(", "))}" placeholder="Blender, Photoshop"><datalist id="toolsl">${toolSugg.map(c => `<option value="${esc(c)}">`).join("")}</datalist><small>Separate with commas.</small></label>
            <label class="field"><span>Link (optional)</span><input name="link" type="url" value="${esc(d.link)}" placeholder="https://www.behance.net/…"><small>Behance, Instagram post, YouTube… shows a "View project" link.</small></label>
          </section>
          <section class="card">
            <h2 style="margin:0">Images &amp; videos</h2>
            <div class="dropzone" id="gDrop">Drag images or videos here, <button type="button" id="gUp">upload</button> or <button type="button" id="gPick">choose from library</button>
              <div class="progress" id="gProg" hidden><i></i></div></div>
            <div class="gallery" id="gallery"></div>
          </section>
        </div>
        <div class="stack">
          <section class="card">
            <h2 style="margin:0">Cover image</h2>
            <div class="imgslot"><div class="thumb" id="coverTh"></div><div class="row"><button type="button" class="btn btn--sm" data-pick="cover_url">Choose</button><button type="button" class="btn btn--sm btn--ghost" data-clear="cover_url">Remove</button></div></div>
            <small class="muted">The big image shown first when someone opens the project.</small>
            <h2 style="margin:8px 0 0">Thumbnail</h2>
            <div class="imgslot"><div class="thumb" id="thumbTh"></div><div class="row"><button type="button" class="btn btn--sm" data-pick="thumbnail_url">Choose</button><button type="button" class="btn btn--sm btn--ghost" data-clear="thumbnail_url">Remove</button></div></div>
            <small class="muted">Shown on the grid. If empty, the cover is used.</small>
          </section>
          <section class="card">
            <h2 style="margin:0">Layout on the grid</h2>
            <label class="field"><span>Card size</span><select name="size">
              <option value="lg" ${d.size === "lg" ? "selected" : ""}>Large (2/3 width)</option>
              <option value="md" ${d.size === "md" ? "selected" : ""}>Medium (half width)</option>
              <option value="sm" ${d.size === "sm" ? "selected" : ""}>Small (1/3 width)</option></select>
              <small>On desktop, rows look best when they add up: Large + Small, Medium + Medium, or Small × 3.</small></label>
            <label class="field"><span>Placeholder colour</span><div class="row"><input type="color" name="color" value="${esc(/^#[0-9a-f]{6}$/i.test(d.color) ? d.color : "#00e5ff")}"><small class="muted">Only used while there's no image.</small></div></label>
          </section>
          <section class="card">
            <h2 style="margin:0">Status</h2>
            <p class="small">${d.status === "published" ? `<span class="pill pill--on">Published</span> Visible on your website.` : `<span class="pill pill--draft">Draft</span> Only you can see this.`}</p>
          </section>
        </div>
      </form>`;

    const form = $("#pform");
    const read = () => {
      d.title = form.title.value.trim();
      d.category = form.category.value.trim();
      d.description = form.description.value.trim();
      d.tools = form.tools.value.split(",").map(s => s.trim()).filter(Boolean);
      d.link = form.link.value.trim();
      d.size = form.size.value;
      d.color = form.color.value;
    };
    leaveGuard = () => { read(); return JSON.stringify(d) !== initial; };
    leaveGuard.hash = location.hash;

    const drawSlots = () => {
      $("#coverTh").innerHTML = d.cover_url ? thumbHtml(d.cover_url) : "None";
      $("#thumbTh").innerHTML = d.thumbnail_url ? thumbHtml(d.thumbnail_url) : (d.cover_url ? `<span class="muted">Uses cover</span>` : "None");
    };
    const drawGallery = () => {
      const g = d.images || [];
      $("#gallery").innerHTML = g.length ? g.map((u, i) => `
        <div class="gitem" data-i="${i}">
          <div class="gitem__img">${thumbHtml(u)}</div>
          <div class="gitem__tags">${u === d.cover_url ? `<span class="pill pill--new">Cover</span>` : ""}${u === d.thumbnail_url ? `<span class="pill">Thumb</span>` : ""}</div>
          <div class="gitem__bar">
            <button type="button" data-g="left" title="Move earlier" ${i === 0 ? "disabled" : ""}>←</button>
            <button type="button" data-g="right" title="Move later" ${i === g.length - 1 ? "disabled" : ""}>→</button>
            ${isVideo(u) ? "" : `<button type="button" data-g="cover">Cover</button><button type="button" data-g="thumb">Thumb</button>`}
            <button type="button" data-g="remove" title="Remove from project">✕</button>
          </div>
        </div>`).join("") : `<p class="muted small">No images yet. The first one you add becomes the cover.</p>`;
      drawSlots();
    };
    const addUrls = urls => {
      d.images = [...(d.images || []), ...urls.filter(u => !(d.images || []).includes(u))];
      const firstImg = d.images.find(u => !isVideo(u));
      if (!d.cover_url && firstImg) d.cover_url = firstImg;
      drawGallery();
    };
    drawGallery();

    $("#gallery").addEventListener("click", e => {
      const b = e.target.closest("[data-g]"); if (!b) return;
      const i = +b.closest(".gitem").dataset.i, g = d.images;
      const act = b.dataset.g;
      if (act === "left" && i > 0) [g[i - 1], g[i]] = [g[i], g[i - 1]];
      if (act === "right" && i < g.length - 1) [g[i + 1], g[i]] = [g[i], g[i + 1]];
      if (act === "cover") d.cover_url = g[i];
      if (act === "thumb") d.thumbnail_url = g[i];
      if (act === "remove") { const [u] = g.splice(i, 1); if (d.cover_url === u) d.cover_url = ""; if (d.thumbnail_url === u) d.thumbnail_url = ""; }
      drawGallery();
    });
    const upload = async files => {
      const prog = $("#gProg"); prog.hidden = false;
      const folder = (form.title.value.trim() || "Projects").slice(0, 60);
      const rows = await uploadFiles(files, { folder, onProgress: (i, n) => ($("i", prog).style.width = `${(i / n) * 100}%`) });
      prog.hidden = true;
      addUrls(rows.map(r => r.url));
      if (rows.length) toast(`${rows.length} file${rows.length > 1 ? "s" : ""} uploaded`);
    };
    $("#gUp").addEventListener("click", () => filePicker(upload));
    $("#gPick").addEventListener("click", async () => addUrls(await pickMedia({ multiple: true })));
    dropzone($("#gDrop"), upload);
    $$("[data-pick]").forEach(b => b.addEventListener("click", async () => {
      const [u] = await pickMedia({ imagesOnly: true, title: b.dataset.pick === "cover_url" ? "Choose a cover image" : "Choose a thumbnail" });
      if (u) { d[b.dataset.pick] = u; drawGallery(); }
    }));
    $$("[data-clear]").forEach(b => b.addEventListener("click", () => { d[b.dataset.clear] = ""; drawGallery(); }));

    async function save(status) {
      read();
      if (!d.title) { form.title.focus(); toast("Give the project a title first", true); return; }
      if (d.link && !/^https?:\/\//i.test(d.link)) d.link = `https://${d.link}`;
      const row = { title: d.title, category: d.category, description: d.description, tools: d.tools, cover_url: d.cover_url || "", thumbnail_url: d.thumbnail_url || "", images: d.images || [], link: d.link, size: d.size, color: d.color, status };
      $$(".head__actions .btn").forEach(b => (b.disabled = true));
      try {
        let res;
        if (isNew) {
          row.sort_order = 0; // new projects go first
          res = await sb.from("projects").insert(row).select().single();
          if (!res.error) await Promise.all(ps.map((x, k) => sb.from("projects").update({ sort_order: k + 1 }).eq("id", x.id)));
        } else res = await sb.from("projects").update(row).eq("id", p.id).select().single();
        if (res.error) throw res.error;
        cache.projects = null;
        leaveGuard = null;
        toast(status === "published" ? "Saved and live on your site" : "Saved as draft");
        if (isNew) location.hash = `#project/${res.data.id}`; else route();
      } catch (e) { fail(e, "Couldn't save"); }
      finally { $$(".head__actions .btn").forEach(b => (b.disabled = false)); }
    }
    $("#savePub").addEventListener("click", () => save("published"));
    $("#saveDraft").addEventListener("click", () => save("draft"));
    form.addEventListener("submit", e => { e.preventDefault(); save(d.status); });
    const del = $("#del");
    if (del) del.addEventListener("click", async () => {
      if (!confirm(`Delete "${p.title}"? This can't be undone. (Its images stay in your Media library.)`)) return;
      const { error } = await sb.from("projects").delete().eq("id", p.id);
      if (error) return fail(error, "Couldn't delete");
      cache.projects = null; leaveGuard = null;
      toast("Project deleted"); location.hash = "#projects";
    });
  }

  /* =========================================================
     MEDIA LIBRARY
     ========================================================= */
  let mediaState = { folder: "", q: "", kind: "", unused: false };
  async function media() {
    const [items, used] = await Promise.all([getMedia(true), usedUrls()]);
    view.innerHTML = `
      <div class="head"><div><h1>Media</h1><p id="mStats"></p></div></div>
      <div class="dropzone" id="mDrop" style="margin-bottom:16px">Drag images or videos here, or <button type="button" id="mUp">choose files</button>
        <div class="row" style="justify-content:center;margin-top:10px">
          <label class="row small muted">Upload to folder <input id="mFolder" list="mFolders" style="max-width:180px" value="${esc(mediaState.folder || "General")}"></label>
          <datalist id="mFolders"></datalist>
          <label class="check" title="Resizes big images to max 2400px and converts to WebP, so the site loads fast"><input type="checkbox" id="mOpt" checked> Optimize images</label>
        </div>
        <div class="progress" id="mProg" hidden><i></i></div>
      </div>
      <div class="media-layout">
        <nav class="folders" id="folders"></nav>
        <div>
          <div class="toolbar">
            <input type="search" id="mq" placeholder="Search by file name" value="${esc(mediaState.q)}">
            <select id="mKind"><option value="">Images &amp; videos</option><option value="image">Images only</option><option value="video">Videos only</option></select>
            <label class="check"><input type="checkbox" id="mUnused" ${mediaState.unused ? "checked" : ""}> Unused only</label>
          </div>
          <div class="mgrid" id="mgrid"></div>
        </div>
      </div>`;
    $("#mKind").value = mediaState.kind;

    const draw = () => {
      const total = items.reduce((a, b) => a + (b.size_bytes || 0), 0);
      $("#mStats").textContent = `${items.length} file${items.length === 1 ? "" : "s"} · ${fmtBytes(total)} used of 1 GB free storage`;
      const folders = folderList(items);
      $("#mFolders").innerHTML = folders.map(f => `<option value="${esc(f)}">`).join("");
      $("#folders").innerHTML = `<button data-f="" class="${!mediaState.folder ? "is-active" : ""}">All files <i>${items.length}</i></button>` +
        folders.map(f => `<button data-f="${esc(f)}" class="${mediaState.folder === f ? "is-active" : ""}">${esc(f)} <i>${items.filter(i => i.folder === f).length}</i></button>`).join("");
      const list = items.filter(i => (!mediaState.folder || i.folder === mediaState.folder) && (!mediaState.kind || i.kind === mediaState.kind) && (!mediaState.q || i.name.toLowerCase().includes(mediaState.q)) && (!mediaState.unused || !used.has(i.url)));
      $("#mgrid").innerHTML = list.length ? list.map(i => `
        <button class="mcard" data-id="${i.id}" type="button">
          <div class="mcard__img">${thumbHtml(i.url)}</div>
          ${used.has(i.url) ? "" : `<span class="pill pill--warn">Unused</span>`}
          <div class="mcard__info"><div class="mcard__name" title="${esc(i.name)}">${esc(i.name)}</div>
          <div class="mcard__meta">${fmtBytes(i.size_bytes)}${i.width ? ` · ${i.width}×${i.height}` : ""}</div></div>
        </button>`).join("") : `<div class="empty" style="grid-column:1/-1"><b>${items.length ? "No files match" : "Your library is empty"}</b>${items.length ? "Try another folder or search." : "Drop some images above to get started."}</div>`;
    };
    draw();

    $("#folders").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; mediaState.folder = b.dataset.f; if (b.dataset.f) $("#mFolder").value = b.dataset.f; draw(); });
    $("#mq").addEventListener("input", e => { mediaState.q = e.target.value.toLowerCase().trim(); draw(); });
    $("#mKind").addEventListener("change", e => { mediaState.kind = e.target.value; draw(); });
    $("#mUnused").addEventListener("change", e => { mediaState.unused = e.target.checked; draw(); });

    const upload = async files => {
      const prog = $("#mProg"); prog.hidden = false;
      const rows = await uploadFiles(files, { folder: $("#mFolder").value.trim() || "General", optimize: $("#mOpt").checked, onProgress: (i, n) => ($("i", prog).style.width = `${(i / n) * 100}%`) });
      prog.hidden = true;
      if (rows.length) toast(`${rows.length} file${rows.length > 1 ? "s" : ""} uploaded`);
      items.splice(0, items.length, ...(cache.media || items));
      draw();
    };
    $("#mUp").addEventListener("click", () => filePicker(upload));
    dropzone($("#mDrop"), upload);

    $("#mgrid").addEventListener("click", e => {
      const c = e.target.closest(".mcard"); if (!c) return;
      const i = items.find(x => x.id === c.dataset.id);
      const where = [];
      (cache.projects || []).forEach(p => { if ([p.cover_url, p.thumbnail_url, ...(p.images || [])].includes(i.url)) where.push(`Project: ${p.title}`); });
      if (cache.settings?.profile_image_url === i.url) where.push("Profile picture");
      if (cache.settings?.seo_image === i.url) where.push("Share image (SEO)");
      const m = modal(`
        <div class="modal__head"><h2 style="font-size:16px;text-transform:none;font-family:var(--body)">${esc(i.name)}</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>
        <div class="preview-media">${i.kind === "video" ? `<video src="${esc(i.url)}" controls playsinline></video>` : `<img src="${esc(i.url)}" alt="">`}</div>
        <dl class="kv">
          <dt>Size</dt><dd>${fmtBytes(i.size_bytes)}${i.width ? ` · ${i.width}×${i.height}px` : ""}</dd>
          <dt>Uploaded</dt><dd>${new Date(i.created_at).toLocaleString()}</dd>
          <dt>Used in</dt><dd>${where.length ? where.map(esc).join("<br>") : `<span class="muted">Not used anywhere</span>`}</dd>
          <dt>Folder</dt><dd><div class="row"><input id="mvFolder" list="mFolders" value="${esc(i.folder)}" style="max-width:220px"><button class="btn btn--sm" id="mvSave">Move</button></div></dd>
          <dt>Link</dt><dd><div class="row"><input readonly value="${esc(i.url)}" id="mvUrl"><button class="btn btn--sm" id="mvCopy">Copy link</button></div></dd>
        </dl>
        <div class="modal__foot"><button class="btn btn--danger" id="mvDel">Delete file</button><span class="spacer"></span><a class="btn" href="${esc(i.url)}" target="_blank" rel="noopener">Open original ↗</a><button class="btn" data-close>Done</button></div>`, { small: true });
      $("#mvCopy", m.el).onclick = () => copy(i.url);
      $("#mvSave", m.el).onclick = async () => {
        const f = $("#mvFolder", m.el).value.trim() || "General";
        const { error } = await sb.from("media").update({ folder: f }).eq("id", i.id);
        if (error) return fail(error, "Couldn't move");
        i.folder = f; toast(`Moved to ${f}`); draw();
      };
      $("#mvDel", m.el).onclick = async () => {
        if (!confirm(where.length ? `This file is used in: ${where.join(", ")}. Deleting it will leave a gap there. Delete anyway?` : `Delete ${i.name}? This can't be undone.`)) return;
        const { error } = await sb.storage.from(BUCKET).remove([i.path]);
        if (error) return fail(error, "Couldn't delete");
        const r = await sb.from("media").delete().eq("id", i.id);
        if (r.error) return fail(r.error, "Couldn't delete");
        items.splice(items.indexOf(i), 1);
        m.close(); toast("File deleted"); draw();
      };
    });
  }

  /* =========================================================
     MESSAGES
     ========================================================= */
  let msgState = { box: "inbox", status: "", q: "" };
  const STATUS = { new: ["New", "pill--new"], in_progress: ["In progress", "pill--prog"], completed: ["Completed", "pill--done"] };
  async function messages(openId) {
    const { data, error } = await sb.from("messages").select("*").order("created_at", { ascending: false }).limit(1000);
    if (error) throw error;
    const all = data;
    let current = openId || null;
    view.innerHTML = `
      <div class="head"><div><h1>Messages</h1><p>Sent through the contact form on your website.</p></div></div>
      <div class="toolbar">
        <div class="tabs" id="boxTabs"><button data-b="inbox">Inbox</button><button data-b="archived">Archived</button></div>
        <select id="msgStatus"><option value="">Any status</option><option value="new">New</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select>
        <input type="search" id="mSearch" placeholder="Search name, email or text" value="${esc(msgState.q)}">
      </div>
      <div class="inbox"><div class="mlist" id="mlist"></div><div id="mdetail"></div></div>`;
    $("#msgStatus").value = msgState.status;

    const update = async (m, patch) => {
      const { error } = await sb.from("messages").update(patch).eq("id", m.id);
      if (error) { fail(error, "Couldn't update message"); return false; }
      Object.assign(m, patch); refreshBadge(); return true;
    };
    const drawList = () => {
      $$("#boxTabs button").forEach(b => b.classList.toggle("is-active", b.dataset.b === msgState.box));
      const list = all.filter(m => (msgState.box === "archived") === m.archived && (!msgState.status || m.status === msgState.status) && (!msgState.q || `${m.name} ${m.email} ${m.body}`.toLowerCase().includes(msgState.q)));
      $("#mlist").innerHTML = list.length ? list.map(m => `
        <button class="mrow${m.is_read ? "" : " is-unread"}${m.id === current ? " is-active" : ""}" data-id="${m.id}">
          <div class="mrow__top"><span class="mrow__name">${esc(m.name)}</span><span class="mrow__time">${ago(m.created_at)}</span></div>
          <div class="mrow__body">${esc(m.body)}</div>
          <div><span class="pill ${STATUS[m.status][1]}">${STATUS[m.status][0]}</span></div>
        </button>`).join("") : `<div class="empty"><b>${msgState.box === "archived" ? "Nothing archived" : "No messages"}</b>${all.length ? "" : "When someone uses the contact form, it lands here."}</div>`;
      return list;
    };
    const drawDetail = async () => {
      const m = all.find(x => x.id === current);
      const box = $("#mdetail");
      if (!m) { box.innerHTML = window.innerWidth > 1000 ? `<div class="empty">Select a message to read it.</div>` : ""; return; }
      if (!m.is_read) { await update(m, { is_read: true }); drawList(); }
      const subject = encodeURIComponent("Re: your message");
      const quoted = encodeURIComponent(`\n\n\n— On ${new Date(m.created_at).toLocaleString()}, ${m.name} wrote:\n> ${m.body.replace(/\n/g, "\n> ")}`);
      box.innerHTML = `
        <section class="card mdetail">
          <div class="row"><div><div style="font-size:18px;font-weight:500">${esc(m.name)}</div><a class="muted small" href="mailto:${esc(m.email)}">${esc(m.email)}</a></div><span class="spacer"></span><span class="muted small">${new Date(m.created_at).toLocaleString()}</span></div>
          <div class="mdetail__body">${esc(m.body)}</div>
          <div class="row">
            <a class="btn btn--primary" href="mailto:${esc(m.email)}?subject=${subject}&body=${quoted}" id="reply">↩ Reply by email</a>
            <label class="row small muted">Status <select id="dStatus" style="width:auto">${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${m.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
            <span class="spacer"></span>
            <button class="btn btn--sm" id="dRead">Mark unread</button>
            <button class="btn btn--sm" id="dArch">${m.archived ? "Move to inbox" : "Archive"}</button>
            <button class="btn btn--sm btn--danger" id="dDel">Delete</button>
          </div>
        </section>`;
      $("#reply").addEventListener("click", () => { if (m.status === "new") update(m, { status: "in_progress" }).then(() => { drawList(); $("#dStatus").value = "in_progress"; }); });
      $("#dStatus").addEventListener("change", async e => { if (await update(m, { status: e.target.value })) { drawList(); toast("Status updated"); } });
      $("#dRead").addEventListener("click", async () => { if (await update(m, { is_read: false })) { current = null; drawList(); drawDetail(); } });
      $("#dArch").addEventListener("click", async () => { if (await update(m, { archived: !m.archived })) { toast(m.archived ? "Archived" : "Moved to inbox"); current = null; drawList(); drawDetail(); } });
      $("#dDel").addEventListener("click", async () => {
        if (!confirm(`Delete the message from ${m.name}? This can't be undone.`)) return;
        const { error } = await sb.from("messages").delete().eq("id", m.id);
        if (error) return fail(error, "Couldn't delete");
        all.splice(all.indexOf(m), 1); current = null; refreshBadge(); toast("Message deleted"); drawList(); drawDetail();
      });
      if (window.innerWidth <= 1000) box.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    if (current) { const m = all.find(x => x.id === current); if (m) msgState.box = m.archived ? "archived" : "inbox"; }
    drawList(); drawDetail();
    $("#boxTabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { msgState.box = b.dataset.b; current = null; drawList(); drawDetail(); } });
    $("#msgStatus").addEventListener("change", e => { msgState.status = e.target.value; drawList(); });
    $("#mSearch").addEventListener("input", e => { msgState.q = e.target.value.toLowerCase().trim(); drawList(); });
    $("#mlist").addEventListener("click", e => { const r = e.target.closest(".mrow"); if (r) { current = r.dataset.id; history.replaceState(null, "", `#messages/${current}`); drawList(); drawDetail(); } });
  }

  /* =========================================================
     ANALYTICS
     ========================================================= */
  // time zone → readable place (approximate visitor location, no IPs stored)
  const TZ_PLACES = { "Indian/Maldives": "Maldives", "Asia/Kolkata": "India", "Asia/Calcutta": "India", "Asia/Colombo": "Sri Lanka", "Asia/Dubai": "UAE", "Asia/Riyadh": "Saudi Arabia", "Asia/Qatar": "Qatar", "Asia/Karachi": "Pakistan", "Asia/Dhaka": "Bangladesh", "Asia/Singapore": "Singapore", "Asia/Kuala_Lumpur": "Malaysia", "Asia/Bangkok": "Thailand", "Asia/Jakarta": "Indonesia", "Asia/Manila": "Philippines", "Asia/Tokyo": "Japan", "Asia/Seoul": "South Korea", "Asia/Shanghai": "China", "Asia/Hong_Kong": "Hong Kong", "Asia/Taipei": "Taiwan", "Asia/Istanbul": "Türkiye", "Europe/Istanbul": "Türkiye", "Europe/London": "United Kingdom", "Europe/Dublin": "Ireland", "Europe/Paris": "France", "Europe/Berlin": "Germany", "Europe/Madrid": "Spain", "Europe/Rome": "Italy", "Europe/Amsterdam": "Netherlands", "Europe/Brussels": "Belgium", "Europe/Zurich": "Switzerland", "Europe/Vienna": "Austria", "Europe/Stockholm": "Sweden", "Europe/Oslo": "Norway", "Europe/Copenhagen": "Denmark", "Europe/Helsinki": "Finland", "Europe/Warsaw": "Poland", "Europe/Lisbon": "Portugal", "Europe/Athens": "Greece", "Europe/Moscow": "Russia", "Europe/Kiev": "Ukraine", "Europe/Kyiv": "Ukraine", "Africa/Cairo": "Egypt", "Africa/Lagos": "Nigeria", "Africa/Johannesburg": "South Africa", "Africa/Nairobi": "Kenya", "Australia/Sydney": "Australia", "Australia/Melbourne": "Australia", "Australia/Brisbane": "Australia", "Australia/Perth": "Australia", "Pacific/Auckland": "New Zealand", "America/Toronto": "Canada", "America/Vancouver": "Canada", "America/Mexico_City": "Mexico", "America/Sao_Paulo": "Brazil", "America/Argentina/Buenos_Aires": "Argentina", "America/Bogota": "Colombia", "America/Lima": "Peru", "America/Santiago": "Chile" };
  const tzPlace = tz => TZ_PLACES[tz] || (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Indiana)/.test(tz) || tz === "Pacific/Honolulu" ? "United States" : tz.split("/").pop().replace(/_/g, " "));

  const hbars = (rows, label, val = "visits") => {
    if (!rows.length) return `<p class="muted small">No data yet.</p>`;
    const max = Math.max(...rows.map(r => r[val]));
    return `<div class="hbars">${rows.map(r => `<div class="hbar" title="${esc(r[label])}: ${fmtNum(r[val])}"><span class="hbar__label">${esc(r[label])}</span><span class="hbar__track"><span class="hbar__fill" style="display:block;width:${(r[val] / max) * 100}%"></span></span><span class="hbar__val">${fmtNum(r[val])}</span></div>`).join("")}</div>`;
  };

  function dailyChart(daily, days) {
    // fill missing days with zero
    const map = Object.fromEntries(daily.map(d => [d.day, d]));
    const pts = [];
    for (let i = days - 1; i >= 0; i--) {
      const dt = new Date(); dt.setHours(0, 0, 0, 0); dt.setDate(dt.getDate() - i);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      pts.push({ key, date: dt, visits: map[key]?.visits || 0, views: map[key]?.views || 0 });
    }
    const W = 800, H = 220, pl = 34, pb = 24, pt = 8;
    const max = Math.max(4, ...pts.map(p => p.visits));
    const nice = Math.ceil(max / 4) * 4;
    const bw = (W - pl) / pts.length;
    const gap = Math.min(2, bw * 0.25);
    const y = v => pt + (H - pt - pb) * (1 - v / nice);
    const ticks = [0, nice / 2, nice];
    const every = Math.ceil(pts.length / 7);
    const fmtDay = d => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
    const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Visits per day">
      ${ticks.map(t => `<line class="grid" x1="${pl}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${pl - 6}" y="${y(t) + 3}" text-anchor="end">${t}</text>`).join("")}
      ${pts.map((p, i) => {
        const x = pl + i * bw + gap / 2, w = Math.max(1, bw - gap), top = y(p.visits), h = (H - pb) - top;
        const r = Math.min(4, w / 2, h);
        const bar = p.visits ? `<path class="bar" d="M${x},${H - pb} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H - pb} Z"/>` : "";
        return `<rect class="hit" data-i="${i}" x="${pl + i * bw}" y="${pt}" width="${bw}" height="${H - pt - pb}"/>${bar}` +
          (i % every === 0 ? `<text class="axis" x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${fmtDay(p.date)}</text>` : "");
      }).join("")}
    </svg>`;
    return { html: `<div class="chart" id="chart">${svg}<div class="tip" id="tip" hidden></div></div>
      <details class="table-view"><summary>Show as table</summary><table><thead><tr><th>Day</th><th>Visits</th><th>Page views</th></tr></thead><tbody>${pts.slice().reverse().filter(p => p.visits || p.views).map(p => `<tr><td>${fmtDay(p.date)}</td><td>${p.visits}</td><td>${p.views}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">No visits in this period</td></tr>`}</tbody></table></details>`,
      bind() {
        const chart = $("#chart"), tip = $("#tip");
        chart.addEventListener("mousemove", e => {
          const h = e.target.closest(".hit");
          if (!h) { tip.hidden = true; return; }
          const p = pts[+h.dataset.i], r = chart.getBoundingClientRect();
          tip.hidden = false;
          tip.innerHTML = `${fmtDay(p.date)} · <b>${p.visits}</b> visit${p.visits === 1 ? "" : "s"}, ${p.views} page view${p.views === 1 ? "" : "s"}`;
          tip.style.left = `${Math.min(Math.max(e.clientX - r.left, 90), r.width - 90)}px`;
          tip.style.top = `${e.clientY - r.top}px`;
        });
        chart.addEventListener("mouseleave", () => (tip.hidden = true));
      } };
  }

  let range = 30;
  async function analytics() {
    const { data: s, error } = await sb.rpc("analytics_summary", { days: range });
    if (error) throw error;
    const ch = dailyChart(s.daily || [], Math.min(range, 90));
    const places = Object.values((s.timezones || []).reduce((acc, r) => { const k = tzPlace(r.timezone); (acc[k] = acc[k] || { place: k, visits: 0 }).visits += r.visits; return acc; }, {})).sort((a, b) => b.visits - a.visits).slice(0, 10);
    const devTotal = (s.devices || []).reduce((a, b) => a + b.visits, 0) || 1;
    view.innerHTML = `
      <div class="head"><div><h1>Analytics</h1><p>Your own visits are not counted while you're logged in on this browser. No cookies, no IP addresses.</p></div>
        <div class="tabs" id="rTabs">${[7, 30, 90, 365].map(d => `<button data-d="${d}" class="${d === range ? "is-active" : ""}">${d === 365 ? "1 year" : `${d} days`}</button>`).join("")}</div></div>
      <div class="stats">
        <div class="stat"><span>Visits</span><b>${fmtNum(s.visits)}</b><small>browsing sessions</small></div>
        <div class="stat"><span>Unique visitors</span><b>${fmtNum(s.unique_visitors)}</b><small>different people (by browser)</small></div>
        <div class="stat"><span>Page views</span><b>${fmtNum(s.page_views)}</b><small>times the site was loaded</small></div>
        <div class="stat"><span>Project views</span><b>${fmtNum(s.project_views)}</b><small>projects opened</small></div>
        <div class="stat"><span>Avg. time on site</span><b>${fmtDur(s.avg_duration_s)}</b><small>per visit</small></div>
      </div>
      <section class="card" style="margin-bottom:16px"><h2>Visits per day${range > 90 ? " (last 90 days)" : ""}</h2>${ch.html}</section>
      <div class="grid2">
        <section class="card"><h2>Most-viewed projects</h2>${hbars(s.top_projects || [], "title", "views")}</section>
        <section class="card"><h2>Where visitors come from</h2>${hbars((s.sources || []).map(r => ({ ...r, source: { Direct: "Direct / typed link", Search: "Search engines", Social: "Social media", Referral: "Other websites" }[r.source] || r.source })), "source")}
          ${(s.referrers || []).length ? `<h2 style="margin-top:22px">Top referring sites</h2>${hbars(s.referrers, "referrer")}` : ""}</section>
        <section class="card"><h2>Devices</h2>${hbars((s.devices || []).map(r => ({ ...r, device: `${r.device} · ${Math.round((r.visits / devTotal) * 100)}%` })), "device")}</section>
        <section class="card"><h2>Visitor locations <span style="text-transform:none;letter-spacing:0">(approx., from time zone)</span></h2>${hbars(places, "place")}</section>
      </div>`;
    ch.bind();
    $("#rTabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { range = +b.dataset.d; analytics(); } });
  }

  /* =========================================================
     SETTINGS
     ========================================================= */
  async function settings() {
    const s = JSON.parse(JSON.stringify(await getSettings(true)));
    s.socials = Array.isArray(s.socials) ? s.socials : [];
    const initial = JSON.stringify(s);
    view.innerHTML = `
      <div class="head"><div><h1>Settings</h1><p>Changes show on your website as soon as you save.</p></div>
        <div class="head__actions"><button class="btn btn--primary" id="sSave">Save changes</button></div></div>
      <form id="sform" class="stack" autocomplete="off">
        <div class="grid2">
          <section class="card stack">
            <h2 style="margin:0">Profile</h2>
            <div class="imgslot"><div class="thumb" id="avatar" style="aspect-ratio:4/5"></div>
              <div class="row"><button type="button" class="btn btn--sm" id="avPick">Change picture</button><button type="button" class="btn btn--sm btn--ghost" id="avClear">Remove</button></div></div>
            <label class="field"><span>About me</span><textarea name="about_text" rows="8">${esc(s.about_text)}</textarea>
              <small>Leave an empty line between paragraphs. Wrap words in **double stars** to make them bold.</small></label>
            <label class="field"><span>Tools in rotation</span><input name="tools" value="${esc((s.tools || []).join(", "))}"><small>Separate with commas.</small></label>
          </section>
          <section class="card stack">
            <h2 style="margin:0">Homepage introduction</h2>
            <label class="field"><span>Greeting (bold part)</span><input name="hero_intro_lead" maxlength="80" value="${esc(s.hero_intro_lead)}"></label>
            <label class="field"><span>Introduction</span><textarea name="hero_intro" rows="4" maxlength="400">${esc(s.hero_intro)}</textarea></label>
            <h2 style="margin:8px 0 0">Contact information</h2>
            <label class="field"><span>Email</span><input name="email" type="email" value="${esc(s.email)}"><small>Shown on the site. Contact-form messages arrive here in the dashboard.</small></label>
            <label class="field"><span>Phone</span><input name="phone" type="tel" value="${esc(s.phone)}"><small>Leave empty to hide it.</small></label>
          </section>
        </div>
        <section class="card stack">
          <h2 style="margin:0">Social media links</h2>
          <div class="socials" id="socials"></div>
          <datalist id="socialNames">${["Instagram", "X", "Behance", "Dribbble", "LinkedIn", "TikTok", "YouTube", "ArtStation", "Facebook", "Threads", "Pinterest", "WhatsApp"].map(n => `<option value="${n}">`).join("")}</datalist>
          <div><button type="button" class="btn btn--sm" id="addSocial">＋ Add link</button></div>
        </section>
        <section class="card stack">
          <h2 style="margin:0">Website title &amp; SEO</h2>
          <div class="grid2">
            <label class="field"><span>Website title</span><input name="site_title" maxlength="120" value="${esc(s.site_title)}"><small>Shown in the browser tab and Google results.</small></label>
            <label class="field"><span>Website description</span><input name="site_description" maxlength="300" value="${esc(s.site_description)}"><small>The line under your name in Google results.</small></label>
            <label class="field"><span>Share title</span><input name="seo_title" maxlength="120" value="${esc(s.seo_title)}"><small>Used when your link is shared on WhatsApp, Instagram, X…</small></label>
            <label class="field"><span>Share description</span><input name="seo_description" maxlength="300" value="${esc(s.seo_description)}"></label>
            <label class="field"><span>Keywords</span><input name="seo_keywords" maxlength="300" value="${esc(s.seo_keywords)}"><small>Comma separated.</small></label>
            <div class="field"><span>Share image</span><div class="imgslot"><div class="thumb" id="seoImg"></div><div class="row"><button type="button" class="btn btn--sm" id="seoPick">Choose</button><button type="button" class="btn btn--sm btn--ghost" id="seoClear">Remove</button></div></div></div>
          </div>
        </section>
        <div class="grid2">
          <section class="card stack">
            <h2 style="margin:0">Your account</h2>
            <p class="small muted">Logged in as ${esc(user.email)}</p>
            <label class="field"><span>New password</span><input type="password" id="newPw" minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label>
            <div><button type="button" class="btn btn--sm" id="pwSave">Change password</button></div>
          </section>
          <section class="card stack">
            <h2 style="margin:0">Backup</h2>
            <p class="small muted">Download a copy of your projects, settings, media list and messages. Your image files stay safe in Supabase storage. Do this every month or so.</p>
            <div><button type="button" class="btn btn--sm" id="backup">⇩ Download backup</button></div>
          </section>
        </div>
      </form>`;

    const form = $("#sform");
    const drawImgs = () => {
      $("#avatar").innerHTML = s.profile_image_url ? thumbHtml(s.profile_image_url) : "None";
      $("#seoImg").innerHTML = s.seo_image ? thumbHtml(s.seo_image) : "None";
    };
    const drawSocials = () => {
      $("#socials").innerHTML = s.socials.length ? s.socials.map((x, i) => `
        <div class="social-row" data-i="${i}">
          <input data-k="label" placeholder="Name, e.g. Instagram" value="${esc(x.label)}" list="socialNames">
          <input data-k="url" type="url" placeholder="https://…" value="${esc(x.url)}">
          <button type="button" class="icon-btn" data-rm title="Remove">✕</button>
        </div>`).join("") : `<p class="muted small">No social links.</p>`;
    };
    drawImgs(); drawSocials();
    $("#socials").addEventListener("input", e => { const r = e.target.closest(".social-row"); if (r) s.socials[+r.dataset.i][e.target.dataset.k] = e.target.value; });
    $("#socials").addEventListener("click", e => { if (e.target.closest("[data-rm]")) { s.socials.splice(+e.target.closest(".social-row").dataset.i, 1); drawSocials(); } });
    $("#addSocial").addEventListener("click", () => { s.socials.push({ label: "", url: "" }); drawSocials(); $("#socials .social-row:last-child input").focus(); });
    $("#avPick").addEventListener("click", async () => { const [u] = await pickMedia({ imagesOnly: true, title: "Choose your profile picture" }); if (u) { s.profile_image_url = u; drawImgs(); } });
    $("#avClear").addEventListener("click", () => { s.profile_image_url = ""; drawImgs(); });
    $("#seoPick").addEventListener("click", async () => { const [u] = await pickMedia({ imagesOnly: true, title: "Choose a share image" }); if (u) { s.seo_image = u; drawImgs(); } });
    $("#seoClear").addEventListener("click", () => { s.seo_image = ""; drawImgs(); });

    const read = () => {
      ["about_text", "hero_intro_lead", "hero_intro", "email", "phone", "site_title", "site_description", "seo_title", "seo_description", "seo_keywords"].forEach(k => (s[k] = form[k].value.trim()));
      s.tools = form.tools.value.split(",").map(x => x.trim()).filter(Boolean);
    };
    leaveGuard = () => { read(); return JSON.stringify(s) !== initial; };
    leaveGuard.hash = location.hash;

    $("#sSave").addEventListener("click", async () => {
      read();
      s.socials = s.socials.filter(x => x.url.trim()).map(x => ({ label: x.label.trim() || x.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0], url: /^https?:\/\//i.test(x.url.trim()) ? x.url.trim() : `https://${x.url.trim()}` }));
      if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)) { toast("That email doesn't look right", true); return; }
      const btn = $("#sSave"); btn.disabled = true;
      const { error } = await sb.from("site_settings").upsert({ id: 1, data: s });
      btn.disabled = false;
      if (error) return fail(error, "Couldn't save settings");
      cache.settings = s; leaveGuard = null;
      toast("Settings saved. Your site is updated.");
      settings();
    });
    $("#pwSave").addEventListener("click", async () => {
      const pw = $("#newPw").value;
      if (pw.length < 8) { toast("Use at least 8 characters", true); return; }
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) return fail(error, "Couldn't change password");
      $("#newPw").value = ""; toast("Password changed");
    });
    $("#backup").addEventListener("click", async () => {
      try {
        const [p, m, msg, st] = await Promise.all(["projects", "media", "messages", "site_settings"].map(t => sb.from(t).select("*").then(r => { if (r.error) throw r.error; return r.data; })));
        const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), projects: p, media: m, messages: msg, site_settings: st }, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `portfolio-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click(); URL.revokeObjectURL(a.href);
        toast("Backup downloaded");
      } catch (e) { fail(e, "Backup failed"); }
    });
  }

  start();
})();
