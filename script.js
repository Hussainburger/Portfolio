/* Hussain Rizaan portfolio: interactions + dashboard content */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // only allow web links and relative paths (blocks javascript: and similar)
  const safeUrl = u => {
    u = String(u ?? "").trim();
    if (!u) return "";
    if (/^(https?:)?\/\//i.test(u) || /^(mailto|tel):/i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return "";
    return u;
  };
  // escape, then allow **bold**
  const rich = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const isVideo = u => /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u || "");

  /* ---------- dashboard (Supabase) connection ---------- */
  const CFG = window.SITE_CONFIG || {};
  const API = CFG.supabaseUrl && CFG.supabaseKey ? CFG.supabaseUrl.replace(/\/+$/, "") : "";
  const api = (path, opts = {}) => fetch(`${API}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: CFG.supabaseKey, "Content-Type": "application/json", ...(opts.headers || {}) }
  });

  /* ---------- split hero name into letters ---------- */
  $$(".split").forEach(el => {
    const text = el.dataset.text || el.textContent;
    el.textContent = "";
    [...text].forEach((c, i) => {
      const w = document.createElement("span"); w.className = "w";
      const ch = document.createElement("span"); ch.className = "ch";
      ch.textContent = c; ch.style.transitionDelay = `${150 + i * 55}ms`;
      w.appendChild(ch); el.appendChild(w);
    });
  });
  requestAnimationFrame(() => setTimeout(() => $$(".split").forEach(el => el.classList.add("is-in")), 60));

  /* ---------- keep each word of the hero name on one line, scaled to fit ---------- */
  const name = $(".hero__name");
  const fitName = () => {
    name.style.fontSize = "";
    const cssSize = parseFloat(getComputedStyle(name).fontSize);
    const avail = name.clientWidth;
    const widest = Math.max(...[...name.children].map(c => c.scrollWidth));
    if (widest > avail) name.style.fontSize = `${Math.floor(cssSize * avail / widest * 0.97)}px`;
  };
  fitName();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitName);
  window.addEventListener("resize", fitName);

  /* ---------- reveal on scroll ---------- */
  const io = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
  }), { threshold: 0.1, rootMargin: "0px 0px -40px 0px" });
  const observe = root => $$(".reveal", root).forEach(el => { if (!el.classList.contains("is-in")) io.observe(el); });
  observe(document);

  /* ---------- work grid ---------- */
  const grid = $("#grid");
  const pad = n => String(n).padStart(2, "0");
  const visual = (src, w) => src
    ? (isVideo(src)
        ? `<video src="${esc(safeUrl(src))}" muted loop playsinline autoplay></video>`
        : `<img src="${esc(safeUrl(src))}" alt="${esc(w.title)}" loading="lazy">`)
    : `<div class="ph" style="--c:${esc(/^#[0-9a-f]{3,8}$/i.test(w.color || "") ? w.color : "#00e5ff")}"><i></i></div>`;

  function renderWorks(works) {
    grid.innerHTML = "";
    works.forEach((w, i) => {
      const el = document.createElement("article");
      el.className = `work work--${["lg", "md", "sm"].includes(w.size) ? w.size : "md"} reveal`;
      el.tabIndex = 0;
      el.innerHTML = `
        <span class="work__index">${pad(i + 1)} / ${pad(works.length)}</span>
        <div class="work__visual">${visual(w.image, w)}</div>
        <div class="work__meta">
          <h3 class="work__title">${esc(w.title)}</h3>
          <span class="work__type">${esc(w.type)}</span>
        </div>`;
      el.addEventListener("click", () => openViewer(w));
      el.addEventListener("keydown", e => { if (e.key === "Enter") openViewer(w); });
      grid.appendChild(el);
    });
    if (!works.length) grid.innerHTML = `<p class="mono muted" style="grid-column:1/-1;text-align:center;padding:40px 0">New work coming soon</p>`;
    $("#workCount").textContent = `${pad(works.length)} project${works.length === 1 ? "" : "s"}`;
    observe(grid);
  }

  const fromDb = p => ({
    id: p.id,
    title: p.title,
    type: p.category,
    image: p.thumbnail_url || p.cover_url || (p.images || [])[0] || "",
    media: [...new Set([p.cover_url, ...(p.images || [])].filter(Boolean))],
    size: p.size,
    color: p.color,
    desc: p.description,
    tools: p.tools || [],
    link: p.link
  });

  /* ---------- site settings from the dashboard ---------- */
  function setMeta(sel, attr, value) {
    let m = document.head.querySelector(sel);
    if (!m) { m = document.createElement("meta"); m.setAttribute(attr, sel.match(/"(.+)"/)[1]); document.head.appendChild(m); }
    m.setAttribute("content", value);
  }
  function applySettings(s) {
    if (!s) return;
    if (s.site_title) document.title = s.site_title;
    if (s.site_description) setMeta('meta[name="description"]', "name", s.site_description);
    if (s.seo_title) setMeta('meta[property="og:title"]', "property", s.seo_title);
    if (s.seo_description) setMeta('meta[property="og:description"]', "property", s.seo_description);
    if (s.seo_image) setMeta('meta[property="og:image"]', "property", safeUrl(s.seo_image));
    if (s.seo_keywords) setMeta('meta[name="keywords"]', "name", s.seo_keywords);

    if (s.hero_intro || s.hero_intro_lead)
      $("#heroIntro").innerHTML = `${s.hero_intro_lead ? `<strong>${esc(s.hero_intro_lead)}</strong> ` : ""}${rich(s.hero_intro)}`;

    if (s.about_text)
      $("#aboutBody").innerHTML = s.about_text.split(/\n\s*\n/).filter(t => t.trim())
        .map(t => `<p class="reveal is-in">${rich(t.trim())}</p>`).join("");

    if (s.profile_image_url)
      $("#aboutPhoto").innerHTML = `<img src="${esc(safeUrl(s.profile_image_url))}" alt="${esc(s.profile_name || "Profile photo")}">`;

    if (Array.isArray(s.tools) && s.tools.length)
      $("#toolsList").innerHTML = s.tools.map(t => `<li>${esc(t)}</li>`).join("");

    if (s.email) {
      const a = $("#contactEmail");
      a.href = `mailto:${s.email}`; a.textContent = `${s.email} →`;
      $$('[data-set="email-text"]').forEach(el => (el.textContent = s.email));
    }
    if (s.phone !== undefined) {
      const a = $("#contactPhone");
      if (s.phone) { a.href = `tel:${s.phone.replace(/[^\d+]/g, "")}`; a.textContent = s.phone; }
      else a.parentElement.hidden = true;
    }
    if (Array.isArray(s.socials)) {
      const box = $("#socialLinks");
      box.innerHTML = `<h4 class="mono">// Socials</h4>` + s.socials.filter(x => x && x.url && safeUrl(x.url))
        .map(x => `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">${esc(x.label || x.url)}</a>`).join("");
    }
  }

  /* ---------- load content ---------- */
  const fallback = () => renderWorks(typeof WORKS !== "undefined" ? WORKS : []);
  if (API) {
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 6000));
    const load = Promise.all([
      api("projects?select=*&status=eq.published&order=sort_order.asc,created_at.desc").then(r => r.ok ? r.json() : Promise.reject(r.status)),
      api("site_settings?select=data&id=eq.1").then(r => r.ok ? r.json() : []).catch(() => [])
    ]);
    Promise.race([load, timeout]).then(([projects, settings]) => {
      renderWorks(projects.map(fromDb));
      applySettings(settings[0] && settings[0].data);
    }).catch(err => { console.warn("Dashboard content unavailable, using works.js", err); fallback(); });
  } else {
    fallback();
  }

  /* ---------- simple, cookie-free visit stats ---------- */
  const store = (s, k) => { try { let v = s.getItem(k); if (!v) { v = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)); s.setItem(k, v); } return v; } catch { return "x"; } };
  const isAdmin = (() => { try { return localStorage.getItem("hb_admin") === "1"; } catch { return false; } })();
  const tracking = API && !isAdmin && navigator.doNotTrack !== "1" && !/bot|crawl|spider|headless/i.test(navigator.userAgent);
  const visitor = tracking ? store(localStorage, "hb_vid") : "";
  const session = tracking ? store(sessionStorage, "hb_sid") : "";
  const started = Date.now();

  function trafficSource() {
    const utm = new URLSearchParams(location.search).get("utm_source");
    let host = "";
    try { host = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch {}
    if (host && host === location.hostname.replace(/^www\./, "")) host = "";
    const label = utm || host;
    if (!label) return { source: "Direct", referrer: "" };
    if (/google|bing|duckduckgo|yahoo|baidu|yandex|ecosia|brave|search/i.test(label)) return { source: "Search", referrer: label };
    if (/instagram|facebook|fb\.|^t\.co$|twitter|x\.com|tiktok|linkedin|lnkd|pinterest|reddit|youtube|youtu\.be|behance|dribbble|threads|whatsapp|telegram|snapchat|discord/i.test(label)) return { source: "Social", referrer: label };
    return { source: "Referral", referrer: label };
  }
  function device() {
    const ua = navigator.userAgent;
    if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return "Tablet";
    if (/Mobi|iPhone|iPod|Android/i.test(ua)) return "Mobile";
    return "Desktop";
  }
  const base = tracking ? { visitor_id: visitor, session_id: session, path: location.pathname, device: device(), timezone: (Intl.DateTimeFormat().resolvedOptions().timeZone || "").slice(0, 60), ...trafficSource() } : {};
  function track(kind, extra = {}) {
    if (!tracking) return;
    api("events", { method: "POST", keepalive: true, headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...base, kind, ...extra }) }).catch(() => {});
  }
  track("pageview");
  const sendEnd = () => track("session_end", { duration_s: Math.min(86400, Math.round((Date.now() - started) / 1000)) });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sendEnd(); });

  /* ---------- mobile menu ---------- */
  const toggle = $("#navToggle"), menu = $("#menu");
  const setMenu = open => {
    document.body.classList.toggle("menu-open", open);
    toggle.setAttribute("aria-expanded", open);
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    menu.setAttribute("aria-hidden", !open);
    document.body.style.overflow = open ? "hidden" : "";
  };
  toggle.addEventListener("click", () => setMenu(!document.body.classList.contains("menu-open")));
  $$("#menu a").forEach(a => a.addEventListener("click", () => setMenu(false)));
  window.addEventListener("resize", () => { if (window.innerWidth > 900) setMenu(false); });

  $("#year").textContent = new Date().getFullYear();

  /* ---------- work viewer ---------- */
  const viewer = $("#viewer");
  function openViewer(w) {
    const media = w.media && w.media.length ? w.media : (w.image ? [w.image] : []);
    const box = $("#vMedia");
    box.classList.toggle("is-gallery", media.length > 1);
    box.innerHTML = media.length > 1
      ? media.map(src => isVideo(src)
          ? `<video src="${esc(safeUrl(src))}" controls playsinline></video>`
          : `<img src="${esc(safeUrl(src))}" alt="${esc(w.title)}" loading="lazy">`).join("")
      : visual(media[0], w).replace(" muted loop playsinline autoplay", " controls playsinline");
    $("#vType").textContent = w.type || "";
    $("#vTitle").textContent = w.title || "";
    const link = safeUrl(w.link);
    $("#vDesc").innerHTML = esc(w.desc).replace(/\n/g, "<br>") + (link ? `<br><a href="${esc(link)}" target="_blank" rel="noopener">View project ↗</a>` : "");
    $("#vTools").innerHTML = (w.tools || []).map(t => `<li>${esc(t)}</li>`).join("");
    viewer.classList.add("is-open"); viewer.setAttribute("aria-hidden", "false");
    viewer.querySelector(".viewer__inner").scrollTop = 0;
    document.body.style.overflow = "hidden";
    if (w.id) track("project_view", { project_id: w.id });
  }
  const closeViewer = () => {
    viewer.classList.remove("is-open"); viewer.setAttribute("aria-hidden", "true"); document.body.style.overflow = "";
    $$("video", viewer).forEach(v => v.pause());
  };
  $("#viewerClose").addEventListener("click", closeViewer);
  viewer.addEventListener("click", e => { if (e.target === viewer) closeViewer(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeViewer(); setMenu(false); } });

  /* ---------- contact form ---------- */
  const form = $("#contactForm"), status = $("#formStatus");
  const say = (msg, cls = "") => { status.textContent = msg; status.className = `cform__status mono ${cls}`; };
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    const nameV = (d.name || "").trim(), email = (d.email || "").trim(), message = (d.message || "").trim();
    if (!nameV || !message) return say("Please add your name and a message.", "err");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say("That email doesn't look right.", "err");
    if (d.website) { form.reset(); return say("Thanks! Your message is on its way.", "ok"); } // bot trap
    const to = ($("#contactEmail").getAttribute("href") || "").replace(/^mailto:/, "");
    if (!API) {
      location.href = `mailto:${to}?subject=${encodeURIComponent(`Hello from ${nameV}`)}&body=${encodeURIComponent(`${message}\n\n${nameV} (${email})`)}`;
      return;
    }
    const btn = $(".cform__send", form);
    btn.disabled = true; say("Sending…");
    try {
      const r = await api("messages", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ name: nameV, email, body: message }) });
      if (!r.ok) throw new Error(r.status);
      form.reset(); say("Thanks! Your message is on its way. I'll get back to you soon.", "ok");
    } catch {
      say(`Couldn't send right now. Please email ${to} instead.`, "err");
    } finally { btn.disabled = false; }
  });
})();
