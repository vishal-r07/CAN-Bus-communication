const state = {
  port: null,
  reader: null,
  keepReading: false,
  decoder: null,
  buffer: "",
  frames: [],
  counters: {
    CRITICAL: 0,
    WARNING: 0,
    NORMAL: 0,
  },
  nodes: {
    ENGINE: null,
    CHASSIS: null,
  },
};

const els = {
  connectBtn: document.getElementById("connectBtn"),
  demoBtn: document.getElementById("demoBtn"),
  clearBtn: document.getElementById("clearBtn"),
  baudRate: document.getElementById("baudRate"),
  statusHint: document.getElementById("statusHint"),
  modeToggle: document.getElementById("modeToggle"),
  easyView: document.getElementById("easyView"),
  advancedView: document.getElementById("advancedView"),
  connectionState: document.getElementById("connectionState"),
  busHealth: document.getElementById("busHealth"),
  frameCount: document.getElementById("frameCount"),
  bluepillState: document.getElementById("bluepillState"),
  bluepillId: document.getElementById("bluepillId"),
  nanoState: document.getElementById("nanoState"),
  nanoId: document.getElementById("nanoId"),
  anomalyCount: document.getElementById("anomalyCount"),
  lastAnomaly: document.getElementById("lastAnomaly"),
  latestTimestamp: document.getElementById("latestTimestamp"),
  latestPayload: document.getElementById("latestPayload"),
  engineTelemetry: document.getElementById("engineTelemetry"),
  chassisTelemetry: document.getElementById("chassisTelemetry"),
  activityFeed: document.getElementById("activityFeed"),
  nodeSummary: document.getElementById("nodeSummary"),
  priorityStats: document.getElementById("priorityStats"),
  rawConsole: document.getElementById("rawConsole"),
  frameTableBody: document.getElementById("frameTableBody"),
};

const demoLines = [
  "[1500ms] [NORMAL]   ENGINE | RPM: 7000 | Throttle: 60% | Eng.Temp: 95C",
  "[1700ms] [NORMAL]   CHASSIS | Tires FL:85C FR:87C RL:88C RR:86C | Brake F:20% R:15%",
  "[2000ms] [WARNING]  ENGINE | RPM: 11000 | Throttle: 85% | Eng.Temp: 110C",
  "[2400ms] [WARNING]  CHASSIS | Tires FL:105C FR:108C RL:107C RR:110C | Brake F:70% R:65%",
  "[2500ms] [CRITICAL] ENGINE | RPM: 15000 | Throttle: 100% | Eng.Temp: 130C",
  "[3100ms] [CRITICAL] CHASSIS | Tires FL:125C FR:128C RL:130C RR:127C | Brake F:95% R:90%",
];

const serialSupported = "serial" in navigator;
if (!serialSupported) {
  els.connectionState.textContent = "Web Serial Unsupported";
  els.connectBtn.disabled = true;
}

els.connectBtn.addEventListener("click", handleSerialButton);
els.demoBtn.addEventListener("click", loadDemo);
els.clearBtn.addEventListener("click", resetDashboard);
els.modeToggle.addEventListener("change", toggleView);

function toggleView() {
  const advanced = els.modeToggle.checked;
  els.easyView.classList.toggle("hidden", advanced);
  els.advancedView.classList.toggle("hidden", !advanced);
}

async function handleSerialButton() {
  if (state.port) {
    await disconnectSerial();
    return;
  }

  if (!serialSupported) {
    alert("Use Google Chrome or Microsoft Edge for Web Serial support.");
    return;
  }

  try {
    state.port = await navigator.serial.requestPort();
    const baudRate = Number(els.baudRate.value || 115200);
    await state.port.open({ baudRate });

    state.keepReading = true;
    state.decoder = new TextDecoder();
    els.connectionState.textContent = `Connected @ ${baudRate}`;
    els.connectBtn.textContent = "Disconnect";
    els.statusHint.textContent = "Connected. If no data appears, reset the board once.";
    readSerialLoop();
  } catch (error) {
    console.error(error);
    els.connectionState.textContent = "Connection Failed";
    els.statusHint.textContent = error?.message || "Browser could not open the selected COM port.";
  }
}

async function readSerialLoop() {
  while (state.port && state.keepReading) {
    state.reader = state.port.readable.getReader();
    try {
      while (state.keepReading) {
        const { value, done } = await state.reader.read();
        if (done) break;
        if (!value) continue;

        state.buffer += state.decoder.decode(value, { stream: true });
        consumeBufferedLines();
      }
    } catch (error) {
      console.error("Serial read error:", error);
      els.connectionState.textContent = "Read Error";
      els.statusHint.textContent = error?.message || "Serial read stopped unexpectedly.";
      break;
    } finally {
      state.reader.releaseLock();
      state.reader = null;
    }
  }
}

function consumeBufferedLines() {
  const lines = state.buffer.split(/\r?\n/);
  state.buffer = lines.pop() ?? "";
  lines.map((line) => line.trim()).filter(Boolean).forEach(processLine);
}

function processLine(line) {
  appendRawLine(line);
  const frame = parseSerialLine(line);
  if (!frame) return;

  state.frames.unshift(frame);
  state.frames = state.frames.slice(0, 120);
  state.counters[frame.priority] += 1;

  if (frame.system && state.nodes[frame.system] !== undefined) {
    state.nodes[frame.system] = frame;
  }

  updateDashboard(frame);
}

function parseSerialLine(line) {
  const enginePattern = /^\[(?<time>\d+ms)\]\s+\[(?<priority>CRITICAL|WARNING|NORMAL)\]\s+ENGINE\s+\|\s+RPM:\s+(?<rpm>\d+)\s+\|\s+Throttle:\s+(?<throttle>\d+)%\s+\|\s+Eng\.Temp:\s+(?<temp>\d+)C$/;
  const chassisPattern = /^\[(?<time>\d+ms)\]\s+\[(?<priority>CRITICAL|WARNING|NORMAL)\]\s+CHASSIS\s+\|\s+Tires FL:(?<fl>\d+)C FR:(?<fr>\d+)C RL:(?<rl>\d+)C RR:(?<rr>\d+)C\s+\|\s+Brake F:(?<brakeF>\d+)% R:(?<brakeR>\d+)%$/;

  const engineMatch = line.match(enginePattern);
  if (engineMatch?.groups) {
    const { time, priority, rpm, throttle, temp } = engineMatch.groups;
    return {
      time,
      priority,
      system: "ENGINE",
      primary: `RPM ${rpm}`,
      secondary: `Throttle ${throttle}%`,
      notes: `Engine Temp ${temp}C`,
      telemetry: {
        rpm,
        throttle,
        temp,
      },
    };
  }

  const chassisMatch = line.match(chassisPattern);
  if (chassisMatch?.groups) {
    const { time, priority, fl, fr, rl, rr, brakeF, brakeR } = chassisMatch.groups;
    return {
      time,
      priority,
      system: "CHASSIS",
      primary: `Tires ${fl}/${fr}/${rl}/${rr}C`,
      secondary: `Brake ${brakeF}%/${brakeR}%`,
      notes: `FL ${fl}C FR ${fr}C RL ${rl}C RR ${rr}C`,
      telemetry: {
        fl,
        fr,
        rl,
        rr,
        brakeF,
        brakeR,
      },
    };
  }

  return null;
}

function updateDashboard(frame) {
  els.frameCount.textContent = String(state.frames.length);
  els.latestTimestamp.textContent = frame.time;
  els.latestPayload.textContent = `${frame.system}: ${frame.primary} | ${frame.secondary}`;

  updateNodeCards();
  updateBusHealth();
  renderTelemetry();
  renderActivityFeed();
  renderNodeSummary();
  renderPriorityStats();
  renderFrameTable();

  const criticalFrames = state.counters.CRITICAL;
  els.anomalyCount.textContent = String(criticalFrames);
  if (frame.priority === "CRITICAL") {
    els.lastAnomaly.textContent = `Last: ${frame.system} @ ${frame.time}`;
  }
}

function updateNodeCards() {
  const bluepill = state.nodes.ENGINE;
  const nano = state.nodes.CHASSIS;

  els.bluepillState.textContent = bluepill ? bluepill.priority : "No Data";
  els.bluepillId.textContent = bluepill ? `${bluepill.primary} | Temp ${bluepill.telemetry.temp}C` : "RPM: --";
  els.nanoState.textContent = nano ? nano.priority : "No Data";
  els.nanoId.textContent = nano ? `${nano.secondary}` : "Brake: --";
}

function updateBusHealth() {
  if (state.frames.length === 0) {
    els.busHealth.textContent = "Waiting";
  } else if (state.counters.CRITICAL > 0) {
    els.busHealth.textContent = "Critical Alert";
  } else if (state.counters.WARNING > 0) {
    els.busHealth.textContent = "Warning Active";
  } else {
    els.busHealth.textContent = "Stable";
  }
}

function renderActivityFeed() {
  els.activityFeed.innerHTML = state.frames.slice(0, 10).map((frame) => `
    <div class="activity-item">
      <div class="activity-topline">
        <span>${frame.system}</span>
        <span class="badge ${frame.priority}">${frame.priority}</span>
      </div>
      <div>${frame.time}</div>
      <div>${frame.primary}</div>
      <div>${frame.secondary} | ${frame.notes}</div>
    </div>
  `).join("");
}

function renderNodeSummary() {
  const summaryItems = Object.entries(state.nodes).map(([name, frame]) => `
    <div class="summary-item">
      <span>${name}</span>
      <span>${frame ? `${frame.priority} | ${frame.primary}` : "No frame yet"}</span>
    </div>
  `);
  els.nodeSummary.innerHTML = summaryItems.join("");
}

function renderPriorityStats() {
  els.priorityStats.innerHTML = Object.entries(state.counters).map(([label, count]) => `
    <div class="stat-item">
      <span class="badge ${label}">${label}</span>
      <strong>${count}</strong>
    </div>
  `).join("");
}

function renderFrameTable() {
  els.frameTableBody.innerHTML = state.frames.slice(0, 30).map((frame) => `
    <tr>
      <td>${frame.time}</td>
      <td><span class="badge ${frame.priority}">${frame.priority}</span></td>
      <td>${frame.system}</td>
      <td>${frame.primary}</td>
      <td>${frame.secondary}</td>
      <td>${frame.notes}</td>
    </tr>
  `).join("");
}

function renderTelemetry() {
  const engine = state.nodes.ENGINE;
  const chassis = state.nodes.CHASSIS;

  els.engineTelemetry.innerHTML = engine ? `
    <div class="telemetry-item">
      <span>RPM</span>
      <strong>${engine.telemetry.rpm}</strong>
    </div>
    <div class="telemetry-item">
      <span>Throttle</span>
      <strong>${engine.telemetry.throttle}%</strong>
    </div>
    <div class="telemetry-item">
      <span>Engine Temp</span>
      <strong>${engine.telemetry.temp}C</strong>
    </div>
    <div class="telemetry-item">
      <span>Priority</span>
      <strong>${engine.priority}</strong>
    </div>
  ` : `
    <div class="telemetry-item"><span>RPM</span><strong>--</strong></div>
    <div class="telemetry-item"><span>Throttle</span><strong>--</strong></div>
    <div class="telemetry-item"><span>Engine Temp</span><strong>--</strong></div>
    <div class="telemetry-item"><span>Priority</span><strong>--</strong></div>
  `;

  els.chassisTelemetry.innerHTML = chassis ? `
    <div class="telemetry-item">
      <span>Front Tires</span>
      <strong>${chassis.telemetry.fl}C / ${chassis.telemetry.fr}C</strong>
    </div>
    <div class="telemetry-item">
      <span>Rear Tires</span>
      <strong>${chassis.telemetry.rl}C / ${chassis.telemetry.rr}C</strong>
    </div>
    <div class="telemetry-item">
      <span>Brake Pressure</span>
      <strong>${chassis.telemetry.brakeF}% / ${chassis.telemetry.brakeR}%</strong>
    </div>
    <div class="telemetry-item">
      <span>Priority</span>
      <strong>${chassis.priority}</strong>
    </div>
  ` : `
    <div class="telemetry-item"><span>Front Tires</span><strong>--</strong></div>
    <div class="telemetry-item"><span>Rear Tires</span><strong>--</strong></div>
    <div class="telemetry-item"><span>Brake Pressure</span><strong>--</strong></div>
    <div class="telemetry-item"><span>Priority</span><strong>--</strong></div>
  `;
}

function appendRawLine(line) {
  const next = `${line}\n${els.rawConsole.textContent}`;
  els.rawConsole.textContent = next.slice(0, 8000);
}

function loadDemo() {
  resetDashboard();
  demoLines.forEach((line, index) => {
    setTimeout(() => processLine(line), index * 180);
  });
}

async function disconnectSerial() {
  state.keepReading = false;

  if (state.reader) {
    await state.reader.cancel();
  }

  if (state.port) {
    await state.port.close();
  }

  state.port = null;
  els.connectionState.textContent = "Disconnected";
  els.connectBtn.textContent = "Connect Serial";
  els.statusHint.textContent = "Close Arduino Serial Monitor before connecting here.";
}

function resetDashboard() {
  state.frames = [];
  state.buffer = "";
  state.counters = {
    CRITICAL: 0,
    WARNING: 0,
    NORMAL: 0,
  };
  state.nodes = {
    ENGINE: null,
    CHASSIS: null,
  };

  els.frameCount.textContent = "0";
  els.busHealth.textContent = "Waiting";
  els.bluepillState.textContent = "No Data";
  els.bluepillId.textContent = "RPM: --";
  els.nanoState.textContent = "No Data";
  els.nanoId.textContent = "Brake: --";
  els.anomalyCount.textContent = "0";
  els.lastAnomaly.textContent = "Last: none";
  els.latestTimestamp.textContent = "--";
  els.latestPayload.textContent = "Telemetry: --";
  els.engineTelemetry.innerHTML = "";
  els.chassisTelemetry.innerHTML = "";
  els.activityFeed.innerHTML = "";
  els.nodeSummary.innerHTML = "";
  els.priorityStats.innerHTML = "";
  els.frameTableBody.innerHTML = "";
  els.rawConsole.textContent = "";
  els.statusHint.textContent = state.port
    ? "Connected. Waiting for serial data."
    : "Close Arduino Serial Monitor before connecting here.";
  renderTelemetry();
}
