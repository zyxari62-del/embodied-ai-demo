/**
 * 《智联物界 · 强国新质》大屏交互沙盘主引擎 v2
 * 模块：
 *  1. 60fps 具身智能物理仿真画布（点击派任务 / 突发干扰避障 / 对比传统刚性机器人）
 *  2. 原生交互 SVG 权威图表引擎 + What-If 国产化降本与ROI实时推演器
 *  3. 四维理论动态罗盘 + 3D翻牌互动快测
 *  4. 离线真二维码生成（指向 mobile.html）+ PPT扫码贴纸导出 + 实时观点共振 + 北邮青年践行卡
 */

(function () {
  "use strict";
  const D = window.APP_DATA;
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const state = {
    activeTab: "sim",
    simIdx: 0,
    compareLegacy: false,
    autoMission: true,
    missionIdx: 0,
    completedCount: 0,
    avoidCount: 0,
    chartView: "rdAndAi",
    theoryIdx: 0,
    autoTheoryTimer: null,
    archiveIdx: 0,
    pledgeIdx: 0,
    userName: "北邮新质青年",
    userCollege: D.buptColleges[0],
    cardSerial: "BUPT-" + String(Math.floor(1000 + Math.random() * 9000)),
    pollCounts: Object.fromEntries(D.pollTopics.map((t) => [t.id, t.seed])),
    mobileUrl: "",
    lanConnected: false,
    lastRemoteCmdId: 0
  };

  function showToast(msg) {
    const el = $("#appToast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2400);
  }

  // =================================================================
  // 0. 导航、弹窗、全屏与可选局域网双屏同步
  // =================================================================
  function switchTab(tabId) {
    if (!["sim", "roi", "theory", "sync"].includes(tabId)) return;
    state.activeTab = tabId;
    $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${tabId}`));
    $$(".nav-btn, .m-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
    try { history.replaceState(null, "", `#${tabId}`); } catch (_) {}
    if (tabId === "sync") {
      renderPledgeCanvas();
      renderAllQrCodes();
    }
  }

  function initNav() {
    $$(".nav-btn, .m-tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
    const hash = window.location.hash.replace("#", "");
    if (["sim", "roi", "theory", "sync"].includes(hash)) switchTab(hash);

    $("#btnFullscreen").addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => showToast("可按 F11 切换浏览器全屏"));
      } else {
        document.exitFullscreen?.();
      }
    });

    $("#btnOpenQr").addEventListener("click", () => {
      renderAllQrCodes();
      $("#qrModal").classList.add("open");
      $("#qrModal").setAttribute("aria-hidden", "false");
    });
    $("#btnCloseQr").addEventListener("click", () => closeModal("#qrModal"));
    $("#qrModal").addEventListener("click", (e) => { if (e.target === $("#qrModal")) closeModal("#qrModal"); });

    $("#btnArchiveCharts").addEventListener("click", () => openArchiveModal(0));
    $("#btnCloseArchive").addEventListener("click", () => closeModal("#archiveModal"));
    $("#archiveModal").addEventListener("click", (e) => { if (e.target === $("#archiveModal")) closeModal("#archiveModal"); });
    $("#btnArchPrev").addEventListener("click", () => openArchiveModal(state.archiveIdx - 1));
    $("#btnArchNext").addEventListener("click", () => openArchiveModal(state.archiveIdx + 1));

    document.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
      if (e.key === "Escape") {
        closeModal("#qrModal");
        closeModal("#archiveModal");
      } else if ($("#archiveModal").classList.contains("open")) {
        if (e.key === "ArrowLeft") openArchiveModal(state.archiveIdx - 1);
        if (e.key === "ArrowRight") openArchiveModal(state.archiveIdx + 1);
      } else if (e.key === "f" || e.key === "F") {
        $("#btnFullscreen").click();
      } else if (state.activeTab === "sim" && ["1", "2", "3", "4"].includes(e.key)) {
        loadSimScenario(Number(e.key) - 1);
      }
    });
  }

  function closeModal(sel) {
    const el = $(sel);
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
  }

  function openArchiveModal(idx) {
    state.archiveIdx = (idx + D.archiveCharts.length) % D.archiveCharts.length;
    const item = D.archiveCharts[state.archiveIdx];
    $("#archCode").textContent = item.code;
    $("#archTitle").textContent = item.title;
    $("#archImg").src = item.file;
    $("#archSource").textContent = `权威来源：${item.source}`;
    $("#archivePills").innerHTML = D.archiveCharts
      .map((c, i) => `<button class="arch-pill ${i === state.archiveIdx ? "active" : ""}" data-ai="${i}">${c.code} · ${c.title.slice(0, 8)}…</button>`)
      .join("");
    $$(".arch-pill").forEach((p) => p.addEventListener("click", () => openArchiveModal(Number(p.dataset.ai))));
    $("#archiveModal").classList.add("open");
    $("#archiveModal").setAttribute("aria-hidden", "false");
  }

  // =================================================================
  // 1. TAB 1：60fps 具身智能物理仿真指挥画布
  // =================================================================
  const sim = {
    robot: { x: 115, y: 210, vx: 0, vy: 0, angle: 0, radarR: 18, alertTimer: 0 },
    legacy: { x: 115, y: 248, blocked: false },
    target: { x: 525, y: 125, label: "柔性装配电池包", custom: false },
    obstacles: [],
    hazards: [],
    trail: [],
    packets: [],
    pulses: [],
    dwellTimer: 0,
    phase: "navigating", // navigating | working
    workProg: 0,
    tick: 0
  };

  function initSimTab() {
    $("#simScenarioTabs").innerHTML = D.simScenarios
      .map((sc, i) => `
        <button class="sc-chip ${i === 0 ? "active" : ""}" data-sidx="${i}">
          <span class="sc-chip-ico">${sc.icon}</span>
          <div>
            <div class="sc-chip-name">${sc.name}</div>
            <span class="sc-chip-sub">${sc.theoryTag}</span>
          </div>
        </button>`)
      .join("");

    $$(".sc-chip").forEach((b) => b.addEventListener("click", () => loadSimScenario(Number(b.dataset.sidx))));

    $("#btnInjectDisturb").addEventListener("click", injectDisturbance);
    $("#btnCompareLegacy").addEventListener("click", () => {
      state.compareLegacy = !state.compareLegacy;
      $("#btnCompareLegacy").classList.toggle("active", state.compareLegacy);
      const sc = D.simScenarios[state.simIdx];
      sim.legacy = { x: sc.robotStart.x, y: sc.robotStart.y + 38, blocked: false };
      showToast(state.compareLegacy ? "已开启对比：灰色传统刚性机遇障将直接停机" : "已关闭对比模式");
    });
    $("#btnResetSim").addEventListener("click", () => {
      sim.hazards = [];
      loadSimScenario(state.simIdx);
      showToast("仿真场景障碍物与轨迹已重置");
    });
    $("#btnAutoMission").addEventListener("click", () => {
      state.autoMission = !state.autoMission;
      $("#btnAutoMission").classList.toggle("active", state.autoMission);
      $("#btnAutoMission").textContent = state.autoMission ? "⏸ 暂停巡航" : "▶ 自动巡航";
    });

    // 点击画布任意点派发新任务
    const canvas = $("#simCanvas");
    canvas.addEventListener("click", (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
      setCustomTarget(Math.max(50, Math.min(canvas.width - 50, x)), Math.max(70, Math.min(canvas.height - 40, y)));
    });

    loadSimScenario(0);
    requestAnimationFrame(simLoop);
  }

  function loadSimScenario(idx) {
    state.simIdx = idx;
    state.missionIdx = 0;
    const sc = D.simScenarios[idx];

    $$(".sc-chip").forEach((b) => b.classList.toggle("active", Number(b.dataset.sidx) === idx));
    $("#simTheoryTag").textContent = sc.theoryTag;
    $("#teleBrain").textContent = sc.telemetry.brain;
    $("#teleLatency").textContent = sc.telemetry.latency;
    $("#telePrecision").textContent = sc.telemetry.precision;
    $("#teleBackflow").textContent = sc.telemetry.dataBackflow;
    $("#simLabTitle").textContent = sc.buptLab.title;
    $("#simLabDept").textContent = sc.buptLab.dept;
    $("#simLabDetail").textContent = sc.buptLab.detail;
    $("#simLabChallenge").textContent = sc.buptLab.challenge;

    $("#simMissionBtns").innerHTML = sc.missions
      .map((m, i) => `<button class="ms-btn ${i === 0 ? "active" : ""}" data-midx="${i}">🎯 ${m.label}</button>`)
      .join("");
    $$(".ms-btn").forEach((b) => b.addEventListener("click", () => dispatchMission(Number(b.dataset.midx))));

    const scaleY = 372 / 410;
    sim.obstacles = sc.defaultObstacles.map((o) => ({ ...o, y: Math.round(o.y * scaleY) }));
    sim.hazards = [];
    sim.robot.x = sc.robotStart.x;
    sim.robot.y = Math.round(sc.robotStart.y * scaleY);
    sim.robot.vx = 0;
    sim.robot.vy = 0;
    sim.legacy = { x: sc.robotStart.x, y: Math.round(sc.robotStart.y * scaleY) + 34, blocked: false };
    sim.trail = [];
    dispatchMission(0);
  }

  function dispatchMission(mIdx) {
    state.missionIdx = mIdx;
    const sc = D.simScenarios[state.simIdx];
    const m = sc.missions[mIdx];
    const scaleY = 372 / 410;
    $$(".ms-btn").forEach((b) => b.classList.toggle("active", Number(b.dataset.midx) === mIdx));
    sim.target = { x: m.target.x, y: Math.round(m.target.y * scaleY), label: m.label, custom: false };
    sim.phase = "navigating";
    sim.workProg = 0;
    sim.legacy.blocked = false;
    $("#simStatusLabel").textContent = `执行任务：${m.label} — ${m.desc}`;
    spawnDataPacket("down");
  }

  function setCustomTarget(x, y) {
    $$(".ms-btn").forEach((b) => b.classList.remove("active"));
    sim.target = { x, y, label: "自定义指令点", custom: true };
    sim.phase = "navigating";
    sim.workProg = 0;
    sim.legacy.blocked = false;
    $("#simStatusLabel").textContent = `收到人工点击指令：具身大脑实时规划赴 (${Math.round(x)}, ${Math.round(y)})`;
    sim.pulses.push({ x, y, r: 8, maxR: 42, color: "#2EE6D6", alpha: 0.95 });
    spawnDataPacket("down");
  }

  function injectDisturbance() {
    const sc = D.simScenarios[state.simIdx];
    // 在机器人与目标中点前方精准投放一个动态障碍区
    const mx = sim.robot.x + (sim.target.x - sim.robot.x) * 0.48;
    const my = sim.robot.y + (sim.target.y - sim.robot.y) * 0.48;
    const hx = Math.max(150, Math.min(540, mx));
    const hy = Math.max(95, Math.min(330, my));
    sim.hazards.push({ x: hx, y: hy, r: 34, label: sc.disturbanceLabel.split(" / ")[0], age: 0 });
    if (sim.hazards.length > 3) sim.hazards.shift();
    sim.robot.alertTimer = 75;
    state.avoidCount++;
    updateTeleCounter();
    $("#simStatusLabel").textContent = `⚠ 安全围栏触发！检测到【${sc.disturbanceLabel}】，具身大脑毫秒级重规划绕障`;
    sim.pulses.push({ x: hx, y: hy, r: 10, maxR: 62, color: "#FF5A5F", alpha: 1 });
    showToast("⚡ 已注入突发干扰：具身智能体触发北邮安全护栏自主绕障");
  }

  function spawnDataPacket(dir) {
    sim.packets.push({
      dir, // "down" (大脑->机器人) | "up" (真机数据回流->大脑)
      t: 0,
      color: dir === "down" ? "#2EE6D6" : "#F5C36B"
    });
  }

  function updateTeleCounter() {
    $("#teleCounter").textContent = `${state.avoidCount} 次 / ${state.completedCount} 项`;
  }

  function simLoop() {
    sim.tick++;
    if (state.activeTab === "sim") {
      stepSimulation();
      drawSimulation();
    }
    requestAnimationFrame(simLoop);
  }

  function stepSimulation() {
    const r = sim.robot;
    const sc = D.simScenarios[state.simIdx];
    const dx = sim.target.x - r.x;
    const dy = sim.target.y - r.y;
    const dist = Math.hypot(dx, dy);

    if (r.alertTimer > 0) r.alertTimer--;
    r.radarR = 20 + ((sim.tick * 0.9) % 34);

    if (sim.phase === "navigating") {
      if (dist < 16) {
        sim.phase = "working";
        sim.workProg = 0;
        r.vx *= 0.2;
        r.vy *= 0.2;
        $("#simStatusLabel").textContent = `✓ 已抵达【${sim.target.label}】，灵巧手精准执行并回传真机数据…`;
      } else {
        // 目标吸引力 + 障碍/动态干扰切向排斥避障力
        let fx = (dx / dist) * 2.55;
        let fy = (dy / dist) * 2.55;

        // 静态矩形障碍排斥
        for (const o of sim.obstacles) {
          const cx = o.x + o.w / 2;
          const cy = o.y + o.h / 2;
          const rad = Math.max(o.w, o.h) * 0.56 + 24;
          const ox = r.x - cx;
          const oy = r.y - cy;
          const d = Math.hypot(ox, oy) || 1;
          if (d < rad + 26) {
            const strength = ((rad + 26 - d) / (rad + 26)) * 5.2;
            fx += (ox / d) * strength - (oy / d) * strength * 0.55;
            fy += (oy / d) * strength + (ox / d) * strength * 0.55;
          }
        }

        // 动态突发干扰区强排斥（触发安全围栏）
        for (const h of sim.hazards) {
          h.age++;
          const ox = r.x - h.x;
          const oy = r.y - h.y;
          const d = Math.hypot(ox, oy) || 1;
          const safeR = h.r + 34;
          if (d < safeR) {
            r.alertTimer = Math.max(r.alertTimer, 18);
            const strength = ((safeR - d) / safeR) * 7.4;
            fx += (ox / d) * strength - (oy / d) * strength * 0.72;
            fy += (oy / d) * strength + (ox / d) * strength * 0.72;
          }
        }

        r.vx = r.vx * 0.80 + fx * 0.20;
        r.vy = r.vy * 0.80 + fy * 0.20;
        const spd = Math.hypot(r.vx, r.vy);
        if (spd > 2.75) { r.vx = (r.vx / spd) * 2.75; r.vy = (r.vy / spd) * 2.75; }
        r.x = Math.max(32, Math.min(648, r.x + r.vx));
        r.y = Math.max(66, Math.min(342, r.y + r.vy));
        r.angle = Math.atan2(r.vy, r.vx);

        if (sim.tick % 3 === 0) {
          sim.trail.push({ x: r.x, y: r.y });
          if (sim.trail.length > 75) sim.trail.shift();
        }
      }
    } else if (sim.phase === "working") {
      sim.workProg += 0.016;
      if (sim.tick % 18 === 0) spawnDataPacket("up");
      if (sim.workProg >= 1) {
        state.completedCount++;
        updateTeleCounter();
        sim.pulses.push({ x: r.x, y: r.y, r: 10, maxR: 54, color: "#2EE6D6", alpha: 1 });
        spawnDataPacket("up");
        if (state.autoMission) {
          const nextIdx = (state.missionIdx + 1) % sc.missions.length;
          dispatchMission(nextIdx);
        } else {
          sim.phase = "idle";
          $("#simStatusLabel").textContent = `✓ 任务【${sim.target.label}】圆满完成！点击画布可派发下一指令`;
        }
      }
    }

    // 传统刚性机器人对比逻辑（只能死走直线，碰到任意障碍或干扰直接报错停机！）
    if (state.compareLegacy && !sim.legacy.blocked) {
      const l = sim.legacy;
      const ldx = sim.target.x - l.x;
      const ldy = sim.target.y - l.y;
      const ld = Math.hypot(ldx, ldy);
      if (ld > 18) {
        const nx = l.x + (ldx / ld) * 1.9;
        const ny = l.y + (ldy / ld) * 1.9;
        let hit = false;
        for (const o of sim.obstacles) {
          if (nx > o.x - 14 && nx < o.x + o.w + 14 && ny > o.y - 14 && ny < o.y + o.h + 14) hit = true;
        }
        for (const h of sim.hazards) {
          if (Math.hypot(nx - h.x, ny - h.y) < h.r + 16) hit = true;
        }
        if (hit) {
          l.blocked = true;
        } else {
          l.x = nx;
          l.y = ny;
        }
      }
    }

    // 更新遥测数据包与波纹
    sim.packets.forEach((p) => { p.t += 0.032; });
    sim.packets = sim.packets.filter((p) => p.t < 1);
    sim.pulses.forEach((p) => { p.r += 1.4; p.alpha *= 0.94; });
    sim.pulses = sim.pulses.filter((p) => p.alpha > 0.04);
  }

  function drawSimulation() {
    const canvas = $("#simCanvas");
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const sc = D.simScenarios[state.simIdx];

    // 1. 深空工程蓝图背景
    ctx.fillStyle = "#081426";
    ctx.fillRect(0, 0, W, H);

    // 细网格
    ctx.strokeStyle = "rgba(88, 156, 224, 0.09)";
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 34) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 34) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // 顶部数字世界大脑基站条
    ctx.fillStyle = "rgba(18, 41, 74, 0.90)";
    ctx.fillRect(14, 12, W - 28, 36);
    ctx.strokeStyle = "rgba(46, 230, 214, 0.35)";
    ctx.strokeRect(14, 12, W - 28, 36);
    ctx.fillStyle = "#2EE6D6";
    ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
    ctx.fillText("☁ 数字世界大脑 · 多模态VLA与北邮算力网络中枢", 26, 35);
    ctx.fillStyle = "#F5C36B";
    ctx.textAlign = "right";
    ctx.fillText(`当前场景：${sc.name}  |  物理世界实训在线`, W - 26, 35);
    ctx.textAlign = "left";

    // 绘制场景预设工位标记
    const scaleY = H / 410;
    sc.missions.forEach((m, i) => {
      const mx = m.target.x, my = Math.round(m.target.y * scaleY);
      const isActive = !sim.target.custom && state.missionIdx === i;
      ctx.beginPath();
      ctx.arc(mx, my, isActive ? 19 : 14, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? "rgba(200, 29, 37, 0.24)" : "rgba(88, 180, 255, 0.12)";
      ctx.fill();
      ctx.strokeStyle = isActive ? "#FF5A5F" : "rgba(88, 180, 255, 0.45)";
      ctx.lineWidth = isActive ? 2.2 : 1.3;
      ctx.stroke();

      ctx.fillStyle = isActive ? "#FFFFFF" : "#A9C5E3";
      ctx.font = 'bold 11px "Microsoft YaHei", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(m.label, mx, my + 30);
      ctx.textAlign = "left";
    });

    // 自定义目标点
    if (sim.target.custom) {
      ctx.beginPath();
      ctx.arc(sim.target.x, sim.target.y, 16, 0, Math.PI * 2);
      ctx.strokeStyle = "#2EE6D6";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.fillStyle = "#2EE6D6";
      ctx.font = 'bold 11px "Microsoft YaHei", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("人工指令目标", sim.target.x, sim.target.y + 28);
      ctx.textAlign = "left";
    }

    // 2. 静态障碍物
    for (const o of sim.obstacles) {
      ctx.fillStyle = "rgba(32, 60, 96, 0.88)";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = "#4D79A8";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = "#CBE0F5";
      ctx.font = 'bold 10.5px "Microsoft YaHei", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(o.label, o.x + o.w / 2, o.y + o.h / 2 + 4);
      ctx.textAlign = "left";
    }

    // 3. 动态突发干扰危险区
    for (const h of sim.hazards) {
      const pulse = 1 + Math.sin(sim.tick * 0.14) * 0.08;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r * pulse, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(200, 29, 37, 0.25)";
      ctx.fill();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "#FF5A5F";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#FFB4B8";
      ctx.font = 'bold 10.5px "Microsoft YaHei", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("⚡ " + h.label, h.x, h.y + 4);
      ctx.textAlign = "left";
    }

    // 4. 机器人历史轨迹（渐变荧光尾迹）
    if (sim.trail.length > 2) {
      ctx.beginPath();
      ctx.moveTo(sim.trail[0].x, sim.trail[0].y);
      for (let i = 1; i < sim.trail.length; i++) ctx.lineTo(sim.trail[i].x, sim.trail[i].y);
      ctx.strokeStyle = "rgba(46, 230, 214, 0.65)";
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    // 机器人与数字大脑的虚拟连接虚线 + 流动数据包
    const brainX = 160, brainY = 48;
    ctx.beginPath();
    ctx.setLineDash([4, 6]);
    ctx.moveTo(brainX, brainY);
    ctx.lineTo(sim.robot.x, sim.robot.y);
    ctx.strokeStyle = "rgba(46, 230, 214, 0.22)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);

    for (const p of sim.packets) {
      const t = p.dir === "down" ? p.t : 1 - p.t;
      const px = brainX + (sim.robot.x - brainX) * t;
      const py = brainY + (sim.robot.y - brainY) * t;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
    }

    // 波纹特效
    for (const pl of sim.pulses) {
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2);
      ctx.strokeStyle = pl.color;
      ctx.globalAlpha = pl.alpha;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 5. 若开启对比模式，绘制灰色传统刚性机器人
    if (state.compareLegacy) {
      const l = sim.legacy;
      ctx.beginPath();
      ctx.setLineDash([4, 4]);
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(sim.target.x, sim.target.y);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.4)";
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = l.blocked ? "#64748B" : "#94A3B8";
      ctx.fillRect(l.x - 11, l.y - 11, 22, 22);
      ctx.strokeStyle = l.blocked ? "#FF5A5F" : "#E2E8F0";
      ctx.lineWidth = 2;
      ctx.strokeRect(l.x - 11, l.y - 11, 22, 22);

      // 带高对比度深底胶囊框的标签，彻底杜绝与障碍物文字重叠
      const lTxt = l.blocked ? "❌ 传统刚性机受阻停机" : "传统固定程序机";
      ctx.font = 'bold 10.5px "Microsoft YaHei", sans-serif';
      const tw = ctx.measureText(lTxt).width + 14;
      const bx = Math.max(8, Math.min(W - tw - 8, l.x - tw / 2));
      const by = Math.max(54, l.y - 34);
      ctx.fillStyle = "rgba(8, 19, 35, 0.92)";
      ctx.fillRect(bx, by, tw, 19);
      ctx.strokeStyle = l.blocked ? "#FF5A5F" : "#94A3B8";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, by, tw, 19);
      ctx.textAlign = "center";
      ctx.fillStyle = l.blocked ? "#FF8A90" : "#E2E8F0";
      ctx.fillText(lTxt, bx + tw / 2, by + 13);
      ctx.textAlign = "left";
    }

    // 6. 主角：具身智能实体机器人（含多模态雷达扫描环 + 安全护栏环 + 作业进度圈）
    const r = sim.robot;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.radarR, 0, Math.PI * 2);
    ctx.strokeStyle = r.alertTimer > 0 ? "rgba(255, 90, 95, 0.55)" : "rgba(46, 230, 214, 0.28)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 机器人外圈与核心
    ctx.beginPath();
    ctx.arc(r.x, r.y, 15, 0, Math.PI * 2);
    ctx.fillStyle = r.alertTimer > 0 ? "#C81D25" : sc.color;
    ctx.fill();
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 朝向激光眼
    ctx.beginPath();
    ctx.arc(r.x + Math.cos(r.angle) * 7, r.y + Math.sin(r.angle) * 7, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = "#2EE6D6";
    ctx.fill();

    // 执行作业进度光环
    if (sim.phase === "working") {
      ctx.beginPath();
      ctx.arc(r.x, r.y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sim.workProg);
      ctx.strokeStyle = "#F5C36B";
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.font = 'bold 11px "Microsoft YaHei", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText(r.alertTimer > 0 ? "🛡️ 安全绕障中" : "具身智能体", r.x, r.y - 21);
    ctx.textAlign = "left";
  }

  // =================================================================
  // 2. TAB 2：原生动态 SVG 图表引擎 + What-If 国产化与 ROI 实时推演
  // =================================================================
  function initRoiTab() {
    $$("#chartViewTabs .eng-tab").forEach((b) => {
      b.addEventListener("click", () => {
        state.chartView = b.dataset.view;
        $$("#chartViewTabs .eng-tab").forEach((t) => t.classList.toggle("active", t.dataset.view === state.chartView));
        renderNativeSvgChart(state.chartView);
      });
    });

    const slLocal = $("#slLocal"), slVol = $("#slVolume"), slData = $("#slData");
    const recalc = () => updateWhatIf(Number(slLocal.value), Number(slVol.value), Number(slData.value));
    [slLocal, slVol, slData].forEach((s) => s.addEventListener("input", () => {
      $$(".preset-btn").forEach((b) => b.classList.remove("active"));
      recalc();
    }));

    const presets = {
      "2025": [52, 2, 30],
      "2026": [62, 10, 120],
      "2030": [88, 38, 420]
    };
    $$(".preset-btn").forEach((b) => {
      b.addEventListener("click", () => {
        $$(".preset-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        const [loc, vol, dat] = presets[b.dataset.preset];
        slLocal.value = loc; slVol.value = vol; slData.value = dat;
        recalc();
      });
    });

    renderNativeSvgChart("rdAndAi");
    recalc();
  }

  function renderNativeSvgChart(view) {
    const stage = $("#svgChartStage");
    const hoverBar = $("#chartHoverBar");
    const hlList = $("#engineHighlights");
    const srcEl = $("#engineSource");

    if (view === "rdAndAi") {
      const ds = D.interactiveCharts.rdAndAi;
      const W = 600, H = 300;
      let svg = `<svg viewBox="0 0 ${W} ${H}">`;
      // 背景水平参考线
      for (let g = 0; g <= 4; g++) {
        const y = 250 - g * 50;
        svg += `<line x1="48" y1="${y}" x2="${W - 22}" y2="${y}" stroke="#E3EBF3" stroke-dasharray="4 4"/>`;
      }
      // 柱子：AI核心产业规模（左轴归一化） + R&D强度折线悬浮上方
      const barW = 48;
      const pts = [];
      ds.years.forEach((yr, i) => {
        const cx = 86 + i * 86;
        const aiH = (ds.aiBillion[i] / 14500) * 185;
        const yBar = 250 - aiH;
        const isLast = i === 5;
        const col = isLast ? "#C81D25" : (i >= 4 ? "#0D8A82" : "#2E6F9E");
        svg += `<g class="svg-interactive" data-tip="${yr}年：全国R&D经费 ${ds.rdTrillion[i]}万亿元（强度 ${ds.rdIntensity[i]}%），AI核心产业规模达 ${ds.aiBillion[i].toLocaleString()}亿元${isLast ? "（首次超OECD均值，AI同比+40%）" : ""}">`;
        svg += `<rect x="${cx - barW / 2}" y="${yBar}" width="${barW}" height="${aiH}" rx="6" fill="${col}"/>`;
        svg += `<text x="${cx}" y="${yBar - 7}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${col}">${ds.aiBillion[i] >= 9000 ? (ds.aiBillion[i] / 10000).toFixed(1) + "万亿" : ds.aiBillion[i] + "亿"}</text>`;
        svg += `<text x="${cx}" y="270" text-anchor="middle" font-size="12" font-weight="800" fill="#12233E">${yr}</text>`;
        svg += `</g>`;

        // R&D 强度折线点（位于上方清爽带 y=45..95）
        const py = 96 - ((ds.rdIntensity[i] - 2.35) / 0.50) * 52;
        pts.push([cx, py, ds.rdIntensity[i], ds.rdTrillion[i], yr]);
      });

      svg += `<polyline fill="none" stroke="#D4841A" stroke-width="3" points="${pts.map((p) => p[0] + "," + p[1]).join(" ")}"/>`;
      pts.forEach(([cx, py, inten, rd, yr]) => {
        svg += `<g class="svg-interactive" data-tip="${yr}年全国R&D经费 ${rd}万亿元，投入强度 ${inten}%${yr === "2025" ? "（首次超越OECD平均水平！）" : ""}">`;
        svg += `<circle cx="${cx}" cy="${py}" r="5.5" fill="#FFFFFF" stroke="#D4841A" stroke-width="2.8"/>`;
        svg += `<text x="${cx}" y="${py - 11}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#A6620C">${inten}%</text>`;
        svg += `</g>`;
      });
      svg += `<text x="50" y="24" font-size="11.5" font-weight="800" fill="#A6620C">— 折线：全国R&D投入强度(%)    ■ 柱体：中国AI核心产业规模(亿元)</text>`;
      svg += `</svg>`;
      stage.innerHTML = svg;
      hlList.innerHTML = ds.highlights.map((h) => `<li>${h}</li>`).join("");
      srcEl.textContent = `数据来源：${ds.source}`;
      hoverBar.textContent = "悬停或点击任意年份柱体/折线圆点，查看 R&D 经费与 AI 核心产业精准对照";
    } else if (view === "robotAndDensity") {
      const ds = D.interactiveCharts.robotAndDensity;
      const W = 600, H = 300;
      let svg = `<svg viewBox="0 0 ${W} ${H}">`;
      svg += `<text x="16" y="22" font-size="12" font-weight="800" fill="#12233E">IFR 全球主要经济体制造业机器人密度（台/万名员工）— 点击任意国家与中国(470台)实时PK</text>`;
      ds.densityCountries.forEach((c, i) => {
        const y = 38 + i * 35;
        const bw = (c.val / 1100) * 410;
        const col = c.isChina ? "#C81D25" : (c.val > 470 ? "#1B4965" : "#6B9EC2");
        const diff = 470 - c.val;
        const pkText = c.isChina
          ? "中国：470台/万人（全球第3），历史性超越德日，2025年工业机器人产量达77.3万套并首成净出口国！"
          : diff > 0
            ? `中国(470台) 领先 ${c.name}(${c.val}台) +${diff}台（约为其 ${(470 / c.val).toFixed(2)} 倍）`
            : `中国(470台) 距 ${c.name}(${c.val}台) 追赶空间 ${Math.abs(diff)}台，依托超大规模市场正高速缩小差距`;
        svg += `<g class="svg-interactive" data-tip="${pkText}">`;
        svg += `<text x="88" y="${y + 16}" text-anchor="end" font-size="12" font-weight="800" fill="${c.isChina ? "#C81D25" : "#12233E"}">${c.name}(${c.rank})</text>`;
        svg += `<rect x="98" y="${y + 2}" width="${bw}" height="21" rx="6" fill="${col}"/>`;
        svg += `<text x="${106 + bw}" y="${y + 16}" font-size="12" font-weight="800" fill="${c.isChina ? "#C81D25" : "#1E293B"}">${c.val.toLocaleString()}${c.isChina ? " ★ 首超德日" : ""}</text>`;
        svg += `</g>`;
      });
      svg += `</svg>`;
      stage.innerHTML = svg;
      hlList.innerHTML = ds.highlights.map((h) => `<li>${h}</li>`).join("");
      srcEl.textContent = `数据来源：${ds.source}`;
      hoverBar.textContent = "👆 点击或悬停任意国家柱条，即时算出中国（470台/万人）与德/日/美/全球均值的领先差值";
    } else {
      const ds = D.interactiveCharts.marketOutlook;
      const W = 600, H = 300;
      let svg = `<svg viewBox="0 0 ${W} ${H}">`;
      svg += `<text x="20" y="22" font-size="11.8" font-weight="800" fill="#12233E">中国具身智能与人形机器人权威规模里程碑（亿元 · 严格区分统计口径）</text>`;
      for (let g = 0; g <= 4; g++) {
        const y = 242 - g * 46;
        svg += `<line x1="42" y1="${y}" x2="${W - 18}" y2="${y}" stroke="#E3EBF3" stroke-dasharray="4 4"/>`;
      }
      ds.nodes.forEach((n, i) => {
        const cx = 82 + i * 88;
        // 视觉兼顾低值(27.6)与高值(10000)，采用 sqrt 比例刻度并在悬停条标明精确真实值
        const bh = Math.max(14, Math.sqrt(n.val / 10000) * 184);
        const y = 242 - bh;
        const lines = n.label.split("\n");
        svg += `<g class="svg-interactive" data-tip="【${n.group}】${lines.join(" ")}：${n.val.toLocaleString()}亿元 — ${n.note}">`;
        svg += `<rect x="${cx - 24}" y="${y}" width="48" height="${bh}" rx="7" fill="${n.color}"/>`;
        svg += `<text x="${cx}" y="${y - 7}" text-anchor="middle" font-size="11.2" font-weight="800" fill="${n.color}">${n.val >= 10000 ? "1万亿+" : n.val + "亿"}</text>`;
        svg += `<text x="${cx}" y="260" text-anchor="middle" font-size="11" font-weight="800" fill="#12233E">${lines[0]}</text>`;
        svg += `<text x="${cx}" y="275" text-anchor="middle" font-size="10" font-weight="700" fill="#64748B">${lines[1] || ""}</text>`;
        svg += `</g>`;
      });
      svg += `</svg>`;
      stage.innerHTML = svg;
      hlList.innerHTML = ds.highlights.map((h) => `<li>${h}</li>`).join("");
      srcEl.textContent = `数据来源：${ds.source}`;
      hoverBar.textContent = "👆 点击或悬停任意里程碑柱体，查看对应国家智库统计口径说明";
    }

    $$("#svgChartStage .svg-interactive").forEach((g) => {
      const updateTip = () => { hoverBar.textContent = "💡 " + g.dataset.tip; };
      g.addEventListener("mouseenter", updateTip);
      g.addEventListener("click", updateTip);
    });
  }

  function updateWhatIf(localPct, volWan, dataWan) {
    $("#valLocal").textContent = `${localPct}%`;
    $("#valVolume").textContent = `${volWan} 万台`;
    $("#valData").textContent = `${dataWan} 万条`;

    const eco = D.computeEconomics(localPct, volWan, dataWan);
    const { totalCost, dropPct, genRate, roiYears, parts, unlocks } = eco;

    $("#outUnitCost").textContent = `¥ ${totalCost.toFixed(1)} 万`;
    $("#outCostDrop").textContent = `较海外同类整机成本低约 ${dropPct}%`;
    $("#outRoiYears").textContent = `${roiYears.toFixed(1)} 年`;
    $("#outGenScore").textContent = `非标场景泛化成功率 ${genRate}%`;

    // 实时重绘原生 SVG 环形 BOM 图
    const sum = parts.reduce((a, b) => a + b.val, 0);
    const r = 74, C_LEN = 2 * Math.PI * r;
    let offset = 0;
    let arcs = `<circle cx="105" cy="105" r="${r}" fill="none" stroke="#E8EEF5" stroke-width="26"/>`;
    parts.forEach((p) => {
      const frac = p.val / sum;
      const seg = frac * C_LEN;
      arcs += `<circle cx="105" cy="105" r="${r}" fill="none" stroke="${p.color}" stroke-width="26"
                 stroke-dasharray="${seg.toFixed(2)} ${C_LEN.toFixed(2)}"
                 stroke-dashoffset="${(-offset).toFixed(2)}"
                 transform="rotate(-90 105 105)"/>`;
      offset += seg;
    });
    arcs += `<text x="105" y="98" text-anchor="middle" font-size="11" font-weight="700" fill="#64748B">推演整机BOM</text>`;
    arcs += `<text x="105" y="122" text-anchor="middle" font-size="21" font-weight="800" fill="#12233E">¥${totalCost.toFixed(1)}万</text>`;
    $("#bomDonutSvg").innerHTML = arcs;

    $("#bomLegend").innerHTML = parts
      .map((p) => `
        <div class="bom-leg-row">
          <span class="bom-dot" style="background:${p.color}"></span>
          <span>${p.name}</span>
          <strong>${Math.round((p.val / sum) * 100)}%</strong>
        </div>`)
      .join("");

    // 四大应用商业临界点自动解锁
    $("#unlockGrid").innerHTML = unlocks
      .map((u) => {
        const ok = totalCost <= u.threshold;
        return `
          <div class="ul-card ${ok ? "unlocked" : ""}">
            <strong>${ok ? "✓ " : "🔒 "}${u.name}</strong>
            <span>${ok ? "商业闭环已解锁" : u.desc}</span>
          </div>`;
      })
      .join("");
  }

  // =================================================================
  // 3. TAB 3：理论·逻辑罗盘 + 3D 翻牌快测
  // =================================================================
  function initTheoryTab() {
    $("#theoryLeftCol").innerHTML = D.theoryMappings
      .map((item, i) => `
        <button class="compass-card left-card ${i === 0 ? "active" : ""}" data-tidx="${i}" style="--accent:${item.color}">
          <div class="cc-top"><span class="cc-num">理论 ${item.index}</span><span class="cc-tag">${item.theoryTag}</span></div>
          <div class="cc-title">${item.theoryTitle}</div>
          <div class="cc-desc">${item.theoryDesc}</div>
        </button>`)
      .join("");

    $("#theoryRightCol").innerHTML = D.theoryMappings
      .map((item, i) => `
        <button class="compass-card right-card ${i === 0 ? "active" : ""}" data-tidx="${i}" style="--accent:${item.color}">
          <div class="cc-top"><span class="cc-num">指向 ${item.index}</span><span class="cc-tag">${item.embodiedTag}</span></div>
          <div class="cc-title">${item.embodiedTitle}</div>
          <div class="cc-desc">${item.conclusion}</div>
        </button>`)
      .join("");

    $$(".compass-card").forEach((c) => c.addEventListener("click", () => {
      stopAutoTheory();
      selectTheory(Number(c.dataset.tidx));
    }));

    $("#btnAutoTheory").addEventListener("click", () => {
      if (state.autoTheoryTimer) {
        stopAutoTheory();
      } else {
        $("#btnAutoTheory").textContent = "⏸ 暂停自动巡航";
        $("#btnAutoTheory").classList.add("playing");
        state.autoTheoryTimer = setInterval(() => selectTheory((state.theoryIdx + 1) % 4), 3600);
      }
    });

    // 3D 翻牌解密卡
    $("#quizGrid").innerHTML = D.quizCards
      .map((q) => `
        <div class="flip-card" role="button" tabindex="0">
          <div class="flip-inner">
            <div class="flip-face flip-front">
              <span class="flip-front-tag">💡 互动解密卡</span>
              <div class="flip-q">${q.frontQ}</div>
              <span class="flip-hint">👆 ${q.hint}</span>
            </div>
            <div class="flip-face flip-back">
              <div class="flip-ans">✓ ${q.answer}</div>
              <p class="flip-detail">${q.detail}</p>
            </div>
          </div>
        </div>`)
      .join("");

    $$(".flip-card").forEach((card) => {
      card.addEventListener("click", () => card.classList.toggle("flipped"));
    });

    selectTheory(0);
  }

  function stopAutoTheory() {
    if (state.autoTheoryTimer) {
      clearInterval(state.autoTheoryTimer);
      state.autoTheoryTimer = null;
      $("#btnAutoTheory").textContent = "▶ 自动巡航演示";
      $("#btnAutoTheory").classList.remove("playing");
    }
  }

  function selectTheory(idx) {
    state.theoryIdx = idx;
    const item = D.theoryMappings[idx];
    $$(".compass-card").forEach((c) => c.classList.toggle("active", Number(c.dataset.tidx) === idx));

    const ys = [48, 146, 244, 342];
    $("#compassSvg").innerHTML = ys
      .map((y, i) => {
        const d = `M 4 ${y} C 82 ${y}, 138 ${y}, 216 ${y}`;
        const col = D.theoryMappings[i].color;
        if (i !== idx) return `<path d="${d}" class="bridge-line"/>`;
        return `
          <path d="${d}" class="bridge-line" style="stroke:${col};stroke-width:3.6;opacity:0.26"/>
          <path d="${d}" class="bridge-pulse" style="stroke:${col}"/>
          <circle cx="8" cy="${y}" r="5" fill="${col}"/><circle cx="212" cy="${y}" r="5" fill="${col}"/>`;
      })
      .join("");

    $("#theoryDetailGrid").innerHTML = `
      <div class="td-card td-quote">
        <div class="td-label">📰 《人民日报》核心原声锚点</div>
        <p class="td-text">${item.quote}</p>
      </div>
      <div class="td-card">
        <div class="td-label td-label-blue">🔗 逻辑推导链（${item.theoryTitle} ➔ ${item.embodiedTitle}）</div>
        <p class="td-text">${item.conclusion}</p>
        <p class="td-sub">${item.bridgeLogic}</p>
      </div>
      <div class="td-card">
        <div class="td-label td-label-teal">📌 硬核实证数据底座</div>
        <div class="td-kpi-pill">${item.metric}</div>
      </div>`;
  }

  // =================================================================
  // 4. TAB 4：真二维码引擎 + 现场观点共振 + 北邮青年践行卡
  // =================================================================
  const PUBLIC_MOBILE_URL = "https://zyxari62-del.github.io/embodied-ai-demo/mobile.html";

  function detectDefaultMobileUrl() {
    if (window.location.protocol === "https:") {
      const base = window.location.href.split("#")[0].replace(/index\.html$/i, "");
      return base.endsWith("/") ? base + "mobile.html" : base + "/mobile.html";
    }
    return PUBLIC_MOBILE_URL;
  }

  function renderAllQrCodes() {
    const url = state.mobileUrl || detectDefaultMobileUrl();
    $("#qrUrlInput").value = url;
    $("#modalQrUrlText").textContent = url;
    if ($("#qrEnvHint") && !state.lanConnected) {
      $("#qrEnvHint").innerHTML = `✅ 已绑定永久公网 HTTPS 扫码地址（全班手机 5G/Wi-Fi 微信直扫秒开，无需同一局域网）：<code>${url}</code>`;
    }
    try {
      window.OfflineQR.renderToCanvas($("#inlineQrCanvas"), url, { size: 280, fg: "#000000", bg: "#FFFFFF", quiet: 4 });
      window.OfflineQR.renderToCanvas($("#modalQrCanvas"), url, { size: 360, fg: "#000000", bg: "#FFFFFF", quiet: 4 });
    } catch (e) {
      showToast("二维码网址过长，请精简链接");
    }
  }

  function downloadQrPoster() {
    const url = state.mobileUrl || detectDefaultMobileUrl();
    const c = document.createElement("canvas");
    c.width = 680;
    c.height = 840;
    const ctx = c.getContext("2d");

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, 680, 840);
    ctx.fillStyle = "#C81D25";
    ctx.fillRect(0, 0, 220, 14);
    ctx.fillStyle = "#12233E";
    ctx.fillRect(220, 0, 460, 14);

    ctx.fillStyle = "#12233E";
    ctx.textAlign = "center";
    ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
    ctx.fillText("智联物界 · 强国新质", 340, 82);
    ctx.fillStyle = "#C81D25";
    ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
    ctx.fillText("扫码进入专属手机互动沙盘", 340, 126);

    const qrTmp = document.createElement("canvas");
    window.OfflineQR.renderToCanvas(qrTmp, url, { size: 480, fg: "#000000", bg: "#FFFFFF", quiet: 4 });
    ctx.strokeStyle = "#12233E";
    ctx.lineWidth = 4;
    ctx.strokeRect(94, 160, 492, 492);
    ctx.drawImage(qrTmp, 100, 166, 480, 480);

    ctx.fillStyle = "#1B4965";
    ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
    ctx.fillText("掌上遥控具身机器人 · 滑动推演ROI · 生成践行卡", 340, 714);
    ctx.fillStyle = "#64748B";
    ctx.font = '18px "Segoe UI", sans-serif';
    ctx.fillText(url.slice(0, 56), 340, 766);

    const a = document.createElement("a");
    a.download = "PPT专用_手机扫码互动二维码贴纸.png";
    a.href = c.toDataURL("image/png");
    a.click();
    showToast("已导出高清 PPT 专用扫码贴纸（PNG）");
  }

  function renderPollBars() {
    const total = Object.values(state.pollCounts).reduce((a, b) => a + b, 0);
    $("#pollTotalBadge").textContent = `共 ${total} 票`;
    $("#pollBars").innerHTML = D.pollTopics
      .map((t) => {
        const cnt = state.pollCounts[t.id] || 0;
        const pct = total ? Math.round((cnt / total) * 100) : 0;
        return `
          <button class="poll-item" data-pid="${t.id}">
            <div class="poll-top"><span>${t.label}</span><span>${cnt} 票（${pct}%）</span></div>
            <div class="poll-track"><div class="poll-fill" style="width:${pct}%;background:${t.color}"></div></div>
          </button>`;
      })
      .join("");
    $$(".poll-item").forEach((b) => b.addEventListener("click", () => castVote(b.dataset.pid)));
  }

  function castVote(topicId) {
    state.pollCounts[topicId] = (state.pollCounts[topicId] || 0) + 1;
    renderPollBars();
    showToast("✓ 现场观点共振已记录 +1 票");
    if (state.lanConnected) {
      fetch("/api/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicId })
      }).catch(() => {});
    }
  }

  function resetPollCounts() {
    D.pollTopics.forEach((t) => { state.pollCounts[t.id] = 0; });
    renderPollBars();
    showToast("✓ 投票结果已归零");
    if (state.lanConnected) {
      fetch("/api/reset_votes", { method: "POST" }).catch(() => {});
    }
  }

  function initSyncAndPledgeTab() {
    state.mobileUrl = detectDefaultMobileUrl();
    renderAllQrCodes();
    renderPollBars();
    const resetBtn = $("#btnResetPoll");
    if (resetBtn) resetBtn.addEventListener("click", resetPollCounts);

    $("#btnApplyQrUrl").addEventListener("click", () => {
      const val = $("#qrUrlInput").value.trim();
      if (!val) return;
      state.mobileUrl = val;
      renderAllQrCodes();
      showToast("真二维码已实时更新！");
    });
    $("#btnDownloadQrPoster").addEventListener("click", downloadQrPoster);
    $("#btnModalDownloadQr").addEventListener("click", downloadQrPoster);

    // 青年践行卡
    const sel = $("#selectCollege");
    sel.innerHTML = D.buptColleges.map((c) => `<option value="${c}">${c}</option>`).join("");
    $("#pledgeOptions").innerHTML = D.youthPledges
      .map((p, i) => `
        <button type="button" class="pledge-opt ${i === 0 ? "active" : ""}" data-pidx="${i}">
          <strong>${p.label}</strong><span>${p.tagline}</span>
        </button>`)
      .join("");

    $("#inputName").addEventListener("input", (e) => {
      state.userName = e.target.value.trim() || "北邮新质青年";
      renderPledgeCanvas();
    });
    sel.addEventListener("change", (e) => {
      state.userCollege = e.target.value;
      renderPledgeCanvas();
    });
    $$(".pledge-opt").forEach((b) => b.addEventListener("click", () => {
      state.pledgeIdx = Number(b.dataset.pidx);
      $$(".pledge-opt").forEach((x) => x.classList.toggle("active", Number(x.dataset.pidx) === state.pledgeIdx));
      renderPledgeCanvas();
    }));
    $("#btnDownloadCard").addEventListener("click", () => {
      renderPledgeCanvas();
      const a = document.createElement("a");
      a.download = `北邮青年新质生产力践行卡_${state.userName}.png`;
      a.href = $("#pledgeCanvas").toDataURL("image/png");
      a.click();
      showToast("高清践行海报已保存（PNG）");
    });

    renderPledgeCanvas();
    probeLanServer();
  }

  // 自动探测本地双屏联动服务端（首次仅同步历史票数并跳过历史遥控指令，避免刷新页面误触发）
  function probeLanServer() {
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    fetch("/api/info")
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (!info || !info.mobileUrl) return;
        state.lanConnected = true;
        $("#liveSyncText").textContent = `本地服务运行中 · 扫码默认直达永久公网HTTPS`;
        $("#qrEnvHint").innerHTML = `✅ 当前二维码已绑定永久公网 HTTPS：<code>${PUBLIC_MOBILE_URL}</code>（任何手机 5G/Wi-Fi 微信直扫秒开）。如需同热点局域网遥控大屏，可将上方链接改为 <code>${info.mobileUrl}</code> 并点更新码。`;
        return fetch("/api/state").then((r) => (r.ok ? r.json() : null));
      })
      .then((initSrv) => {
        if (initSrv) {
          if (initSrv.votes) { state.pollCounts = { ...state.pollCounts, ...initSrv.votes }; renderPollBars(); }
          if (initSrv.lastCmd && typeof initSrv.lastCmd.id === "number") state.lastRemoteCmdId = initSrv.lastCmd.id;
        }
        if (state.lanConnected) setInterval(pollLanState, 1200);
      })
      .catch(() => {});
  }

  function pollLanState() {
    fetch("/api/state")
      .then((r) => (r.ok ? r.json() : null))
      .then((srv) => {
        if (!srv) return;
        if (srv.votes) {
          let changed = false;
          for (const k of Object.keys(srv.votes)) {
            if (state.pollCounts[k] !== srv.votes[k]) { state.pollCounts[k] = srv.votes[k]; changed = true; }
          }
          if (changed) renderPollBars();
        }
        if (srv.lastCmd && srv.lastCmd.id > state.lastRemoteCmdId) {
          state.lastRemoteCmdId = srv.lastCmd.id;
          const cmd = srv.lastCmd;
          if (cmd.type === "scenario" && typeof cmd.idx === "number") {
            switchTab("sim");
            loadSimScenario(cmd.idx);
            showToast(`📱 收到手机端遥控：切换至【${D.simScenarios[cmd.idx].name}】`);
          } else if (cmd.type === "disturb") {
            switchTab("sim");
            injectDisturbance();
          } else if (cmd.type === "legacy") {
            switchTab("sim");
            $("#btnCompareLegacy").click();
          }
        }
      })
      .catch(() => {});
  }

  function wrapCanvasText(ctx, text, x, y, maxW, lh) {
    let line = "", cy = y;
    for (const ch of text) {
      if (ctx.measureText(line + ch).width > maxW && line) {
        ctx.fillText(line, x, cy); line = ch; cy += lh;
      } else line += ch;
    }
    if (line) { ctx.fillText(line, x, cy); cy += lh; }
    return cy;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderPledgeCanvas() {
    const canvas = $("#pledgeCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const pledge = D.youthPledges[state.pledgeIdx];

    ctx.fillStyle = "#FAFBFD"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#C81D25"; ctx.fillRect(0, 0, W * 0.32, 16);
    ctx.fillStyle = "#12233E"; ctx.fillRect(W * 0.32, 0, W * 0.68, 16);

    const grad = ctx.createLinearGradient(0, 16, W, 380);
    grad.addColorStop(0, "#12233E"); grad.addColorStop(1, "#1B4965");
    ctx.fillStyle = grad; ctx.fillRect(0, 16, W, 354);

    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.lineWidth = 2;
    for (let r = 80; r <= 280; r += 55) { ctx.beginPath(); ctx.arc(W - 90, 90, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();

    roundRectPath(ctx, 64, 62, 340, 44, 22);
    ctx.fillStyle = pledge.accent; ctx.fill();
    ctx.fillStyle = "#FFFFFF"; ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
    ctx.fillText("北京邮电大学 · 思政实践留念", 88, 92);

    ctx.fillStyle = "#FFFFFF"; ctx.font = 'bold 54px "Microsoft YaHei", sans-serif';
    ctx.fillText("智联物界 · 强国新质", 64, 182);
    ctx.fillStyle = "#F0B95B"; ctx.font = 'bold 30px "Microsoft YaHei", sans-serif';
    ctx.fillText("中国式现代化 × 具身智能青年践行卡", 64, 240);
    ctx.fillStyle = "rgba(220,234,248,0.9)"; ctx.font = '22px "Microsoft YaHei", sans-serif';
    ctx.fillText("崇尚奉献 · 追求卓越  |  以信息科技服务科技自立自强", 64, 304);

    roundRectPath(ctx, 56, 412, W - 112, 430, 26);
    ctx.fillStyle = "#FFFFFF"; ctx.fill();
    ctx.strokeStyle = "#DCE4EE"; ctx.lineWidth = 2; ctx.stroke();
    roundRectPath(ctx, 56, 412, 14, 430, 6);
    ctx.fillStyle = pledge.accent; ctx.fill();

    ctx.fillStyle = pledge.accent; ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
    ctx.fillText("我的新质生产力践行方向", 104, 474);
    ctx.fillStyle = "#12233E"; ctx.font = 'bold 38px "Microsoft YaHei", sans-serif';
    ctx.fillText(pledge.label, 104, 538);
    ctx.fillStyle = "#334155"; ctx.font = '27px "Microsoft YaHei", sans-serif';
    const nextY = wrapCanvasText(ctx, pledge.tagline, 104, 608, W - 208, 44);

    roundRectPath(ctx, 100, Math.max(nextY + 20, 700), W - 200, 112, 16);
    ctx.fillStyle = "#FDF3F3"; ctx.fill();
    ctx.fillStyle = "#C81D25"; ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
    wrapCanvasText(ctx, pledge.quote, 126, Math.max(nextY + 62, 742), W - 252, 34);

    const anchors = [["3.93万亿", "全国R&D经费"], ["≈ 66.7%", "全球机器人专利"], ["全球第 3", "制造业机器人密度"], ["1万亿+", "2035远景蓝海"]];
    const bw = (W - 112 - 36) / 4;
    anchors.forEach(([v, l], i) => {
      const bx = 56 + i * (bw + 12);
      roundRectPath(ctx, bx, 878, bw, 120, 16);
      ctx.fillStyle = "#F2F6FA"; ctx.fill();
      ctx.strokeStyle = "#DCE4EE"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = "center";
      ctx.fillStyle = i === 1 ? "#C81D25" : "#12233E"; ctx.font = 'bold 30px "Microsoft YaHei", sans-serif';
      ctx.fillText(v, bx + bw / 2, 932);
      ctx.fillStyle = "#64748B"; ctx.font = 'bold 19px "Microsoft YaHei", sans-serif';
      ctx.fillText(l, bx + bw / 2, 974);
    });
    ctx.textAlign = "left";

    roundRectPath(ctx, 56, 1034, W - 112, 220, 22);
    ctx.fillStyle = "#12233E"; ctx.fill();
    ctx.fillStyle = "#94A3B8"; ctx.font = '22px "Microsoft YaHei", sans-serif';
    ctx.fillText("践行青年署名", 96, 1090);
    ctx.fillStyle = "#FFFFFF"; ctx.font = 'bold 42px "Microsoft YaHei", sans-serif';
    ctx.fillText(state.userName, 96, 1148);
    ctx.fillStyle = "#F0B95B"; ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
    ctx.fillText(state.userCollege, 96, 1196);

    roundRectPath(ctx, W - 262, 1084, 170, 118, 16);
    ctx.strokeStyle = "rgba(240,185,91,0.7)"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#F0B95B"; ctx.font = 'bold 20px "Microsoft YaHei", sans-serif';
    ctx.fillText("新质实践编码", W - 177, 1126);
    ctx.fillStyle = "#FFFFFF"; ctx.font = 'bold 26px "Segoe UI", sans-serif';
    ctx.fillText(state.cardSerial, W - 177, 1172);
    ctx.fillStyle = "#64748B"; ctx.font = '19px "Microsoft YaHei", sans-serif';
    ctx.fillText("《智联物界 · 强国新质》中国式现代化 × 具身智能交互沙盘 · 2026", W / 2, H - 24);
    ctx.textAlign = "left";
  }

  document.addEventListener("DOMContentLoaded", () => {
    initNav();
    initSimTab();
    initRoiTab();
    initTheoryTab();
    initSyncAndPledgeTab();
  });
})();
