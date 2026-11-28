// Tailscale Status — Surge 信息面板脚本（type=generic）
// 参数（$argument，& 分隔）：
//   key    Tailscale API Key（tskey-api-...）
//   policy Surge 里 Tailscale 策略的名字，探测时走它
//   port   默认探测端口（默认 80）
//   map    按设备名指定端口，格式 name:port;name2:port
//   slow   延迟高于该毫秒数标黄点（默认 200）
//   self   Surge 自身临时节点的主机名关键字，用于从列表隐藏

function parseArgs() {
  const out = {};
  (typeof $argument !== "undefined" ? $argument || "" : "").split("&").filter(Boolean).forEach((s) => {
    const i = s.indexOf("=");
    if (i < 0) return;
    let v = s.slice(i + 1);
    try { v = decodeURIComponent(v); } catch (e) {}
    out[s.slice(0, i)] = v.trim();
  });
  return out;
}

function get(opts) {
  return new Promise((resolve, reject) => {
    $httpClient.get(opts, (err, resp, data) => (err ? reject(err) : resolve({ resp, data })));
  });
}

function ago(iso) {
  if (!iso) return "未知";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "刚刚";
  if (s < 3600) return Math.round(s / 60) + "分钟前";
  if (s < 86400) return Math.round(s / 3600) + "小时前";
  return Math.round(s / 86400) + "天前";
}

function isOnline(d) {
  // Tailscale device API exposes online as the authoritative current-state field.
  if (typeof d.online === "boolean") return d.online;
  // Compatibility fallback for other response shapes.
  if (typeof d.connectedToControl === "boolean") return d.connectedToControl;
  return !!d.lastSeen && Date.now() - Date.parse(d.lastSeen) < 5 * 60 * 1000;
}

function shortName(d) {
  return d.hostname || (d.name || "").split(".")[0] || "?";
}

function parseMap(s) {
  const m = {};
  (s || "").split(";").forEach((p) => {
    const [n, port] = p.split(":");
    if (n && port) m[n.trim().toLowerCase()] = port.trim();
  });
  return m;
}

// HTTP 响应或快速的连接拒绝/重置都视为网络层可达；超时则记为未响应。
async function probeDevice(args, ip, port) {
  const t0 = Date.now();
  const opts = { url: "http://" + ip + ":" + port + "/", timeout: 3 };
  if (args.policy) opts.policy = args.policy;
  try {
    await get(opts);
    return { ok: true, ms: Date.now() - t0 };
  } catch (e) {
    if (/refused|reset/i.test(String(e))) return { ok: true, ms: Date.now() - t0 };
    return { ok: false };
  }
}

async function fetchDevices(args) {
  const { resp, data } = await get({
    url: "https://api.tailscale.com/api/v2/tailnet/-/devices",
    headers: { Authorization: "Bearer " + args.key },
    timeout: 8,
  });
  if (resp.status === 401 || resp.status === 403) throw new Error("API Key 无效或已过期");
  if (resp.status !== 200) throw new Error("API 返回 " + resp.status);
  return JSON.parse(data).devices || [];
}

(async () => {
  const args = parseArgs();
  const fail = (msg) =>
    $done({ title: "Tailscale Status", content: msg, style: "error", icon: "globe", "icon-color": "#FF3B30" });
  console.log("[ts] start, key=" + (args.key ? "set" : "missing") + ", policy=" + args.policy + ", trigger=" + (typeof $trigger !== "undefined" ? $trigger : "-"));
  if (!args.key) return fail("未配置 API Key");

  let devices;
  try {
    devices = await fetchDevices(args);
  } catch (e) {
    console.log("[ts] api failed: " + String(e.message || e));
    return fail(String(e.message || e));
  }
  console.log("[ts] devices=" + devices.length);

  const selfKey = (args.self || "").toLowerCase();
  if (selfKey) devices = devices.filter((d) => !shortName(d).toLowerCase().includes(selfKey));

  devices.sort((a, b) => {
    if (isOnline(a) !== isOnline(b)) return isOnline(a) ? -1 : 1;
    return shortName(a).localeCompare(shortName(b));
  });

  const slow = parseInt(args.slow, 10) || 200;
  const defPort = args.port || "80";
  const portMap = parseMap(args.map);
  const ipv4 = (d) => (d.addresses || []).find((a) => a.indexOf(".") > -1) || "";

  const results = await Promise.all(
    devices.map((d) =>
      isOnline(d) && ipv4(d)
        ? probeDevice(args, ipv4(d), portMap[shortName(d).toLowerCase()] || defPort)
        : Promise.resolve(null)
    )
  );

  console.log("[ts] probes done");
  let onlineCount = 0, slowCount = 0;
  const lines = [];
  devices.forEach((d, i) => {
    if (i > 0) lines.push("━━━━━━━━━━━━━━━━━━━━");
    const on = isOnline(d);
    const pr = results[i];
    const isSlow = on && pr && pr.ok && pr.ms >= slow;
    if (on) onlineCount++;
    if (isSlow) slowCount++;

    const dot = on ? "🟢" : "🔴";
    const status = !on ? "离线 · " + ago(d.lastSeen) : pr && pr.ok ? pr.ms + " ms" : "可达性未知";
    const line2 = "  " + (ipv4(d) || "无 IP");
    const line3 = d.name ? "  " + d.name : "";
    const deviceOS = d.os || d.clientType || d.platform || "未知";
    const deviceUser = d.user || d.owner || d.login || "";
    let keyWarning = "";
    if (!d.keyExpiryDisabled && d.expires) {
      const days = Math.ceil((Date.parse(d.expires) - Date.now()) / 86400000);
      if (days <= 14) keyWarning = "  ⚠ Key " + (days <= 0 ? "过期" : days + "天");
    }
    lines.push(dot + " " + shortName(d) + "  " + status);
    lines.push("  " + deviceOS);
    lines.push(line2);
    if (line3) lines.push(line3);
    // User identity is shown once in the panel header, not repeated per device.
    if (keyWarning) lines.push(keyWarning);
  });

  const accountUser = devices.map((d) => d.user || d.owner || d.login || "").find(Boolean) || "";
  lines.unshift("━━━━━━━━━━━━━━━━━━━━");\n  lines.unshift("设备 " + devices.length + "  ·  在线 " + onlineCount + "  ·  离线 " + (devices.length - onlineCount));
  if (accountUser) lines.unshift("账户 " + accountUser);

  const style = onlineCount < devices.length || slowCount ? "info" : "good";
  const color = { info: "#007AFF", good: "#34C759" }[style];
  $done({ title: "Tailscale Status", content: lines.join("\n"), style, icon: "globe", "icon-color": color });
})().catch((e) =>
  $done({ title: "Tailscale Status", content: String((e && e.message) || e), style: "error", icon: "globe", "icon-color": "#FF3B30" })
);