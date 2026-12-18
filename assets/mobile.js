/**
 * 《智联物界 · 强国新质》专属手机扫码互动端引擎（mobile.html）
 * 支持：掌上迷你物理仿真 + 局域网遥控大屏 + 滑动算账 + 3D翻牌快测投票 + 青年海报保存
 */
(function () {
  "use strict";
  const D = window.APP_DATA;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  const st = {
    tab: "sim",
    scIdx: 0,
    legacy: false,
    pledgeIdx: 0,
    name: "北邮新质青年",
    college: D.buptColleges[0],
    serial: "BUPT-" + String(Math.floor(1000 + Math.random() * 9000)),
    votes: Object.fromEntries(D.pollTopics.map((t) => [t.id, t.seed])),
    hasVoted: false,
    lanLive: false
  };

  function toast(msg) {
    const el = $("#mpToast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2000);
  }

  function sendRemoteCmd(payload) {
    if (!st.lanLive) return;
    fetch("/api/cmd", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).catch(() => {});
  }

  // 1. 底部导航切换
  function initTabs() {
    $$(".mp-tab").forEach((b) => {
      b.addEventListener("click", () => {
        st.tab = b.dataset.tab;
        $$(".mp-tab").forEach((x) => x.classList.toggle("active", x.dataset.tab === st.tab));
        $$(".mp-panel").forEach((p) => p.classList.toggle("active", p.id === `mp-${st.tab}`));
        if (st.tab === "card") renderPoster();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  }

  // 2. 迷你 60fps 物理仿真画布
  const sim = { rx: 56, ry: 118, vx: 0, vy: 0, lx: 56, ly: 145, lBlocked: false, tx: 292, ty: 78, hazards: [], trail: [], alert: 0, tick: 0 };

  function initMiniSim() {
    $("#mpScGrid").innerHTML = D.simScenarios
      .map((sc, i) => `
        <button class="mp-sc-btn ${i === 0 ? "active" : ""}" data-si="${i}">
          <span>${sc.icon}</span>
          <div><strong>${sc.shortName}</strong><em>${sc.theoryTag.split(" · ")[0]}</em></div>
        </button>`)
      .join("");

    $$(".mp-sc-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = Number(b.dataset.si);
        selectSc(idx);
        sendRemoteCmd({ type: "scenario", idx });
        toast(st.lanLive ? `已切换并同步至大屏：${D.simScenarios[idx].shortName}` : `已切换场景：${D.simScenarios[idx].shortName}`);
      });
    });

    $("#mpBtnDisturb").addEventListener("click", () => {
      const mx = sim.rx + (sim.tx - sim.rx) * 0.48;
      const my = sim.ry + (sim.ty - sim.ry) * 0.48;
      sim.hazards.push({ x: Math.max(95, Math.min(270, mx)), y: Math.max(52, Math.min(185, my)), r: 22 });
      if (sim.hazards.length > 2) sim.hazards.shift();
      sim.alert = 60;
      $("#mpSimStatus").textContent = "⚠ 触发北邮AI安全护栏，自主绕障中";
      sendRemoteCmd({ type: "disturb" });
      toast(st.lanLive ? "⚡ 干扰已同步投放至讲台大屏！" : "⚡ 已投放干扰，观察自主绕障");
    });

    $("#mpBtnLegacy").addEventListener("click", () => {
      st.legacy = !st.legacy;
      $("#mpBtnLegacy").classList.toggle("active", st.legacy);
      sim.lx = 56; sim.ly = 148; sim.lBlocked = false;
      sendRemoteCmd({ type: "legacy" });
      toast(st.legacy ? "已开启传统刚性机对比" : "已关闭对比");
    });

    $("#mpSimCanvas").addEventListener("click", (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      sim.tx = Math.max(30, Math.min(330, ((e.clientX - rect.left) / rect.width) * 360));
      sim.ty = Math.max(36, Math.min(200, ((e.clientY - rect.top) / rect.height) * 230));
      sim.lBlocked = false;
      $("#mpSimStatus").textContent = "收到触屏新坐标，实时重规划轨迹";
    });

    selectSc(0);
    requestAnimationFrame(loopMiniSim);
  }

  function selectSc(idx) {
    st.scIdx = idx;
    const sc = D.simScenarios[idx];
    $$(".mp-sc-btn").forEach((b) => b.classList.toggle("active", Number(b.dataset.si) === idx));
    $("#mpTheoryBadge").textContent = sc.theoryTag;
    $("#mpSimStatus").textContent = `${sc.name} · 实训运行中`;
    $("#mpLabTitle").textContent = sc.buptLab.title;
    $("#mpLabDetail").textContent = sc.buptLab.detail;
    $("#mpLabChallenge").textContent = sc.buptLab.challenge;
    sim.rx = 56; sim.ry = 118; sim.lx = 56; sim.ly = 148; sim.lBlocked = false;
    sim.tx = 290; sim.ty = 74; sim.hazards = []; sim.trail = [];
  }

  function loopMiniSim() {
    sim.tick++;
    if (st.tab === "sim") {
      const dx = sim.tx - sim.rx, dy = sim.ty - sim.ry;
      const dist = Math.hypot(dx, dy);
      if (sim.alert > 0) sim.alert--;
      if (dist < 12) {
        sim.tx = sim.tx > 200 ? 70 : 292;
        sim.ty = sim.ty > 120 ? 68 : 172;
        sim.lBlocked = false;
      } else {
        let fx = (dx / dist) * 1.9, fy = (dy / dist) * 1.9;
        // 中央静态障碍
        const ox = sim.rx - 180, oy = sim.ry - 118, od = Math.hypot(ox, oy) || 1;
        if (od < 46) { fx += (ox / od) * 3.8 - (oy / od) * 2.1; fy += (oy / od) * 3.8 + (ox / od) * 2.1; }
        for (const h of sim.hazards) {
          const hx = sim.rx - h.x, hy = sim.ry - h.y, hd = Math.hypot(hx, hy) || 1;
          if (hd < h.r + 24) {
            sim.alert = Math.max(sim.alert, 16);
            fx += (hx / hd) * 5.0 - (hy / hd) * 3.0;
            fy += (hy / hd) * 5.0 + (hx / hd) * 3.0;
          }
        }
        sim.vx = sim.vx * 0.78 + fx * 0.22;
        sim.vy = sim.vy * 0.78 + fy * 0.22;
        sim.rx = Math.max(18, Math.min(342, sim.rx + sim.vx));
        sim.ry = Math.max(30, Math.min(212, sim.ry + sim.vy));
        if (sim.tick % 3 === 0) { sim.trail.push([sim.rx, sim.ry]); if (sim.trail.length > 48) sim.trail.shift(); }
      }
      if (st.legacy && !sim.lBlocked) {
        const ldx = sim.tx - sim.lx, ldy = sim.ty - sim.ly, ld = Math.hypot(ldx, ldy) || 1;
        const nx = sim.lx + (ldx / ld) * 1.4, ny = sim.ly + (ldy / ld) * 1.4;
        let hit = Math.hypot(nx - 180, ny - 118) < 28;
        for (const h of sim.hazards) if (Math.hypot(nx - h.x, ny - h.y) < h.r + 10) hit = true;
        if (hit) sim.lBlocked = true; else { sim.lx = nx; sim.ly = ny; }
      }
      drawMiniSim();
    }
    requestAnimationFrame(loopMiniSim);
  }

  function drawMiniSim() {
    const c = $("#mpSimCanvas");
    const ctx = c.getContext("2d");
    const sc = D.simScenarios[st.scIdx];
    ctx.fillStyle = "#071222"; ctx.fillRect(0, 0, 360, 230);
    ctx.strokeStyle = "rgba(88,156,224,0.1)";
    for (let x = 0; x < 360; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 230); ctx.stroke(); }
    for (let y = 0; y < 230; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(360, y); ctx.stroke(); }

    // 静态工位障碍
    ctx.fillStyle = "rgba(32,60,96,0.9)"; ctx.fillRect(156, 102, 48, 32);
    ctx.strokeStyle = "#5282B4"; ctx.strokeRect(156, 102, 48, 32);
    ctx.fillStyle = "#CBE0F5"; ctx.font = 'bold 9.5px "Microsoft YaHei"'; ctx.textAlign = "center";
    ctx.fillText("现场工位", 180, 121);

    // 目标点
    ctx.beginPath(); ctx.arc(sim.tx, sim.ty, 11, 0, Math.PI * 2);
    ctx.strokeStyle = "#2EE6D6"; ctx.lineWidth = 2; ctx.stroke();

    // 突发障碍
    for (const h of sim.hazards) {
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(200,29,37,0.28)"; ctx.fill();
      ctx.strokeStyle = "#FF5A5F"; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = "#FFB4B8"; ctx.fillText("⚡干扰", h.x, h.y + 3);
    }

    // 尾迹
    if (sim.trail.length > 2) {
      ctx.beginPath(); ctx.moveTo(sim.trail[0][0], sim.trail[0][1]);
      for (const [tx, ty] of sim.trail) ctx.lineTo(tx, ty);
      ctx.strokeStyle = "rgba(46,230,214,0.65)"; ctx.lineWidth = 2; ctx.stroke();
    }

    // 传统刚性机
    if (st.legacy) {
      ctx.fillStyle = sim.lBlocked ? "#64748B" : "#94A3B8";
      ctx.fillRect(sim.lx - 8, sim.ly - 8, 16, 16);
      ctx.fillStyle = sim.lBlocked ? "#FF7B82" : "#CBD5E1";
      ctx.fillText(sim.lBlocked ? "❌传统停机" : "传统机", sim.lx, sim.ly - 12);
    }

    // 具身机器人
    ctx.beginPath(); ctx.arc(sim.rx, sim.ry, 11, 0, Math.PI * 2);
    ctx.fillStyle = sim.alert > 0 ? "#C81D25" : sc.color; ctx.fill();
    ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#FFFFFF"; ctx.fillText(sim.alert > 0 ? "🛡️绕障" : "具身AI", sim.rx, sim.ry - 15);
    ctx.textAlign = "left";
  }

  // 3. 滑动算账
  function initRoi() {
    const slL = $("#mpSlLocal"), slV = $("#mpSlVol"), slD = $("#mpSlData");
    const calc = () => {
      const loc = Number(slL.value), vol = Number(slV.value), dat = Number(slD.value);
      $("#mpLblLocal").textContent = `${loc}%`;
      $("#mpLblVol").textContent = `${vol} 万台`;
      $("#mpLblData").textContent = `${dat} 万条`;

      const eco = D.computeEconomics(loc, vol, dat);
      const cost = eco.totalCost, drop = eco.dropPct, gen = eco.genRate, roi = eco.roiYears;

      $("#mpCostVal").textContent = `¥ ${cost.toFixed(1)} 万`;
      $("#mpCostDrop").textContent = `较海外低约 ${drop}%`;
      $("#mpRoiVal").textContent = `${roi.toFixed(1)} 年`;
      $("#mpGenVal").textContent = `泛化成功率 ${gen}%`;

      $("#mpUnlockGrid").innerHTML = eco.unlocks
        .map((u) => {
          const ok = cost <= u.threshold;
          return `<div class="mp-ul-item ${ok ? "ok" : ""}"><strong>${ok ? "✓ " : "🔒 "}${u.name}</strong><span>${ok ? "已达商用临界点" : u.desc}</span></div>`;
        })
        .join("");
    };
    [slL, slV, slD].forEach((s) => s.addEventListener("input", () => {
      $$(".mp-pre-btn").forEach((b) => b.classList.remove("active"));
      calc();
    }));

    const pre = { "2025": [52, 2, 30], "2026": [62, 10, 120], "2030": [88, 38, 420] };
    $$(".mp-pre-btn").forEach((b) => b.addEventListener("click", () => {
      $$(".mp-pre-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      const [a, c, d] = pre[b.dataset.pre];
      slL.value = a; slV.value = c; slD.value = d;
      calc();
    }));

    $("#mpQuotesList").innerHTML = D.handyQuotes
      .map((q) => `<div class="mp-q-item" data-txt="${q.text}"><strong>📰 人民日报 · ${q.tag}</strong>“${q.text}”</div>`)
      .join("");
    $$(".mp-q-item").forEach((el) => el.addEventListener("click", () => {
      navigator.clipboard?.writeText(el.dataset.txt).then(() => toast("已复制金句"), () => toast("已选中金句"));
    }));
    calc();
  }

  // 4. 投票 + 翻牌快测
  function initQuizAndPoll() {
    renderPoll();
    $("#mpQuizStack").innerHTML = D.quizCards
      .map((q) => `
        <div class="mp-flip">
          <div class="mp-flip-in">
            <div class="mp-face mp-front">
              <span>💡 权威解密 · 点击翻转</span>
              <strong>${q.frontQ}</strong>
              <span>👆 ${q.hint}</span>
            </div>
            <div class="mp-face mp-back">
              <strong>✓ ${q.answer}</strong>
              <p>${q.detail}</p>
            </div>
          </div>
        </div>`)
      .join("");
    $$(".mp-flip").forEach((f) => f.addEventListener("click", () => f.classList.toggle("flipped")));
  }

  function renderPoll() {
    const total = Object.values(st.votes).reduce((a, b) => a + b, 0);
    $("#mpPollList").innerHTML = D.pollTopics
      .map((t) => {
        const cnt = st.votes[t.id] || 0;
        const pct = total ? Math.round((cnt / total) * 100) : 0;
        return `
          <button class="mp-poll-btn" data-pid="${t.id}">
            <div class="mp-poll-top"><span>${t.label}</span><span>${pct}% (${cnt}票)</span></div>
            <div class="mp-poll-track"><div class="mp-poll-fill" style="width:${pct}%;background:${t.color}"></div></div>
          </button>`;
      })
      .join("");
    $$(".mp-poll-btn").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.pid;
      st.votes[id] = (st.votes[id] || 0) + 1;
      renderPoll();
      toast(st.lanLive ? "✓ 投票成功，已实时同步至讲台大屏！" : "✓ 投票已记录 +1");
      if (st.lanLive) {
        fetch("/api/vote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topicId: id })
        }).catch(() => {});
      }
    }));
  }

  // 5. 青年海报生成
  function initPoster() {
    const sel = $("#mpSelectCollege");
    sel.innerHTML = D.buptColleges.map((c) => `<option value="${c}">${c}</option>`).join("");
    $("#mpPledgeList").innerHTML = D.youthPledges
      .map((p, i) => `<button type="button" class="mp-pl-opt ${i === 0 ? "active" : ""}" data-pi="${i}"><strong>${p.label}</strong><span>${p.tagline}</span></button>`)
      .join("");

    $("#mpInputName").addEventListener("input", (e) => { st.name = e.target.value.trim() || "北邮新质青年"; renderPoster(); });
    sel.addEventListener("change", (e) => { st.college = e.target.value; renderPoster(); });
    $$(".mp-pl-opt").forEach((b) => b.addEventListener("click", () => {
      st.pledgeIdx = Number(b.dataset.pi);
      $$(".mp-pl-opt").forEach((x) => x.classList.toggle("active", Number(x.dataset.pi) === st.pledgeIdx));
      renderPoster();
    }));

    $("#mpBtnSaveCard").addEventListener("click", () => {
      renderPoster();
      const a = document.createElement("a");
      a.download = `北邮青年践行海报_${st.name}.png`;
      a.href = $("#mpPosterCanvas").toDataURL("image/png");
      a.click();
      toast("✓ 高清海报已导出");
    });
    renderPoster();
  }

  function wrap(ctx, txt, x, y, mw, lh) {
    let l = "", cy = y;
    for (const ch of txt) {
      if (ctx.measureText(l + ch).width > mw && l) { ctx.fillText(l, x, cy); l = ch; cy += lh; }
      else l += ch;
    }
    if (l) { ctx.fillText(l, x, cy); cy += lh; }
    return cy;
  }

  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function renderPoster() {
    const c = $("#mpPosterCanvas");
    const ctx = c.getContext("2d");
    const W = 900, H = 1320, pl = D.youthPledges[st.pledgeIdx];
    ctx.fillStyle = "#FAFBFD"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#C81D25"; ctx.fillRect(0, 0, 290, 16);
    ctx.fillStyle = "#12233E"; ctx.fillRect(290, 0, 610, 16);

    const g = ctx.createLinearGradient(0, 16, W, 380);
    g.addColorStop(0, "#12233E"); g.addColorStop(1, "#1B4965");
    ctx.fillStyle = g; ctx.fillRect(0, 16, W, 354);

    rrect(ctx, 64, 62, 340, 44, 22); ctx.fillStyle = pl.accent; ctx.fill();
    ctx.fillStyle = "#FFFFFF"; ctx.font = 'bold 22px "Microsoft YaHei"'; ctx.fillText("北京邮电大学 · 思政实践留念", 88, 92);
    ctx.font = 'bold 54px "Microsoft YaHei"'; ctx.fillText("智联物界 · 强国新质", 64, 182);
    ctx.fillStyle = "#F0B95B"; ctx.font = 'bold 30px "Microsoft YaHei"'; ctx.fillText("中国式现代化 × 具身智能青年践行卡", 64, 240);
    ctx.fillStyle = "rgba(220,234,248,0.9)"; ctx.font = '22px "Microsoft YaHei"'; ctx.fillText("以信息科技赋能新质生产力 · 助力科技自立自强", 64, 304);

    rrect(ctx, 56, 412, W - 112, 430, 26); ctx.fillStyle = "#FFFFFF"; ctx.fill();
    ctx.strokeStyle = "#DCE4EE"; ctx.lineWidth = 2; ctx.stroke();
    rrect(ctx, 56, 412, 14, 430, 6); ctx.fillStyle = pl.accent; ctx.fill();

    ctx.fillStyle = pl.accent; ctx.font = 'bold 24px "Microsoft YaHei"'; ctx.fillText("我的新质生产力践行方向", 104, 474);
    ctx.fillStyle = "#12233E"; ctx.font = 'bold 38px "Microsoft YaHei"'; ctx.fillText(pl.label, 104, 538);
    ctx.fillStyle = "#334155"; ctx.font = '27px "Microsoft YaHei"';
    const ny = wrap(ctx, pl.tagline, 104, 608, W - 208, 44);
    rrect(ctx, 100, Math.max(ny + 20, 700), W - 200, 112, 16); ctx.fillStyle = "#FDF3F3"; ctx.fill();
    ctx.fillStyle = "#C81D25"; ctx.font = 'bold 22px "Microsoft YaHei"';
    wrap(ctx, pl.quote, 126, Math.max(ny + 62, 742), W - 252, 34);

    const kpis = [["3.93万亿", "全国R&D经费"], ["≈ 66.7%", "全球机器人专利"], ["全球第 3", "机器人密度"], ["1万亿+", "2035远景"]];
    const bw = (W - 112 - 36) / 4;
    kpis.forEach(([v, l], i) => {
      const bx = 56 + i * (bw + 12);
      rrect(ctx, bx, 878, bw, 120, 16); ctx.fillStyle = "#F2F6FA"; ctx.fill();
      ctx.textAlign = "center"; ctx.fillStyle = i === 1 ? "#C81D25" : "#12233E"; ctx.font = 'bold 30px "Microsoft YaHei"';
      ctx.fillText(v, bx + bw / 2, 932);
      ctx.fillStyle = "#64748B"; ctx.font = 'bold 19px "Microsoft YaHei"'; ctx.fillText(l, bx + bw / 2, 974);
    });
    ctx.textAlign = "left";

    rrect(ctx, 56, 1034, W - 112, 220, 22); ctx.fillStyle = "#12233E"; ctx.fill();
    ctx.fillStyle = "#94A3B8"; ctx.font = '22px "Microsoft YaHei"'; ctx.fillText("践行青年署名", 96, 1090);
    ctx.fillStyle = "#FFFFFF"; ctx.font = 'bold 42px "Microsoft YaHei"'; ctx.fillText(st.name, 96, 1148);
    ctx.fillStyle = "#F0B95B"; ctx.font = 'bold 24px "Microsoft YaHei"'; ctx.fillText(st.college, 96, 1196);
    rrect(ctx, W - 262, 1084, 170, 118, 16); ctx.strokeStyle = "rgba(240,185,91,0.7)"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.textAlign = "center"; ctx.fillStyle = "#F0B95B"; ctx.font = 'bold 20px "Microsoft YaHei"'; ctx.fillText("新质实践编码", W - 177, 1126);
    ctx.fillStyle = "#FFFFFF"; ctx.font = 'bold 26px "Segoe UI"'; ctx.fillText(st.serial, W - 177, 1172);
    ctx.textAlign = "left";
  }

  // 探测双屏局域网联动
  function probeLan() {
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    fetch("/api/state")
      .then((r) => (r.ok ? r.json() : null))
      .then((srv) => {
        if (!srv) return;
        st.lanLive = true;
        $("#mpLiveChip").textContent = "● 大屏已联动";
        if (srv.votes) { st.votes = { ...st.votes, ...srv.votes }; renderPoll(); }
      })
      .catch(() => {});
  }

  document.addEventListener("DOMContentLoaded", () => {
    initTabs();
    initMiniSim();
    initRoi();
    initQuizAndPoll();
    initPoster();
    probeLan();
  });
})();
