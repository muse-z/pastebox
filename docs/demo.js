// The hero's working panel: ↑↓ select, ←→ switch tabs, ↩ pastes into the note.
(function () {
  var APPS = {
    chrome: ["C", "#4285f4"], slack: ["S", "#611f69"], code: ["V", "#0a7acc"],
    notes: ["N", "#e0a800"], finder: ["F", "#1e88e5"], mail: ["M", "#3b82f6"],
  };
  var CLIPS = [
    { app: "slack", text: "周五前把 1.2 的发布说明发出来", time: "刚刚", tabs: ["all", "work"] },
    { app: "chrome", text: "https://github.com/muse-z/pastebox", time: "2 分钟", tabs: ["all", "fav"], fav: true },
    { app: "finder", image: true, text: "截屏 2026-12-09 10.24.png", time: "5 分钟", tabs: ["all"] },
    { app: "code", text: "git commit -m \"Fix the panel position\"", time: "12 分钟", tabs: ["all", "work"] },
    { app: "mail", text: "谢谢，我看完回复你。", time: "1 小时", tabs: ["all", "fav"], fav: true },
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
    if (list.length === 0) { rowsEl.innerHTML = '<li class="empty">这里还是空的</li>'; return; }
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
    var text = c.image ? "[图片] " : c.text;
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
        b.textContent = "已复制";
        setTimeout(function () { b.textContent = "复制"; }, 1500);
      });
    });
  });
})();
