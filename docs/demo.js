// The hero's working panel: ↑↓ select, ←→ switch tabs, ↩ pastes into the note.
(function () {
  var APPS = {
    chrome: ["C", "#4285f4"], slack: ["S", "#611f69"], code: ["V", "#0a7acc"],
    notes: ["N", "#e0a800"], finder: ["F", "#1e88e5"], mail: ["M", "#3b82f6"],
  };
  var STRINGS = {
    zh: { empty: "这里还是空的", image: "[图片] ", copy: "复制", copied: "已复制",
          clips: ["周五前把 1.2 的发布说明发出来", "截屏 2026-12-09 10.24.png", "谢谢，我看完回复你。"],
          times: ["刚刚", "2 分钟", "5 分钟", "12 分钟", "1 小时"] },
    en: { empty: "Nothing here yet", image: "[Image] ", copy: "Copy", copied: "Copied",
          clips: ["Send the 1.2 release notes by Friday", "Screenshot 2026-12-09 at 10.24.png", "Thanks, I'll reply once I've read it."],
          times: ["now", "2 min", "5 min", "12 min", "1 h"] },
    ja: { empty: "まだ何もありません", image: "[画像] ", copy: "コピー", copied: "コピーしました",
          clips: ["金曜までに 1.2 のリリースノートを送る", "スクリーンショット 2026-12-09 10.24.png", "ありがとうございます。読んだら返信します。"],
          times: ["たった今", "2 分前", "5 分前", "12 分前", "1 時間前"] },
    ko: { empty: "아직 비어 있습니다", image: "[이미지] ", copy: "복사", copied: "복사됨",
          clips: ["금요일까지 1.2 릴리스 노트 보내기", "스크린샷 2026-12-09 10.24.png", "감사합니다. 읽어 보고 답장드릴게요."],
          times: ["방금", "2분 전", "5분 전", "12분 전", "1시간 전"] },
  };
  var T = STRINGS[document.documentElement.lang.slice(0, 2)] || STRINGS.zh;
  var CLIPS = [
    { app: "slack", text: T.clips[0], time: T.times[0], tabs: ["all", "work"] },
    { app: "chrome", text: "https://github.com/muse-z/pastebox", time: T.times[1], tabs: ["all", "fav"], fav: true },
    { app: "finder", image: true, text: T.clips[1], time: T.times[2], tabs: ["all"] },
    { app: "code", text: "git commit -m \"Fix the panel position\"", time: T.times[3], tabs: ["all", "work"] },
    { app: "mail", text: T.clips[2], time: T.times[4], tabs: ["all", "fav"], fav: true },
  ];
  var TABS = ["all", "fav", "work"];

  var panel = document.getElementById("panel");
  var rowsEl = document.getElementById("rows");
  var out = document.getElementById("out");
  var tabEls = panel.querySelectorAll(".tab");
  var tab = "all", sel = 0, typing = null;

  function visible() { return CLIPS.filter(function (c) { return c.tabs.indexOf(tab) >= 0; }); }

  function render() {
    var list = visible();
    if (sel >= list.length) sel = list.length - 1;
    tabEls.forEach(function (t) { t.classList.toggle("on", t.dataset.tab === tab); });
    rowsEl.innerHTML = "";
    if (list.length === 0) { rowsEl.innerHTML = '<li class="empty">' + T.empty + "</li>"; return; }
    list.forEach(function (c, i) {
      var li = document.createElement("li");
      li.className = "row" + (i === sel ? " on" : "");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", i === sel ? "true" : "false");
      var a = APPS[c.app];
      li.innerHTML = '<span class="app" style="background:' + a[1] + '">' + a[0] + "</span>" +
        (c.image ? '<span class="thumb"></span><span class="t" style="color:var(--muted);font-size:11px">' + c.text + "</span>"
                 : '<span class="t"></span>') +
        (c.fav ? '<span class="star">★</span>' : "") + '<span class="time">' + c.time + "</span>";
      if (!c.image) li.querySelector(".t").textContent = c.text;
      li.addEventListener("click", function () { sel = i; render(); paste(); });
      rowsEl.appendChild(li);
    });
  }

  function move(d) { var n = visible().length; if (n) { sel = (sel + d + n) % n; render(); } }
  function switchTab(d) { tab = TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]; sel = 0; render(); }

  function paste() {
    var c = visible()[sel];
    if (!c) return;
    var text = c.image ? T.image : c.text;
    clearInterval(typing);
    // The panel closes, the text lands in the note, then the panel comes back for another try.
    panel.classList.add("closed");
    setTimeout(function () {
      out.textContent = (out.textContent ? out.textContent + "\n" : "") + text;
      var p = out.parentNode; p.classList.remove("flash"); void p.offsetWidth; p.classList.add("flash");
      setTimeout(function () { panel.classList.remove("closed"); }, 700);
    }, 220);
  }

  panel.addEventListener("keydown", function (e) {
    var k = e.key;
    if (k === "ArrowDown") move(1);
    else if (k === "ArrowUp") move(-1);
    else if (k === "ArrowRight") switchTab(1);
    else if (k === "ArrowLeft") switchTab(-1);
    else if (k === "Enter") paste();
    else return;
    e.preventDefault();
  });
  tabEls.forEach(function (t) {
    t.addEventListener("click", function () { tab = t.dataset.tab; sel = 0; render(); panel.focus(); });
  });

  render();

  // One short opening: select the second row and paste it, unless the visitor prefers less motion.
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var touched = false;
    panel.addEventListener("pointerdown", function () { touched = true; });
    panel.addEventListener("keydown", function () { touched = true; });
    setTimeout(function () { if (!touched) move(1); }, 1200);
    setTimeout(function () { if (!touched) paste(); }, 2000);
  }

  // Copy buttons in the install steps.
  document.querySelectorAll(".copy").forEach(function (b) {
    b.addEventListener("click", function () {
      navigator.clipboard.writeText(b.dataset.copy).then(function () {
        b.textContent = T.copied;
        setTimeout(function () { b.textContent = T.copy; }, 1500);
      });
    });
  });
})();

// The download button: straight to the latest release's archive, found through GitHub's API.
// If that fails (offline, rate limit), it keeps pointing at the Releases page.
(function () {
  var btn = document.getElementById("download");
  if (!btn || !window.fetch) return;
  fetch("https://api.github.com/repos/muse-z/pastebox/releases/latest")
    .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
    .then(function (rel) {
      var asset = (rel.assets || []).filter(function (a) { return /macos-aarch64\.tar\.gz$/.test(a.name); })[0];
      if (!asset) return;
      btn.href = asset.browser_download_url;
      btn.setAttribute("download", "");
      var v = document.getElementById("version");
      if (v) v.textContent = btn.dataset.version.replace("{v}", rel.tag_name.replace(/^v/, "")) + " · ";
    })
    .catch(function () {});
})();
