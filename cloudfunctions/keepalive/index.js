// 定时保活 trackingTable 云函数
// 目的：定时 ping，防止云函数实例被回收，避免用户首次打开时遇到约 3 秒冷启动
// 说明：纯定点保活，无业务副作用。trackingTable 收到 keepalive 会立即返回，开销极小。

const https = require('https');

const TARGET = 'https://kk-quotation-d2gtggelpcd901498.service.tcloudbase.com/trackingTable';

function ping() {
  return new Promise(function (resolve) {
    const t0 = Date.now();
    const data = JSON.stringify({ action: 'keepalive' });
    const req = https.request(TARGET, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      timeout: 15000,
      rejectUnauthorized: false
    }, function (r) {
      r.resume();
      r.on('end', function () {
        console.log('  trackingTable ping: HTTP ' + r.statusCode + ' ' + (Date.now() - t0) + 'ms');
        resolve(true);
      });
    });
    req.on('error', function (e) {
      console.log('  trackingTable ping 失败: ' + e.message);
      resolve(false);
    });
    req.on('timeout', function () {
      req.destroy();
      console.log('  trackingTable ping 超时');
      resolve(false);
    });
    req.write(data);
    req.end();
  });
}

exports.main = async function () {
  const t = Date.now();
  await ping();
  return { ok: true, ms: Date.now() - t, at: new Date().toISOString() };
};
