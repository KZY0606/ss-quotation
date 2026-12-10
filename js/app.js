/**
 * KK不锈钢报价系统 - 主应用逻辑
 */
const App = (() => {
  let dataItems = [];
  let results = [];
  let allExpanded = false;

  // 美金汇率状态（中国银行美元现汇买入价，每 100 美元的人民币）
  // live 来自 rate.json（GitHub Actions 定时抓中行官网）；manual 为用户手动覆盖（localStorage）
  let rateState = { live: null, liveTime: null, liveSource: null, manual: null };
  // 贸易术语状态：EXW 默认；FOB/CIF 加价（USD/吨）手动填写，持久化
  let termState = { term: 'EXW', fobUsd: 0, cifUsd: 0 };
  // 附加费用（人民币/吨，勾选生效）：公司运营费 / 资金占用利息 / 利润
  let extrasState = {
    opFee: { on: false, val: 0 },
    interest: { on: false, val: 0 },
    profit: { on: false, val: 0 }
  };
  const EXTRA_KEYS = { opFee: 'kk_extra_opfee', interest: 'kk_extra_interest', profit: 'kk_extra_profit' };

  // 各产地 201 基价（新结构：产地 → 4 个宽度档 × J1/J2/J3/J4）
  // { 产地: { b1: {201J1,201J2,201J3,201J4}, b2: {...}, b3: {...}, b4: {...} } }
  let originPrices = {};
  let originOrder = [...ORIGIN_PRESETS];
  let lockedOrigins = {};
  // v1.0.230：新增产地「宝嘉」——只有四尺（1219/1240、1250/1280 两档），J1-J4 × 2B/2BB/BA/2BA 共 12 种基价
  const ORIGINS_201 = ['宏旺', '宝嘉'];
  // 304 产地顺序（2026-08-20 用户指定）：象屿、宏旺、上克、甬金、张浦、太钢
  // v1.0.237（用户规则）：304 产地「象屿」改名为「象屿」
  // 旧名兼容：云端/本地历史数据的 key 仍是「象屿」，读取时统一归一为「象屿」，避免已保存基价丢失
  function normalizeOrigin304(o) {
    var s = String(o == null ? '' : o).trim();
    if (s === '德龙' || s === '德龙304') return '象屿';
    return s;
  }
  const ORIGINS_304 = ['象屿', '宏旺', '上克', '甬金', '张浦', '太钢'];
  // 各产地 J2 基价 (304)
  let originPrices304 = {};
  let lockedOrigins304 = {};
  // 各产地 316L 基价（仅已配置数据的产地）
  const ORIGINS_316L = ['甬金', '张浦', '太钢'];
  let originPrices316L = {};
  let lockedOrigins316L = {};
  // v1.0.96 五尺（1500/1524/1530mm）基价：仅部分产地提供
  let fiveFootPrices304 = {};
  let fiveFootPrices316L = {};
  let fiveFootPrices400 = {};
  let lockedFiveFoot304 = {};
  let lockedFiveFoot316L = {};
  let lockedFiveFoot400 = {};
  // 北港 201J1/J5 基价（2026-09-05：北港供 J1 与 J5，均单独一行填写、不分宽度）
  let beigangJ1Price = 0;
  let beigangJ1Locked = false;
  let beigangJ5Price = 0;
  let beigangJ5Locked = false;
  // v1.0.235（用户规则）：北港新增 J3 / J4 基价（四尺 1219/1240，表面仅 2B）
  let beigangJ3Price = 0;
  let beigangJ3Locked = false;
  let beigangJ4Price = 0;
  let beigangJ4Locked = false;
  // v1.0.215 梓烨（原「本地201(压延)」）：J1-J4 单值基价（不分宽度档）
  const BENDI201_J = ['201J1', '201J2', '201J3', '201J4'];
  let bendi201Prices = { '201J1': 0, '201J2': 0, '201J3': 0, '201J4': 0 };
  let bendi201Locked = false;

  // 201 基价空结构
  // v1.0.229（2026-12-10 用户规则）：201 基价行 J1/2B~J4/2B（原 J1~J4）；另增 J1/2BB~J4/2BB（2BB 价另填）
  const J2B_KEYS = ['201J1', '201J2', '201J3', '201J4'];
  const J2BB_KEYS = ['201J1/2BB', '201J2/2BB', '201J3/2BB', '201J4/2BB'];
  // v1.0.230（宝嘉）：BA / 2BA 表面也按 J 系列分别定价
  const JBA_KEYS = ['201J1/BA', '201J2/BA', '201J3/BA', '201J4/BA'];
  const J2BA_KEYS = ['201J1/2BA', '201J2/2BA', '201J3/2BA', '201J4/2BA'];
  // 单个产地要展示哪些基价行（宝嘉 = 2B/2BB/BA/2BA 四组 × 4 = 12 行）
  function originRowKeys(origin) {
    if (origin === '宝嘉') return J2B_KEYS.concat(J2BB_KEYS, JBA_KEYS, J2BA_KEYS);
    if (origin === '宏旺') return J2B_KEYS.concat(J2BB_KEYS, JBA_KEYS, J2BA_KEYS);
    return J2B_KEYS.concat(J2BB_KEYS);
  }
  // v1.0.231：201 已删除 1250/1280 → 所有产地的四尺都只有 1219/1240 一列；五尺统一放面板最后
  function originWidthBands(origin) {
    return [{ band: 2, label: '1219/1240' }];
  }
  function keyLabel(mat) {
    return mat.replace('201', '').replace(/^(J[1-4])$/, '$1/2B');
  }
  function emptyBandPrices() {
    const o = {};
    J2B_KEYS.concat(J2BB_KEYS, JBA_KEYS, J2BA_KEYS).forEach(k => { o[k] = 0; });
    return o;
  }
  // 1500/1530 宽板：按厚度分档的空结构（J4 暂不支持）
  function emptyThickPrices(mat) {
    const m = mat || '201J1';
    const keys = (PricingEngine.THICK_BANDS_1500_LABELS && PricingEngine.THICK_BANDS_1500_LABELS[m]) ? PricingEngine.THICK_BANDS_1500_LABELS[m].map((_, i) => 't' + (i + 1)) : ['t1','t2','t3','t4','t5','t6'];
    const o = {};
    keys.forEach(k => { o[k] = 0; });
    return o;
  }
  function emptyOrigin201() {
    return {
      b1: emptyBandPrices(), b2: emptyBandPrices(), b3: emptyBandPrices(),
      b4: {
        '201J1': emptyThickPrices('201J1'),
        '201J2': emptyThickPrices('201J2'),
        '201J3': emptyThickPrices('201J3')
      }
    };
  }
  // 400系基价（按材质+表面）
  let prices400 = {};
  let lockedPrices400 = {};
  // v1.0.180 热轧（201/NO.1）基价：产地一行一个价（不分宽度档）
  let hot201Prices = {};
  let lockedHot201 = {};
  const PRODUCTS_400 = [
    // 410 系列
    { origin: '甬金', material: '410S/BA' },
    { origin: '上克', material: '410S/BA' },
    { origin: '宏旺', material: '410S/2BA' },
    { origin: '瑞钢', material: '410S/2BA' },
    { origin: '瑞钢', material: '410S/2BA(非标)' },
    // 430 系列
    { origin: '甬金', material: '430B/BA' },
    { origin: '甬金', material: '430/BA' },
    { origin: '上克', material: '430B/BA' },
    { origin: '上克', material: '430/BA' },
    { origin: '宏旺', material: '430W/2BA' },
    { origin: '宏旺', material: '430W/2BB' },
    { origin: '瑞钢', material: '430B/2BA' },
    { origin: '硕阳', material: '430/BA' },
  ];
  // 400系面板分组渲染（2026-08-20 用户指定：410/430 分板块；产地顺序 甬金→上克→宏旺→瑞钢）
  const PRODUCTS_400_GROUPS = [
    {
      title: '410 系列',
      items: [
        { origin: '甬金', material: '410S/BA' },
        { origin: '上克', material: '410S/BA' },
        { origin: '宏旺', material: '410S/2BA' },
        { origin: '瑞钢', material: '410S/2BA' },
        { origin: '瑞钢', material: '410S/2BA(非标)' },
      ]
    },
    {
      title: '430 系列',
      items: [
        { origin: '甬金', material: '430B/BA' },
        { origin: '甬金', material: '430/BA' },
        { origin: '上克', material: '430B/BA' },
        { origin: '上克', material: '430/BA' },
        { origin: '宏旺', material: '430W/2BA' },
        { origin: '宏旺', material: '430W/2BB' },
        { origin: '瑞钢', material: '430B/2BA' },
        { origin: '硕阳', material: '430/BA' },
      ]
    }
  ];
  // 400系材质名标准化：Excel中的"非标"可能没有括号
  function normalize400Material(m) {
    return (m || '').replace(/\(?非标\)?/g, '(非标)').replace(/（非标）/g, '(非标)');
  }

  // 用户自定义价格覆盖（保护膜、表面加工费等）
  let priceOverrides = { filmFees: {}, surfaceFees: {}, surfaceTiers: {}, filmLocked: {}, surfaceLocked: {}, colorFees: {}, colorLocked: {} };

  // ========== 基价计算 ==========
  function isFiveFootWidth(width) {
    const w = parseFloat(width);
    return w === 1500 || w === 1524 || w === 1530;
  }

  function getMaterialPrice(origin, material, surface, width, thickness) {
    // v1.0.180 热轧 201/NO.1：产地一行基价（材质带 /NO.1 或 表面列 NO.1 触发）
    const _mU = String(material || '').toUpperCase();
    const _sU = String(surface || '').toUpperCase().replace(/\s+/g, '');
    const _mBaseU = _mU.replace(/\/NO\.1$/, '');
    if (/^201(J[1-5])?$/.test(_mBaseU) && (_mU !== _mBaseU || _sU === 'NO.1' || _sU === 'NO1' || _sU === '热轧')) {
      // v1.0.181/184：基价粒度 = 产地 × J × 尺段（四尺 1219/1240 / 五尺 1500-1530 / 窄带 630-810；无 J 后缀按 J2）
      const mJ = (_mBaseU === '201') ? '201J2' : _mBaseU;
      const _oN = String(origin || '').trim();
      const _narrowO = (PricingEngine.HOT201_NARROW_ORIGINS || []).indexOf(_oN) !== -1;
      const _wN = parseFloat(width);
      const _ft = _narrowO ? 'N' : ((_wN > 1240) ? '5' : '4');
      const hp = hot201Prices[_oN + '-' + mJ + '-' + _ft];
      return (hp && hp > 0) ? hp : null;
    }
    // 400系：查独立基价表（按产地+材质），410S/BA 是一个整体材质名
    if (origin && material) {
      // v1.0.225（2026-09-14 用户规则）：400 系「材质/表面」写法
      // 材质列只写材质（430B / 430 / 410S / 430W）、表面列写表面（BA / 2BA）时，
      // 自动组合成「材质/表面」去匹配基价面板；400 系所有产地一致
      const _c400 = [normalize400Material(material)];
      if (String(material).indexOf('/') < 0 && String(surface || '').trim()) {
        _c400.push(normalize400Material(String(material).trim() + '/' + String(surface).trim()));
      }
      for (const normMat of _c400) {
        if (!PRODUCTS_400.some(p => p.origin === origin && p.material === normMat)) continue;
        const key = origin + '-' + normMat;
        // v1.0.96 五尺（1500/1524/1530mm）：仅宏旺410S/2BA、宏旺430W/2BA 提供
        if (isFiveFootWidth(width)) {
          if (!FIVE_FOOT_ORIGINS['400'].includes(key)) continue;
          const p = fiveFootPrices400[key];
          return (p && p > 0) ? p : null;
        }
        return prices400[key] || null;
      }
    }
    if (material === '304' || material.startsWith('304')) {
      if (isFiveFootWidth(width)) {
        if (FIVE_FOOT_ORIGINS['304'].includes(origin)) {
          const p = fiveFootPrices304[origin];
          return (p && p > 0) ? p : null;
        }
        return null;
      }
      const p = originPrices304[origin];
      return (p && p > 0) ? p : null;
    }
    if (material === '316L') {
      if (isFiveFootWidth(width)) {
        if (FIVE_FOOT_ORIGINS['316L'].includes(origin)) {
          const p = fiveFootPrices316L[origin];
          return (p && p > 0) ? p : null;
        }
        return null;
      }
      const p = originPrices316L[origin];
      return (p && p > 0) ? p : null;
    }
    // 201 系：按 产地 → 宽度档 → 材质(J1/J2/J3/J4) 取基价；J5 仅北港，不分宽度
    const is201 = material === '201' || (material && /^201J[1-5]$/.test(material));
    if (is201) {
      if (material === '201J5') {
        return (beigangJ5Price > 0) ? beigangJ5Price : null;
      }
      // 2026-09-05 用户规则：北港产地供 201J1，单独一行填基价、不分宽度；宏旺等其他产地仍走宽度矩阵
      // 2026-09-05 用户规则：北港产地供 201J1，单独一行填基价、不分宽度；宏旺等其他产地仍走宽度矩阵
      // v1.0.235：北港扩展为 J1 / J3 / J4（表面均仅 2B），各占一行、不分宽度
      if (origin === '北港' && (material === '201J1' || material === '201J3' || material === '201J4')) {
        const _bgMap = { '201J1': beigangJ1Price, '201J3': beigangJ3Price, '201J4': beigangJ4Price };
        const _bgv = _bgMap[material];
        return (_bgv > 0) ? _bgv : null;
      }
      // v1.0.215 梓烨（原「本地201(压延)」）：J1-J4 单值基价，不分宽度档；旧名/'压延' 简称归一
      if (origin === '梓烨' || origin === '梓烨201' || origin === '本地201(压延)' || origin === '本地201' || origin === '本地' || origin === '压延') {
        const bj = (material === '201') ? '201J2' : material;
        const bp = bendi201Prices[bj];
        return (bp && bp > 0) ? bp : null;
      }
      if (origin === '北港') return null; // 北港目前仅 201J1/J5
      const w = parseFloat(width);
      const band = WIDTH_TO_BAND_201[w];
      if (band === undefined || band === null) return null; // 宽度不在档
      const matKey = material === '201' ? '201J2' : material;
      const prices = originPrices[origin] || {};
      if (band === 4) {
        // 1500/1530 宽板：按 材质 → 厚度档位 取基价（J4 暂不支持）
        if (matKey === '201J4') return null;
        const tk = PricingEngine.getThickBand1500(matKey, thickness);
        if (tk === null) return null; // 厚度不在档位
        const b4 = prices.b4 || {};
        const m = b4[matKey] || {};
        const v = m[tk];
        return (v && v > 0) ? v : null;
      }
      const b = prices['b' + band] || {};
      const v = b[matKey];
      return (v && v > 0) ? v : null;
    }
    return null;
  }

  // ========== DOM Cache ==========
  const els = {};
  function dom(id) { return document.getElementById(id); }

  function init() {
    // Initialize origin prices
    originOrder.forEach(o => { originPrices[o] = emptyOrigin201(); });
    originPrices['宏旺'].b2['201J2'] = 7800; // default（1219/1240 档）
    originOrder.forEach(o => { originPrices304[o] = 0; });
    originOrder.forEach(o => { originPrices316L[o] = 0; });
    loadLockedPrices(); // 恢复已锁定的价格（201 + 304 + 316L）
    loadPrices400();    // 恢复400系基价
    loadHot201();       // v1.0.180 恢复热轧 201/NO.1 基价
    loadBendi201();     // v1.0.215 恢复梓烨（原「本地201(压延)」）基价
    loadPriceOverrides(); // 恢复保护膜/表面加工费覆盖
    PricingEngine.setUserOverrides(priceOverrides); // 注入引擎

    cacheDom();
    initUsdRate();
    initTradeTerm();
    initInspect(); // v1.0.135 全检费（价格可改，localStorage 记忆）
    initExtras();
    bindEvents();
    renderOriginGrid();
    renderHotBase(); // v1.0.180 热轧基价面板
    renderFilmConfig();
    renderSurfaceConfig();
    renderSheetSurfaceConfig();
    renderSheetColorConfig();
    renderPriceReference();
    // 更新版本号
    const vb = document.getElementById('versionBadge');
    if (vb && typeof APP_VERSION !== 'undefined') vb.textContent = 'v' + APP_VERSION;
    const fv = document.getElementById('footerVersion');
    if (fv && typeof APP_VERSION !== 'undefined') fv.textContent = 'v' + APP_VERSION;
    initChangelog();
    updateAllDerived();
    render();
    initPriceSync(); // v1.0.119 基价云端同步（拉取老板发布的最新基价）
    initFilmSync(); // v1.0.124 保护膜价云端同步（拉取老板发布的最新膜价）
    initSurfaceSync('surfaces', 'surfacePublishBar', 'surfaceStatusText', 'publishSurfaceBtn', '📢 发布当前表面加工价格'); // v1.0.127 表面加工价一键发布
    initSurfaceSync('sheetSurfaces', 'sheetSurfacePublishBar', 'sheetSurfaceStatusText', 'publishSheetSurfaceBtn', '📢 发布当前单张加工价格'); // v1.0.127 单张加工价一键发布
  }

  // ===== 更新公告 v1.0.111 =====
  function initChangelog() {
    const btn = dom('changelogBtn');
    const overlay = dom('changelogOverlay');
    if (!btn || !overlay || typeof CHANGELOG === 'undefined' || !CHANGELOG.length) return;
    btn.addEventListener('click', openChangelog);
    dom('changelogClose').addEventListener('click', closeChangelog);
    dom('changelogOk').addEventListener('click', () => {
      try { localStorage.setItem('kk_last_seen_version', CHANGELOG[0].v); } catch (e) {}
      closeChangelog();
    });
    overlay.addEventListener('click', e => { if (e.target === overlay) closeChangelog(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeChangelog(); });
    // 新版本（或新用户）自动弹出
    let seen = null;
    try { seen = localStorage.getItem('kk_last_seen_version'); } catch (e) {}
    if (seen !== CHANGELOG[0].v) openChangelog();
  }

  function openChangelog() {
    const overlay = dom('changelogOverlay');
    const body = dom('changelogBody');
    if (!overlay || !body) return;
    // v1.0.113 用户规则：按「近两天」过滤（今天+昨天，按公告日期），不再固定条数
    const dayCut = new Date();
    dayCut.setDate(dayCut.getDate() - 1);
    dayCut.setHours(0, 0, 0, 0);
    let show = CHANGELOG.filter(cc => {
      const d = new Date(cc.date + 'T00:00:00');
      return !isNaN(d.getTime()) && d >= dayCut;
    });
    // 过滤为空时的缩底：显示最新一条
    if (!show.length) show = CHANGELOG.slice(0, 1);
    let h = '';
    show.forEach((c, i) => {
      const items = c.items.map(it => '<li>' + it + '</li>').join('');
      if (i === 0) {
        h += '<div class="changelog-item changelog-first">' +
          '<div class="changelog-ver">v' + c.v + ' <span class="changelog-date">' + c.date + '</span>' + (isNewChangelog() ? '<span class="changelog-tag">新</span>' : '') + '</div>' +
          '<div class="changelog-item-title">' + c.title + '</div>' +
          '<ul>' + items + '</ul>' +
          '</div>';
      } else {
        h += '<details class="changelog-item"><summary>' +
          '<span class="changelog-ver">v' + c.v + '</span> <span class="changelog-date">' + c.date + '</span> <span class="changelog-item-title">' + c.title + '</span>' +
          '</summary><ul>' + items + '</ul></details>';
      }
    });
    h += '<div class="changelog-hint">显示近两天的更新公告共 ' + show.length + ' 条（更新频繁，只保留最近两天）</div>';
    body.innerHTML = h;
    overlay.style.display = 'flex';
  }

  function closeChangelog() {
    const overlay = dom('changelogOverlay');
    if (overlay) overlay.style.display = 'none';
  }

  function isNewChangelog() {
    let seen = null;
    try { seen = localStorage.getItem('kk_last_seen_version'); } catch (e) {}
    return seen !== CHANGELOG[0].v;
  }

  function cacheDom() {
    els.calcBtn = dom('calculateBtn'); els.expBtn = dom('exportBtn'); els.expBtn2 = dom('exportBtn2'); els.contractBtn = dom('contractBtn');
    els.clearBtn = dom('clearBtn');
    els.fileInput = dom('fileInput'); els.tBody = dom('resultBody');
    els.emptyState = dom('emptyState'); els.resultCard = dom('resultCard');
    els.totalC = dom('totalCount'); els.okC = dom('successCount'); els.errC = dom('errorCount');
    els.minP = dom('minSaleTax'); els.maxP = dom('maxSaleTax');
    els.freeText = dom('freeText'); els.parseTextBtn = dom('parseTextBtn');
    els.calcModeSheet = dom('calcModeSheet');
    els.calcModeCustom = dom('calcModeCustom');
    els.customUnitBar = dom('customUnitBar');
    els.inspectFeeVal = dom('inspectFeeVal');
    els.thSaleTax = dom('thSaleTax'); els.thSaleNoTax = dom('thSaleNoTax');
    els.thWeight = dom('thWeight'); els.thCostTax = dom('thCostTax'); els.thCostNoTax = dom('thCostNoTax');
    els.rateBar = dom('rateBar'); els.rateLive = dom('rateLive'); els.rateManual = dom('rateManual'); els.rateReset = dom('rateReset');
    els.termBar = dom('termBar'); els.termRadios = document.querySelectorAll('input[name="tradeTerm"]');
    els.fobSurcharge = dom('fobSurcharge'); els.cifSurcharge = dom('cifSurcharge');
    els.extrasBar = dom('extrasBar');
    els.totalBar = dom('totalBar'); els.totalValue = dom('totalValue');
    els.extraItems = { opFee: { on: dom('opFeeOn'), val: dom('opFeeVal'), item: null },
                      interest: { on: dom('interestOn'), val: dom('interestVal'), item: null },
                      profit: { on: dom('profitOn'), val: dom('profitVal'), item: null } };
    els.extraItems.opFee.item = els.extraItems.opFee.on.closest('.extra-item');
    els.extraItems.interest.item = els.extraItems.interest.on.closest('.extra-item');
    els.extraItems.profit.item = els.extraItems.profit.on.closest('.extra-item');
    els.originRows201 = dom('originRows201'); els.originRows304 = dom('originRows304');
    els.originRows316L = dom('originRows316L');
    els.newOriginInput = dom('newOriginInput');
    els.addOriginBtn = dom('addOriginBtn'); els.expandAllBtn = dom('expandAllBtn');
  }

  function bindEvents() {
    els.calcBtn.addEventListener('click', runCalc);
    els.expBtn.addEventListener('click', exportResults);
    els.expBtn2.addEventListener('click', exportResults);
    els.contractBtn.addEventListener('click', openContractModal);
    const cOv = dom('contractOverlay');
    if (cOv) {
      cOv.addEventListener('click', e => { if (e.target === cOv) closeContractModal(); });
      const cOk = dom('contractOk'), cCancel = dom('contractCancel'), cClose = dom('contractClose');
      if (cOk) cOk.addEventListener('click', exportContractResults);
      if (cCancel) cCancel.addEventListener('click', closeContractModal);
      if (cClose) cClose.addEventListener('click', closeContractModal);
    }
    els.clearBtn.addEventListener('click', clearAll);
    // v1.0.122 压花工艺勾选 ↔ 表面输入联动（小珠光 linen / 小方格 square，各 +300元/吨）
    // v1.0.133 新增：6WL（85元/㎡）、喷砂（3元/㎡，需单张高普8K打底）
    const embossCbs = { linen: dom('manualEmbossLinen'), square: dom('manualEmbossSquare'), wl6: dom('manualEmbossWl6'), sandblast: dom('manualSandblast') };
    const surfInput = dom('manualSurface');
    if (surfInput) {
      const embossMatch = {
        linen: (x) => /^linen$/i.test(x) || /小珠光/.test(x),
        square: (x) => /^square(\s+embossed)?$/i.test(x) || /小方格/.test(x),
        wl6: (x) => /^6wl$/i.test(x) || /^6WL$/.test(x),
        sandblast: (x) => /^sandblast$/i.test(x) || /喷砂/.test(x)
      };
      const stripSeg = (v, key) => v.split('+').map(x => x.trim()).filter(x => {
        if (!x) return false;
        return !embossMatch[key](x);
      }).join('+');
      Object.keys(embossCbs).forEach(key => {
        const cb = embossCbs[key];
        if (!cb) return;
        cb.addEventListener('change', () => {
          let v = (surfInput.value || '').trim();
          if (cb.checked) {
            if (key === 'sandblast') {
              // 喷砂需单张高普8K 打底：无打底或打底非单张高普8K 时自动设为单张高普8K
              const base = v.split('+').map(x => x.trim()).filter(x => x && !embossMatch.sandblast(x)).join('+');
              if (!/单张高普8K/.test(base)) surfInput.value = '单张高普8K+喷砂';
              else surfInput.value = (base ? base : '单张高普8K') + '+喷砂';
            } else {
              const b = stripSeg(v, key);
              surfInput.value = b ? b + '+' + key : key;
            }
          } else {
            surfInput.value = stripSeg(v, key);
          }
        });
      });
      surfInput.addEventListener('input', () => {
        const v = surfInput.value || '';
        Object.keys(embossCbs).forEach(key => {
          const cb = embossCbs[key];
          if (!cb) return;
          cb.checked = v.split('+').some(x => embossMatch[key](x.trim()));
        });
      });
    }
    els.fileInput.addEventListener('change', handleFile);
    els.parseTextBtn.addEventListener('click', parseText);
    els.addOriginBtn.addEventListener('click', addOrigin);
    els.expandAllBtn.addEventListener('click', toggleAllExpand);

    // 美金汇率：手动覆盖 + 恢复实时
    els.rateManual.addEventListener('input', () => {
      const v = parseFloat(els.rateManual.value);
      if (!isNaN(v) && v > 0) {
        rateState.manual = v;
        try { localStorage.setItem(USD_RATE_KEY_MANUAL, String(v)); } catch (e) {}
      } else {
        rateState.manual = null;
        try { localStorage.removeItem(USD_RATE_KEY_MANUAL); } catch (e) {}
      }
      renderRateBar(); render();
    });
    els.rateReset.addEventListener('click', () => {
      rateState.manual = null;
      els.rateManual.value = '';
      try { localStorage.removeItem(USD_RATE_KEY_MANUAL); } catch (e) {}
      renderRateBar(); render();
      showToast('已恢复实时汇率', 'info');
    });

    // 贸易术语：EXW/FOB/CIF 单选 + FOB/CIF 美元加价
    els.termRadios.forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      termState.term = r.value;
      try { localStorage.setItem(TERM_KEY, r.value); } catch (e) {}
      render();
    }));
    els.fobSurcharge.addEventListener('input', () => {
      const v = parseFloat(els.fobSurcharge.value);
      termState.fobUsd = (!isNaN(v) && v >= 0) ? v : 0;
      try { localStorage.setItem(TERM_KEY_FOB, String(termState.fobUsd)); } catch (e) {}
      render();
    });
    els.cifSurcharge.addEventListener('input', () => {
      const v = parseFloat(els.cifSurcharge.value);
      termState.cifUsd = (!isNaN(v) && v >= 0) ? v : 0;
      try { localStorage.setItem(TERM_KEY_CIF, String(termState.cifUsd)); } catch (e) {}
      render();
    });

    // 附加费用：勾选生效 + 金额输入（人民币/吨）
    ['opFee', 'interest', 'profit'].forEach(k => {
      const it = els.extraItems[k];
      it.on.addEventListener('change', () => {
        extrasState[k].on = it.on.checked;
        it.val.disabled = !it.on.checked;
        it.item.classList.toggle('disabled', !it.on.checked);
        try { localStorage.setItem(EXTRA_KEYS[k], JSON.stringify(extrasState[k])); } catch (e) {}
        render();
      });
      it.val.addEventListener('input', () => {
        const v = parseFloat(it.val.value);
        extrasState[k].val = (!isNaN(v) && v > 0) ? v : 0;
        try { localStorage.setItem(EXTRA_KEYS[k], JSON.stringify(extrasState[k])); } catch (e) {}
        render();
      });
    });

    // 价格参数配置选项卡切换
    document.querySelectorAll('.config-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.config-tab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.config-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        const panel = document.querySelector(`.config-panel[data-config="${btn.dataset.config}"]`);
        if (panel) panel.classList.add('active');
        // 渲染对应面板
        if (btn.dataset.config === 'films') renderFilmConfig();
        if (btn.dataset.config === 'surfaces') renderSurfaceConfig();
        if (btn.dataset.config === 'sheetSurfaces') renderSheetSurfaceConfig();
        if (btn.dataset.config === 'sheetColors') renderSheetColorConfig();
        if (btn.dataset.config === 'reference') renderPriceReference();
        if (btn.dataset.config === 'coilMarkup') renderCoilMarkupConfig();
      });
    });


  }

  // ========== 产地价格管理 ==========
  function renderOriginGrid() {
    renderOriginGrid201();
    renderOriginGrid304();
    renderOriginGrid316L();
    renderPrices400();
  }

  function renderOriginGrid201() {
    els.originRows201.innerHTML = '';
    // v1.0.231：所有产地的四尺基价并排放进同一张表（宏旺 / 宝嘉相邻），五尺版块统一放到面板最后
    const _4ft = document.createElement('div');
    _4ft.className = 'origin-4ft-grid';
    const _wide = [];   // 五尺版块（暂存，最后再插入）
    ORIGINS_201.forEach(origin => {
      const prices = originPrices[origin] || emptyOrigin201();
      originPrices[origin] = prices;
      const locked = !!lockedOrigins[origin];
      const div = document.createElement('div');
      div.className = 'origin-block-201 origin-4ft-col';
      let html = `
        <div class="origin-row origin-head201">
          <span class="oname201">${origin}</span>
          ${originWidthBands(origin).map(function (b) { return '<span class="oband201">' + b.label + '</span>'; }).join('')}
          <button class="o-lock ${locked ? 'locked' : ''}" data-origin="${origin}" data-mat="201" title="${locked ? '点击解锁' : '点击锁定'}">${locked ? '🔒' : '🔓'}</button>
        </div>`;
      originRowKeys(origin).forEach(mat => {
        const _lab = keyLabel(mat);
        html += `
        <div class="origin-row origin-row-201">
          <span class="omat201">${_lab}</span>
          ${originWidthBands(origin).map(function (o) { return o.band; }).map(b => `<input type="number" class="origin201-input" data-origin="${origin}" data-band="${b}" data-mat="${mat}" value="${(prices['b'+b] || {})[mat] > 0 ? prices['b'+b][mat] : ''}" step="10" placeholder="未填" ${locked ? 'readonly' : ''}></div>`).join('')}
        </div>`;
      });
      div.innerHTML = html;
      _4ft.appendChild(div);

      // 1500/1530 五尺版块（按厚度分基价；J4 暂不支持；仅宏旺）— 暂存，最后插入
      const thickLabels = (PricingEngine.THICK_BANDS_1500_LABELS) || {};
      if (origin === '宏旺' && Object.keys(thickLabels).length) {
        const tb = document.createElement('div');
        tb.className = 'origin-block-201 thick-block-1500';
        const b4 = (originPrices['宏旺'].b4) || {};
        let th = `
          <div class="origin-row origin-head201 thick-head1500">
            <span class="oname201">宏旺 201 · 1500/1530 宽板</span>
            <span class="oband201 thick-note">按厚度分基价（元/吨）</span>
          </div>`;
        Object.entries(thickLabels).forEach(([mat, arr]) => {
          const mp = (b4[mat]) || {};
          th += `
          <div class="origin-row origin-row-201 thick-row-1500">
            <span class="omat201">${mat.replace('201','')}</span>
            ${arr.map((lab, i) => {
              const tk = 't' + (i + 1);
              return `<div class="thick-cell"><span class="thick-label">${lab}</span><input type="number" class="origin201-thick-input" data-origin="${origin}" data-mat="${mat}" data-thick="${tk}" value="${mp[tk] > 0 ? mp[tk] : ''}" step="10" placeholder="未填" ${locked ? 'readonly' : ''}></div>`;
            }).join('')}
          </div>`;
        });
        tb.innerHTML = th;
        _wide.push(tb);
      }
    });
    els.originRows201.appendChild(_4ft);
    bindOrigin201Inputs();
    document.querySelectorAll('.o-lock[data-mat="201"]').forEach(btn => {
      btn.addEventListener('click', () => {
        lockedOrigins[btn.dataset.origin] = !lockedOrigins[btn.dataset.origin];
        saveLockedPrices();
        renderOriginGrid201();
      });
    });

    // v1.0.215 梓烨（原「本地201(压延)」）：J1-J4 单值基价行（紧跟北港行后）
    const bd = document.createElement('div');
    bd.className = 'origin-row origin-row-fixed4';
    bd.innerHTML = `
      <span class="oname">梓烨</span>
      ${BENDI201_J.map(j => `<div class="oj2"><label>${j.replace('201', '')}/2B</label><input type="number" data-bendi="${j}" class="origin-j2-input" value="${bendi201Prices[j] > 0 ? bendi201Prices[j] : ''}" step="10" placeholder="未填" ${bendi201Locked ? 'readonly' : ''}></div>`).join('')}
      <button id="bendi201Lock" class="o-lock ${bendi201Locked ? 'locked' : ''}" title="${bendi201Locked ? '点击解锁' : '点击锁定整行'}">${bendi201Locked ? '🔒' : '🔓'}</button>
      <span class="oderived" style="margin-left:auto;font-size:11px;color:var(--text-muted);flex:0 0 300px;min-width:300px;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">梓烨 201J1-J4 · 仅四尺 1219/1240 · 表面仅 2B</span>
    `;
    // v1.0.236：梓烨行先暂存，与北港一起挂在五尺之前
    const _bdRowEl = bd;
    bd.querySelectorAll('[data-bendi]').forEach(inp => {
      inp.addEventListener('input', () => { const v = parseFloat(inp.value); bendi201Prices[inp.dataset.bendi] = (v > 0) ? v : 0; });
      inp.addEventListener('blur', () => { saveBendi201(); });
    });
    const bdLock = bd.querySelector('#bendi201Lock');
    if (bdLock) bdLock.addEventListener('click', () => { bendi201Locked = !bendi201Locked; saveBendi201(); renderOriginGrid201(); });
    // 北港基价行（v1.0.235：J1/2B、J3/2B、J4/2B、J5/2B 四列，四尺 1219/1240，表面仅 2B）
    const _bgDefs = [
      { k: 'J1', id: 'beigangJ1', get: function () { return beigangJ1Price; }, set: function (v) { beigangJ1Price = v; }, locked: function () { return beigangJ1Locked; }, toggle: function () { beigangJ1Locked = !beigangJ1Locked; } },
      { k: 'J3', id: 'beigangJ3', get: function () { return beigangJ3Price; }, set: function (v) { beigangJ3Price = v; }, locked: function () { return beigangJ3Locked; }, toggle: function () { beigangJ3Locked = !beigangJ3Locked; } },
      { k: 'J4', id: 'beigangJ4', get: function () { return beigangJ4Price; }, set: function (v) { beigangJ4Price = v; }, locked: function () { return beigangJ4Locked; }, toggle: function () { beigangJ4Locked = !beigangJ4Locked; } },
      { k: 'J5', id: 'beigangJ5', get: function () { return beigangJ5Price; }, set: function (v) { beigangJ5Price = v; }, locked: function () { return beigangJ5Locked; }, toggle: function () { beigangJ5Locked = !beigangJ5Locked; } }
    ];
    const bg = document.createElement('div');
    bg.className = 'origin-row origin-row-fixed4';
    bg.innerHTML = '<span class="oname">北港</span>' + _bgDefs.map(function (d) {
      const lk = d.locked();
      return '<div class="oj2"><label>' + d.k + '/2B</label><input type="number" id="' + d.id + 'Price" class="origin-j2-input" value="' + (d.get() > 0 ? d.get() : '') + '" step="10" placeholder="未填"' + (lk ? ' readonly' : '') + '></div>';
    }).join('') + '<button id="beigangLockAll" class="o-lock ' + (_bgDefs.every(function (d) { return d.locked(); }) ? 'locked' : '') + '" title="' + (_bgDefs.every(function (d) { return d.locked(); }) ? '点击解锁' : '点击锁定整行') + '">' + (_bgDefs.every(function (d) { return d.locked(); }) ? '🔒' : '🔓') + '</button>';
    const bgNote = document.createElement('span');
    bgNote.className = 'oderived';
    bgNote.style.cssText = 'margin-left:auto;font-size:11px;color:var(--text-muted);flex:0 0 300px;min-width:300px;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;'
    bgNote.textContent = '北港 201J1/J3/J4/J5 · 仅四尺 1219/1240 · 表面仅 2B';
    bg.appendChild(bgNote);
    // v1.0.236：北港行先暂存，最后按「梓烨 → 北港 → 五尺」顺序挂载
    const _bgRowEl = bg;
    _bgDefs.forEach(function (d) {
      const inp = bg.querySelector('#' + d.id + 'Price');
      if (!inp) return;
      inp.addEventListener('input', function () { d.set(parseFloat(inp.value) || 0); });
      inp.addEventListener('blur', function () { d.set(parseFloat(inp.value) || 0); saveBeigangAll(); });
    });
    const bgLockAll = bg.querySelector('#beigangLockAll');
    if (bgLockAll) bgLockAll.addEventListener('click', function () {
      const now = !_bgDefs.every(function (d) { return d.locked(); });
      _bgDefs.forEach(function (d) { if (d.locked() !== now) d.toggle(); });
      saveBeigangAll(); renderOriginGrid201();
    });

    // ===== v1.0.236 用户规则：四尺产地集中排列 ====
    // 顺序：宏旺/宝嘉（上方两列）→ 梓烨（四尺 J1-J4）→ 北港（四尺 J1/J3/J4/J5）→ 宏旺五尺宽板
    els.originRows201.appendChild(_bdRowEl);
    els.originRows201.appendChild(_bgRowEl);
    _wide.forEach(tb => els.originRows201.appendChild(tb));
  }

  function bindOrigin201Inputs() {
    document.querySelectorAll('.origin201-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const o = inp.dataset.origin, b = inp.dataset.band, m = inp.dataset.mat;
        if (!originPrices[o]) originPrices[o] = emptyOrigin201();
        if (!originPrices[o]['b'+b]) originPrices[o]['b'+b] = emptyBandPrices();
        originPrices[o]['b'+b][m] = parseFloat(inp.value) || 0;
        updateAllDerived();
      });
      inp.addEventListener('blur', () => {
        const o = inp.dataset.origin, b = inp.dataset.band, m = inp.dataset.mat;
        if (!originPrices[o]) originPrices[o] = emptyOrigin201();
        if (!originPrices[o]['b'+b]) originPrices[o]['b'+b] = emptyBandPrices();
        originPrices[o]['b'+b][m] = parseFloat(inp.value) || 0;
        saveLockedPrices();
      });
    });
    // 1500/1530 宽板厚度档输入（b4 按 材质 → 厚度档 存储）
    document.querySelectorAll('.origin201-thick-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const o = inp.dataset.origin, m = inp.dataset.mat, tk = inp.dataset.thick;
        if (!originPrices[o]) originPrices[o] = emptyOrigin201();
        if (!originPrices[o].b4) originPrices[o].b4 = emptyOrigin201().b4;
        if (!originPrices[o].b4[m]) originPrices[o].b4[m] = {};
        originPrices[o].b4[m][tk] = parseFloat(inp.value) || 0;
        updateAllDerived();
      });
      inp.addEventListener('blur', () => {
        const o = inp.dataset.origin, m = inp.dataset.mat, tk = inp.dataset.thick;
        if (!originPrices[o]) originPrices[o] = emptyOrigin201();
        if (!originPrices[o].b4) originPrices[o].b4 = emptyOrigin201().b4;
        if (!originPrices[o].b4[m]) originPrices[o].b4[m] = {};
        originPrices[o].b4[m][tk] = parseFloat(inp.value) || 0;
        saveLockedPrices();
      });
    });

  }

  function renderOriginGrid304() {
    els.originRows304.innerHTML = '';
    ORIGINS_304.forEach(origin => {
      const price304 = originPrices304[origin] || 0;
      const locked304 = !!lockedOrigins304[origin];
      const div = document.createElement('div');
      div.className = 'origin-row';
      div.innerHTML = `
        <span class="oname" style="min-width:56px">${origin}</span>
        <div class="oj2" style="width:90px"><label>304</label><input type="number" class="origin-304-input" data-origin="${origin}" value="${price304 || ''}" step="10" placeholder="未填" style="width:70px;font-size:13px;" ${locked304 ? 'readonly' : ''}></div>
        <button class="o-lock ${locked304 ? 'locked' : ''}" style="padding:0 2px;font-size:11px" data-origin="${origin}" data-mat="304" title="${locked304 ? '点击解锁' : '点击锁定'}">${locked304 ? '🔒' : '🔓'}</button>
        ${FIVE_FOOT_ORIGINS['304'].includes(origin) ? `
        <div class="oj2" style="width:90px"><label>五尺</label><input type="number" class="origin-304-ff-input" data-origin="${origin}" value="${fiveFootPrices304[origin] || ''}" step="10" placeholder="未填" style="width:70px;font-size:13px;" ${lockedFiveFoot304[origin] ? 'readonly' : ''}></div>
        <button class="o-lock ${lockedFiveFoot304[origin] ? 'locked' : ''}" style="padding:0 2px;font-size:11px" data-origin="${origin}" data-mat="304" data-ff="1" title="${lockedFiveFoot304[origin] ? '点击解锁' : '点击锁定'}">${lockedFiveFoot304[origin] ? '🔒' : '🔓'}</button>` : ''}
        <span class="oderived" style="margin-left:4px;font-size:12px;color:var(--text-secondary);">
          ${price304 > 0 ? `基价: <b>${price304.toLocaleString()}</b>` : '<span class="oderived-hint">请填写基价</span>'}
        </span>
      `;
      els.originRows304.appendChild(div);
    });
    bindOriginInputs('.origin-304-input', originPrices304);
    bindOriginInputs('.origin-304-ff-input', fiveFootPrices304);
    document.querySelectorAll('.o-lock[data-mat="304"][data-ff="1"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const o = btn.dataset.origin;
        lockedFiveFoot304[o] = !lockedFiveFoot304[o];
        saveLockedPrices();
        renderOriginGrid304();
      });
    });
    document.querySelectorAll('.o-lock[data-mat="304"]:not([data-ff])').forEach(btn => {
      btn.addEventListener('click', () => {
        lockedOrigins304[btn.dataset.origin] = !lockedOrigins304[btn.dataset.origin];
        saveLockedPrices();
        renderOriginGrid304();
      });
    });
  }

  function renderOriginGrid316L() {
    if (!els.originRows316L) return;
    els.originRows316L.innerHTML = '';
    ORIGINS_316L.forEach(origin => {
      const price316L = originPrices316L[origin] || 0;
      const locked316L = !!lockedOrigins316L[origin];
      const div = document.createElement('div');
      div.className = 'origin-row';
      div.innerHTML = `
        <span class="oname" style="min-width:56px">${origin}</span>
        <div class="oj2" style="width:90px"><label>316L</label><input type="number" class="origin-316L-input" data-origin="${origin}" value="${price316L || ''}" step="10" placeholder="未填" style="width:70px;font-size:13px;" ${locked316L ? 'readonly' : ''}></div>
        <button class="o-lock ${locked316L ? 'locked' : ''}" style="padding:0 2px;font-size:11px" data-origin="${origin}" data-mat="316L" title="${locked316L ? '点击解锁' : '点击锁定'}">${locked316L ? '🔒' : '🔓'}</button>
        ${FIVE_FOOT_ORIGINS['316L'].includes(origin) ? `
        <div class="oj2" style="width:90px"><label>五尺</label><input type="number" class="origin-316L-ff-input" data-origin="${origin}" value="${fiveFootPrices316L[origin] || ''}" step="10" placeholder="未填" style="width:70px;font-size:13px;" ${lockedFiveFoot316L[origin] ? 'readonly' : ''}></div>
        <button class="o-lock ${lockedFiveFoot316L[origin] ? 'locked' : ''}" style="padding:0 2px;font-size:11px" data-origin="${origin}" data-mat="316L" data-ff="1" title="${lockedFiveFoot316L[origin] ? '点击解锁' : '点击锁定'}">${lockedFiveFoot316L[origin] ? '🔒' : '🔓'}</button>` : ''}
        <span class="oderived" style="margin-left:4px;font-size:12px;color:var(--text-secondary);">
          ${price316L > 0 ? `基价: <b>${price316L.toLocaleString()}</b>` : '<span class="oderived-hint">请填写基价</span>'}
        </span>
      `;
      els.originRows316L.appendChild(div);
    });
    bindOriginInputs('.origin-316L-input', originPrices316L);
    bindOriginInputs('.origin-316L-ff-input', fiveFootPrices316L);
    document.querySelectorAll('.o-lock[data-mat="316L"][data-ff="1"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const o = btn.dataset.origin;
        lockedFiveFoot316L[o] = !lockedFiveFoot316L[o];
        saveLockedPrices();
        renderOriginGrid316L();
      });
    });
    document.querySelectorAll('.o-lock[data-mat="316L"]:not([data-ff])').forEach(btn => {
      btn.addEventListener('click', () => {
        lockedOrigins316L[btn.dataset.origin] = !lockedOrigins316L[btn.dataset.origin];
        saveLockedPrices();
        renderOriginGrid316L();
      });
    });
  }

  function updateAllDerived() {
    // 201 区域 J1/J3/J4 已改为完全手动填写；北港 J5 直接显示在输入框内，无需额外刷新（避免重建 DOM 丢失焦点）
  }

  function bindOriginInputs(selector, priceMap) {
    const inputs = document.querySelectorAll(selector);
    inputs.forEach(inp => {
      inp.addEventListener('input', () => {
        priceMap[inp.dataset.origin] = parseFloat(inp.value) || 0;
        if (selector === '.origin-j2-input') updateAllDerived();
        else saveLockedPrices();
      });
      inp.addEventListener('blur', () => {
        priceMap[inp.dataset.origin] = parseFloat(inp.value) || 0;
        saveLockedPrices();
        if (selector === '.origin-j2-input') {
          renderOriginGrid201();
        }
      });
    });
  }

  function addOrigin() {
    const name = els.newOriginInput.value.trim();
    if (!name) { showToast('请输入产地名称', 'error'); return; }
    if (originOrder.includes(name)) { showToast('该产地已存在', 'error'); return; }
    originOrder.push(name);
    originPrices[name] = emptyOrigin201();
    originPrices304[name] = 0;
    originPrices316L[name] = 0;
    // 添加到 304 列表
    if (!ORIGINS_304.includes(name)) ORIGINS_304.push(name);
    els.newOriginInput.value = '';
    renderOriginGrid();
    showToast(`已添加产地: ${name}`, 'success');
  }

  // ========== 锁定价格持久化 ==========
  function saveLockedPrices() {
    try {
      const data = {};
      for (const [o, p] of Object.entries(originPrices)) {
        if (lockedOrigins[o]) {
          // 保存兗底：确保 b4（宽板厚度档）结构存在，避免旧结构覆盖导致宽板价格丢失
          if (p && (!p.b4 || typeof p.b4 !== 'object')) p.b4 = emptyOrigin201().b4;
          data[o] = p;
        }
      }
      localStorage.setItem('kk_locked_prices', JSON.stringify(data));
      // 304 locked prices
      const data304 = {};
      for (const [o, p] of Object.entries(originPrices304)) {
        if (lockedOrigins304[o]) data304[o] = p;
      }
      localStorage.setItem('kk_locked_prices_304', JSON.stringify(data304));
      // 316L locked prices
      const data316L = {};
      for (const [o, p] of Object.entries(originPrices316L)) {
        if (lockedOrigins316L[o]) data316L[o] = p;
      }
      localStorage.setItem('kk_locked_prices_316L', JSON.stringify(data316L));
      // 304/316L 五尺锁定价
      const data304ff = {};
      for (const [o, p] of Object.entries(fiveFootPrices304)) { if (lockedFiveFoot304[o]) data304ff[o] = p; }
      localStorage.setItem('kk_locked_prices_304_ff', JSON.stringify(data304ff));
      const data316Lff = {};
      for (const [o, p] of Object.entries(fiveFootPrices316L)) { if (lockedFiveFoot316L[o]) data316Lff[o] = p; }
      localStorage.setItem('kk_locked_prices_316L_ff', JSON.stringify(data316Lff));
      saveBeigangJ5();
      saveBendi201();
    } catch (e) { /* ignore */ }
  }

  function saveBeigangJ1() {
    try { localStorage.setItem('kk_beigang_j1', JSON.stringify({ price: beigangJ1Price, locked: beigangJ1Locked })); } catch (e) { /* ignore */ }
  }

  function saveBeigangJ5() {
    try { localStorage.setItem('kk_beigang_j5', JSON.stringify({ price: beigangJ5Price, locked: beigangJ5Locked })); } catch (e) { /* ignore */ }
  }

  // v1.0.235：北港四行（J1/J3/J4/J5，表面仅 2B）统一存取
  function saveBeigangAll() {
    saveBeigangJ1(); saveBeigangJ5();
    try { localStorage.setItem('kk_beigang_j3', JSON.stringify({ price: beigangJ3Price, locked: beigangJ3Locked })); } catch (e) { /* ignore */ }
    try { localStorage.setItem('kk_beigang_j4', JSON.stringify({ price: beigangJ4Price, locked: beigangJ4Locked })); } catch (e) { /* ignore */ }
  }

  // v1.0.215 梓烨（原「本地201(压延)」）
  function saveBendi201() {
    try { localStorage.setItem('kk_bendi201', JSON.stringify({ prices: bendi201Prices, locked: bendi201Locked })); } catch (e) { /* ignore */ }
  }
  function loadBendi201() {
    try {
      const raw = localStorage.getItem('kk_bendi201');
      if (raw) {
        const d = JSON.parse(raw);
        if (d && d.prices) BENDI201_J.forEach(j => { if (typeof d.prices[j] === 'number') bendi201Prices[j] = d.prices[j]; });
        bendi201Locked = !!d.locked;
      }
    } catch (e) { /* ignore */ }
  }

  function loadLockedPrices() {
    try {
      const raw = localStorage.getItem('kk_locked_prices');
      if (raw) {
        const data = JSON.parse(raw);
        for (const [o, v] of Object.entries(data)) {
          if (originPrices.hasOwnProperty(o) || originOrder.includes(o)) {
            if (typeof v === 'number') {
              // 旧格式迁移：单值基价 → 1219/1240 档的 J2
              if (!originPrices[o]) originPrices[o] = emptyOrigin201();
              if (v > 0) originPrices[o].b2['201J2'] = v;
            } else if (v && typeof v === 'object') {
              // 补全 b4（1500/1530 宽板厚度档）结构：旧版本（v1.0.10 前）锁定的数据没有 b4，
              // 若不补全会导致宽板价格显示空白且 locked 时无法填写
              const base = emptyOrigin201();
              if (!v.b4 || typeof v.b4 !== 'object') v.b4 = base.b4;
              for (const mk of Object.keys(base.b4)) {
                if (!v.b4[mk] || typeof v.b4[mk] !== 'object') v.b4[mk] = base.b4[mk];
                else for (const tk of Object.keys(base.b4[mk])) {
                  if (v.b4[mk][tk] === undefined) v.b4[mk][tk] = 0;
                }
              }
              originPrices[o] = v;
            }
            lockedOrigins[o] = true;
          }
        }
      }
    } catch (e) { /* ignore */ }
    try {
      const j1raw = localStorage.getItem('kk_beigang_j1');
      if (j1raw) {
        const j1 = JSON.parse(j1raw);
        if (j1 && typeof j1.price === 'number') {
          beigangJ1Price = j1.price;
          beigangJ1Locked = !!j1.locked;
        }
      }
    } catch (e) { /* ignore */ }
    try {
      const j5raw = localStorage.getItem('kk_beigang_j5');
      if (j5raw) {
        const j5 = JSON.parse(j5raw);
        if (j5 && typeof j5.price === 'number') {
          beigangJ5Price = j5.price;
          beigangJ5Locked = !!j5.locked;
        }
      }
    } catch (e) { /* ignore */ }
    // v1.0.235：北港 J3 / J4 基价恢复
    ['j3', 'j4'].forEach(function (jk) {
      try {
        const raw = localStorage.getItem('kk_beigang_' + jk);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (!d || typeof d.price !== 'number') return;
        if (jk === 'j3') { beigangJ3Price = d.price; beigangJ3Locked = !!d.locked; }
        else { beigangJ4Price = d.price; beigangJ4Locked = !!d.locked; }
      } catch (e) { /* ignore */ }
    });
    try {
      try {
      const raw304ff = localStorage.getItem('kk_locked_prices_304_ff');
      if (raw304ff) {
        const d = JSON.parse(raw304ff);
        for (const [o, p] of Object.entries(d)) { const o2 = normalizeOrigin304(o); fiveFootPrices304[o2] = p; lockedFiveFoot304[o2] = true; }
      }
    } catch (e) { /* ignore */ }
    const raw304 = localStorage.getItem('kk_locked_prices_304');
      if (!raw304) return;
      const data304 = JSON.parse(raw304);
      for (const [o, p] of Object.entries(data304)) {
        // v1.0.237：本地缓存旧 key「象屿」归一为「象屿」，避免已保存基价丢失
        const o2 = normalizeOrigin304(o);
        if (originPrices304.hasOwnProperty(o2) || originOrder.includes(o2)) {
          originPrices304[o2] = p;
          lockedOrigins304[o2] = true;
        }
      }
    } catch (e) { /* ignore */ }
    try {
      try {
      const raw316Lff = localStorage.getItem('kk_locked_prices_316L_ff');
      if (raw316Lff) {
        const d = JSON.parse(raw316Lff);
        for (const [o, p] of Object.entries(d)) { fiveFootPrices316L[o] = p; lockedFiveFoot316L[o] = true; }
      }
    } catch (e) { /* ignore */ }
    const raw316L = localStorage.getItem('kk_locked_prices_316L');
      if (raw316L) {
        const data316L = JSON.parse(raw316L);
        for (const [o, p] of Object.entries(data316L)) {
          if (originPrices316L.hasOwnProperty(o) || originOrder.includes(o)) {
            originPrices316L[o] = p;
            lockedOrigins316L[o] = true;
          }
        }
      }
    } catch (e) { /* ignore */ }
  }

  // ========== 基价云端同步 v1.0.119（老板/管理员发布，全员自动同步） ==========
  function collectBasePrices() {
    return {
      originPrices: originPrices,
      originPrices304: originPrices304,
      originPrices316L: originPrices316L,
      fiveFootPrices304: fiveFootPrices304,
      fiveFootPrices316L: fiveFootPrices316L,
      fiveFootPrices400: fiveFootPrices400,
      beigangJ1Price: beigangJ1Price,
      beigangJ5Price: beigangJ5Price,
  beigangJ3Price: beigangJ3Price,   // v1.0.235 北港 J3/2B
  beigangJ4Price: beigangJ4Price,   // v1.0.235 北港 J4/2B
      prices400: prices400,
      bendi201Prices: bendi201Prices,   // v1.0.190 梓烨（原「本地201(压延)」）J1-J4 单价基价
      hot201Prices: hot201Prices        // v1.0.190 热轧 201 基价（产地-Jx-4/-5/-N）
    };
  }
  function countBasePrices() {
    let n = 0;
    const cnt = (o) => {
      if (o && typeof o === 'object') {
        for (const k of Object.keys(o)) {
          const v = o[k];
          if (typeof v === 'number' && v > 0) n++;
          else if (v && typeof v === 'object') cnt(v);
        }
      }
    };
    cnt(originPrices); cnt(originPrices304); cnt(originPrices316L);
    cnt(fiveFootPrices304); cnt(fiveFootPrices316L); cnt(fiveFootPrices400);
    cnt(prices400);
    cnt(bendi201Prices); cnt(hot201Prices);
    if (beigangJ1Price > 0) n++;
    if (beigangJ5Price > 0) n++;
    if (beigangJ3Price > 0) n++;
    if (beigangJ4Price > 0) n++;
    return n;
  }
  function clearLocalLocked() {
    try {
      ['kk_locked_prices','kk_locked_prices_304','kk_locked_prices_316L','kk_locked_prices_304_ff','kk_locked_prices_316L_ff','kk_beigang_j1','kk_beigang_j5','kk_beigang_j3','kk_beigang_j4','kk_prices_400','kk_prices_400_ff']
        .forEach(k => localStorage.removeItem(k));
      // v1.0.190 云端价优先：梓烨（原「本地201(压延)」）与热轧面板解锁（价格已由 applyBasePrices 写入）
      bendi201Locked = false; saveBendi201();
      lockedHot201 = {}; saveHot201();
    } catch (e) { /* ignore */ }
  }
  function applyBasePrices(p) {
    if (!p || typeof p !== 'object') return false;
    let changed = false;
    if (p.originPrices && typeof p.originPrices === 'object') {
      for (const [o, v] of Object.entries(p.originPrices)) {
        if (v && typeof v === 'object' && (originPrices.hasOwnProperty(o) || originOrder.includes(o))) {
          // v1.0.229：云端旧数据缺新增的 201Jx/2BB 键 → 先补 0 再合并（避免面板显示空白）
          ['b2','b3'].forEach(function (bb) {
            if (!v[bb] || typeof v[bb] !== 'object') v[bb] = {};
              J2B_KEYS.concat(J2BB_KEYS, JBA_KEYS, J2BA_KEYS).forEach(function (k) { if (typeof v[bb][k] !== 'number') v[bb][k] = 0; });
          });
          originPrices[o] = v; lockedOrigins[o] = false; changed = true;
        }
      }
    }
    if (p.originPrices304 && typeof p.originPrices304 === 'object') {
      for (const [o, v] of Object.entries(p.originPrices304)) {
        // v1.0.237：旧云端数据 key「象屿」归一为「象屿」
        const o2 = normalizeOrigin304(o);
        if (originPrices304.hasOwnProperty(o2) || originOrder.includes(o2)) { originPrices304[o2] = v; lockedOrigins304[o2] = false; changed = true; }
      }
    }
    if (p.originPrices316L && typeof p.originPrices316L === 'object') {
      for (const [o, v] of Object.entries(p.originPrices316L)) {
        if (originPrices316L.hasOwnProperty(o) || originOrder.includes(o)) { originPrices316L[o] = v; lockedOrigins316L[o] = false; changed = true; }
      }
    }
    if (p.fiveFootPrices304 && typeof p.fiveFootPrices304 === 'object') { for (const [o, v] of Object.entries(p.fiveFootPrices304)) { fiveFootPrices304[o] = v; lockedFiveFoot304[o] = false; changed = true; } }
    if (p.fiveFootPrices316L && typeof p.fiveFootPrices316L === 'object') { for (const [o, v] of Object.entries(p.fiveFootPrices316L)) { fiveFootPrices316L[o] = v; lockedFiveFoot316L[o] = false; changed = true; } }
    if (p.fiveFootPrices400 && typeof p.fiveFootPrices400 === 'object') { for (const [k, v] of Object.entries(p.fiveFootPrices400)) { fiveFootPrices400[k] = v; lockedFiveFoot400[k] = false; changed = true; } }
    if (p.prices400 && typeof p.prices400 === 'object') { for (const [k, v] of Object.entries(p.prices400)) { prices400[k] = v; lockedPrices400[k] = false; changed = true; } }
    if (typeof p.beigangJ1Price === 'number') { beigangJ1Price = p.beigangJ1Price; beigangJ1Locked = false; changed = true; }
    if (typeof p.beigangJ5Price === 'number') { beigangJ5Price = p.beigangJ5Price; beigangJ5Locked = false; changed = true; }
    // v1.0.235：北港 J3 / J4 基价由云端下发
    if (typeof p.beigangJ3Price === 'number') { beigangJ3Price = p.beigangJ3Price; beigangJ3Locked = false; changed = true; }
    if (typeof p.beigangJ4Price === 'number') { beigangJ4Price = p.beigangJ4Price; beigangJ4Locked = false; changed = true; }
    // v1.0.190 梓烨（原「本地201(压延)」）基价（J1-J4 单价）
    if (p.bendi201Prices && typeof p.bendi201Prices === 'object') {
      let bdChanged = false;
      for (const [j, v] of Object.entries(p.bendi201Prices)) {
        if (BENDI201_J.indexOf(j) !== -1 && typeof v === 'number') { bendi201Prices[j] = v; bdChanged = true; }
      }
      if (bdChanged) { bendi201Locked = false; saveBendi201(); changed = true; }
    }
    // v1.0.190 热轧 201 基价（key: 产地-201Jx-4/-5/-N）
    if (p.hot201Prices && typeof p.hot201Prices === 'object') {
      let hotChanged = false;
      for (const [k, v] of Object.entries(p.hot201Prices)) {
        if (typeof v !== 'number') continue;
        if (/^.+-(201J[1-5])-(4|5|N)$/.test(k)) { hot201Prices[k] = v; hotChanged = true; }
      }
      if (hotChanged) { lockedHot201 = {}; saveHot201(); changed = true; }
    }
    return changed;
  }
  function fmtSyncTime(t) { return t ? String(t).replace('T', ' ').slice(0, 16) : ''; }
  function initPriceSync() {
    const bar = dom('pricePublishBar');
    if (!bar) return;
    bar.style.display = '';
    const st = dom('publishStatusText');
    const btn = dom('publishPriceBtn');
    let auth = null;
    try { auth = window.KKAuth && KKAuth.getAuth(); } catch (e) {}
    const isAdmin = !!(auth && auth.role === 'admin');
    if (btn) btn.style.display = isAdmin ? '' : 'none';
    if (btn && !btn._bound) {
      btn._bound = true;
      btn.addEventListener('click', () => {
        const n = countBasePrices();
        if (!confirm('确认将当前页面基价（冷轧 + 热轧 201）发布给全体员工？\n（共 ' + n + ' 个有效基价，发布后所有员工打开页面自动生效）')) return;
        btn.disabled = true;
        btn.textContent = '发布中…';
        KKAuth.call('priceTable', { action: 'save', token: (auth && auth.token) || '', prices: collectBasePrices() }).then(r => {
          btn.disabled = false;
          btn.textContent = '📢 发布当前基价（冷轧+热轧）';
          if (r && r.ok) {
            showToast('已发布，全员生效', 'success');
            if (st) st.textContent = '全员基价：' + (r.updatedBy || '') + ' 发布（刚刚）';
          } else {
            showToast((r && r.msg) || '发布失败', 'error');
          }
        }).catch(() => {
          btn.disabled = false;
          btn.textContent = '📢 发布当前基价（冷轧+热轧）';
          showToast('发布失败：网络错误', 'error');
        });
      });
    }
    if (!window.KKAuth || !KKAuth.call) { if (st) st.textContent = '基价同步：登录后可用'; return; }
    KKAuth.call('priceTable', { action: 'get', token: (auth && auth.token) || '' }).then(r => {
      if (r && r.ok && r.data && r.data.prices) {
        if (applyBasePrices(r.data.prices)) {
          clearLocalLocked();
          renderOriginGrid();
          if (typeof renderOriginGrid201 === 'function') renderOriginGrid201();
          if (typeof renderHotBase === 'function') renderHotBase();
          if (typeof updateAllDerived === 'function') updateAllDerived();
          render();
        }
        if (st) st.textContent = '全员基价：' + (r.data.updatedBy || '') + ' 发布（' + fmtSyncTime(r.data.updatedAt) + '）';
      } else {
        if (st) st.textContent = '基价同步：老板尚未发布，当前使用本地基价';
      }
    }).catch(() => {
      if (st) st.textContent = '基价同步：拉取失败，当前使用本地基价';
    });
  }
  // ========== 保护膜价云端同步 v1.0.124（老板/管理员发布，全员自动同步） ==========
  function collectFilmPrices() {
    const out = {};
    for (const [name, def] of Object.entries(FILM_FEES)) {
      const v = priceOverrides.filmFees[name] ?? def;
      if (typeof v === 'number' && v >= 0) out[name] = v;
    }
    return out;
  }
  function countFilmPrices() {
    let n = 0;
    for (const v of Object.values(collectFilmPrices())) if (v > 0) n++;
    return n;
  }
  function applyFilmPrices(p) {
    if (!p || typeof p !== 'object') return false;
    let changed = false;
    for (const [name, v] of Object.entries(p)) {
      if (FILM_FEES.hasOwnProperty(name) && typeof v === 'number' && v >= 0) {
        priceOverrides.filmFees[name] = v;
        changed = true;
      }
    }
    if (changed) {
      // 云端价优先：清掉本机膜价锁定，刷新后仍以云端价为准
      priceOverrides.filmLocked = {};
      savePriceOverrides();
      renderFilmConfig();
    }
    return changed;
  }
  function initFilmSync() {
    const bar = dom('filmPublishBar');
    if (!bar) return;
    bar.style.display = '';
    const st = dom('filmStatusText');
    const btn = dom('publishFilmBtn');
    let auth = null;
    try { auth = window.KKAuth && KKAuth.getAuth(); } catch (e) {}
    const isAdmin = !!(auth && auth.role === 'admin');
    if (btn) btn.style.display = isAdmin ? '' : 'none';
    if (btn && !btn._bound) {
      btn._bound = true;
      btn.addEventListener('click', () => {
        const n = countFilmPrices();
        if (!confirm('确认将当前页面保护膜价格发布给全体员工？\n（共 ' + n + ' 项保护膜价格，发布后所有员工打开页面自动生效）')) return;
        btn.disabled = true;
        btn.textContent = '发布中…';
        KKAuth.call('priceTable', { action: 'save', scope: 'films', token: (auth && auth.token) || '', prices: collectFilmPrices() }).then(r => {
          btn.disabled = false;
          btn.textContent = '📢 发布当前保护膜价格';
          if (r && r.ok) {
            showToast('已发布，全员生效', 'success');
            if (st) st.textContent = '全员膜价：' + (r.updatedBy || '') + ' 发布（刚刚）';
          } else {
            showToast((r && r.msg) || '发布失败', 'error');
          }
        }).catch(() => {
          btn.disabled = false;
          btn.textContent = '📢 发布当前保护膜价格';
          showToast('发布失败：网络错误', 'error');
        });
      });
    }
    if (!window.KKAuth || !KKAuth.call) { if (st) st.textContent = '保护膜同步：登录后可用'; return; }
    KKAuth.call('priceTable', { action: 'get', scope: 'films', token: (auth && auth.token) || '' }).then(r => {
      if (r && r.ok && r.data && r.data.prices) {
        if (applyFilmPrices(r.data.prices)) {
          render();
        }
        if (st) st.textContent = '全员膜价：' + (r.data.updatedBy || '') + ' 发布（' + fmtSyncTime(r.data.updatedAt) + '）';
      } else {
        if (st) st.textContent = '保护膜同步：老板尚未发布，当前使用本地膜价';
      }
    }).catch(() => {
      if (st) st.textContent = '保护膜同步：拉取失败，当前使用本地膜价';
    });
  }
  // ========== 表面加工/单张加工价云端同步 v1.0.127（老板/管理员发布，全员自动同步） ==========
  function collectSurfacePrices() {
    // v1.0.148 单张8K 系列只用 tiers/config，剔除 surfaceFees 残留简单单价（避免 单张精磨8K=15 压过 tiers 的 7）
    const sf = Object.assign({}, priceOverrides.surfaceFees || {});
    Object.keys(sf).forEach(k => { if (k.startsWith('单张')) delete sf[k]; });
    // v1.0.166 颜色费覆盖收集：只收集与默认不同的档位
    const cf = {}, cl = {};
    const cwrap = dom('sheetColorConfigTable');
    if (cwrap) {
      cwrap.querySelectorAll('.color-price-inp').forEach(inp => {
        const nm = inp.dataset.color;
        const idx = parseInt(inp.dataset.idx, 10);
        const v = parseFloat(inp.value) || 0;
        const def = (COLOR_FEES[nm] && COLOR_FEES[nm][idx]);
        if (v !== def) { cf[nm] = cf[nm] || []; cf[nm][idx] = v; }
      });
      cwrap.querySelectorAll('.color-lock-btn.locked').forEach(btn => { cl[btn.dataset.color] = true; });
    }
    return { surfaceFees: sf, surfaceTiers: priceOverrides.surfaceTiers || {}, colorFees: cf, colorLocked: cl };
  }
  function applySurfacePrices(p) {
    if (!p || typeof p !== 'object') return false;
    let changed = false;
    // v1.0.147 服务器发布为完整快照：surfaceFees/surfaceTiers 全量替换（清除本地 localStorage 残留的旧覆盖 key，
    // 避免残留价（如 单张精磨8K=15）压过服务器正确价（7）导致彩色拆分颜色费变 0 / 总额错误）
    if (p.surfaceFees && typeof p.surfaceFees === 'object') {
      priceOverrides.surfaceFees = JSON.parse(JSON.stringify(p.surfaceFees)); changed = true;
    }
    if (p.surfaceTiers && typeof p.surfaceTiers === 'object') {
      priceOverrides.surfaceTiers = JSON.parse(JSON.stringify(p.surfaceTiers)); changed = true;
    }
    // v1.0.166 颜色费覆盖（单张彩色纯颜色价）
    if (p.colorFees && typeof p.colorFees === 'object') {
      priceOverrides.colorFees = JSON.parse(JSON.stringify(p.colorFees)); changed = true;
    }
    if (p.colorLocked && typeof p.colorLocked === 'object') {
      priceOverrides.colorLocked = JSON.parse(JSON.stringify(p.colorLocked)); changed = true;
    }
    // v1.0.148 单张8K 系列只认 tiers/config：剔除 surfaceFees 残留（含与 tiers 同名冲突）
    const stKeys = Object.keys(priceOverrides.surfaceTiers || {});
    Object.keys(priceOverrides.surfaceFees || {}).forEach(k => {
      if (k.startsWith('单张') || stKeys.includes(k)) { delete priceOverrides.surfaceFees[k]; changed = true; }
    });
    if (changed) {
      priceOverrides.surfaceLocked = {};
      savePriceOverrides();
      renderSurfaceConfig();
      renderSheetSurfaceConfig();
      renderSheetColorConfig();
      if (typeof render === 'function') render();
    }
    return changed;
  }
  function initSurfaceSync(scope, barId, statusId, btnId, btnText) {
    const bar = dom(barId);
    if (!bar) return;
    bar.style.display = '';
    const st = dom(statusId);
    const btn = dom(btnId);
    let auth = null;
    try { auth = window.KKAuth && KKAuth.getAuth(); } catch (e) {}
    const isAdmin = !!(auth && auth.role === 'admin');
    if (btn) btn.style.display = isAdmin ? '' : 'none';
    if (btn && !btn._bound) {
      btn._bound = true;
      btn.addEventListener('click', () => {
        const prices = collectSurfacePrices();
        const n = Object.keys(prices.surfaceFees).length + Object.keys(prices.surfaceTiers).length + Object.keys(prices.colorFees || {}).length;
        if (!confirm('确认将当前页面价格发布给全体员工？\n（共 ' + n + ' 项价格设置，发布后所有员工打开页面自动生效）')) return;
        btn.disabled = true;
        btn.textContent = '发布中…';
        KKAuth.call('priceTable', { action: 'save', scope: scope, token: (auth && auth.token) || '', prices: prices }).then(r => {
          btn.disabled = false;
          btn.textContent = btnText;
          if (r && r.ok) {
            showToast('已发布，全员生效', 'success');
            if (st) st.textContent = '全员价格：' + (r.updatedBy || '') + ' 发布（刚刚）';
          } else {
            showToast((r && r.msg) || '发布失败', 'error');
          }
        }).catch(() => {
          btn.disabled = false;
          btn.textContent = btnText;
          showToast('发布失败：网络错误', 'error');
        });
      });
    }
    if (!window.KKAuth || !KKAuth.call) { if (st) st.textContent = '价格同步：登录后可用'; return; }
    KKAuth.call('priceTable', { action: 'get', scope: scope, token: (auth && auth.token) || '' }).then(r => {
      if (r && r.ok && r.data && r.data.prices) {
        if (applySurfacePrices(r.data.prices)) {
          if (typeof render === 'function') render();
        }
        if (st) st.textContent = '全员价格：' + (r.data.updatedBy || '') + ' 发布（' + fmtSyncTime(r.data.updatedAt) + '）';
      } else {
        if (st) st.textContent = '价格同步：老板尚未发布，当前使用本地价格';
      }
    }).catch(() => {
      if (st) st.textContent = '价格同步：拉取失败，当前使用本地价格';
    });
  }
  // ========== 400系基价 ==========
  function get400Key(origin, material) { return origin + '-' + material; }

  function savePrices400() {
    try { localStorage.setItem('kk_prices_400', JSON.stringify(prices400)); localStorage.setItem('kk_prices_400_ff', JSON.stringify(fiveFootPrices400)); }
    catch (e) { /* ignore */ }
  }
  function loadPrices400() {
    try {
      try {
      const rawFF = localStorage.getItem('kk_prices_400_ff');
      if (rawFF) {
        const dataFF = JSON.parse(rawFF);
        fiveFootPrices400 = {};
        for (const [k, v] of Object.entries(dataFF)) { if (v > 0) fiveFootPrices400[k] = v; }
        // v1.0.173: 430 五尺资格 430W/2BA → 430W/2BB（2026-09-08 用户：2BB 有五尺、2BA 取消）；旧 2BA 值迁移到 2BB
        if (fiveFootPrices400['宏旺-430W/2BB'] == null && fiveFootPrices400['宏旺-430W/2BA'] > 0) {
          fiveFootPrices400['宏旺-430W/2BB'] = fiveFootPrices400['宏旺-430W/2BA'];
          try { localStorage.setItem('kk_prices_400_ff', JSON.stringify(fiveFootPrices400)); } catch (e) {}
        }
      } else { fiveFootPrices400 = {}; }
    } catch (e) { fiveFootPrices400 = {}; }
    const raw = localStorage.getItem('kk_prices_400');
      if (!raw) { prices400 = {}; return; }
      const data = JSON.parse(raw);
      // 旧格式数据（纯键值对）直接废弃，以新格式覆盖
      prices400 = {};
      for (const [k, v] of Object.entries(data)) {
        if (v > 0) {
          // 2026-08-21：宏旺 410S/BA 改名 410S/2BA，旧键数据迁移
          const nk = k === '宏旺-410S/BA' ? '宏旺-410S/2BA' : k;
          prices400[nk] = v;
        }
      }
    } catch (e) { prices400 = {}; }
  }
  function renderPrices400() {
    const section = document.getElementById('prices400Section');
    if (!section) return;
    // 清除旧行与板块标题（保留标题span）
    const rows = section.querySelectorAll('.p400-row, .p400-group-title');
    rows.forEach(el => el.remove());

    PRODUCTS_400_GROUPS.forEach(group => {
      const title = document.createElement('div');
      title.className = 'p400-group-title';
      title.textContent = group.title;
      section.appendChild(title);
      group.items.forEach(item => {
        const key = get400Key(item.origin, item.material);
        const val = prices400[key] || 0;
        const locked = !!lockedPrices400[key];
        const div = document.createElement('div');
        div.className = 'origin-row p400-row'; // reuse origin-row styles
        div.innerHTML = `
          <span class="oname">${item.origin}</span>
          <span class="p400-mat">${item.material}</span>
          <div class="oj2"><label>基价</label><input type="number" class="p400-input" data-key="${key}" value="${val || ''}" step="10" placeholder="未填" ${locked ? 'readonly' : ''}></div>
          <button class="o-lock ${locked ? 'locked' : ''}" data-key="${key}" title="${locked ? '解锁' : '锁定'}">${locked ? '🔒' : '🔓'}</button>
        ${FIVE_FOOT_ORIGINS['400'].includes(key) ? `
        <div class="oj2"><label>五尺</label><input type="number" class="p400-ff-input" data-key="${key}" value="${fiveFootPrices400[key] || ''}" step="10" placeholder="未填" ${lockedFiveFoot400[key] ? 'readonly' : ''}></div>
        <button class="o-lock ${lockedFiveFoot400[key] ? 'locked' : ''}" data-key="${key}" data-ff="1" title="${lockedFiveFoot400[key] ? '解锁' : '锁定'}">${lockedFiveFoot400[key] ? '🔒' : '🔓'}</button>` : ''}
        `;
        section.appendChild(div);
      });
    });
    document.querySelectorAll('.p400-input').forEach(inp => {
      inp.addEventListener('change', () => {
        const key = inp.dataset.key;
        const v = parseFloat(inp.value);
        prices400[key] = (v > 0) ? v : 0;
        if (lockedPrices400[key]) savePrices400();
      });
      inp.addEventListener('blur', () => {
        const key = inp.dataset.key;
        const v = parseFloat(inp.value);
        prices400[key] = (v > 0) ? v : 0;
        if (lockedPrices400[key]) savePrices400();
      });
    });
    document.querySelectorAll('.p400-ff-input').forEach(inp => {
      inp.addEventListener('change', () => {
        const key = inp.dataset.key;
        const v = parseFloat(inp.value);
        fiveFootPrices400[key] = (v > 0) ? v : 0;
        if (lockedFiveFoot400[key]) savePrices400();
      });
      inp.addEventListener('blur', () => {
        const key = inp.dataset.key;
        const v = parseFloat(inp.value);
        fiveFootPrices400[key] = (v > 0) ? v : 0;
        if (lockedFiveFoot400[key]) savePrices400();
      });
    });
    document.querySelectorAll('.p400-row .o-lock[data-ff="1"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.key;
        lockedFiveFoot400[key] = !lockedFiveFoot400[key];
        savePrices400();
        renderPrices400();
      });
    });
    document.querySelectorAll('.p400-row .o-lock:not([data-ff])').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.key;
        lockedPrices400[key] = !lockedPrices400[key];
        savePrices400();
        renderPrices400();
      });
    });
  }

  // ========== v1.0.180 热轧（201/NO.1）基价面板 ==========
  function saveHot201() {
    try {
      localStorage.setItem('kk_hot201_prices', JSON.stringify(hot201Prices));
      localStorage.setItem('kk_hot201_locked', JSON.stringify(lockedHot201));
    } catch (e) { /* ignore */ }
  }
  function loadHot201() {
    const matrix = (PricingEngine.HOT201_MATRIX) || {};
    try {
      const a = JSON.parse(localStorage.getItem('kk_hot201_prices') || '{}');
      hot201Prices = {};
      for (const [k, v] of Object.entries(a)) {
        if (!(v > 0)) continue;
        // v1.0.181 迁移：旧版按产地单键（如 '鼎信'）→ 分发给该产地全部 J
        if (k.indexOf('-') === -1 && matrix[k]) { matrix[k].forEach(j => { hot201Prices[k + '-' + j + '-4'] = v; }); }
        else if (/-201J[1-5]$/.test(k)) { hot201Prices[k + '-4'] = v; } // v1.0.182 产地-J → 四尺
        else hot201Prices[k] = v;
      }
      // v1.0.182：锁定升为产地级（旧 per-J 锁任一命中 → 产地锁）
      const b = JSON.parse(localStorage.getItem('kk_hot201_locked') || '{}');
      lockedHot201 = {};
      for (const [k, v] of Object.entries(b)) {
        if (!v) continue;
        const o = (k.indexOf('-') === -1) ? k : k.split('-')[0];
        if (o) lockedHot201[o] = true;
      }
    } catch (e) { hot201Prices = {}; lockedHot201 = {}; }
  }
  function lockBtn(o, oLocked) {
    return '<button class="o-lock ' + (oLocked ? 'locked' : '') + '" data-key="' + o + '" title="' + (oLocked ? '解锁（该产地全部尺段）' : '锁定整行（该产地四尺/五尺/窄带）') + '">' + (oLocked ? '🔒' : '🔓') + '</button>';
  }

  function renderHotBase() {
    const area = document.getElementById('hot201BaseArea') || document.getElementById('hotBaseArea');
    if (!area) return;
    const matrix = (PricingEngine.HOT201_MATRIX) || {};
    const narrowOrigins = (PricingEngine.HOT201_NARROW_ORIGINS) || [];
    const origins = Object.keys(matrix);
    if (!origins.length) return;
    area.classList.remove('basis-hot-placeholder');
    area.classList.add('hot201-body');
    // v1.0.189：一个产地一行，四尺/五尺两段等宽 + J 列纵向对齐（缺牌号的产地留同宽空位，保证色块上下对齐）
    const jCols = [];
    origins.forEach(o => matrix[o].forEach(m => { if (jCols.indexOf(m) < 0) jCols.push(m); }));
    jCols.sort();
    let h = '<div class="hot201-sec-title">201/NO.1 热轧基价（元/吨）</div>';
    h += '<div class="hot201-note">一个产地一行：「四尺」(宽 1219/1240mm) 与「五尺」(宽 1500/1524/1530mm) 两段等宽并排、颜色区分，J 列上下对齐；某产地没有的牌号留同宽空位（虚线格）。金海/鑫峰为 201 窄带热轧(630-810mm 仅 J3)，无边部费：售价 = 基价×0.92 + 木架包装50 + 装柜50；四尺/五尺：基价×0.92 + 销售加价(同冷轧)。🔒 锁定该产地全部尺段价</div>';
    h += '<div class="hot201-rows">';
    const segHtml = (o, ft, cls, tag, tagTitle, oLocked) => {
      let inner = '';
      jCols.forEach(mat => {
        const jl = mat.replace('201', '');
        const has = matrix[o].indexOf(mat) !== -1;
        if (has) {
          const key = o + '-' + mat + '-' + ft;
          const val = hot201Prices[key] || 0;
          inner += '<div class="hot201-cell"><span class="hot201-jlabel">' + jl + '</span>' +
            '<input type="number" class="hot201-input" data-key="' + key + '" value="' + (val || '') + '" step="10" placeholder="—"' + (oLocked ? ' disabled' : '') + '></div>';
        } else {
          inner += '<div class="hot201-cell ghost"><span class="hot201-jlabel">' + jl + '</span><span class="hot201-ghost" title="该产地无此牌号"></span></div>';
        }
      });
      return '<div class="hot201-seg ' + cls + '"><span class="hot201-segtag" title="' + tagTitle + '">' + tag + '</span>' +
        '<div class="hot201-segcells" style="grid-template-columns:repeat(' + jCols.length + ',88px)">' + inner + '</div></div>';
    };
    origins.forEach(o => {
      const oLocked = !!lockedHot201[o];
      const isNarrow = narrowOrigins.indexOf(o) !== -1;
      h += '<div class="origin-row hot201-row' + (oLocked ? ' row-locked' : '') + '">' +
        '<span class="oname" title="' + o + (isNarrow ? '（201 窄带热轧）' : '') + '">' + o + (isNarrow ? '<em class="hot201-narrow-badge">窄带</em>' : '') + '</span>';
      if (isNarrow) {
        h += segHtml(o, 'N', 'sN', '窄带', '宽 630/650/690/730/780/810mm 共用一个价，无边部费', oLocked);
      } else {
        h += segHtml(o, '4', 's4', '四尺', '宽 1219 / 1240mm 用', oLocked);
        h += segHtml(o, '5', 's5', '五尺', '宽 1500 / 1524 / 1530mm 用', oLocked);
      }
      h += lockBtn(o, oLocked) + '</div>';
    });
    h += '</div>';
    h += '<div class="hot201-footnote">产地×J：鼎信 J1-J4 · 北港 J1/J4/J5 · 永达 J3 · 金海/鑫峰 J3(窄带 630-810mm)。虚线格 = 该产地无此牌号。热轧厚度 2.00-12.00mm；锁定后本机保存，刷新不丢失；随管理员「📢 发布当前基价」同步全员</div>';
    area.innerHTML = h;
    area.querySelectorAll('.hot201-input').forEach(inp => {
      const save = () => { const v = parseFloat(inp.value); hot201Prices[inp.dataset.key] = (v > 0) ? v : 0; saveHot201(); };
      inp.addEventListener('change', save);
      inp.addEventListener('blur', save);
    });
    area.querySelectorAll('.hot201-row .o-lock').forEach(btn => {
      btn.addEventListener('click', () => {
        const o = btn.dataset.key;
        lockedHot201[o] = !lockedHot201[o];
        saveHot201();
        renderHotBase();
      });
    });
  }

  // ========== 价格覆盖管理 ==========
  function savePriceOverrides() {
    try { localStorage.setItem('kk_price_overrides', JSON.stringify(priceOverrides)); }
    catch (e) { /* ignore */ }
  }

  function loadPriceOverrides() {
    try {
      const raw = localStorage.getItem('kk_price_overrides');
      if (!raw) return;
      const data = JSON.parse(raw);
      priceOverrides.filmFees = data.filmFees || {};
      priceOverrides.surfaceFees = data.surfaceFees || {};
      priceOverrides.surfaceTiers = data.surfaceTiers || {};
      priceOverrides.filmLocked = data.filmLocked || {};
      priceOverrides.surfaceLocked = data.surfaceLocked || {};
      priceOverrides.colorFees = data.colorFees || {};
      priceOverrides.colorLocked = data.colorLocked || {};
    } catch (e) { /* ignore */ }
  }

  function fallbackCopy(txt, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta); done && done();
    } catch (e) { done && done(); }
  }

  // v1.0.174 通用「复制名称」：保护膜同款交互，铺到全部带单价加工行
  function bindCopyButtons(wrap) {
    if (!wrap) return;
    wrap.querySelectorAll('.copy-name-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const txt = btn.dataset.copy || '';
        const old = btn.textContent;
        const done = () => { btn.textContent = '✓'; setTimeout(() => { btn.textContent = old; }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
        } else fallbackCopy(txt, done);
      });
    });
  }
  function COPY_BTN(txt, title) {
    return '<button class="copy-name-btn" data-copy="' + String(txt).replace(/"/g, '&quot;').replace(/</g, '&lt;') + '" title="' + (title || '复制名称') + '">⧉</button>';
  }

  function getFilmOrder() {
    try { const o = JSON.parse(localStorage.getItem('kk_film_order') || '[]'); return Array.isArray(o) ? o : []; } catch (e) { return []; }
  }
  function saveFilmOrder(o) { try { localStorage.setItem('kk_film_order', JSON.stringify(o)); } catch (e) { /* ignore */ } }
  function renderFilmConfig() {
    const wrap = dom('filmConfigTable');
    if (!wrap) return;
    const order = getFilmOrder();
    const inOrder = order.filter(x => FILM_FEES.hasOwnProperty(x));
    const rest = Object.keys(FILM_FEES).filter(x => !inOrder.includes(x));
    const names = inOrder.concat(rest);
    let html = '<table><thead><tr><th>保护膜名称</th><th>单价(元/平米)</th><th>默认</th><th></th></tr></thead><tbody>';
    names.forEach((name, i) => {
      const defaultPrice = FILM_FEES[name];
      const val = priceOverrides.filmFees[name] ?? defaultPrice;
      const locked = !!priceOverrides.filmLocked[name];
      html += `<tr data-film="${name}">
        <td><span class="film-drag-handle" draggable="true" title="按住拖动调整顺序">⠿</span><span class="cfg-name">${name}</span>
          <button class="film-copy-btn" data-name="${name}" title="复制名称">⧉</button></td>
        <td><input type="number" class="cfg-price-input film-price-inp" data-name="${name}" value="${val}" step="0.1" ${locked ? 'readonly' : ''}></td>
        <td><span class="cfg-default">${defaultPrice}</span></td>
        <td><button class="cfg-lock-btn ${locked ? 'locked' : ''}" data-name="${name}" data-type="film">${locked ? '🔒' : '🔓'}</button></td>
      </tr>`;
    });
    html += '</tbody></table>';
    wrap.innerHTML = html;
    // v1.0.128 拖拽排序（手柄/行均可拖，拖到目标行上/下半部决定插入位置）
    let dragFilm = null;
    const rows = wrap.querySelectorAll('tr[data-film]');
    rows.forEach(tr => {
      tr.addEventListener('dragstart', e => {
        dragFilm = tr.dataset.film;
        tr.classList.add('dragging');
        try { e.dataTransfer.setData('text/plain', dragFilm); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
      });
      tr.addEventListener('dragend', () => {
        tr.classList.remove('dragging');
        wrap.querySelectorAll('tr').forEach(r => r.classList.remove('drop-before', 'drop-after'));
        dragFilm = null;
      });
      tr.addEventListener('dragover', e => {
        if (!dragFilm || dragFilm === tr.dataset.film) return;
        e.preventDefault();
        const rect = tr.getBoundingClientRect();
        const before = (e.clientY - rect.top) < rect.height / 2;
        wrap.querySelectorAll('tr').forEach(r => r.classList.remove('drop-before', 'drop-after'));
        tr.classList.add(before ? 'drop-before' : 'drop-after');
      });
      tr.addEventListener('dragleave', () => { tr.classList.remove('drop-before', 'drop-after'); });
      tr.addEventListener('drop', e => {
        if (!dragFilm) return;
        e.preventDefault();
        const target = tr.dataset.film;
        if (!target || target === dragFilm) return;
        const rect = tr.getBoundingClientRect();
        const before = (e.clientY - rect.top) < rect.height / 2;
        const order2 = getFilmOrder();
        const all = Object.keys(FILM_FEES);
        const ordered = order2.filter(x => all.includes(x)).concat(all.filter(x => !order2.includes(x)));
        const from = ordered.indexOf(dragFilm);
        const to = ordered.indexOf(target);
        if (from < 0 || to < 0) return;
        ordered.splice(from, 1);
        let insertAt = ordered.indexOf(target);
        if (!before) insertAt = insertAt + 1;
        ordered.splice(insertAt, 0, dragFilm);
        saveFilmOrder(ordered);
        renderFilmConfig();
      });
    });
    // v1.0.132: 复制名称按钮
    wrap.querySelectorAll('.film-copy-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nm = btn.dataset.name;
        const done = () => { const old = btn.textContent; btn.textContent = '✓'; setTimeout(() => { btn.textContent = old; }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(nm).then(done).catch(() => fallbackCopy(nm, done));
        } else fallbackCopy(nm, done);
      });
    });

    // 绑定输入事件
    wrap.querySelectorAll('.film-price-inp').forEach(inp => {
      inp.addEventListener('input', () => {
        const name = inp.dataset.name;
        priceOverrides.filmFees[name] = parseFloat(inp.value) || 0;
        savePriceOverrides();
      });
    });
    // 绑定锁定事件
    wrap.querySelectorAll('.cfg-lock-btn[data-type="film"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const name = btn.dataset.name;
        priceOverrides.filmLocked[name] = !priceOverrides.filmLocked[name];
        savePriceOverrides();
        renderFilmConfig(); // 刷新显示
      });
    });
  }

  // 2026-08-23 用户规则：单张8K 系列按窄板/宽板分组显示（key 唯一，输入按宽度自动匹配）
  function single8kGroups(display) {
    if (!display || display.indexOf('单张') !== 0) return null;
    const cfg = SURFACE_FEES[display];
    if (!Array.isArray(cfg)) return null;
    const withIdx = cfg.map((t, i) => Object.assign({}, t, { _i: i }));
    const narrow = withIdx.filter(t => (t.wMin || 0) >= 1219 && (t.wMax || 9999) <= 1250);
    const w1000 = withIdx.filter(t => (t.wMin || 0) === 1000 && (t.wMax || 0) === 1000);
    const wide = withIdx.filter(t => (t.wMin || 0) >= 1500);
    const groups = [];
    if (w1000.length) groups.push({ label: display + '（1000）', tiers: w1000 });
    if (narrow.length) groups.push({ label: display + '（1219/1240/1250）', tiers: narrow });
    if (wide.length) groups.push({ label: display + '（1500/1524/1530）', tiers: wide });
    return groups.length ? groups : null;
  }

  // 2026-08-26 用户规则：表面加工板块按类别分组，外观对齐单张加工板块（sg-group 卡片）
  function tierLabelParts(t) {
    const thick = t.tMin + '-' + t.tMax + 'mm';
    const w = (t.wMin !== undefined && t.wMin !== null) ? '【' + (t.wMin === t.wMax ? t.wMin : t.wMin + '-' + t.wMax) + '】' : '';
    return { thick: thick, width: w };
  }
  function tierCellsHtml(tiers, names, locked) {
    const main = names.split(',')[0];
    return tiers.map((t, j) => {
      const idx = t._i !== undefined ? t._i : j;
      const ov = priceOverrides.surfaceTiers[main];
      const v = (ov && ov[idx] !== undefined) ? ov[idx] : t.price;
      const unit = t.unit === 'ton' ? '元/吨' : '元/㎡';
      const parts = tierLabelParts(t);
      const full = parts.thick + parts.width + ' ' + unit;
      return '<div class="tier-cell" title="' + full + '"><span class="tier-label">' + parts.thick + '</span>' +
        '<span class="tier-width">' + parts.width + '</span>' +
        '<span class="tier-sub">' + unit + '</span>' +
        '<input type="number" class="cfg-price-input surf-tier-inp" data-names="' + names + '" data-tier="' + idx + '" value="' + v + '" step="0.5" ' + (locked ? 'readonly' : '') + '></div>';
    }).join('');
  }
  function renderSurfaceConfig() {
    const wrap = dom('surfaceConfigTable');
    if (!wrap) return;
    const groupDefs = [
      {
        cls: 'sf-base', label: '基础表面', // v1.0.173: 宏旺
        items: [
          { display: '2B（宏旺）', key: '2B' },
          { display: 'NO.4（宏旺）', key: 'NO.4' },
          { display: 'HL（宏旺）', key: 'HL' },
          // 2026-09-05 双面（价 = 单面 ×2）
          { display: '双面砂面NO.4（宏旺）', key: '双面砂面NO.4' },
          { display: '双面HL拉丝（宏旺）', key: '双面HL拉丝' },
          { display: '单面抛光（宏旺）', key: '单面抛光' },
          { display: '双面抛光（宏旺）', key: '双面抛光' },
          { display: '6K（宏旺）', key: '6K' },
          { display: '双面6K（宏旺）', key: '双面6K' },
          { display: '普磨8K（卷磨）（宏旺）', key: '8K' },
          { display: '双面8K（宏旺）', key: '双面8K' },
          // v1.0.223：梓烨（加工厂）普磨 8K（卷磨）
          { display: '普磨8K（卷磨）（梓烨）', key: '8K(梓烨)' },
          { display: '双面普磨8K（卷磨）（梓烨）', key: '双面8K(梓烨)' }
        ]
      },
      {
        cls: 'sf-color8k', label: '8K 彩色（板）', // v1.0.173: 宏旺
        items: [
          { display: '8K黄钛金(板)（宏旺）', key: '8K黄钛金' },
          { display: '8K黄钛金(板)/L（宏旺）', key: '8K黄钛金/L' },
          { display: '8K黄钛金(板)/S（宏旺）', key: '8K黄钛金/S' },
          { display: '8K玫瑰金(板)（宏旺）', key: '8K玫瑰金' },
          { display: '8K玫瑰金(板)/L（宏旺）', key: '8K玫瑰金/L' },
          { display: '8K玫瑰金(板)/S（宏旺）', key: '8K玫瑰金/S' },
          { display: '8K香槟金(板)（宏旺）', key: '8K香槟金' },
          { display: '8K香槟金(板)/L（宏旺）', key: '8K香槟金/L' },
          { display: '8K香槟金(板)/S（宏旺）', key: '8K香槟金/S' },
          { display: '8K黑钛金(板)（宏旺）', key: '8K黑钛金' },
          { display: '8K宝石蓝(板)（宏旺）', key: '8K宝石蓝' },
          { display: '8K紫罗兰(板)（宏旺）', key: '8K紫罗兰' },
          { display: '8K翡翠绿(板)（宏旺）', key: '8K翡翠绿' },
          { display: '8K紫红(板)（宏旺）', key: '8K紫红' },
          { display: '8K中国红(板)（宏旺）', key: '8K中国红' },
          { display: '8K古铜(板)（宏旺）', key: '8K古铜' }
        ]
      },
      {
        cls: 'sf-hairline', label: '砂面/拉丝（板）', // v1.0.173: 宏旺
        items: [
          { display: '砂面/拉丝(NO.4/HL)黄钛金(板)（宏旺）', keys: ['拉丝黄钛金','磨砂黄钛金'] },
          { display: '砂面/拉丝(NO.4/HL)黄钛金(板)/L（宏旺）', keys: ['拉丝黄钛金/L','磨砂黄钛金/L'] },
          { display: '砂面/拉丝(NO.4/HL)黄钛金(板)/S（宏旺）', keys: ['拉丝黄钛金/S','磨砂黄钛金/S'] },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金(板)（宏旺）', keys: ['拉丝玫瑰金','磨砂玫瑰金'] },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金(板)/L（宏旺）', keys: ['拉丝玫瑰金/L','磨砂玫瑰金/L'] },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金(板)/S（宏旺）', keys: ['拉丝玫瑰金/S','磨砂玫瑰金/S'] },
          { display: '砂面/拉丝(NO.4/HL)香槟金(板)（宏旺）', keys: ['拉丝香槟金','磨砂香槟金'] },
          { display: '砂面/拉丝(NO.4/HL)香槟金(板)/L（宏旺）', keys: ['拉丝香槟金/L','磨砂香槟金/L'] },
          { display: '砂面/拉丝(NO.4/HL)香槟金(板)/S（宏旺）', keys: ['拉丝香槟金/S','磨砂香槟金/S'] },
          { display: '砂面/拉丝(NO.4/HL)黑钛金(板)（宏旺）', keys: ['拉丝黑钛金','磨砂黑钛金'] },
          { display: '砂面/拉丝(NO.4/HL)古铜(板)（宏旺）', keys: ['拉丝古铜','磨砂古铜'] },
          { display: '砂面/拉丝(NO.4/HL)古铜哑光抗指纹(板)（宏旺）', key: '拉丝古铜哑光抗指纹' },
          { display: '砂面/拉丝(NO.4/HL)古铜亮光抗指纹(板)（宏旺）', key: '拉丝古铜亮光抗指纹' }
        ]
      },
      {
        cls: 'sf-afp', label: 'AFP 彩色（板）',
        items: [
          { display: '砂面/拉丝(NO.4/HL)黄钛金亮光无指纹(板)', key: '拉丝黄钛金亮光无指纹' },
          { display: '砂面/拉丝(NO.4/HL)黄钛金哑光无指纹(板)', key: '拉丝黄钛金哑光无指纹' },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金亮光无指纹(板)', key: '拉丝玫瑰金亮光无指纹' },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金哑光无指纹(板)', key: '拉丝玫瑰金哑光无指纹' },
          { display: '砂面/拉丝(NO.4/HL)香槟金亮光无指纹(板)', key: '拉丝香槟金亮光无指纹' },
          { display: '砂面/拉丝(NO.4/HL)香槟金哑光无指纹(板)', key: '拉丝香槟金哑光无指纹' },
          { display: '砂面/拉丝(NO.4/HL)黑钛金亮光无指纹(板)', key: '拉丝黑钛金亮光无指纹' },
          { display: '砂面/拉丝(NO.4/HL)黑钛金哑光无指纹(板)', key: '拉丝黑钛金哑光无指纹' }
        ]
      },
      {
        cls: 'sf-emboss', label: '压花工艺（附加项·元/吨）', emboss: true,
        items: [
          { display: '小珠光(linen)', key: 'linen' },
          { display: '小方格(Square embossed)', key: 'square' }
        ]
      },
      {
        cls: 'sf-emboss', label: '压花工艺·6WL（附加项·元/㎡）', emboss: true,
        items: [
          { display: '6WL', key: 'wl6' }
        ]
      },
      {
        cls: 'sf-sandblast', label: '喷砂工艺（附加项·元/㎡，需单张高普8K打底）', sandblast: true,
        items: [
          { display: '喷砂', key: 'sandblast' }
        ]
      },
      {
        cls: 'sf-coil', label: '卷材彩色表面',
        items: [
          { display: '8K黄钛金(卷)', key: '8K黄钛金(卷)' },
          { display: '8K玫瑰金(卷)', key: '8K玫瑰金(卷)' },
          { display: '8K香槟金(卷)', key: '8K香槟金(卷)' },
          { display: '8K黑钛金(卷)', key: '8K黑钛金(卷)' },
          { display: '砂面/拉丝(NO.4/HL)黄钛金(卷)', keys: ['拉丝黄钛金(卷)','磨砂黄钛金(卷)'] },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金(卷)', keys: ['拉丝玫瑰金(卷)','磨砂玫瑰金(卷)'] },
          { display: '砂面/拉丝(NO.4/HL)香槟金(卷)', keys: ['拉丝香槟金(卷)','磨砂香槟金(卷)'] },
          { display: '砂面/拉丝(NO.4/HL)黑钛金(卷)', keys: ['拉丝黑钛金(卷)','磨砂黑钛金(卷)'] },
          { display: '砂面/拉丝(NO.4/HL)黄钛金亮光无指纹(卷)', key: '拉丝黄钛金亮光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)黄钛金哑光无指纹(卷)', key: '拉丝黄钛金哑光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金亮光无指纹(卷)', key: '拉丝玫瑰金亮光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)玫瑰金哑光无指纹(卷)', key: '拉丝玫瑰金哑光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)香槟金亮光无指纹(卷)', key: '拉丝香槟金亮光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)香槟金哑光无指纹(卷)', key: '拉丝香槟金哑光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)黑钛金亮光无指纹(卷)', key: '拉丝黑钛金亮光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)黑钛金哑光无指纹(卷)', key: '拉丝黑钛金哑光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)灰钛金哑光无指纹(卷)', key: '拉丝灰钛金哑光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)古铜亮光无指纹(卷)', key: '拉丝古铜亮光无指纹(卷)' },
          { display: '砂面/拉丝(NO.4/HL)古铜哑光无指纹(卷)', key: '拉丝古铜哑光无指纹(卷)' }
        ]
      }
    ];
    let html = '';
    groupDefs.forEach(gd => {
      const rows = [];
      gd.items.forEach(item => {
        const cfgKey = item.key || item.keys[0];
        // v1.0.121 压花工艺行（EMBOSS_FEES 配置，元/吨）
        if (gd.emboss || gd.sandblast) {
          const ecfg = (EMBOSS_FEES[item.key] || SANDBLAST_FEES[item.key]);
          if (!ecfg) return;
          const isSqm = ecfg.feePerSqm !== undefined;
          const ev = priceOverrides.surfaceFees[item.key] ?? (isSqm ? ecfg.feePerSqm : ecfg.feePerTon);
          const elock = !!priceOverrides.surfaceLocked[item.key];
          const embCopy = item.display.indexOf('(') >= 0 ? item.key : item.display;
          rows.push('<tr class="sf-emboss-row">' +
            '<td><span class="cfg-name">' + item.display + '</span>' + COPY_BTN(embCopy, '复制名称：' + embCopy) + '</td>' +
            '<td class="tier-cells"><div class="tier-cell"><span class="tier-label">附加项</span><span class="tier-width"></span><span class="tier-sub">' + (isSqm ? '元/㎡' : '元/吨') + '</span>' +
            '<input type="number" class="cfg-price-input surf-price-inp" data-names="' + item.key + '" value="' + ev + '" step="0.5" ' + (elock ? 'readonly' : '') + '></div></td>' +
            '<td><button class="cfg-lock-btn ' + (elock ? 'locked' : '') + '" data-names="' + item.key + '" data-type="surf">' + (elock ? '🔒' : '🔓') + '</button></td>' +
            '</tr>');
          return;
        }
        const cfg = SURFACE_FEES[cfgKey];
        if (!cfg) return;
        const names = item.key ? item.key : item.keys.join(',');
        const display = item.display;
        const rowCls = ' class="' + gd.cls + '-row"';
        if (typeof cfg === 'object' && cfg.price !== undefined && !Array.isArray(cfg)) {
          const locked = !!priceOverrides.surfaceLocked[cfgKey];
          const copyKey = (item.key || display);
          rows.push('<tr' + rowCls + '>' +
            '<td><span class="cfg-name">' + display + '</span>' + COPY_BTN(copyKey, '复制名称：' + copyKey) + '</td>' +
            '<td class="tier-cells">' + tierCellsHtml([{ tMin: cfg.tMin, tMax: cfg.tMax, wMin: cfg.wMin, wMax: cfg.wMax, price: cfg.price, _i: 0 }], names, locked) + '</td>' +
            '<td><button class="cfg-lock-btn ' + (locked ? 'locked' : '') + '" data-names="' + names + '" data-type="surf">' + (locked ? '🔒' : '🔓') + '</button></td>' +
            '</tr>');
        } else if (Array.isArray(cfg)) {
          const subGroups = single8kGroups(display) || [{ label: display, tiers: cfg.map((t, i) => Object.assign({}, t, { _i: i })) }];
          subGroups.forEach(g => {
            const tiers = g.tiers;
            if (!tiers || tiers.length === 0) return;
            const locked = !!priceOverrides.surfaceLocked[cfgKey];
            const arrCopy = item.display === '普磨8K（卷磨）（宏旺）' ? '普磨8K' : (item.display === '普磨8K（卷磨）（梓烨）' ? '8K(梓烨)' : (item.keys ? item.keys[0] : (item.key || g.label)));
            rows.push('<tr' + rowCls + '>' +
              '<td><span class="cfg-name">' + g.label + '</span>' + COPY_BTN(arrCopy, '复制名称：' + arrCopy) + '</td>' +
              '<td class="tier-cells">' + tierCellsHtml(tiers, names, locked) + '</td>' +
              '<td><button class="cfg-lock-btn ' + (locked ? 'locked' : '') + '" data-names="' + names + '" data-type="surf">' + (locked ? '🔒' : '🔓') + '</button></td>' +
              '</tr>');
          });
        }
      });
      if (rows.length === 0) return; // v1.0.165 空组不渲染（无指纹打包 key 已拆分为动态附加项）
      const unitHead = (gd.emboss || gd.sandblast) ? '覆盖价' : '各档位价格（元/平方米，可横拉）';
      html += '<div class="sg-group ' + gd.cls + '"><div class="sg-group-title">' + gd.label + '</div><table><thead><tr><th>表面加工</th><th>' + unitHead + '</th><th></th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
    });
    // v1.0.164 上油工艺附加项（亮油/哑油，卷板/平板分价；原 AFP 抗指纹 改名）
    html += '<div class="sg-group sg-oil"><div class="sg-group-title">上油工艺（附加项）</div><table><thead><tr><th>工艺</th><th>价格（元/平方米）</th><th></th></tr></thead><tbody>' +
      '<tr><td><span class="cfg-name">亮油(卷板)</span>' + COPY_BTN('亮油', '复制名称：亮油') + '</td><td>' + AFP_BRIGHT_FEE + '</td><td></td></tr>' +
      '<tr><td><span class="cfg-name">哑油(卷板)</span>' + COPY_BTN('哑油', '复制名称：哑油') + '</td><td>' + AFP_MATTE_FEE + '</td><td></td></tr>' +
      '<tr><td><span class="cfg-name">亮油(平板)</span>' + COPY_BTN('亮油', '复制名称：亮油') + '</td><td>' + AFP_BRIGHT_FEE_SHEET + '</td><td></td></tr>' +
      '<tr><td><span class="cfg-name">哑油(平板)</span>' + COPY_BTN('哑油', '复制名称：哑油') + '</td><td>' + AFP_MATTE_FEE_SHEET + '</td><td></td></tr>' +
      '<tr><td colspan="3" style="font-size:11px;color:var(--text-muted)">上油为附加项：表面名后加 亮油/哑油（或 亮光无指纹/哑光无指纹/亮光抗指纹/哑光抗指纹）触发，按卷板/平板分别计价</td></tr>' +
      '</tbody></table></div>';
    wrap.innerHTML = html;
    bindSurfRowEvents(wrap, renderSurfaceConfig);
  }
  function bindSurfRowEvents(wrap, rerender) {
    wrap.querySelectorAll('.surf-tier-inp').forEach(inp => {
      inp.addEventListener('input', () => {
        const names = inp.dataset.names.split(',');
        const idx = parseInt(inp.dataset.tier, 10);
        const v = parseFloat(inp.value) || 0;
        names.forEach(nm => {
          priceOverrides.surfaceTiers[nm] = priceOverrides.surfaceTiers[nm] || {};
          priceOverrides.surfaceTiers[nm][idx] = v;
        });
        savePriceOverrides();
      });
    });
    wrap.querySelectorAll('.surf-price-inp').forEach(inp => {
      inp.addEventListener('input', () => {
        const names = inp.dataset.names.split(',');
        const v = parseFloat(inp.value) || 0;
        names.forEach(n => { priceOverrides.surfaceFees[n] = v; });
        savePriceOverrides();
      });
    });
    wrap.querySelectorAll('.cfg-lock-btn[data-type="surf"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const names = btn.dataset.names.split(',');
        const locked = !priceOverrides.surfaceLocked[names[0]];
        names.forEach(n => { priceOverrides.surfaceLocked[n] = locked; });
        savePriceOverrides();
        if (typeof rerender === 'function') rerender(); else renderSurfaceConfig();
      });
    });
    // 2026-08-24 v1.0.89：单张高普8K 彩色行箭头展开/收起
    wrap.querySelectorAll('.cfg-expand').forEach(btn => {
      btn.addEventListener('click', () => {
        const g = btn.dataset.group;
        const q = btn.dataset.owner;
        const rows = wrap.querySelectorAll('.sg-color-row[data-group="' + g + '"][data-owner="' + q + '"]');
        const open = btn.textContent === '▼';
        rows.forEach(r => { r.style.display = open ? 'none' : ''; });
        btn.textContent = open ? '▶' : '▼';
      });
    });
    bindCopyButtons(wrap);
  }

  // 2026-08-24 用户规则：单张加工单价独立板块，按宽度档分组，三组颜色区分
  function renderSheetSurfaceConfig() {
    const wrap = dom('sheetSurfaceConfigTable');
    if (!wrap) return;
    // v1.0.94 用户规则：单张砂面NO.4/单张拉丝HL 合并一行（价格永远一致，覆盖价同步），1250 单独一行区分
    // v1.0.95：砂面/拉丝合并行排每个宽度档第一位
    const qualities = ['单张砂面NO.4', '单张普磨8K', '单张拉丝HL', '单张高普8K', '单张普精8K', '单张精磨8K', '单张超精8K'];
    const colorGroups = {
      '单张高普8K': ['单张高普8K黄钛金', '单张高普8K玫瑰金', '单张高普8K香槟金', '单张高普8K黑钛金', '单张高普8K宝石蓝', '单张高普8K钛块古铜', '单张高普8K紫罗兰', '单张高普8K紫红', '单张高普8K中国红', '单张高普8K翡翠绿', '单张高普8K彩虹色'],
      '单张普精8K': ['单张普精8K黄钛金', '单张普精8K玫瑰金', '单张普精8K香槟金', '单张普精8K黑钛金', '单张普精8K宝石蓝', '单张普精8K钛块古铜', '单张普精8K紫罗兰', '单张普精8K紫红', '单张普精8K中国红', '单张普精8K翡翠绿', '单张普精8K彩虹色'],
      '单张精磨8K': ['单张精磨8K黄钛金', '单张精磨8K玫瑰金', '单张精磨8K香槟金', '单张精磨8K黑钛金', '单张精磨8K宝石蓝', '单张精磨8K钛块古铜', '单张精磨8K紫罗兰', '单张精磨8K紫红', '单张精磨8K中国红', '单张精磨8K翡翠绿', '单张精磨8K彩虹色'],
      '单张超精8K': ['单张超精8K黄钛金', '单张超精8K玫瑰金', '单张超精8K香槟金', '单张超精8K黑钛金', '单张超精8K宝石蓝', '单张超精8K钛块古铜', '单张超精8K紫罗兰', '单张超精8K紫红', '单张超精8K中国红', '单张超精8K翡翠绿', '单张超精8K彩虹色'],
      '单张砂面NO.4': ['单张砂面NO.4黄钛金', '单张拉丝HL黄钛金', '单张砂面NO.4玫瑰金', '单张拉丝HL玫瑰金', '单张砂面NO.4香槟金', '单张拉丝HL香槟金', '单张砂面NO.4黑钛金', '单张拉丝HL黑钛金', '单张砂面NO.4宝石蓝', '单张拉丝HL宝石蓝', '单张砂面NO.4钛块古铜', '单张拉丝HL钛块古铜', '单张砂面NO.4紫罗兰', '单张拉丝HL紫罗兰', '单张砂面NO.4紫红', '单张拉丝HL紫红', '单张砂面NO.4中国红', '单张拉丝HL中国红', '单张砂面NO.4翡翠绿', '单张拉丝HL翡翠绿', '单张砂面NO.4彩虹色', '单张拉丝HL彩虹色']
    };
    const groups = [
      { cls: 'sg-1000', label: '宽度档：1000mm', filter: t => (t.wMin || 0) === 1000 && (t.wMax || 0) === 1000 },
      { cls: 'sg-narrow', label: '宽度档：1219 / 1240 / 1250', filter: t => (t.wMin || 0) >= 1219 && (t.wMax || 9999) <= 1250 },
      { cls: 'sg-wide', label: '宽度档：1500 / 1524 / 1530', filter: t => (t.wMin || 0) >= 1500 }
    ];
    const colorNameOf = cn => cn.split('8K').pop().replace(/^单张砂面NO\.4/, '').replace(/^单张拉丝HL/, '');
    let html = '';
    groups.forEach(g => {
      const rows = [];
      qualities.forEach(q => {
        if (q === '单张拉丝HL') return; // 合并进砂面行
        const cfg = SURFACE_FEES[q];
        if (!Array.isArray(cfg)) return;
        // v1.0.95：砂面/拉丝所有宽度档统一合并名；窄板组拆 1219/1240 与 1250 两行；其余一组一行
        let rowDefs;
        if (q === '单张砂面NO.4') {
          if (g.cls === 'sg-narrow') {
            rowDefs = [
              { name: '单张砂面NO.4/单张拉丝HL', tierFilter: t => t.wMax <= 1240, owner: q, names: ['单张砂面NO.4', '单张拉丝HL'] },
              { name: '单张砂面NO.4/单张拉丝HL (1250)', tierFilter: t => t.wMin >= 1250, owner: q + '_1250', names: ['单张砂面NO.4', '单张拉丝HL'] }
            ];
          } else {
            rowDefs = [{ name: '单张砂面NO.4/单张拉丝HL', tierFilter: g.filter, owner: q, names: ['单张砂面NO.4', '单张拉丝HL'] }];
          }
        } else {
          rowDefs = [{ name: q, tierFilter: g.filter, owner: q, names: [q] }];
        }
        rowDefs.forEach(rd => {
          const tiers = cfg.map((t, i) => Object.assign({}, t, { _i: i })).filter(rd.tierFilter);
          if (!tiers.length) return;
          const locked = !!priceOverrides.surfaceLocked[rd.names[0]];
          const colorKeys = colorGroups[q];
          let colorRows = '';
          let hasColor = false;
          if (colorKeys) {
            // 按颜色名分组（砂面/拉丝同色合并一行，覆盖价同步）
            const colorMap = {};
            colorKeys.forEach(cn => {
              const cc = SURFACE_FEES[cn];
              if (!Array.isArray(cc)) return;
              const ct = cc.filter(rd.tierFilter);
              if (!ct.length) return;
              const cn2 = colorNameOf(cn);
              (colorMap[cn2] = colorMap[cn2] || []).push(cn);
            });
            Object.keys(colorMap).forEach(cn2 => {
              const keys = colorMap[cn2];
              const ct = SURFACE_FEES[keys[0]].map((t, i) => Object.assign({}, t, { _i: i })).filter(rd.tierFilter);
              if (!ct.length) return;
              hasColor = true;
              const cLocked = !!priceOverrides.surfaceLocked[keys[0]];
              colorRows += '<tr class="sg-color-row" data-owner="' + rd.owner + '" data-group="' + g.cls + '" style="display:none">' +
                '<td><span class="cfg-name sg-color-name">' + cn2 + '</span>' + COPY_BTN(keys[0], '复制名称：' + keys[0]) + '</td>' +
                '<td class="tier-cells">' + tierCellsHtml(ct, keys.join(','), cLocked) + '</td>' +
                '<td><button class="cfg-lock-btn ' + (cLocked ? 'locked' : '') + '" data-names="' + keys.join(',') + '" data-type="surf">' + (cLocked ? '🔒' : '🔓') + '</button></td>' +
                '</tr>';
            });
          }
          rows.push('<tr class="' + g.cls + '-row' + (hasColor ? ' has-color' : '') + '">' +
            '<td>' + (hasColor ? '<span class="cfg-expand" data-group="' + g.cls + '" data-owner="' + rd.owner + '">▶</span> ' : '') + '<span class="cfg-name">' + rd.name + '</span>' + COPY_BTN(rd.names[0], '复制名称：' + rd.names[0]) + '</td>' +
            '<td class="tier-cells">' + tierCellsHtml(tiers, rd.names.join(','), locked) + '</td>' +
            '<td><button class="cfg-lock-btn ' + (locked ? 'locked' : '') + '" data-names="' + rd.names.join(',') + '" data-type="surf">' + (locked ? '🔒' : '🔓') + '</button></td>' +
            '</tr>' + colorRows);
        });
      });
      html += '<div class="sg-group ' + g.cls + '"><div class="sg-group-title">' + g.label + '</div><table><thead><tr><th>单张加工</th><th>各档位价格（元/平方米，可横拉）</th><th></th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
    });
    // v1.0.163 特殊组合板块：单张拉丝青古铜哑光(镀铜) 组合价 30 元/㎡，不可拆分
    const spKey = '单张拉丝青古铜哑光(镀铜)';
    const spCfg = SURFACE_FEES[spKey];
    if (Array.isArray(spCfg) && spCfg.length) {
      const spLocked = !!priceOverrides.surfaceLocked[spKey];
      html += '<div class="sg-group sg-special"><div class="sg-group-title">特殊组合板块（组合价，不可拆分）</div><table><thead><tr><th>单张加工</th><th>价格（元/平方米）</th><th></th></tr></thead><tbody>' +
        '<tr class="sg-special-row">' +
        '<td><span class="cfg-name">' + spKey + '</span>' + COPY_BTN(spKey, '复制名称：' + spKey) + ' <span class="sg-special-tag">组合价</span></td>' +
        '<td class="tier-cells">' + tierCellsHtml(spCfg.map((t, idx2) => Object.assign({}, t, { _i: idx2 })), spKey, spLocked) + '</td>' +
        '<td><button class="cfg-lock-btn ' + (spLocked ? 'locked' : '') + '" data-names="' + spKey + '" data-type="surf">' + (spLocked ? '🔒' : '🔓') + '</button></td>' +
        '</tr></tbody></table></div>';
    }
    wrap.innerHTML = html;
    bindSurfRowEvents(wrap, renderSheetSurfaceConfig);
  }

  // v1.0.145 单张彩色工艺板块（纯颜色价，元/㎡ × 厚度 7 段）——独立于表面加工板块的宏旺彩色加工费
  function renderSheetColorConfig() {
    const wrap = dom('sheetColorConfigTable');
    if (!wrap) return;
    if (typeof COLOR_FEES !== 'object' || typeof COLOR_FEE_SEGMENTS !== 'object') { wrap.innerHTML = ''; return; }
    const segTitles = COLOR_FEE_SEGMENTS.map(s => s.tMin + '-' + s.tMax);
    // v1.0.151 颜色行辨识度：每行按对应颜色显示（首列色块 + 行淡色背景）
    const COLOR_HEX = {
      '黄钛金': '#D9A404', '玫瑰金': '#E3968C', '香槟金': '#E0C98F', '黑钛金': '#4A4A4A',
      '宝石蓝': '#1E6FD9', '钛块古铜': '#9C6238', '紫罗兰': '#8A5CD8', '紫红': '#C94F8E',
      '中国红': '#D43A3A', '翡翠绿': '#2E8B57', '彩虹色': '#8B5CF6', '钛铝红铜': '#B06A3A', '钛铝古铜': '#8B5E3C'
    };
    // v1.0.166 颜色费可调：每个档位输入框 + 行锁定，随「发布当前单张加工价格」一起发布
    let h = '<div class="sg-group sg-color-art"><div class="sg-group-title">单张彩色工艺 · 纯颜色价（元/㎡，按厚度，每个档位可改，?? 锁定整行）</div><table><thead><tr><th>颜色</th>' +
      segTitles.map(t => '<th>' + t + '</th>').join('') + '<th></th></tr></thead><tbody>';
    Object.keys(COLOR_FEES).forEach(nm => {
      const arr = COLOR_FEES[nm];
      const ov = (priceOverrides.colorFees && priceOverrides.colorFees[nm]) || null;
      const locked = !!(priceOverrides.colorLocked && priceOverrides.colorLocked[nm]);
      const hex = COLOR_HEX[nm] || '#888';
      h += '<tr style="background:' + hex + '1A"><td style="background:' + hex + '"><span class="cfg-name" style="color:#fff;text-shadow:0 1px 2px rgba(0,0,0,0.35);border-radius:3px;padding:1px 6px;display:inline-block">' + nm + '</span>' + COPY_BTN(nm, '复制颜色名：' + nm + '（拼在 单张砂面NO.4/单张高普8K 等品质名后面使用）') + '</td>' +
        arr.map((v, idx) => {
          const val = (ov && ov[idx] !== undefined && ov[idx] !== null) ? ov[idx] : v;
          return '<td><input type="number" class="cfg-price-input color-price-inp" data-color="' + nm + '" data-idx="' + idx + '" value="' + val + '" step="0.5" ' + (locked ? 'readonly' : '') + '></td>';
        }).join('') +
        '<td><button class="cfg-lock-btn color-lock-btn ' + (locked ? 'locked' : '') + '" data-color="' + nm + '" data-type="color">' + (locked ? '🔒' : '🔓') + '</button></td>' +
        '</tr>';
    });
    h += '</tbody></table>' +
      '<div class="sg-group-title" style="border-top:1px dashed var(--border);color:var(--text-muted);font-weight:400;font-size:12px">' +
      '用法：颜色价 + 单张8K品质加工费 = 彩色板加工价；1000mm 宽 = 窄板 ×1.25；>2.0mm 与 1500+ 宽暂无彩色；' +
      '可与喷砂自由组合（如 单张普磨8K钛铝红铜+喷砂，三个费用单独计算）；颜色价随「发布当前单张加工价格」一起发布</div></div>';
    wrap.innerHTML = h;
    bindColorRowEvents(wrap);
  }
  // v1.0.166 颜色费输入绑定
  function bindColorRowEvents(wrap) {
    wrap.querySelectorAll('.color-price-inp').forEach(inp => {
      inp.addEventListener('input', () => {
        const nm = inp.dataset.color;
        const idx = parseInt(inp.dataset.idx, 10);
        const v = parseFloat(inp.value) || 0;
        priceOverrides.colorFees = priceOverrides.colorFees || {};
        priceOverrides.colorFees[nm] = priceOverrides.colorFees[nm] || [];
        priceOverrides.colorFees[nm][idx] = v;
        savePriceOverrides();
      });
    });
    wrap.querySelectorAll('.color-lock-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nm = btn.dataset.color;
        priceOverrides.colorLocked = priceOverrides.colorLocked || {};
        priceOverrides.colorLocked[nm] = !priceOverrides.colorLocked[nm];
        savePriceOverrides();
        renderSheetColorConfig();
      });
    });
    bindCopyButtons(wrap);
  }

  function renderPriceReference() {
    const el = dom('priceReferenceTable');
    if (!el) return;
    let h = [];
    h.push('<div class="ref-nav">' +
      '<button class="ref-nav-btn" data-target="ref-sec-1">📋 厚度加价</button>' +
      '<button class="ref-nav-btn" data-target="ref-sec-2">✅ 表面加工费</button>' +
      '<button class="ref-nav-btn" data-target="ref-sec-3">🔒 保护膜</button>' +
      '<button class="ref-nav-btn" data-target="ref-sec-4">⚙️ 辅助参数</button>' +
      '<button class="ref-nav-btn" data-target="ref-top">↑ 顶部</button>' +
      '</div>');
    // ===== 1. 厚度加价总表 =====
    // v1.0.189：补齐全部厚度加价表（201 通用 / 201 产地 / 压延料 / 本地201(压延) / 304 通用 / 304 产地 / 400系 / 316L）
    h.push('<div class="ref-section" id="ref-sec-1"><h3 class="ref-title"><span class="ref-toggle">▾</span>📐 厚度加价总表</h3>');
    const refTable = (table) => {
      h.push('<table class="ref-table"><tr><th>厚度 (mm)</th><th>加价 (元/吨)</th></tr>');
      (table || []).forEach(t => {
        h.push(`<tr><td>${t.min}～${t.max}</td><td class="ref-num">+${t.price}</td></tr>`);
      });
      h.push('</table>');
    };
    // 201 通用表（宏旺 201 正材；北港 J1/J5、象屿/永达 201 同表）
    h.push('<h4 class="ref-subtitle">宏旺201(正材)</h4>');
    refTable(THICKNESS_SURCHARGE);
    h.push('<div style="font-size:11px;font-weight:500;color:var(--text-muted);margin:4px 0 4px;">北港 201J1/J5、象屿 201、永达 201：厚度加价与宏旺 201 正材一致（直接用本表数值）</div>');


    // v1.0.215：压延料（轧硬料）不再单独加厚度加价
    h.push('<h4 class="ref-subtitle">压延料（轧硬料）</h4>');
    h.push('<div style="font-size:11px;font-weight:500;color:var(--text-muted);margin:4px 0 4px;">无厚度加价（v1.0.215 起：报关写「压延」时不再另加厚度加价，只算基价 + 表面加工费等）</div>');

    // v1.0.215 梓烨（原「本地201(压延)」）专属厚度加价表
    h.push('<h4 class="ref-subtitle">梓烨（201 专属）</h4>');
    refTable(ORIGIN_THICKNESS_SURCHARGE_201['梓烨']);
    h.push('<div style="font-size:11px;font-weight:500;color:var(--text-muted);margin:4px 0 4px;">仅 1219/1240mm 宽度；0.31-0.32mm 未单独给档，并入 0.29-0.32 档 +1000</div>');

    // 304 通用表（宏旺已建独立表，通用表仅象屿）
    h.push('<h4 class="ref-subtitle">象屿304</h4>');
    refTable(THICKNESS_SURCHARGE_304);

    // 304 产地特异性表（宏旺 上限 3.00；张浦 上限 6.00）
    Object.entries(ORIGIN_THICKNESS_SURCHARGE_304).forEach(([origin, table]) => {
      const maxThk = origin === '张浦' ? '上限 6.00mm' : '上限 3.00mm';
      h.push(`<h4 class="ref-subtitle">${origin} 304（${maxThk}${origin === '宏旺' ? '，含 0.26-0.27 +1500' : ''}）</h4>`);
      refTable(table);
    });

    // 400系厚度加价表（标签顺序对齐面板板块：410 系列 → 430 系列）
    const THICK_400_LABELS = [
      ['410S-BA', '410S/BA（甬金/上克）'],
      ['410S-2BA-瑞钢', '410S/2BA（瑞钢）'],
      ['410S-2BA(非标)', '410S/2BA(非标)（瑞钢）'],
      ['410S-2BA-宏旺', '410S/BA（宏旺，与宏旺其他 400 系同表）'],
      ['430B-BA', '430B/BA（甬金/上克）'],
      ['430-BA', '430/BA（甬金/上克）'],
      ['430-BA-硕阳', '430/BA（硕阳专属表）'],
      ['430W-2BA', '宏旺 400系（410S/2BA、430W/2BA、430W/2BB，同价）'],
      ['430B-2BA-瑞钢', '430B/2BA（瑞钢）']
    ];
    h.push('<h4 class="ref-subtitle">400系厚度加价</h4>');
    for (const [key, label] of THICK_400_LABELS) {
      const table = THICKNESS_SURCHARGE_400[key];
      if (!table) continue;
      h.push(`<div style="font-size:11px;font-weight:500;color:var(--text-secondary);margin:6px 0 2px;">${label}</div>`);
      h.push('<table class="ref-table" style="margin-bottom:8px;"><tr><th>厚度 (mm)</th><th>加价 (元/吨)</th></tr>');
      table.forEach(t => {
        h.push(`<tr><td>${t.min}～${t.max}</td><td class="ref-num">+${t.price}</td></tr>`);
      });
      h.push('</table>');
    }
    h.push('<div style="font-size:11px;font-weight:500;color:var(--text-muted);margin:4px 0 2px;">400 系表面 BA / 2BA：光亮退火（非抛光），与 2B 相同不加表面加工费（2026-09-10）</div>');

    // 316L 厚度加价（2026-08-21：张浦 16 档 + 甬金 17 档；太钢未提供）
    h.push('<h4 class="ref-subtitle">316L厚度加价</h4>');
    Object.entries(ORIGIN_THICKNESS_SURCHARGE_316L).forEach(([origin, table]) => {
      h.push(`<div style="font-size:11px;font-weight:500;color:var(--text-secondary);margin:6px 0 2px;">${origin} 316L${origin === '甬金' ? '（薄料 0.25-0.50mm 且宽度 1500/1530 时厚度加价额外 +300）' : ''}</div>`);
      h.push('<table class="ref-table" style="margin-bottom:8px;"><tr><th>厚度 (mm)</th><th>加价 (元/吨)</th></tr>');
      table.forEach(t => {
        h.push(`<tr><td>${t.min}～${t.max}</td><td class="ref-num">+${t.price}</td></tr>`);
      });
      h.push('</table>');
    });
    h.push('<div style="font-size:11px;font-weight:500;color:var(--text-muted);margin:4px 0 2px;">太钢 316L：未提供厚度加价数据，暂不报价（2026-08-20）</div>');
    h.push('<div style="font-size:11px;font-weight:500;color:var(--text-muted);margin:4px 0 2px;">热轧(NO.1) 201：无厚度加价（售价 = 基价×0.92 + 销售加价；金海/鑫峰窄带固定 +100 木架+装柜）</div>');
    h.push('</div>');

    // ===== 2. 表面加工费总表 =====
    h.push('<div class="ref-section" id="ref-sec-2"><h3 class="ref-title"><span class="ref-toggle">▾</span>✨ 表面加工费总表</h3>');
    h.push('<h4 class="ref-subtitle">201 表面加工费</h4>');
    h.push('<table class="ref-table"><tr><th>表面</th><th>厚度范围 (mm)</th><th>宽度范围 (mm)</th><th>单价</th></tr>');

    // 自定义排列顺序：8K彩色 → 砂面/拉丝 → 其他标准表面
    const coloredDisplay = [
      { display: '8K黄钛金(板)', key: '8K黄钛金' },
      { display: '8K黄钛金(板)/L', key: '8K黄钛金/L' },
      { display: '8K黄钛金(板)/S', key: '8K黄钛金/S' },
      { display: '8K玫瑰金(板)', key: '8K玫瑰金' },
      { display: '8K玫瑰金(板)/L', key: '8K玫瑰金/L' },
      { display: '8K玫瑰金(板)/S', key: '8K玫瑰金/S' },
      { display: '8K香槟金(板)', key: '8K香槟金' },
      { display: '8K香槟金(板)/L', key: '8K香槟金/L' },
      { display: '8K香槟金(板)/S', key: '8K香槟金/S' },
      { display: '8K黑钛金(板)', key: '8K黑钛金' },
      { display: '8K宝石蓝(板)', key: '8K宝石蓝' },
      { display: '8K紫罗兰(板)', key: '8K紫罗兰' },
      { display: '8K翡翠绿(板)', key: '8K翡翠绿' },
      { display: '8K紫红(板)', key: '8K紫红' },
      { display: '8K中国红(板)', key: '8K中国红' },
      { display: '8K古铜(板)', key: '8K古铜' },
      { display: '砂面/拉丝(NO.4/HL)黄钛金(板)', keys: ['拉丝黄钛金','磨砂黄钛金'] },
      { display: '砂面/拉丝(NO.4/HL)黄钛金(板)/L', keys: ['拉丝黄钛金/L','磨砂黄钛金/L'] },
      { display: '砂面/拉丝(NO.4/HL)黄钛金(板)/S', keys: ['拉丝黄钛金/S','磨砂黄钛金/S'] },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金(板)', keys: ['拉丝玫瑰金','磨砂玫瑰金'] },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金(板)/L', keys: ['拉丝玫瑰金/L','磨砂玫瑰金/L'] },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金(板)/S', keys: ['拉丝玫瑰金/S','磨砂玫瑰金/S'] },
      { display: '砂面/拉丝(NO.4/HL)香槟金(板)', keys: ['拉丝香槟金','磨砂香槟金'] },
      { display: '砂面/拉丝(NO.4/HL)香槟金(板)/L', keys: ['拉丝香槟金/L','磨砂香槟金/L'] },
      { display: '砂面/拉丝(NO.4/HL)香槟金(板)/S', keys: ['拉丝香槟金/S','磨砂香槟金/S'] },
      { display: '砂面/拉丝(NO.4/HL)黑钛金(板)', keys: ['拉丝黑钛金','磨砂黑钛金'] },
      { display: '砂面/拉丝(NO.4/HL)古铜(板)', keys: ['拉丝古铜','磨砂古铜'] },
      { display: '砂面/拉丝(NO.4/HL)古铜哑光抗指纹(板)', key: '拉丝古铜哑光抗指纹' },
      { display: '砂面/拉丝(NO.4/HL)古铜亮光抗指纹(板)', key: '拉丝古铜亮光抗指纹' },
      // AFP 彩色表面
      { display: '砂面/拉丝(NO.4/HL)黄钛金亮光无指纹(板)', key: '拉丝黄钛金亮光无指纹' },
      { display: '砂面/拉丝(NO.4/HL)黄钛金哑光无指纹(板)', key: '拉丝黄钛金哑光无指纹' },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金亮光无指纹(板)', key: '拉丝玫瑰金亮光无指纹' },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金哑光无指纹(板)', key: '拉丝玫瑰金哑光无指纹' },
      { display: '砂面/拉丝(NO.4/HL)香槟金亮光无指纹(板)', key: '拉丝香槟金亮光无指纹' },
      { display: '砂面/拉丝(NO.4/HL)香槟金哑光无指纹(板)', key: '拉丝香槟金哑光无指纹' },
      { display: '砂面/拉丝(NO.4/HL)黑钛金亮光无指纹(板)', key: '拉丝黑钛金亮光无指纹' },
      { display: '砂面/拉丝(NO.4/HL)黑钛金哑光无指纹(板)', key: '拉丝黑钛金哑光无指纹' }
    ];
    // 卷材表面
    const coilDisplay = [
      { display: '8K黄钛金(卷)', key: '8K黄钛金(卷)' },
      { display: '8K玫瑰金(卷)', key: '8K玫瑰金(卷)' },
      { display: '8K香槟金(卷)', key: '8K香槟金(卷)' },
      { display: '8K黑钛金(卷)', key: '8K黑钛金(卷)' },
      { display: '砂面/拉丝(NO.4/HL)黄钛金(卷)', keys: ['拉丝黄钛金(卷)','磨砂黄钛金(卷)'] },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金(卷)', keys: ['拉丝玫瑰金(卷)','磨砂玫瑰金(卷)'] },
      { display: '砂面/拉丝(NO.4/HL)香槟金(卷)', keys: ['拉丝香槟金(卷)','磨砂香槟金(卷)'] },
      { display: '砂面/拉丝(NO.4/HL)黑钛金(卷)', keys: ['拉丝黑钛金(卷)','磨砂黑钛金(卷)'] },
      { display: '砂面/拉丝(NO.4/HL)黄钛金亮光无指纹(卷)', key: '拉丝黄钛金亮光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)黄钛金哑光无指纹(卷)', key: '拉丝黄钛金哑光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金亮光无指纹(卷)', key: '拉丝玫瑰金亮光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)玫瑰金哑光无指纹(卷)', key: '拉丝玫瑰金哑光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)香槟金亮光无指纹(卷)', key: '拉丝香槟金亮光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)香槟金哑光无指纹(卷)', key: '拉丝香槟金哑光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)黑钛金亮光无指纹(卷)', key: '拉丝黑钛金亮光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)黑钛金哑光无指纹(卷)', key: '拉丝黑钛金哑光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)灰钛金哑光无指纹(卷)', key: '拉丝灰钛金哑光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)古铜亮光无指纹(卷)', key: '拉丝古铜亮光无指纹(卷)' },
      { display: '砂面/拉丝(NO.4/HL)古铜哑光无指纹(卷)', key: '拉丝古铜哑光无指纹(卷)' }
    ];
    const standardSurfaces = ['2B', '砂面/拉丝(NO.4/HL)', '双面砂面NO.4', '双面HL拉丝', '单面抛光', '双面抛光', '6K', '双面6K', '8K', '单张普磨8K', '单张砂面NO.4', '单张砂面NO.4黄钛金', '单张砂面NO.4玫瑰金', '单张砂面NO.4香槟金', '单张砂面NO.4黑钛金', '单张砂面NO.4宝石蓝', '单张砂面NO.4钛块古铜', '单张砂面NO.4紫罗兰', '单张砂面NO.4紫红', '单张砂面NO.4中国红', '单张砂面NO.4翡翠绿', '单张砂面NO.4彩虹色', '单张拉丝HL', '单张拉丝HL黄钛金', '单张拉丝HL玫瑰金', '单张拉丝HL香槟金', '单张拉丝HL黑钛金', '单张拉丝HL宝石蓝', '单张拉丝HL钛块古铜', '单张拉丝HL紫罗兰', '单张拉丝HL紫红', '单张拉丝HL中国红', '单张拉丝HL翡翠绿', '单张拉丝HL彩虹色', '单张高普8K', '单张高普8K黄钛金', '单张高普8K玫瑰金', '单张高普8K香槟金', '单张高普8K黑钛金', '单张高普8K宝石蓝', '单张高普8K钛块古铜', '单张高普8K紫罗兰', '单张高普8K紫红', '单张高普8K中国红', '单张高普8K翡翠绿', '单张高普8K彩虹色', '单张普精8K', '单张普精8K黄钛金', '单张普精8K玫瑰金', '单张普精8K香槟金', '单张普精8K黑钛金', '单张普精8K宝石蓝', '单张普精8K钛块古铜', '单张普精8K紫罗兰', '单张普精8K紫红', '单张普精8K中国红', '单张普精8K翡翠绿', '单张普精8K彩虹色', '单张精磨8K', '单张精磨8K黄钛金', '单张精磨8K玫瑰金', '单张精磨8K香槟金', '单张精磨8K黑钛金', '单张精磨8K宝石蓝', '单张精磨8K钛块古铜', '单张精磨8K紫罗兰', '单张精磨8K紫红', '单张精磨8K中国红', '单张精磨8K翡翠绿', '单张精磨8K彩虹色', '单张超精8K', '单张超精8K黄钛金', '单张超精8K玫瑰金', '单张超精8K香槟金', '单张超精8K黑钛金', '单张超精8K宝石蓝', '单张超精8K钛块古铜', '单张超精8K紫罗兰', '单张超精8K紫红', '单张超精8K中国红', '单张超精8K翡翠绿', '单张超精8K彩虹色', '双面8K'];

    function renderSurfaceRows(displayName, cfg) {
      if (Array.isArray(cfg)) {
        cfg.forEach((tier, i) => {
          const thick = `${tier.tMin ?? '—'}～${tier.tMax ?? '—'}`;
          const wide = (tier.wMin || tier.wMax) ? `${tier.wMin ?? '—'}～${tier.wMax ?? '—'}` : '—';
          const unit = tier.unit === 'sqm' ? '元/㎡' : '元/吨';
          h.push(`<tr><td>${i === 0 ? displayName : ''}</td><td>${thick}</td><td>${wide}</td><td class="ref-num">${tier.price} ${unit}</td></tr>`);
        });
      } else if (typeof cfg === 'object' && cfg.price !== undefined) {
        const unit = cfg.type === 'sqm' ? '元/㎡' : '元/吨';
        h.push(`<tr><td>${displayName}</td><td colspan="2">所有厚度</td><td class="ref-num">${cfg.price} ${unit}</td></tr>`);
      }
    }

    standardSurfaces.forEach(name => {
      if (name === '砂面/拉丝(NO.4/HL)') {
        const cfg = SURFACE_FEES['NO.4'];
        if (cfg) renderSurfaceRows(name, cfg);
      } else {
        const cfg = SURFACE_FEES[name];
        if (!cfg) return;
        const gs = single8kGroups(name);
        if (gs) gs.forEach(g => renderSurfaceRows(g.label, g.tiers));
        else renderSurfaceRows(name === '8K' ? '普磨8K（卷磨）' : name, cfg);
      }
    });
    coloredDisplay.forEach(item => {
      const cfg = SURFACE_FEES[item.key || item.keys[0]];
      if (cfg) renderSurfaceRows(item.display, cfg);
    });
    h.push('</table>');

    // 卷材彩色表面
    h.push('<h4 class="ref-subtitle" style="margin-top:12px">彩色卷材表面加工费 (0.24~1.20mm)</h4>');
    h.push('<table class="ref-table"><tr><th>表面</th><th>厚度范围 (mm)</th><th>宽度范围 (mm)</th><th>单价</th></tr>');
    coilDisplay.forEach(item => {
      const cfg = SURFACE_FEES[item.key || item.keys[0]];
      if (cfg) renderSurfaceRows(item.display, cfg);
    });
    h.push('</table>');

    // 304 特例表面
    if (Object.keys(SURFACE_FEES_304).length > 0) {
      h.push('<h4 class="ref-subtitle">304 特例表面加工费 (与 201 不同的)</h4>');
      h.push('<table class="ref-table"><tr><th>表面</th><th>厚度范围 (mm)</th><th>宽度范围 (mm)</th><th>单价</th></tr>');
      // 8K黑钛金 单独显示；拉丝+磨砂黑钛金合并
      const cfg8k = SURFACE_FEES_304['8K黑钛金'];
      if (cfg8k) renderSurfaceRows('8K黑钛金(板)', cfg8k);
      const cfgWire = SURFACE_FEES_304['拉丝黑钛金'];
      if (cfgWire) renderSurfaceRows('砂面/拉丝(NO.4/HL)黑钛金(板)', cfgWire);
      h.push('</table>');
    }
    h.push('</div>');

    // ===== 3. 保护膜价格表 =====
    h.push('<div class="ref-section" id="ref-sec-3"><h3 class="ref-title"><span class="ref-toggle">▾</span>🔖 保护膜价格</h3>');
    h.push('<table class="ref-table"><tr><th>膜型号</th><th>单价 (元/㎡)</th></tr>');
    Object.entries(FILM_FEES).forEach(([name, price]) => {
      h.push(`<tr><td>${name}</td><td class="ref-num">${price}</td></tr>`);
    });
    h.push('</table></div>');

    // ===== 4. 辅助参数 =====
    h.push('<div class="ref-section" id="ref-sec-4"><h3 class="ref-title"><span class="ref-toggle">▾</span>⚙️ 辅助参数</h3>');
    h.push('<table class="ref-table">');
    h.push('<tr><td>密度 (201)</td><td class="ref-num">' + DENSITY['201'] + '</td></tr>');
    h.push('<tr><td>密度 (304)</td><td class="ref-num">' + DENSITY['304'] + '</td></tr>');
    h.push('<tr><td>不含税系数</td><td class="ref-num">0.92</td></tr>');
    h.push('<tr><td>小珠光压花附加费 (linen)</td><td class="ref-num">' + LINEN_FEE + ' 元/吨</td></tr>');
    h.push('<tr><td>小方格压花附加费 (square)</td><td class="ref-num">' + EMBOSS_FEES.square.feePerTon + ' 元/吨</td></tr>');
    h.push('<tr><td colspan="2" style="font-size:11px;color:var(--text-muted)">压花格式：表面加工+压花工艺（如 6K+linen / 8K+小珠光），加工费分开计算；也可在报价页勾选"压花工艺：小珠光(linen)"</td></tr>');
    h.push('<tr><td>亮油(卷板)（原 亮光无指纹）</td><td class="ref-num">' + AFP_BRIGHT_FEE + ' 元/㎡</td></tr>');
    h.push('<tr><td>哑油(卷板)（原 哑光无指纹）</td><td class="ref-num">' + AFP_MATTE_FEE + ' 元/㎡</td></tr>');
    h.push('<tr><td>亮油(平板)</td><td class="ref-num">' + AFP_BRIGHT_FEE_SHEET + ' 元/㎡</td></tr>');
    h.push('<tr><td>哑油(平板)</td><td class="ref-num">' + AFP_MATTE_FEE_SHEET + ' 元/㎡</td></tr>');
    h.push('<tr><td colspan="2" style="padding:4px"></td></tr>');
    h.push('</table></div>');

    el.innerHTML = h.join('');
    // v1.0.101: 目录导航 + 折叠
    el.querySelectorAll('.ref-nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = document.getElementById(btn.dataset.target);
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    el.querySelectorAll('.ref-title').forEach(h3 => {
      h3.addEventListener('click', () => {
        const sec = h3.parentElement;
        if (!sec || !sec.classList.contains('ref-section')) return;
        sec.classList.toggle('ref-collapsed');
      });
    });
  }

  function renderCoilMarkupConfig() {
    const el = dom('coilMarkupTable');
    if (!el) return;
    let h = [];
    h.push('<div class="ref-section"><h3 class="ref-title">📈 销售加价</h3>');
    h.push('<h4 class="ref-subtitle">卷板销售加价（201/304/410/430）</h4>');
    h.push('<table class="ref-table"><tr><th>宽度</th><th>类型</th><th>边部加价</th><th>包装费用</th><th>装柜费用</th><th class="ref-num">合计 (元/吨)</th></tr>');
    for (const row of COIL_MARKUP_DETAIL) {
      const w = row.widths.join('/');
      h.push('<tr><td>' + w + 'mm</td><td>' + row.label + '</td><td class="ref-num">+' + row.edgeFee + '</td><td class="ref-num">+' + row.packingFee + '</td><td class="ref-num">+' + row.containerFee + '</td><td class="ref-num">+' + row.total + '</td></tr>');
      h.push('<tr><td colspan="6" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">' + w + 'mm ' + row.label + '卷板销售加价 = ' + row.label + '边部加价' + row.edgeFee + '元/吨 + 包装费用' + row.packingFee + '元/吨 + 装柜费用' + row.containerFee + '元/吨 = ' + row.total + '元/吨</td></tr>');
    }
    h.push('</table>');
    h.push('<h4 class="ref-subtitle">卷板销售加价（316L）</h4>');
    h.push('<table class="ref-table"><tr><th>宽度</th><th>类型</th><th>边部加价</th><th>包装费用</th><th>装柜费用</th><th class="ref-num">合计 (元/吨)</th></tr>');
    for (const row of COIL_MARKUP_DETAIL_316L) {
      const w = row.widths.join('/');
      h.push('<tr><td>' + w + 'mm</td><td>' + row.label + '</td><td class="ref-num">+' + row.edgeFee + '</td><td class="ref-num">+' + row.packingFee + '</td><td class="ref-num">+' + row.containerFee + '</td><td class="ref-num">+' + row.total + '</td></tr>');
      h.push('<tr><td colspan="6" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">' + w + 'mm ' + row.label + '卷板销售加价 = ' + row.label + '边部加价' + row.edgeFee + '元/吨 + 包装费用' + row.packingFee + '元/吨 + 装柜费用' + row.containerFee + '元/吨 = ' + row.total + '元/吨</td></tr>');
    }
    h.push('</table>');
    h.push('<h4 class="ref-subtitle">平板销售加价（201/304/410/430，出口木架基准）</h4>');
    h.push('<table class="ref-table"><tr><th>材质</th><th>宽度/边部</th><th>长度区间</th><th class="ref-num">加价 (元/吨)</th></tr>');
    const sheetRows = [
      ['201/304/410/430', '1240毛边', '1000-1999', 'std_1240_s'],
      ['201/304/410/430', '1240毛边', '2000-2500', 'std_1240_s'],
      ['201/304/410/430', '1240毛边', '2501-4000', 'std_1240_l'],
      ['201/304/410/430', '1219齐边', '1000-1999', 'std_1219_s'],
      ['201/304/410/430', '1219齐边', '2000-2500', 'std_1219_s'],
      ['201/304/410/430', '1219齐边', '2501-4000', 'std_1219_l'],
    ];
    for (const [m, w, l, key] of sheetRows) {
      const _v = SHEET_MARKUP_DETAIL[key];
      // v1.0.239：低段（1000-1999）= 基础档 + 100，其余档位不加
      const _low = (l === '1000-1999') ? 100 : 0;
      const _total = _v + _low;
      h.push(`<tr><td>${m}</td><td>${w}</td><td>${l}（出口木架）</td><td class="ref-num">+${_total}</td></tr>`);
      h.push(`<tr><td colspan="4" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">边部加价(${w})${_v - 200}元/吨 + 木架100元/吨 + 装柜50元/吨 + 加工损耗50元/吨${_low > 0 ? ' + 低段' + _low + '元/吨' : ''} = ${_total}元/吨</td></tr>`);
    }
    const narrowRows = [
      ['201/304/410/430', '1030毛边', '1000-1999', 'std_1030_s'],
      ['201/304/410/430', '1030毛边', '2000-2500', 'std_1030_s'],
      ['201/304/410/430', '1030毛边', '2501-4000', 'std_1030_l'],
      ['201/304/410/430', '1000齐边', '1000-1999', 'std_1000_s'],
      ['201/304/410/430', '1000齐边', '2000-2500', 'std_1000_s'],
      ['201/304/410/430', '1000齐边', '2501-4000', 'std_1000_l'],
    ];
    for (const [m, w, l, key] of narrowRows) {
      const _v = SHEET_MARKUP_DETAIL[key];
      // v1.0.239：低段（1000-1999）= 基础档 + 100，其余档位不加
      const _low = (l === '1000-1999') ? 100 : 0;
      const _total = _v + _low;
      h.push(`<tr><td>${m}</td><td>${w}</td><td>${l}（出口木架）</td><td class="ref-num">+${_total}</td></tr>`);
      h.push(`<tr><td colspan="4" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">边部加价(${w})${_v - 200}元/吨 + 木架100元/吨 + 装柜50元/吨 + 加工损耗50元/吨${_low > 0 ? ' + 低段' + _low + '元/吨' : ''} = ${_total}元/吨</td></tr>`);
    }
    const wideRows = [
      ['410/430', '1280毛边', '1000-1999', '410430_1280_s'],
      ['410/430', '1280毛边', '2000-2500', '410430_1280_s'],
      ['410/430', '1280毛边', '2501-4000', '410430_1280_l'],
      ['410/430', '1250齐边', '1000-1999', '410430_1250_s'],
      ['410/430', '1250齐边', '2000-2500', '410430_1250_s'],
      ['410/430', '1250齐边', '2501-4000', '410430_1250_l'],
      ['304', '1280毛边', '1000-1999', '304_1280_s'],
      ['304', '1280毛边', '2000-2500', '304_1280_s'],
      ['304', '1280毛边', '2501-4000', '304_1280_l'],
      ['304', '1250齐边', '1000-1999', '304_1250_s'],
      ['304', '1250齐边', '2000-2500', '304_1250_s'],
      ['304', '1250齐边', '2501-4000', '304_1250_l'],
    ];
    for (const [m, w, l, key] of wideRows) {
      const _v = SHEET_MARKUP_DETAIL[key];
      // v1.0.239：低段（1000-1999）= 基础档 + 100，其余档位不加
      const _low = (l === '1000-1999') ? 100 : 0;
      const _total = _v + _low;
      h.push(`<tr><td>${m}</td><td>${w}</td><td>${l}（出口木架）</td><td class="ref-num">+${_total}</td></tr>`);
      h.push(`<tr><td colspan="4" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">边部加价(${w})${_v - 200}元/吨 + 木架100元/吨 + 装柜50元/吨 + 加工损耗50元/吨${_low > 0 ? ' + 低段' + _low + '元/吨' : ''} = ${_total}元/吨</td></tr>`);
    }
    const wide2Rows = [
      ['201/304/410/430', '1530毛边', '1000-1999', 'std_1530_s'],
      ['201/304/410/430', '1530毛边', '2000-2500', 'std_1530_s'],
      ['201/304/410/430', '1530毛边', '2501-4000', 'std_1530_l'],
      ['201/304/410/430', '1500齐边', '1000-1999', 'std_1500_s'],
      ['201/304/410/430', '1500齐边', '2000-2500', 'std_1500_s'],
      ['201/304/410/430', '1500齐边', '2501-4000', 'std_1500_l'],
    ];
    for (const [m, w, l, key] of wide2Rows) {
      const _v = SHEET_MARKUP_DETAIL[key];
      // v1.0.239：低段（1000-1999）= 基础档 + 100，其余档位不加
      const _low = (l === '1000-1999') ? 100 : 0;
      const _total = _v + _low;
      h.push(`<tr><td>${m}</td><td>${w}</td><td>${l}（出口木架）</td><td class="ref-num">+${_total}</td></tr>`);
      h.push(`<tr><td colspan="4" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">边部加价(${w})${_v - 200}元/吨 + 木架100元/吨 + 装柜50元/吨 + 加工损耗50元/吨${_low > 0 ? ' + 低段' + _low + '元/吨' : ''} = ${_total}元/吨</td></tr>`);
    }
    h.push('</table>');
    h.push('<h4 class="ref-subtitle">平板销售加价（316L，出口木架基准）</h4>');
    h.push('<table class="ref-table"><tr><th>材质</th><th>宽度/边部</th><th>长度区间</th><th class="ref-num">加价 (元/吨)</th></tr>');
    const sheet316Rows = [
      ['316L', '1240毛边', '1000-1999', '316l_1240_s'],
      ['316L', '1240毛边', '2000-2500', '316l_1240_s'],
      ['316L', '1240毛边', '2501-4000', '316l_1240_l'],
      ['316L', '1219齐边', '1000-1999', '316l_1219_s'],
      ['316L', '1219齐边', '2000-2500', '316l_1219_s'],
      ['316L', '1219齐边', '2501-4000', '316l_1219_l'],
      ['316L', '1030毛边', '1000-1999', '316l_1030_s'],
      ['316L', '1030毛边', '2000-2500', '316l_1030_s'],
      ['316L', '1030毛边', '2501-4000', '316l_1030_l'],
      ['316L', '1000齐边', '1000-1999', '316l_1000_s'],
      ['316L', '1000齐边', '2000-2500', '316l_1000_s'],
      ['316L', '1000齐边', '2501-4000', '316l_1000_l'],
      ['316L', '1280毛边', '1000-1999', '316l_1280_s'],
      ['316L', '1280毛边', '2000-2500', '316l_1280_s'],
      ['316L', '1280毛边', '2501-4000', '316l_1280_l'],
      ['316L', '1250齐边', '1000-1999', '316l_1250_s'],
      ['316L', '1250齐边', '2000-2500', '316l_1250_s'],
      ['316L', '1250齐边', '2501-4000', '316l_1250_l'],
      ['316L', '1530毛边', '1000-1999', '316l_1530_s'],
      ['316L', '1530毛边', '2000-2500', '316l_1530_s'],
      ['316L', '1530毛边', '2501-4000', '316l_1530_l'],
      ['316L', '1500齐边', '1000-1999', '316l_1500_s'],
      ['316L', '1500齐边', '2000-2500', '316l_1500_s'],
      ['316L', '1500齐边', '2501-4000', '316l_1500_l'],
    ];
    for (const [m, w, l, key] of sheet316Rows) {
      const _v = SHEET_MARKUP_DETAIL[key];
      // v1.0.239：低段（1000-1999）= 基础档 + 100，其余档位不加
      const _low = (l === '1000-1999') ? 100 : 0;
      const _total = _v + _low;
      h.push(`<tr><td>${m}</td><td>${w}</td><td>${l}（出口木架）</td><td class="ref-num">+${_total}</td></tr>`);
      h.push(`<tr><td colspan="4" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">边部加价(${w})${_v - 200}元/吨 + 木架100元/吨 + 装柜50元/吨 + 加工损耗50元/吨${_low > 0 ? ' + 低段' + _low + '元/吨' : ''} = ${_total}元/吨</td></tr>`);
    }
    h.push('</table>');
    h.push('<tr><td>其他宽度平板 毛边（旧价）</td><td colspan="2"></td><td class="ref-num">+' + SALES_MARKUP.rough_sheet + '</td></tr>');
    h.push('<tr><td colspan="4" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">边部加价' + (SALES_MARKUP.rough_sheet - 200) + '元/吨 + 木架100元/吨 + 装柜50元/吨 + 加工损耗50元/吨 = ' + SALES_MARKUP.rough_sheet + '元/吨</td></tr>');
    h.push('<tr><td>其他宽度平板 齐边（旧价）</td><td colspan="2"></td><td class="ref-num">+' + SALES_MARKUP.trim_sheet + '</td></tr>');
    h.push('<tr><td colspan="4" style="padding:2px 8px;font-size:11px;color:var(--text-muted);">边部加价' + (SALES_MARKUP.trim_sheet - 200) + '元/吨 + 木架100元/吨 + 装柜50元/吨 + 加工损耗50元/吨 = ' + SALES_MARKUP.trim_sheet + '元/吨</td></tr>');
    h.push('<tr><td colspan="4" style="padding:2px;font-size:11px;color:var(--text-muted);">出口木箱 = 对应木架 +' + PACKING_WOODEN_BOX_SURCHARGE + '元/吨</td></tr>');
    h.push('</table>');
    h.push('<div style="font-size:11px;color:var(--text-muted);margin-top:6px;">201/304/410/430 与 316L 分别定价；1250mm 与 1000mm 同价（201/304/410/430=550、316L=850）；四尺=1219/1240/1250/1280，米尺=1000，五尺=1500/1524/1530</div>');
    h.push('</div>');
    el.innerHTML = h.join('');
  }


  // ========== 数据操作 ==========
  function handleFile(e) {
    const f = e.target.files[0];
    if (!f) return;
    showToast('解析中...', 'info');
    ExcelParser.parseExcel(f, 0).then(items => {
      if (!items.length) { showToast('未解析出数据', 'error'); return; }
      items.forEach(item => {
        // 压延料检测：材质名含"压延"时剥离，标记压延料
        if (item.material && /压延/.test(item.material)) {
          item.material = item.material.replace(/压延/g, '').trim();
          item.isYanYan = true;
        }
        // 400系：材质含"/"且未填写表面时显示"无"，有表面则保留
        if (item.material && item.material.includes('/') && !item.surface) {
          item.surface = '无';
        }
        item.basePrice = getMaterialPrice(item.origin || '宏旺', item.material, item.surface, parseFloat(item.width), parseFloat(item.thickness)) || 0;
      });
      dataItems = dataItems.concat(items);
      results = [];
      showToast(`导入 ${items.length} 条`, 'success');
      render();
    }).catch(err => showToast('解析失败: ' + err.message, 'error'));
    e.target.value = '';
  }

  function parseText() {
    const text = els.freeText.value.trim();
    if (!text) { showToast('请输入数据', 'error'); return; }

    // Detect grouped format: 第一行有公共信息（产地/材质/基础规格），后续有"表面："行
    function isGroupedFormat(lines) {
      const first = lines[0] || '';
      const hasSurface = lines.some(l => /表面[：:]/.test(l));
      const hasSpec = /\d+\.?\d*\s*[*×xX]\s*\d+/.test(first);
      const hasOrigin = ORIGIN_KEYWORDS.some(o => first.includes(o));
      return hasSurface && hasSpec && (hasOrigin || lines.length > 3);
    }

    function extractCommonInfo(raw) {
      let s = raw.replace(/[，,、；;：:]/g, ' ').trim();
      let origin = '', material = '';
      for (const op of ORIGIN_KEYWORDS) { if (s.includes(op)) { origin = op; s = s.replace(op, ' ').trim(); break; } }
      // v1.0.225（2026-09-14）：400 系补齐「材质/表面」与「只写材质」两种写法
      const mps = ['201J5','201J4','201J1','201J3','201J2','201','304','316L','410S/2BA(非标)','410S/BA','410S/2BA','430B/2BA','430/2BA','430W/2BA','430W/2BB','410S','430B','430/BA','430W','410','430'];
      for (const mp of mps) { if (s.toUpperCase().includes(mp)) { material = mp; s = s.replace(new RegExp(mp,'gi'), ' ').trim(); break; } }
      let width = 1240, length = 'C';
      const sp = s.match(/(\d+\.?\d*)\s*[*×xX]\s*(\d+\.?\d*)(?:\s*MM)?/i);
      if (sp) { width = parseFloat(sp[1]); length = sp[2]; }
      else { const sp2 = s.match(/(\d+)\s*[*×xX]\s*(\d+)/); if (sp2) { width = parseFloat(sp2[1]); length = sp2[2]; } }
      return { origin, material, width, length };
    }

    function extractSurfaceFilm(line) {
      const m = line.match(/表面[：:]\s*(.+?)\s*膜[：:]\s*(.+)/);
      if (!m) return null;
      const surface = m[1].trim();
      const filmPart = m[2].trim();
      const fps = filmPart.split('+').map(s => s.trim());
      let f1 = '', f2 = '';
      const normed = PricingEngine.normalizeFilm(fps[0]) || fps[0];
      f1 = normed;
      if (fps.length > 1) f2 = PricingEngine.normalizeFilm(fps[1]) || fps[1];
      return { surface, film1: f1, film2: f2 };
    }

    function extractThickness(line) {
      // 优先匹配厚度范围（如 0.55-0.60MM），其次单值
      const m = line.match(/(\d+\.?\d*(?:\s*[-~—–]\s*\d+\.?\d*)?)\s*MM/i);
      return m ? m[1] : null;
    }

    const rawLines = text.split('\n');
    const trimmed = rawLines.map(l => l.trim());

    // 如果数量少，先尝试原始逐行解析
    let count = 0;
    const useGrouped = isGroupedFormat(trimmed);
    let items = [];

    if (useGrouped) {
      const common = extractCommonInfo(trimmed[0]);
      let curSurface = '', curFilm1 = '', curFilm2 = '';
      for (let i = 1; i < trimmed.length; i++) {
        const line = trimmed[i];
        if (!line) continue;
        const sf = extractSurfaceFilm(line);
        if (sf) { curSurface = sf.surface; curFilm1 = sf.film1; curFilm2 = sf.film2; continue; }
        const thk = extractThickness(line);
        if (thk !== null && curSurface) {
          const fakeLine = `${common.origin || '宏旺'}${common.material} ${curSurface} ${curFilm1}${curFilm2 ? '+' + curFilm2 : ''} ${thk}*${common.width}*${common.length}`;
          const p = PricingEngine.parseFreeText(fakeLine, {});
          if (p && p.thickness && p.width) items.push(p);
        }
      }
    } else {
      // v1.0.136 表头表格识别（Excel 粘贴：tab/逗号分隔，首行含表头如「检测要求」）
      const firstLine = trimmed[0] || '';
      const headCells = firstLine.split(/[\t,，;；]+/).map(s => s.trim());
      const hasHeader = headCells.length >= 3 && headCells.some(h => /检测|材质|钢种|厚度|标厚|宽度|规格|表面|保护膜|垫纸|件数/.test(h));
      if (hasHeader) {
        for (let i = 1; i < trimmed.length; i++) {
          const row = trimmed[i].split(/[\t,，;；]+/).map(s => s.trim());
          if (!row.join('')) continue;
          const it = ExcelParser.parseRow(row, headCells, {});
          if (it && (it.thickness || it.width)) items.push(it);
        }
      } else {
        // 原始逐行解析
        for (const line of trimmed) {
          if (!line) continue;
          const p = PricingEngine.parseFreeText(line, {});
          if (p && p.thickness && p.width) items.push(p);
        }
      }
    }

    for (const p of items) {
      if (p.origin && !originOrder.includes(p.origin)) {
        originOrder.push(p.origin);
        originPrices[p.origin] = emptyOrigin201();
      }
      const bp = getMaterialPrice(p.origin || '宏旺', p.material, p.surface, parseFloat(p.width), parseFloat(p.thickness));
      // v1.0.96：基价无效也入行（计算时给出明确错误，如五尺宽度未提供），不再静默丢弃
      p.basePrice = bp || 0;
      dataItems.push(p);
      count++;
    }
    if (count > 0) {
      results = []; renderOriginGrid();
      showToast(`解析 ${count} 条`, 'success');
      els.freeText.value = '';
      render();
    } else { showToast('未能解析（检查各产地基价是否已设置）', 'error'); }
  }

  function isSheetMode() { return !!(els.calcModeSheet && els.calcModeSheet.checked); }
  // ===== v1.0.170 定制化计价 UI 支持 =====
  function isCustomMode() { return !!(els.calcModeCustom && els.calcModeCustom.checked); }
  function getCalcMode() { return isSheetMode() ? 'sheet' : (isCustomMode() ? 'custom' : 'weight'); }
  function getCustomUnit() {
    const r = document.querySelector('input[name="customUnit"]:checked');
    return (r && r.value === 'sheet') ? 'sheet' : 'ton';
  }
  function onCalcModeChange() {
    if (els.customUnitBar) els.customUnitBar.style.display = isCustomMode() ? '' : 'none';
    updateSheetHeaders();
    if (dataItems.length) runCalc(); else render();
  }
  function onCustomUnitChange() {
    updateSheetHeaders();
    if (dataItems.length) renderResults();
  }
  function setQty(idx, val) {
    const i = idx - 1;
    if (!dataItems[i]) return;
    dataItems[i].quantity = val;
    runCalc();
  }
  function setCustomPackingTotal(idx, val) {
    const i = idx - 1;
    if (!dataItems[i]) return;
    const n = parseFloat(val);
    dataItems[i].packingFee = (val !== '' && !isNaN(n) && n > 0) ? n : '';
    runCalc();
  }
  function setCustomOv(idx, field, val) {
    const i = idx - 1;
    if (!dataItems[i] || !field) return;
    const n = parseFloat(val);
    dataItems[i][field] = (val !== '' && !isNaN(n) && n >= 0) ? n : null;
    runCalc();
  }
  // v1.0.171：表面/膜覆盖带单位输入（sqm=元/㎡ 自动×每吨面积折算；ton=元/吨）；换单位时迁移同值
  function setOvUnit(idx, kind, unit, val) {
    const i = idx - 1;
    if (!dataItems[i]) return;
    const k = (kind === 'film') ? 'customFilm' : 'customSurface';
    dataItems[i][k + 'Sqm'] = null;
    dataItems[i][k + 'Ton'] = null;
    if (kind === 'film') dataItems[i].filmOvUnit = unit; else dataItems[i].surfaceOvUnit = unit;
    const n = parseFloat(val);
    if (val !== '' && !isNaN(n) && n >= 0) dataItems[i][k + (unit === 'sqm' ? 'Sqm' : 'Ton')] = n;
    runCalc();
  }
  function escAttr(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  const stepR = (l, v, p) => '<div class="calc-step"><span class="calc-step-label">' + l + '</span><span class="calc-step-value ' + (p ? 'positive' : 'zero') + '">' + v + '</span></div>';
  const totR = (l, v) => '<div class="calc-total"><span class="calc-total-label">' + l + '</span><span class="calc-total-value sale">' + v + '</span></div>';
  function renderCustomBreakdown(d, item, idx) {
    const cx = d.custom || {};
    const qty = cx.quantity || 0;
    const uSheet = (item.customUnit || 'ton') === 'sheet';
    const spec = fmtThk(d.thickness) + ' × ' + d.width + ' × ' + d.length;
    const hd = '规格：' + spec + '　｜　产地：' + (item.origin || '') + '　｜　材质：' + d.material + '　｜　表面：' + (d.surface || '2B') + '　｜　类型：平板 · 定制化计价（v1.0.167 成本口径 · ' + (uSheet ? '按张' : '按吨') + '）';
    const perKg = (cx.sheetWeightKg || 0) / 1000;
    const sfx = uSheet ? '元/张' : '元/吨';
    const ton2sheet = v => Math.round((v || 0) * perKg * 100) / 100;
    const pick = (tonV, sheetV) => uSheet ? (sheetV != null ? sheetV : ton2sheet(tonV)) : tonV;
    const ovInp = (field, w, ph) => '<input type="number" min="0" step="0.01" value="' + (item[field] != null && item[field] !== '' ? item[field] : '') + '" placeholder="' + (ph || '留空=自动') + '" title="留空按系统自动计算；填写后仅当次有效，不保存" onchange="App.setCustomOv(' + idx + ',\'' + field + '\',this.value)" style="width:' + (w || 90) + 'px;padding:2px 4px;font-size:12px;border:1px solid var(--border);border-radius:4px;background:var(--bg);">';
    const unitSel = (kind, cur) => '<select id="' + kind + 'Unit-' + idx + '" onchange="App.setOvUnit(' + idx + ',\'' + kind + '\',this.value,((document.getElementById(\'' + kind + 'Inp-' + idx + '\')||{}).value)||\'\')" style="padding:2px 2px;font-size:12px;border:1px solid var(--border);border-radius:4px;background:var(--bg);">'
      + '<option value="sqm"' + (cur === 'sqm' ? ' selected' : '') + '>元/㎡</option>'
      + '<option value="ton"' + (cur === 'ton' ? ' selected' : '') + '>元/吨</option></select>';
    const ovSqmInp = (kind, unit, val, w) => '<input id="' + kind + 'Inp-' + idx + '" type="number" min="0" step="0.01" value="' + (val != null && val !== '' ? val : '') + '" placeholder="留空=自动" title="按所选单位填写，自动折算参与计算；仅当次有效" onchange="App.setOvUnit(' + idx + ',\'' + kind + '\',((document.getElementById(\'' + kind + 'Unit-' + idx + '\')||{}).value)||\'sqm\',this.value)" style="width:' + (w || 90) + 'px;padding:2px 4px;font-size:12px;border:1px solid var(--border);border-radius:4px;background:var(--bg);">';
    const surfUnit = (item.surfaceOvUnit === 'ton' ? 'ton' : (item.customSurfaceSqm == null && item.customSurfaceTon != null ? 'ton' : 'sqm'));
    const surfVal = surfUnit === 'sqm' ? (item.customSurfaceSqm != null ? item.customSurfaceSqm : '') : (item.customSurfaceTon != null ? item.customSurfaceTon : '');
    const filmUnit = (item.filmOvUnit === 'ton' ? 'ton' : (item.customFilmSqm == null && item.customFilmTon != null ? 'ton' : 'sqm'));
    const filmVal = filmUnit === 'sqm' ? (item.customFilmSqm != null ? item.customFilmSqm : '') : (item.customFilmTon != null ? item.customFilmTon : '');
    const matRaw = (d.basePrice || 0) + (d.thickSurcharge || 0);
    let h = '<div style="margin-bottom:12px;font-size:12px;color:var(--text-secondary);font-weight:500;">' + hd + '</div>';
    h += '<div class="calc-breakdown">';
    h += '<div class="calc-section"><div class="calc-section-title">① 几何与包装（件数必填；包装费总额手动填写后自动均摊）</div>';
    h += stepR('单张面积 / 单张重量', fmt(cx.sheetArea || 0) + ' ㎡ / ' + fmt(cx.sheetWeightKg || 0) + ' kg', true);
    h += stepR('件数 × 单张 = 总重', qty + ' 张 × ' + fmt(cx.sheetWeightKg || 0) + ' kg = ' + fmt(cx.totalTon || 0) + ' 吨', true);
    h += stepR('包装方式（识别自表格）', (cx.packingName || '未填写'), true);
    h += stepR('包装费总额（手动填写）', cx.packingTotal > 0 ? fmtI(cx.packingTotal) + ' 元' : '0 元', cx.packingTotal > 0);
    h += stepR('包装费均摊', (cx.packingTotal > 0 ? fmt(pick(cx.packingPerTon, cx.packingPerSheet)) + ' ' + sfx : '0 ' + sfx), cx.packingTotal > 0);
    h += stepR('装柜费' + (cx.containerTotal != null ? '（整体费用 ' + fmtI(cx.containerTotal) + ' 元平摊）' : '（默认 50 元/吨平摊）'), fmt(pick(cx.containerPerTon, cx.containerPerSheet)) + ' ' + sfx, (cx.containerPerTon || 0) > 0);
    h += '</div>';
    h += '<div class="calc-section"><div class="calc-section-title">② 定制化费用覆盖（表面/膜可按 元/㎡ 或 元/吨；留空=自动 · 仅当次有效）</div>';
    h += '<div style="display:flex;flex-wrap:wrap;gap:10px 16px;margin-bottom:8px;align-items:center;">';
    h += '<span style="font-size:12px;color:var(--text-secondary);white-space:nowrap">装柜 <span style="color:var(--text-muted)">整体费用(元)留空=默认50元/吨</span> ' + ovInp('customContainerTotal', 84, '整体费用(元)') + ' <span style="color:var(--text-muted)">当前 ' + fmt(pick(cx.containerPerTon, cx.containerPerSheet)) + ' ' + sfx + '</span></span>';
    h += '<span style="font-size:12px;color:var(--text-secondary);white-space:nowrap">边部(' + (d.edgeType === 'rough' ? '毛边' : '切边') + ',元/吨) ' + ovInp('customEdgeTon', 66) + ' <span style="color:var(--text-muted)">当前 ' + fmt(pick(cx.edgePerTon, cx.edgePerSheet)) + ' ' + sfx + '</span></span>';
    h += '<span style="font-size:12px;color:var(--text-secondary);white-space:nowrap">表面 ' + unitSel('surface', surfUnit) + ovSqmInp('surface', surfUnit, surfVal) + ' <span style="color:var(--text-muted)">自动 ' + fmt(pick(cx.surfaceAutoPerTon, cx.surfaceAutoPerSheet)) + ' / 当前 ' + fmt(pick(cx.surfacePerTon, cx.surfacePerSheet)) + ' ' + sfx + '</span></span>';
    h += '<span style="font-size:12px;color:var(--text-secondary);white-space:nowrap">膜 ' + unitSel('film', filmUnit) + ovSqmInp('film', filmUnit, filmVal) + ' <span style="color:var(--text-muted)">自动 ' + fmt(pick(cx.filmAutoPerTon, cx.filmAutoPerSheet)) + ' / 当前 ' + fmt(pick(cx.filmPerTon, cx.filmPerSheet)) + ' ' + sfx + '</span></span>';
    h += '</div></div>';
    h += '<div class="calc-section"><div class="calc-section-title">③ 成本（v1.0.167：材料含税 + 其他费用(不含税)÷0.92，' + (uSheet ? '按单张' : '按吨') + '）</div>';
    h += stepR('材料费（基价 ' + fmtI(d.basePrice) + ' + 厚度加价 ' + fmtI(d.thickSurcharge) + '，含税）', fmt(uSheet ? ton2sheet(matRaw) : matRaw) + ' ' + sfx, true);
    h += stepR('其他费用合计（包装+装柜+边部+表面+膜，不含税）', fmt(uSheet ? ton2sheet(cx.otherPerTon) : cx.otherPerTon) + ' ' + sfx, (cx.otherPerTon || 0) > 0);
    h += totR(uSheet ? '单张含税成本' : '含税成本(元/吨)', fmt(uSheet ? (cx.sheetCostTax || 0) : d.costTax) + ' ' + sfx);
    h += totR(uSheet ? '单张不含税成本' : '不含税成本(元/吨)', fmt(uSheet ? (cx.sheetCostNoTax || 0) : d.costNoTax) + ' ' + sfx);
    h += totR('整批总额（' + qty + ' 张 = ' + fmt(cx.totalTon || 0) + ' 吨）', '含税 ' + fmt(cx.totalCostTax || 0) + ' 元　/　不含税 ' + fmt(cx.totalCostNoTax || 0) + ' 元');
    h += totR('汇率折算', fmtUsd(usd(uSheet ? (cx.sheetCostTax || 0) : d.costTax)) + '/' + (uSheet ? '张' : '吨'));
    h += '</div></div>';
    return h;
  }
  function updateSheetHeaders() {
    // v1.0.170：定制化模式表头切换为成本/整批口径
    if (isCustomMode()) {
      const u = getCustomUnit() === 'sheet';
      if (els.thSaleTax) els.thSaleTax.innerHTML = '整批含税<sup class="usd-sup">(USD)</sup>';
      if (els.thSaleNoTax) els.thSaleNoTax.innerHTML = '整批不含税<sup class="usd-sup">(USD)</sup>';
      if (els.thWeight) els.thWeight.textContent = '总重(吨)';
      if (els.thCostTax) els.thCostTax.textContent = u ? '单张含税成本(元/张)' : '含税成本(元/吨)';
      if (els.thCostNoTax) els.thCostNoTax.textContent = u ? '单张不含税成本(元/张)' : '不含税成本(元/吨)';
      return;
    }
    if (els.thSaleTax) els.thSaleTax.innerHTML = '含税售价<sup class="usd-sup">(USD)</sup>';
    if (els.thSaleNoTax) els.thSaleNoTax.innerHTML = '不含税售价<sup class="usd-sup">(USD)</sup>';
    if (els.thWeight) els.thWeight.textContent = '重量(吨)';
    if (els.thCostTax) { els.thCostTax.textContent = '含税成本'; els.thCostTax.style.display = ''; }
    if (els.thCostNoTax) { els.thCostNoTax.textContent = '不含税成本'; els.thCostNoTax.style.display = ''; }
  }
  function runCalc() {
    if (!dataItems.length) { showToast('请先添加数据', 'error'); return; }
    // Sync 北港 J1/J5
    const j1Inp = dom('beigangJ1Price');
    if (j1Inp) beigangJ1Price = parseFloat(j1Inp.value) || 0;
    const j5Inp = dom('beigangJ5Price');
    if (j5Inp) beigangJ5Price = parseFloat(j5Inp.value) || 0;
  const j3Inp = dom('beigangJ3Price');
  if (j3Inp) beigangJ3Price = parseFloat(j3Inp.value) || 0;
  const j4Inp = dom('beigangJ4Price');
  if (j4Inp) beigangJ4Price = parseFloat(j4Inp.value) || 0;
    // Inject user price overrides
    PricingEngine.setUserOverrides(priceOverrides);
    // Update base prices（模式B：能算的算，算不出的逐行标详细原因，不再整体中止）
    dataItems.forEach(item => {
      const w = parseFloat(item.width);
      const bp = getMaterialPrice(item.origin || '宏旺', item.material, item.surface, w, parseFloat(item.thickness));
      item.basePrice = bp || 0;
      item._bpError = null;
      if (!bp || bp <= 0) {
        const isFF = w === 1500 || w === 1524 || w === 1530;
        if (isFF && !/^201/.test(item.material)) {
          item._bpError = item.origin + ' ' + item.material + ' 暂不提供五尺（1500/1524/1530mm）宽度或五尺基价未填，请在基价面板填写「五尺」基价';
        } else if (/^201/.test(item.material) && item.material !== '201J5' && PricingEngine.getWidthBand201(w) === null) {
          item._bpError = `宽度 ${isNaN(w) ? (item.width || '?') : w}mm 不在 201 基价档位（1219/1240、1250/1280、1500/1530），请检查宽度或补充对应档位基价`;
        } else {
          // v1.0.225 基价提示：400 系材质列只写材质时，提示带上组合名（材质/表面）
          const _mUp400 = String(item.material || '').toUpperCase();
          const _sT400 = String(item.surface || '').trim();
          const _is400BP = /^(410|430)/.test(_mUp400) && String(item.material || '').indexOf('/') < 0 && _sT400;
          const _bpName = _is400BP ? (String(item.material).trim() + '/' + _sT400) : item.material;
          item._bpError = `${item.origin || '?'} ${_bpName} 基价未设置${isNaN(w) ? '' : `（宽度 ${w}mm 对应档位）`}，请在基价面板填写`;
        }
      }
    });
    dataItems.forEach(it => {
      it.calcMode = isSheetMode() ? 'sheet' : (isCustomMode() ? 'custom' : 'weight');
      if (it.calcMode === 'custom') it.customUnit = getCustomUnit();
      // v1.0.136 全检（检测要求列）：写「全检」的行注入全局单价（元/方）；卷板不计算由引擎控制
      it.inspect = it.inspectFlag ? (parseFloat(els.inspectFeeVal && els.inspectFeeVal.value) || 1.5) : 0;
      // v1.0.106：单张计价注入 汇率(元/美元) + 贸易术语 FOB/CIF 美元价（按当天汇率均摊）
      if (it.calcMode === 'sheet') {
        it.usdRate = effectiveRate() / 100;
        it.term = termState.term;
        it.fobUsd = termState.fobUsd || 0;
        it.cifUsd = termState.cifUsd || 0;
      }
    });
    updateSheetHeaders();
    results = PricingEngine.calculateBatch(dataItems);
    // 把基价预检的详细原因合并进行级错误（替换笼统的"基价无效"）
    results.forEach((r, i) => {
      const item = dataItems[i];
      if (r.success || !item || !item._bpError) return;
      r.errors = r.errors.filter(e => e !== '基价无效');
      if (!r.errors.includes(item._bpError)) r.errors.unshift(item._bpError);
    });
    const ok = results.filter(r => r.success).length;
    const fail = results.filter(r => !r.success).length;
    if (fail > 0) {
      showToast(`完成：${ok} 成功，${fail} 行未计算（已标红，点击行查看原因）`, ok > 0 ? 'warning' : 'error');
    } else {
      showToast(`完成：${ok} 成功`, 'success');
    }
    renderResults();
    // v1.0.116: 使用记录上报（异步，失败不影响报价）
    if (window.KKAuth && KKAuth.isHttp && results && results.length) {
      var items = [];
      results.forEach(function (r, i) {
        if (!r.success) return;
        var it = dataItems[i];
        if (!it) return;
        items.push({
          material: it.material || '',
          spec: (it.thickness || '') + '*' + (it.width || '') + '*' + (it.length || ''),
          surface: it.surface || '',
          calcMode: it.calcMode || '',
          unitPrice: r.detail ? r.detail.costTax : null
        });
      });
      if (items.length) {
        // v1.0.131: 同一次计算共用一个批次号，管理后台按批次合并展示
        var batchId = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);
        if (items.length <= 200) items.forEach(function (it) { it.batchId = batchId; KKAuth.reportUsage(it); });
        else KKAuth.reportUsage({ material: items[0].material || '', spec: items.length + ' 行批量', surface: items[0].surface || '', calcMode: items[0].calcMode || '', unitPrice: null, batchId: batchId });
      }
    }
  }

  function clearAll() { dataItems = []; results = []; allExpanded = false; render(); showToast('已清空', 'info'); }
  function removeRow(idx) { dataItems.splice(idx - 1, 1); results = []; render(); }

  function getTermInfo() {
    return {
      term: termState.term,
      fobUsd: termState.fobUsd || 0,
      cifUsd: termState.cifUsd || 0,
      rate: effectiveRate(),
      extras: { opFee: extrasState.opFee, interest: extrasState.interest, profit: extrasState.profit }
    };
  }

  async function exportResults() {
    if (!results.length) { showToast('请先计算', 'error'); return; }
    const d = new Date(); const ds = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
    try {
      await ExcelParser.exportToExcel(results, `KK报价_${ds}.xlsx`, getTermInfo());
      showToast('导出成功', 'success');
    } catch (err) {
      console.error(err);
      showToast('导出失败: ' + (err && err.message ? err.message : '未知错误'), 'error');
    }
  }

  function openContractModal() {
    if (!results.length) { showToast('请先计算', 'error'); return; }
    const ov = dom('contractOverlay');
    if (!ov) { showToast('合同面板未找到', 'error'); return; }
    // 默认值：集装箱 1、定金空、日期当天
    dom('contractNo') && (dom('contractNo').value = '');
    dom('contractBuyer') && (dom('contractBuyer').value = '');
    dom('contractTrack') && (dom('contractTrack').value = '');
    dom('contractContainers') && (dom('contractContainers').value = '1');
    dom('contractDeposit') && (dom('contractDeposit').value = '');
    dom('contractSpray') && (dom('contractSpray').value = '');
    document.querySelectorAll('input[name="contractTerm"]').forEach(r => { r.checked = (r.value === 'EXW'); });
    document.querySelectorAll('input[name="contractCurrency"]').forEach(r => { r.checked = (r.value === 'RMB'); });
    ov.style.display = 'flex';
  }

  function closeContractModal() {
    const ov = dom('contractOverlay');
    if (ov) ov.style.display = 'none';
  }

  async function exportContractResults() {
    if (!results.length) { showToast('请先计算', 'error'); return; }
    const d = new Date(); const ds = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
    const opts = Object.assign(getTermInfo(), {
      contractNo: (dom('contractNo') && dom('contractNo').value || '').trim(),
      buyer: (dom('contractBuyer') && dom('contractBuyer').value || '').trim(),
      orderTrack: (dom('contractTrack') && dom('contractTrack').value || '').trim(),
      containers: parseInt((dom('contractContainers') && dom('contractContainers').value) || '1', 10) || 1,
      deposit: (dom('contractDeposit') && dom('contractDeposit').value || '').trim(),
      term: (document.querySelector('input[name="contractTerm"]:checked') || {}).value || 'EXW',
      currency: (document.querySelector('input[name="contractCurrency"]:checked') || {}).value || 'RMB',
      sprayCode: (dom('contractSpray') && dom('contractSpray').value || '').trim()
    });
    if (!opts.contractNo) { showToast('请填写合同号', 'error'); return; }
    closeContractModal();
    try {
      await ExcelParser.exportContract(results, `KK合同_${ds}.xlsx`, opts);
      showToast('合同导出成功', 'success');
    } catch (err) {
      console.error(err);
      showToast('合同导出失败: ' + (err && err.message ? err.message : '未知错误'), 'error');
    }
  }

  function toggleExpand(idx) {
    dom(`detail-${idx}`)?.classList.toggle('open');
    dom(`expand-btn-${idx}`)?.classList.toggle('open');
  }

  function setPacking(idx, val) {
    const i = idx - 1;
    if (!dataItems[i]) return;
    dataItems[i].packing = val;
    if (isCustomMode()) { runCalc(); return; } // v1.0.170 定制化即时重算
    results = [];
    render();
  }

  function setPackingFee(idx, val) {
    const i = idx - 1;
    if (!dataItems[i]) return;
    dataItems[i].packingFee = parseFloat(val) > 0 ? parseFloat(val) : 0;
    if (results && results.length > 0) { runCalc(); } else { render(); }
  }

  function toggleAllExpand() {
    allExpanded = !allExpanded;
    results.forEach((r, i) => {
      if (r.success) {
        const idx = i + 1;
        dom(`detail-${idx}`)?.classList.toggle('open', allExpanded);
        dom(`expand-btn-${idx}`)?.classList.toggle('open', allExpanded);
      }
    });
    els.expandAllBtn.textContent = allExpanded ? '📋 收起明细' : '📋 全部明细';
  }

  // ========== 渲染 ==========
  function render() { renderStats(); renderTable(); renderTotal(); }
  function renderResults() { renderStats(); renderTable(); renderTotal(); }

  // ---------- 美金汇率（中国银行美元买入价） ----------
  // 生效汇率：手动覆盖 > 实时（rate.json）> 内置默认
  function effectiveRate() {
    if (rateState.manual && rateState.manual > 0) return rateState.manual;
    if (rateState.live && rateState.live > 0) return rateState.live;
    return USD_RATE_DEFAULT;
  }
  function usd(cny) {
    const v = PricingEngine.cnToUsd(cny, effectiveRate());
    return v == null ? null : v;
  }
  const fmtUsd = (v) => '$' + (v == null ? '-' : v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

  // v1.0.135 全检费：价格可修改并记忆（默认 1.5 元/方）
  function initInspect() {
    const feeEl = els.inspectFeeVal;
    if (!feeEl) return;
    const saved = localStorage.getItem('kk_inspect_fee');
    if (saved && parseFloat(saved) > 0) feeEl.value = saved;
    feeEl.addEventListener('input', () => {
      const v = parseFloat(feeEl.value);
      if (v > 0) localStorage.setItem('kk_inspect_fee', String(v));
    });
  }

  function initUsdRate() {
    // 恢复手动覆盖
    try {
      const m = parseFloat(localStorage.getItem(USD_RATE_KEY_MANUAL));
      if (!isNaN(m) && m > 0) { rateState.manual = m; els.rateManual.value = m; }
    } catch (e) {}
    // 拉取实时汇率（GitHub Actions 定时抓取中行官网写入 rate.json）
    fetch(USD_RATE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('汇率接口不可用')))
      .then(j => {
        const v = parseFloat(j.rate);
        if (!isNaN(v) && v > 0) {
          rateState.live = v;
          rateState.liveTime = j.time || '';
          rateState.liveSource = j.source || '中国银行';
        }
        renderRateBar(); render();
      })
      .catch(() => {
        // 实时抓取失败：退回内置默认值，不影响报价
        rateState.live = null;
        renderRateBar();
      });
    renderRateBar();
  }

  function renderRateBar() {
    if (!els.rateBar) return;
    const r = effectiveRate();
    const mode = rateState.manual ? '手动' : (rateState.live ? '实时' : '默认');
    const tm = rateState.liveTime ? `（${rateState.liveTime}）` : '';
    els.rateLive.textContent = `${r.toFixed(2)}（每100美元） · ${mode}${tm}${rateState.manual && rateState.live ? ` · 实时 ${rateState.live.toFixed(2)}` : ''}`;
  }

  // ---------- 贸易术语（EXW/FOB/CIF） ----------
  function initTradeTerm() {
    try {
      const t = localStorage.getItem(TERM_KEY);
      if (TRADE_TERMS.includes(t)) termState.term = t;
      const f = parseFloat(localStorage.getItem(TERM_KEY_FOB));
      if (!isNaN(f) && f >= 0) termState.fobUsd = f;
      const c = parseFloat(localStorage.getItem(TERM_KEY_CIF));
      if (!isNaN(c) && c >= 0) termState.cifUsd = c;
    } catch (e) {}
    els.termRadios.forEach(r => { r.checked = (r.value === termState.term); });
    els.fobSurcharge.value = termState.fobUsd > 0 ? String(termState.fobUsd) : '';
    els.cifSurcharge.value = termState.cifUsd > 0 ? String(termState.cifUsd) : '';
  }
  // 当前术语的美元加价（$/吨）；EXW=0
  function termSurchargeUsd() {
    if (termState.term === 'FOB') return termState.fobUsd || 0;
    if (termState.term === 'CIF') return termState.cifUsd || 0;
    return 0;
  }
  // 按术语算最终人民币价（EXW 原价；FOB/CIF = EXW + 美元加价×汇率）
  function termPriceWith(cny, surchargeUsd) {
    const r = PricingEngine.addUsdSurcharge(cny, surchargeUsd || 0, effectiveRate());
    return r ? r.cny : cny;
  }
  function termPrice(cny) { return termPriceWith(cny, termSurchargeUsd()); }
  function termPriceUsd(cny) { return usd(termPrice(cny)); }

  // ---------- 附加费用（运营费/资金占用利息/利润，人民币/吨） ----------
  function initExtras() {
    ['opFee', 'interest', 'profit'].forEach(k => {
      try {
        const saved = JSON.parse(localStorage.getItem(EXTRA_KEYS[k]) || 'null');
        if (saved && typeof saved.on === 'boolean') {
          extrasState[k].on = saved.on;
          extrasState[k].val = (typeof saved.val === 'number' && saved.val > 0) ? saved.val : 0;
        }
      } catch (e) {}
      const it = els.extraItems[k];
      it.on.checked = extrasState[k].on;
      it.val.disabled = !extrasState[k].on;
      it.val.value = extrasState[k].val > 0 ? String(extrasState[k].val) : '';
      it.item.classList.toggle('disabled', !extrasState[k].on);
    });
  }
  // 已勾选的附加费用合计（人民币/吨）
  function extraTotal() {
    let t = 0;
    for (const k of ['opFee', 'interest', 'profit']) {
      if (extrasState[k].on && extrasState[k].val > 0) t += extrasState[k].val;
    }
    return t;
  }
  // 最终人民币价 = 术语价 + 附加费用合计；FOB/CIF 时美元 = 最终人民币/汇率
  function finalPrice(cny) { return termPrice(cny) + extraTotal(); }
  function finalPriceUsd(cny) { return usd(finalPrice(cny)); }
  // 不含税最终单价（术语加价+附加费）——导出主表与总价条统一口径
  function finalNoTax(cnyNoTax) { return termPrice(cnyNoTax) + extraTotal(); }

  function renderStats() {
    const sr = results.filter(r => r.success);
    els.totalC.textContent = dataItems.length;
    els.okC.textContent = sr.length;
    els.errC.textContent = results.filter(r => !r.success).length;
    if (sr.length > 0) {
      const sp = sr.map(r => {
        const dt = r.detail;
        if (dt && dt.calcMode === 'sheet') return (dt.sheetTotalSaleNoTax != null ? dt.sheetTotalSaleNoTax : dt.sheetTotal) || 0;
        if (dt && dt.calcMode === 'custom') return dt.costTax || 0;
        return finalPrice(dt.saleTax);
      });
      const mn = Math.min(...sp), mx = Math.max(...sp);
      if (termState.term === 'EXW') {
        els.minP.textContent = mn.toLocaleString() + '  /  ' + fmtUsd(usd(mn));
        els.maxP.textContent = mx.toLocaleString() + '  /  ' + fmtUsd(usd(mx));
      } else {
        // FOB/CIF 只显示美金
        els.minP.textContent = fmtUsd(usd(mn));
        els.maxP.textContent = fmtUsd(usd(mx));
      }
    } else { els.minP.textContent = '-'; els.maxP.textContent = '-'; }
    els.expBtn.disabled = els.expBtn2.disabled = sr.length === 0;
    els.calcBtn.disabled = dataItems.length === 0;
    if (dataItems.length > 0) { els.emptyState.style.display = 'none'; els.resultCard.style.display = 'block'; }
    else { els.emptyState.style.display = 'block'; els.resultCard.style.display = 'none'; }
  }

  // 总价（所有数据总计，按导入重量；不含税口径与导出一致）；FOB/CIF 只显示美金
  function renderTotal() {
    if (!els.totalBar) return;
    const sr = results.filter(r => r.success);
    if (sr.length === 0) { els.totalValue.textContent = '-'; els.totalValue.classList.add('total-muted'); return; }
    const hasSheet = sr.some(r => r.detail && r.detail.calcMode === 'sheet');
    if (hasSheet) {
      const sum = sr.reduce((a, r) => a + ((r.detail.sheetTotalSaleNoTax != null ? r.detail.sheetTotalSaleNoTax : r.detail.sheetTotal) || 0), 0);
      const sumTax = sr.reduce((a, r) => a + ((r.detail.sheetTotalSaleTax != null ? r.detail.sheetTotalSaleTax : r.detail.sheetTotalTax) || 0), 0);
      els.totalValue.classList.remove('total-muted');
      els.totalValue.innerHTML = `<div>不含税售价 ¥${sum.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})} / ${fmtUsd(usd(sum))}</div><div>含税售价 ¥${sumTax.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})} / ${fmtUsd(usd(sumTax))}</div>`;
      return;
    }
    const cnyArr = [], wArr = [];
    sr.forEach(r => {
      cnyArr.push(finalNoTax(r.detail.saleNoTax));
      const w = r.detail.weight;
      wArr.push(w != null && w > 0 ? w : 0);
    });
    const t = PricingEngine.calcTotal(cnyArr, wArr, effectiveRate());
    if (!t || t.count === 0) {
      els.totalValue.textContent = '在导入的表格中填写重量(吨)后自动计算';
      els.totalValue.classList.add('total-muted');
      return;
    }
    const extraHint = t.count < sr.length ? '（' + (sr.length - t.count) + ' 行未填重量）' : '';
    els.totalValue.classList.remove('total-muted');
    els.totalValue.textContent = (termState.term === 'EXW'
      ? `¥${Math.round(t.cny).toLocaleString()}  /  ${fmtUsd(t.usd)}`
      : `${fmtUsd(t.usd)}`) + extraHint;
  }

  function renderTable() {
    const opened = new Set();
    document.querySelectorAll('.detail-row.open').forEach(el => {
      const m = /^detail-(\d+)$/.exec(el.id || '');
      if (m) opened.add(Number(m[1]));
    });
    const h = [];
    dataItems.forEach((item, i) => {
      const idx = i + 1, r = results[i];
      const isErr = r && !r.success, isOk = r && r.success;
      const d = r?.detail;

      h.push(`<tr class="${isErr ? 'error-row' : 'main-row'}">`);
      h.push(isOk ? `<td><button class="expand-btn" id="expand-btn-${idx}" onclick="App.toggleExpand(${idx})">▶</button></td>` : '<td></td>');
      h.push(`<td><div class="index-cell"><span class="index-num">${item.seq || idx}</span></div></td>`);
      h.push(`<td>${item.origin || '<span style="color:var(--text-muted)">-</span>'}</td>`);
      let mat = item.material || '';
      if (item.isYanYan) mat += ' <span class="tag tag-yanyan">压延</span>';
      h.push(`<td>${mat}</td>`);
      h.push(`<td>${item.surface || '<span style="color:var(--text-muted)">2B</span>'}</td>`);
      // v1.0.137：保护膜统一一列（膜1+膜2 合并显示）
      const filmAll = [item.film1, item.film2].filter(Boolean).join(' + ');
      h.push(`<td>${filmAll || '<span style="color:var(--text-muted)">-</span>'}</td>`);
      h.push(`<td>${item.stdThickness || '<span style="color:var(--text-muted)">-</span>'}</td>`);
      h.push(`<td>${fmtThk(item.thickness)}</td><td>${item.width}</td>`);
      h.push(`<td>${(item.length||'C') === 'C' ? '<span style="color:#5b21b6;font-weight:600">C</span>' : item.length}</td>`);
      const isCoil = String(item.length || 'C').trim().toUpperCase() === 'C';
      const pk = item.packing || '';
      if (isCustomMode()) {
        // v1.0.170 定制化：包装方式文本（识别自表格）+ 包装费总额(元) 手动填写
        h.push(`<td><div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;min-width:210px;">
          <input class="packing-select" style="width:88px" value="${escAttr(pk)}" placeholder="包装方式" title="可识别表格「包装」列（仅展示名称，价格自行填写）" onchange="App.setPacking(${idx},this.value)">
          <input class="packing-select" style="width:120px" type="number" min="0" step="0.01" value="${item.packingFee != null && item.packingFee !== '' ? escAttr(item.packingFee) : ''}" placeholder="包装费总额(元)" title="包装费用总额需手动填写，按件数自动均摊到每吨/每张" onchange="App.setCustomPackingTotal(${idx},this.value)">
        </div></td>`);
      } else if (isSheetMode()) {
        h.push(`<td><select class="packing-select" onchange="App.setPacking(${idx}, this.value)" style="font-size:12px;padding:2px 4px;border:1px solid var(--border);border-radius:4px;background:var(--bg)">
            <option value="" ${!pk ? 'selected' : ''}>请选择</option>
            ${['木架', '出口木箱', '密封木箱', '出口铁架', '出口铁箱'].map(o => `<option value="${o}" ${pk === o ? 'selected' : ''}>${o}</option>`).join('')}
          </select></td>`);
      } else {
        h.push(`<td>${isCoil
          ? '<span style="color:var(--text-muted)">-</span>'
          : `<select class="packing-select" onchange="App.setPacking(${idx}, this.value)" style="font-size:12px;padding:2px 4px;border:1px solid var(--border);border-radius:4px;background:var(--bg)">
              <option value="" ${!pk ? 'selected' : ''}>请选择</option>
              ${['木架', '出口木箱', '密封木箱', '出口铁架', '出口铁箱'].map(o => `<option value="${o}" ${pk === o ? 'selected' : ''}>${o}</option>`).join('')}
            </select>`}</td>`);
      }
      h.push(item.inspectFlag
        ? `<td><span class="tag tag-sheet" style="font-weight:600;">全检</span></td>`
        : `<td><span style="color:var(--text-muted)">-</span></td>`);
      h.push((item.calcMode === 'custom' || (d && d.calcMode === 'custom'))
        ? `<td><input type="number" min="1" step="1" value="${item.quantity != null && item.quantity !== '' ? escAttr(item.quantity) : ''}" placeholder="件数" title="定制化需填写件数（张）" onchange="App.setQty(${idx},this.value)" style="width:64px;padding:2px 4px;font-size:12px;border:1px solid var(--border);border-radius:4px;background:var(--bg);text-align:center;"></td>`
        : (d && d.calcMode === 'sheet'
          ? `<td><span style="color:var(--accent);font-weight:600">${d.quantity || 1}</span></td>`
          : `<td>${item.quantity != null && item.quantity !== '' ? escAttr(item.quantity) : '<span style="color:var(--text-muted)">-</span>'}</td>`));
      const wgt = d && d.weight != null ? d.weight : (item.weight || null);
      h.push(d && d.calcMode === 'sheet'
        ? `<td><span style="color:var(--text-muted)">-</span></td>`
        : `<td>${wgt != null ? wgt : '<span style="color:var(--text-muted)">-</span>'}</td>`);
      if (isOk) {
        if (d && d.calcMode === 'custom') {
          // v1.0.170 定制化主价格列：按计价单位（吨/张）显示成本，整批总额并列
          const cC = d.custom || {};
          const uSheet = getCustomUnit() === 'sheet';
          const perTax = uSheet ? (cC.sheetCostTax != null ? cC.sheetCostTax : 0) : d.costTax;
          const perNoTax = uSheet ? (cC.sheetCostNoTax != null ? cC.sheetCostNoTax : 0) : d.costNoTax;
          const uSubTax = usd(perTax), uSubNoTax = usd(perNoTax);
          const uSubTT = usd(cC.totalCostTax || 0), uSubTNT = usd(cC.totalCostNoTax || 0);
          h.push(`<td><span class="tag tag-sheet">平板</span> <span class="tag tag-sheet">定制</span></td>`);
          h.push(`<td class="price-cell price-cost">${fmt(perTax)}<div class="usd-sub">${fmtUsd(uSubTax)}</div></td>`);
          h.push(`<td class="price-cell price-subtle">${fmt(perNoTax)}<div class="usd-sub">${fmtUsd(uSubNoTax)}</div></td>`);
          h.push(`<td class="price-cell price-sale"><span class="term-tag">整批含税</span>${fmt(cC.totalCostTax || 0)}<div class="usd-sub">${fmtUsd(uSubTT)}</div></td>`);
          h.push(`<td class="price-cell price-subtle"><span class="term-tag">整批不含税</span>${fmt(cC.totalCostNoTax || 0)}<div class="usd-sub">${fmtUsd(uSubTNT)}</div></td>`);
        } else if (d && d.calcMode === 'sheet') {
          const uSheet = usd(d.sheetSaleNoTax != null ? d.sheetSaleNoTax : d.sheetPrice);
          const uTax = usd(d.sheetSaleTax != null ? d.sheetSaleTax : d.sheetPriceTax);
          const uTotal = usd(d.sheetTotalSaleNoTax != null ? d.sheetTotalSaleNoTax : d.sheetTotal);
          const qty = d.quantity || 1;
          const taxCell = `${(d.sheetSaleTax != null ? d.sheetSaleTax : d.sheetPriceTax).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}<div class=\"usd-sub\">${fmtUsd(uTax)}</div><div class=\"exw-sub\">×${qty}张 ${(d.sheetTotalSaleTax != null ? d.sheetTotalSaleTax : d.sheetTotalTax).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}</div>`;
          const noTaxCell = `${(d.sheetSaleNoTax != null ? d.sheetSaleNoTax : d.sheetPrice).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}<div class=\"usd-sub\">${fmtUsd(uSheet)}</div><div class=\"exw-sub\">×${qty}张 ${(d.sheetTotalSaleNoTax != null ? d.sheetTotalSaleNoTax : d.sheetTotal).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}</div>`;
          h.push(`<td><span class="tag tag-${d.edgeType}">${d.edgeType === 'rough' ? '毛边' : '齐边'}</span> <span class="tag tag-sheet">板</span></td>`);
          h.push(`<td class="price-cell" style="color:var(--text-muted)">-</td>`);
          h.push(`<td class="price-cell" style="color:var(--text-muted)">-</td>`);
          h.push(`<td class="price-cell price-sale"><span class="term-tag">含税</span>${taxCell}</td>`);
          h.push(`<td class="price-cell price-subtle"><span class="term-tag">单张</span>${noTaxCell}</td>`);
        } else {
        const tSaleTax = finalPrice(d.saleTax), tSaleNoTax = finalPrice(d.saleNoTax);
        const uSaleTax = usd(tSaleTax), uSaleNoTax = usd(tSaleNoTax);
        const isExw = termState.term === 'EXW';
        // FOB/CIF 只显示美金；EXW 显示人民币 + 美金（均含附加费用）
        const taxCell = isExw
          ? `${Math.round(tSaleTax).toLocaleString()}<div class="usd-sub">${fmtUsd(uSaleTax)}</div>`
          : `<div class="usd-sub">${fmtUsd(uSaleTax)}</div>`;
        const noTaxCell = isExw
          ? `${Math.round(tSaleNoTax).toLocaleString()}<div class="usd-sub">${fmtUsd(uSaleNoTax)}</div>`
          : `<div class="usd-sub">${fmtUsd(uSaleNoTax)}</div>`;
        const exwRef = !isExw
          ? `<div class="exw-sub">EXW ¥${d.saleTax.toLocaleString()} / ${fmtUsd(usd(d.saleTax))}</div>` : '';
        const extraRef = extraTotal() > 0
          ? `<div class="exw-sub">含附加费 ${extraTotal().toLocaleString()} 元/吨</div>` : '';
        h.push(`<td><span class="tag tag-${d.edgeType}">${d.edgeType === 'rough' ? '毛边' : '齐边'}</span> <span class="tag tag-${d.boardType}">${d.boardType === 'coil' ? '卷' : '板'}</span></td>`);
        h.push(`<td class="price-cell price-cost">${d.costTax.toLocaleString()}</td>`);
        h.push(`<td class="price-cell price-subtle">${d.costNoTax.toLocaleString()}</td>`);
        h.push(`<td class="price-cell price-sale"><span class="term-tag">${termState.term}</span>${taxCell}${extraRef}${exwRef}</td>`);
        h.push(`<td class="price-cell price-subtle"><span class="term-tag">${termState.term}</span>${noTaxCell}${extraRef}${exwRef}</td>`);
        }
      } else if (isErr) { h.push(`<td colspan="5" class="error-text">⚠️ ${r.errors.join('；')}</td>`); }
      else { h.push(`<td colspan="5" style="color:var(--text-muted);font-size:12px">待计算</td>`); }
      h.push(`<td><button class="btn-icon btn-ghost delete-btn" onclick="App.removeRow(${idx})">✕</button></td></tr>`);

      if (isOk) {
        h.push(`<tr class="detail-row" id="detail-${idx}"><td colspan="19"><div class="detail-content">`);
        h.push(renderBreakdown(d, item, idx));
        h.push('</div></td></tr>');
      }
    });
    els.tBody.innerHTML = h.join('');
    opened.forEach(idx => { const el = dom('detail-' + idx); if (el) el.classList.add('open'); const b = dom('expand-btn-' + idx); if (b) b.classList.add('open'); });
  }

  const fmt = (v) => v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmtI = (v) => v.toLocaleString();
  const fmtThk = (v) => { const s = String(v == null ? '' : v).trim(); if (!s) return ''; if (/\d\s*[-~—–]\s*\d/.test(s)) return s; const n = parseFloat(s); return isNaN(n) ? s : n.toFixed(2); };

  function renderSheetBreakdown(d, item) {
    const spec = `${fmtThk(d.thickness)} × ${d.width} × ${d.length}`;
    const mat = d.material + (d.isYanYan ? ' 压延料' : '');
    const bt = (d.edgeType === 'rough' ? '毛边' : '齐边') + '平板';
    const hd = `规格：${spec}　～　产地：${item.origin||''}　～　材质：${mat}　～　表面：${d.surface}　～　类型：${bt}`;
    const edgeTxt = `${d.edgeType === 'rough' ? '毛边' : '切边'}${d.width === 1000 ? '（1000mm 特殊+400）' : ''}`;
    const filmSqm = (d.film1FeeSqm || 0) + (d.film2FeeSqm || 0);
    const filmTxt = [d.film1, d.film2].filter(Boolean).join(' + ');
    const qty = d.quantity || 1;
    // v1.0.106：包装/装柜/FOB均摊（按单张重量 kg）
    const pp = d.packingPerSheet || 0;
    const cp = d.containerPerSheet || 0;
    const tp = d.termPerSheet || 0;
    const ex = d.extraPerSheet || 0;
    const packLabel = d.packingName || d.packing || '';
    const packPerKg = d.packingFee ? (d.packingFee / 1000) : 0;
    const termLabel = d.term || 'EXW';
    let html = `<div style="margin-bottom:12px;font-size:12px;color:var(--text-secondary);font-weight:500;">${hd}</div><div class="calc-breakdown"><div class="calc-section"><div class="calc-section-title">单张计算（售价 = 成本 + 包装/装柜/FOB均摊，按张计价）</div>`;
    html += `<div class="calc-step"><span class="calc-step-label">① 材料费：(基价 ${fmtI(d.basePrice)}×0.93 + 厚度加价 ${fmtI(d.thickSurcharge)} + 边部费用 ${fmtI(d.edgeFee)}（${edgeTxt}）/1000 × 体积 ${d.sheetVolume}m³ × 密度 ${d.density}g/cm³</span><span class="calc-step-value positive">+${fmt(d.sheetMaterialCost)} 元</span></div>`;
    const sheetSfCost = Math.round(d.sheetArea * d.surfaceFeeSqm * 1000) / 1000;
    html += `<div class="calc-step"><span class="calc-step-label">② 单张加工费：面积 ${fmt(d.sheetArea)}㎡ × ${fmt(d.surfaceFeeSqm)}元/㎡${d.normSurface === '2B' ? '（2B 无加工费）' : ''}</span><span class="calc-step-value ${sheetSfCost > 0 ? 'positive' : 'zero'}">${sheetSfCost > 0 ? '+' + fmt(sheetSfCost) : '0'} 元</span></div>`;
    if (d.colorFeeSqm > 0) {
      const cTxt2 = (d.colorBaseSqm != null && d.colorMult) ? (fmt(d.colorBaseSqm) + '*' + d.colorMult + '=' + fmt(d.colorFeeSqm)) : fmt(d.colorFeeSqm);
      html += `<div class="calc-step"><span class="calc-step-label">② 颜色工艺（${d.colorName}：${cTxt2}元/㎡）：面积 ${fmt(d.sheetArea)}㎡ × ${fmt(d.colorFeeSqm)}元/㎡</span><span class="calc-step-value positive">+${fmt(d.colorFeeSqm * d.sheetArea)} 元</span></div>`;
    }
    if (d.linenFeePerTon) {
      const embossList = (d.embossFees && d.embossFees.length) ? d.embossFees : [{ name: '小珠光(linen)', unit: 'ton', feePerTon: d.linenFeePerTon }];
      for (const e of embossList) {
        const isSqm = e.unit === 'sqm';
        const perSheet = isSqm
          ? Math.round(e.feePerSqm * (d.sheetArea || 0) * 1000) / 1000
          : Math.round(e.feePerTon / 1000 * (d.sheetWeightKg || 0) * 1000) / 1000;
        const labelTxt = isSqm
          ? `${e.feePerSqm}*${fmt(d.sheetArea)}=${fmt(perSheet)}元`
          : `${e.feePerTon}元/吨 ÷ 1000 × ${fmt(d.sheetWeightKg)}kg`;
        const eLabel2 = e.name === '喷砂' ? '③ 喷砂' : `③ 压花工艺（${e.name}）`;
        html += `<div class="calc-step"><span class="calc-step-label">${eLabel2}：${labelTxt}</span><span class="calc-step-value ${perSheet > 0 ? 'positive' : 'zero'}">${perSheet > 0 ? '+' + fmt(perSheet) : '0'} 元</span></div>`;
      }
    }
    html += `<div class="calc-step"><span class="calc-step-label">④ 膜费：面积 ${fmt(d.sheetArea)}㎡ × ${filmSqm}元/㎡${filmTxt ? '（' + filmTxt + '）' : ''}</span><span class="calc-step-value ${d.sheetFilmCost > 0 ? 'positive' : 'zero'}">${d.sheetFilmCost > 0 ? '+' + fmt(d.sheetFilmCost) : '0'} 元</span></div>`;
    if (d.inspectPerSheet > 0) { html += `<div class="calc-step"><span class="calc-step-label">⑤ 全检费：面积 ${fmt(d.sheetArea)}㎡ × ${d.inspectFeeSqm}元/㎡（仅平板）</span><span class="calc-step-value positive">+${fmt(d.inspectPerSheet)} 元</span></div>`; }
    html += `<div class="calc-step"><span class="calc-step-label">单张价格（成本）</span><span class="calc-step-value positive">${fmt(d.sheetPrice)} 元/张</span></div>`;
    // v1.0.106 均摊三项
    html += `<div class="calc-step"><span class="calc-step-label">包装均摊：${packLabel || '?'} ${fmtI(d.packingFee || 0)}元/吨 = ${packPerKg}元/kg × ${fmt(d.sheetWeightKg)}kg</span><span class="calc-step-value ${pp > 0 ? 'positive' : 'zero'}">${pp > 0 ? '+' + fmt(pp) : '0'} 元/张</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">装柜均摊：50元/吨 = 0.05元/kg × ${fmt(d.sheetWeightKg)}kg</span><span class="calc-step-value ${cp > 0 ? 'positive' : 'zero'}">${cp > 0 ? '+' + fmt(cp) : '0'} 元/张</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">${termLabel}均摊：${d.termUsd || 0}$ × 汇率${d.usdRate || 0} = ${fmtI(d.termPerTon || 0)}元/吨 → ${d.termPerTon ? (d.termPerTon / 1000) : 0}元/kg × ${fmt(d.sheetWeightKg)}kg</span><span class="calc-step-value ${tp > 0 ? 'positive' : 'zero'}">${tp > 0 ? '+' + fmt(tp) : '0'} 元/张</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">均摊合计：${fmt(pp)} + ${fmt(cp)} + ${fmt(tp)}</span><span class="calc-step-value positive">+ ${fmt(ex)} 元/张</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">不含税售价：${fmt(d.sheetPrice)} + ${fmt(ex)}</span><span class="calc-step-value positive">= ${fmt(d.sheetSaleNoTax)} 元/张</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">含税售价（不含税 ÷ 0.91）：${fmt(d.sheetSaleNoTax)} ÷ 0.91</span><span class="calc-step-value positive">= ${fmt(d.sheetSaleTax)} 元/张</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">数量 × 不含税售价</span><span class="calc-step-value positive">${qty} 张 × ${fmt(d.sheetSaleNoTax)} = ${fmt(d.sheetTotalSaleNoTax)} 元</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">数量 × 含税售价</span><span class="calc-step-value positive">${qty} 张 × ${fmt(d.sheetSaleTax)} = ${fmt(d.sheetTotalSaleTax)} 元</span></div>`;
    html += `<div class="calc-step"><span class="calc-step-label">单张重量</span><span class="calc-step-value zero">${fmt(d.sheetWeightKg)} kg</span></div>`;
    html += '<div style="margin-top:8px;font-size:11px;color:var(--text-muted)">包装/装柜/FOB均摊 = 元/吨 ÷ 1000 = 元/kg × 单张重量kg（包装5档：木架100/出口木箱150/密封木箱250/出口铁架200/出口铁箱250元/吨，装柜固定50元/吨，FOB/CIF 按当天汇率×美元价）</div>';
    html += '</div></div>';
    return html;
  }

  function renderBreakdown(d, item, idx) {
    if (d && d.calcMode === 'custom') return renderCustomBreakdown(d, item, idx);
    if (d && d.calcMode === 'sheet') return renderSheetBreakdown(d, item);
    const spec = `${fmtThk(d.thickness)} × ${d.width} × ${d.length}`;
    const mat = d.material + (d.isYanYan ? ' 压延料' : '');
    const bt = (d.edgeType === 'rough' ? '毛边' : '齐边') + (d.boardType === 'coil' ? '卷板' : '平板');
    // 销售加价标签（2026-08-22 用户规则：平板标注 材质/宽度/长度区间/包装，方便区分检查）
    let markupLabel = bt;
    if (d.boardType === 'sheet' && d.packing) {
      const w = d.width;
      const L = parseFloat(d.length);
      let bands;
      if (w === 1030 || w === 1000) bands = SHEET_LENGTH_BANDS_NARROW;
      else if (w === 1500 || w === 1530 || w === 1524) bands = SHEET_LENGTH_BANDS_WIDE;
      else bands = SHEET_LENGTH_BANDS;
      const band = bands.find(b => L >= b.min && L <= b.max);
      const bandTxt = band ? (band.min + '-' + band.max) : String(d.length);
      markupLabel = `${d.material} ${w}${d.edgeType === 'rough' ? '毛边' : '齐边'} 长${bandTxt}（${d.packing}）`;
    } else if (d.boardType === 'sheet') {
      markupLabel = bt + '（未填包装）';
    }
    const hd = `规格：${spec}　｜　产地：${item.origin||''}　｜　材质：${mat}　｜　表面：${d.surface}　｜　类型：${bt}`;

    let html = `<div style="margin-bottom:12px;font-size:12px;color:var(--text-secondary);font-weight:500;">${hd}</div><div class="calc-breakdown"><div class="calc-section"><div class="calc-section-title">含税成本计算过程</div>`;
    html += step('① 基价', d.basePrice, '元/吨', true);
    html += step(`② 厚度加价 (${fmtThk(d.thickness)}mm, ${d.thickTable})`, d.thickSurcharge, '元/吨', d.thickSurcharge > 0);
    if (d.widthSurcharge > 0) {
      html += step(`   宽度加价 (${fmtThk(d.width)}mm × ${fmtThk(d.width)}mm)`, d.widthSurcharge, '元/吨', true);
    }
    if (d.surfaceFeeSqm > 0) {
      const sfPerTon = Math.round(d.surfaceFeeSqm * d.sqmPerTon * 100) / 100;
      html += step(`③ 表面加工费${sfMakerLabel(d.surface, d.normSurface)}(${d.normSurface || d.surface}：${fmt(d.surfaceFeeSqm)}*${fmt(d.sqmPerTon)}=${fmt(sfPerTon)}元/吨)`, sfPerTon, '元/吨', true);
    }
    else if (d.surfaceFeePerTon > 0) html += step(`③ 表面加工费${sfMakerLabel(d.surface, d.normSurface)}(${d.normSurface || d.surface})`, d.surfaceFeePerTon, '元/吨', true);
    else html += step(`③ 表面加工费${sfMakerLabel(d.surface, d.normSurface)}(${d.normSurface || d.surface})`, 0, '', false);
    // v1.0.145 颜色工艺费单独展示（单张彩色工艺）
    if (d.colorFeeSqm > 0) {
      const cTxt = (d.colorBaseSqm != null && d.colorMult) ? (fmt(d.colorBaseSqm) + '*' + d.colorMult + '=' + fmt(d.colorFeeSqm)) : fmt(d.colorFeeSqm);
      html += step(`③ 颜色工艺 (${d.colorName}：${cTxt}元/㎡ × ${fmt(d.sqmPerTon)}㎡/吨)`, Math.round(d.colorFeeSqm * d.sqmPerTon * 100) / 100, '元/吨', true);
    }
    // v1.0.120 压花工艺明细（表面加工+压花 分开显示，如 6K+linen → 6K加工费 + 小珠光压花300元/吨）
    // v1.0.133 6WL/喷砂按元/㎡ 显示
    if (d.linenFeePerTon) {
      const embossList = (d.embossFees && d.embossFees.length) ? d.embossFees : [{ name: '小珠光(linen)', unit: 'ton', feePerTon: d.linenFeePerTon }];
      for (const e of embossList) {
        const isSqm = e.unit === 'sqm';
        const eLabel = e.name === '喷砂' ? '④ 喷砂' : `④ 压花工艺（${e.name}）`;
        if (isSqm) {
          // v1.0.150 平方项显示 单价*面积=金额（与其他费用一致，如 喷砂 3*66.37=199.11元/吨）
          const perTon = Math.round(e.feePerSqm * d.sqmPerTon * 100) / 100;
          html += step(`${eLabel}：${e.feePerSqm}*${fmt(d.sqmPerTon)}=${fmt(perTon)}元/吨`, perTon, '元/吨', true);
        } else {
          html += step(`${eLabel}：${e.feePerTon}元/吨`, e.feePerTon, '元/吨', true);
        }
      }
    }
    let stepN = d.linenFeePerTon ? 5 : 4;
    if (d.afpPerTon) html += step(`④ 抗指纹${d.afpFeeSqm === 5 ? '(哑光)' : '(亮光)'}`, d.afpPerTon, '元/吨', true);
    if (d.film1PerTon > 0) html += step(`⑤ 保护膜1 (${d.film1}, ${d.film1FeeSqm}元/㎡ × ${fmt(d.sqmPerTon)}㎡/吨)`, d.film1PerTon, '元/吨', true);
    else html += step(`⑤ 保护膜1`, 0, '', false);
    if (d.film2PerTon > 0) html += step(`⑥ 保护膜2 (${d.film2}, ${d.film2FeeSqm}元/㎡ × ${fmt(d.sqmPerTon)}㎡/吨)`, d.film2PerTon, '元/吨', true);
    else if (d.film2?.trim()) html += step(`⑥ 保护膜2`, 0, '', false);
    if (d.inspectPerTon > 0) html += step(`⑦ 全检费 (${fmt(d.inspectFeeSqm)}元/㎡ × ${fmt(d.sqmPerTon)}㎡/吨)`, d.inspectPerTon, '元/吨', true);
    // 2026-09-01 用户规则：其他费用不含税，折算成含税需 ÷0.92；基价+厚度加价本身含税
    const otherFeesSum = Math.round(((d.surfaceFeePerTon || 0) + (d.linenFeePerTon || 0) + (d.afpPerTon || 0) + (d.film1PerTon || 0) + (d.film2PerTon || 0) + (d.inspectPerTon || 0)) * 100) / 100;
    if (otherFeesSum > 0) html += step(`其他费用合计 (不含税) ÷ 0.92`, Math.round(otherFeesSum / 0.92 * 100) / 100, '元/吨', true);
    html += total('含税成本小计', d.costRaw, 'tax');
    html += total('四舍五入 (十位)', d.costTax, 'tax');
    html += '</div><div class="calc-section"><div class="calc-section-title">不含税售价（2026-08-22 规则：(基价+厚度加价)×0.92 + 表面 + 膜 + 加价）</div>';
    html += step(`(基价 ${fmtI(d.basePrice)} + 厚度加价 ${fmtI(d.thickSurcharge)}) × 0.92`, d.materialNoTaxRaw, '元/吨', true);
    html += step('+ 表面加工费' + sfMakerLabel(d.surface, d.normSurface) + '（含纹路/AFP）', d.surfaceFeePerTon + (d.linenFeePerTon || 0) + (d.afpPerTon || 0), '元/吨', true);
    html += step('+ 膜费', (d.film1PerTon || 0) + (d.film2PerTon || 0), '元/吨', true);
    html += step('+ 全检费', d.inspectPerTon || 0, '元/吨', (d.inspectPerTon || 0) > 0);
    const mkExtra = d.markupDetail ? (d.markupDetail.group === 'sheet'
      ? ' = 边部加价(' + d.markupDetail.label + ')' + d.markupDetail.edgeFee + ' + ' + (d.markupDetail.rackLabel || '木架') + d.markupDetail.rackFee + ' + 装柜' + d.markupDetail.packFee + ' + 加工损耗' + d.markupDetail.lossFee
      : ' = ' + d.markupDetail.label + '加价' + d.markupDetail.edgeFee + ' + 包装费用' + d.markupDetail.packingFee + ' + 装柜费用' + d.markupDetail.containerFee) : '';
    html += step('+ 销售加价(' + markupLabel + ')' + mkExtra, d.markup, '元/吨', d.markup > 0);
    html += total('不含税售价（十位取整）', d.saleNoTax, 'sale');
    html += total('含税售价', d.saleTax, 'sale');
    html += '</div><div class="calc-section"><div class="calc-section-title">贸易术语（不含税售价；EXW 人民币+美元，FOB/CIF 仅美元）</div>';
    html += termRow('EXW', d.saleNoTax, 0);
    html += termRow('FOB', d.saleNoTax, termState.fobUsd || 0);
    html += termRow('CIF', d.saleNoTax, termState.cifUsd || 0);
    // 附加费用（勾选生效）
    html += '<div class="calc-section-title">附加费用（元/吨，勾选生效）</div>';
    html += extraRow('公司运营费', extrasState.opFee);
    html += extraRow('资金占用利息', extrasState.interest);
    html += extraRow('利润', extrasState.profit);
    const ex = extraTotal();
    html += `<div class="calc-step"><span class="calc-step-label">附加费用合计</span><span class="calc-step-value ${ex > 0 ? 'positive' : 'zero'}">${ex > 0 ? '+' + ex.toLocaleString() : '0'} 元/吨</span></div>`;
    // 最终售价（含附加费）
    const fTax = finalPrice(d.saleNoTax);
    html += `<div class="calc-step final-step"><span class="calc-step-label">最终不含税售价（${termState.term}，含附加费）</span><span class="calc-step-value positive">¥${Math.round(fTax).toLocaleString()} / ${fmtUsd(usd(fTax))}</span></div>`;
    html += '</div></div>';
    return html;
  }

  const step = (l, v, u, p) => `<div class="calc-step"><span class="calc-step-label">${l}</span><span class="calc-step-value ${p?'positive':'zero'}">${p?'+'+fmt(v):'0'} ${u}</span></div>`;
  // 附加费用行：勾选显示 +金额，未勾选显示未启用
  const extraRow = (label, st) => {
    const on = st.on && st.val > 0;
    return `<div class="calc-step"><span class="calc-step-label">${st.on ? '☑' : '☐'} ${label}</span><span class="calc-step-value ${on ? 'positive' : 'zero'}">${on ? '+' + st.val.toLocaleString() : '未启用'} 元/吨</span></div>`;
  };
  // 贸易术语行：EXW 人民币+美元（核验基准）；FOB/CIF 只显示美元；当前术语高亮
  const termRow = (t, saleTax, s) => {
    const isCur = termState.term === t;
    const p = termPriceWith(saleTax, s);
    const val = t === 'EXW'
      ? `¥${Math.round(p).toLocaleString()} / ${fmtUsd(usd(p))}`
      : fmtUsd(usd(p));
    return `<div class="calc-step term-row${isCur ? ' term-cur' : ''}"><span class="calc-step-label">${t}${s > 0 ? `（+$${s}/吨）` : ''}${isCur ? ' ◀ 当前' : ''}</span><span class="calc-step-value positive">${val}</span></div>`;
  };
  const total = (l, v, t) => {
    const u = usd(v);
    const usdPart = t === 'sale' && u != null ? ` <span class="calc-total-usd">${fmtUsd(u)}</span>` : '';
    return `<div class="calc-total"><span class="calc-total-label">${l}</span><span class="calc-total-value ${t}">${fmtI(v)} 元/吨${usdPart}</span></div>`;
  };

  function showToast(msg, type = 'info') {
    const c = dom('toastContainer');
    const t = document.createElement('div');
    t.className = `toast toast-${type}`;
    t.innerHTML = `<span>${{success:'✅',error:'❌',info:'ℹ️'}[type]||''}</span> ${msg}`;
    c.appendChild(t);
    setTimeout(() => { t.style.animation = 'toastIn 0.3s ease reverse'; setTimeout(() => t.remove(), 300); }, 3500);
  }

  return { init, removeRow, toggleExpand, setPacking, setPackingFee, setQty, setCustomPackingTotal, setCustomOv, setOvUnit, onCalcModeChange, onCustomUnitChange };
})();

document.addEventListener('DOMContentLoaded', App.init);


// v1.0.224 计算过程的加工厂标注：按当前表面项动态判断
// ★ 单张加工板块（单张…）不是宏旺的加工费 → 不标加工厂
// ★ 表面加工板块（卷磨 / 板材）= 宏旺 → 标（宏旺）
// ★ v1.0.223 新增的梓烨（加工厂）普磨 8K → 标（梓烨）
function sfMakerLabel() {
  var s = Array.prototype.slice.call(arguments).map(function (x) { return String(x || ''); }).join(' ');
  if (s.indexOf('单张') >= 0) return '';                                            // 单张加工板块：不是宏旺，不标
  if (s.indexOf('(梓烨)') >= 0 || s.indexOf('（梓烨）') >= 0) return '（梓烨）';  // v1.0.223 梓烨（加工厂）
  return '（宏旺）';                                                        // 表面加工板块（卷磨 / 板材）
}
