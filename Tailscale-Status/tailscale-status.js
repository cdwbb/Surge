// Tailscale Status panel
function parseArgs() {
  var out = {};
  var raw = (typeof $argument !== "undefined" ? ($argument || "") : "");
  raw.split("&").forEach(function(s) {
    var i = s.indexOf("=");
    if (i < 0) return;
    var v = s.slice(i + 1);
    try { v = decodeURIComponent(v); } catch (e) {}
    out[s.slice(0, i)] = v.trim();
  });
  return out;
}
function get(opts) {
  return new Promise(function(resolve, reject) {
    $httpClient.get(opts, function(err, resp, data) {
      if (err) reject(err); else resolve({resp:resp, data:data});
    });
  });
}
function ago(iso) {
  if (!iso) return "未知";
  var sec = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (sec < 90) return "刚刚";
  if (sec < 3600) return Math.round(sec / 60) + "分钟前";
  if (sec < 86400) return Math.round(sec / 3600) + "小时前";
  return Math.round(sec / 86400) + "天前";
}
function online(d) {
  if (typeof d.online === "boolean") return d.online;
  if (typeof d.connectedToControl === "boolean") return d.connectedToControl;
  return !!d.lastSeen && Date.now() - Date.parse(d.lastSeen) < 300000;
}
function name(d) { return d.hostname || (d.name || "").split(".")[0] || "?"; }
function portMap(s) {
  var m = {};
  (s || "").split(";").forEach(function(p) {
    var a = p.split(":");
    if (a[0] && a[1]) m[a[0].trim().toLowerCase()] = a[1].trim();
  });
  return m;
}
function probe(args, ip, port) {
  var t = Date.now(), opts = {url:"http://" + ip + ":" + port + "/", timeout:3};
  if (args.policy) opts.policy = args.policy;
  return get(opts).then(function() { return {ok:true, ms:Date.now()-t}; }).catch(function(e) {
    var msg = String(e);
    if (msg.indexOf("refused") >= 0 || msg.indexOf("reset") >= 0) return {ok:true,ms:Date.now()-t};
    return {ok:false};
  });
}
function fetchDevices(args) {
  return get({url:"https://api.tailscale.com/api/v2/tailnet/-/devices",headers:{Authorization:"Bearer " + args.key},timeout:8}).then(function(r) {
    if (r.resp.status === 401 || r.resp.status === 403) throw new Error("API Key 无效或已过期");
    if (r.resp.status !== 200) throw new Error("API 返回 " + r.resp.status);
    return JSON.parse(r.data).devices || [];
  });
}
(function() {
  var args = parseArgs();
  function fail(msg) { $done({title:"Tailscale Status",content:msg,style:"error",icon:"globe","icon-color":"#FF3B30"}); }
  console.log("[ts] start, trigger=" + (typeof $trigger !== "undefined" ? $trigger : "-"));
  if (!args.key) return fail("未配置 API Key");
  fetchDevices(args).then(function(devices) {
    var selfKey = (args.self || "").toLowerCase();
    if (selfKey) devices = devices.filter(function(d) { return name(d).toLowerCase().indexOf(selfKey) < 0; });
    devices.sort(function(a,b) { if (online(a) !== online(b)) return online(a) ? -1 : 1; return name(a).localeCompare(name(b)); });
    var slow = parseInt(args.slow,10) || 200, defPort = args.port || "80", map = portMap(args.map);
    var ips = function(d) { return (d.addresses || []).filter(function(x) { return x.indexOf(".") >= 0; })[0] || ""; };
    return Promise.all(devices.map(function(d) { return online(d) && ips(d) ? probe(args,ips(d),map[name(d).toLowerCase()] || defPort) : Promise.resolve(null); })).then(function(probes) {
      var count = 0, slowCount = 0, lines = [];
      devices.forEach(function(d,i) {
        if (i > 0) lines.push("┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄");
        var on = online(d), p = probes[i], slowDevice = on && p && p.ok && p.ms >= slow;
        if (on) count++; if (slowDevice) slowCount++;
        lines.push((on ? "🟢 " : "🔴 ") + name(d) + "  " + (!on ? "离线 · " + ago(d.lastSeen) : p && p.ok ? p.ms + " ms" : "可达性未知"));
        lines.push("  " + (d.os || d.clientType || d.platform || "未知"));
        lines.push("  " + (ips(d) || "无 IP"));
        if (d.name) lines.push("  " + d.name);
        if (!d.keyExpiryDisabled && d.expires) {
          var days = Math.ceil((Date.parse(d.expires)-Date.now())/86400000);
          if (days <= 14) lines.push("  ⚠ Key " + (days <= 0 ? "过期" : days + "天"));
        }
      });
      var account = devices.map(function(d) { return d.user || d.owner || d.login || ""; }).filter(Boolean)[0] || "";
      lines.unshift("┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄");
      lines.unshift("设备 " + devices.length + "  ·  在线 " + count + "  ·  离线 " + (devices.length-count));
      if (account) lines.unshift("账户 " + account);
      var style = count < devices.length || slowCount ? "info" : "good";
      $done({title:"Tailscale Status",content:lines.join(String.fromCharCode(10)),style:style,icon:"globe","icon-color":style==="good" ? "#34C759" : "#007AFF"});
    });
  }).catch(function(e) { fail(String(e && e.message || e)); });
})();