// tracking.js — KK 不锈钢跟单系统（v1.0.227）
// v1.0.227：打开秒显示——本地缓存先渲染（毫秒级看到上次数据）+ 后台刷新；数据分批加载（先 500 条快显，其余后台补齐并增量渲染）
// v1.0.221：税点改为「全公司统一」——以云端 tracking_lib ▸ taxRate 为准（默认 8%），谁改所有人同步
//           本机 localStorage（kk_tax_rate）不再作为权威，旧值一律忽略；云端还没有值时自动写入默认 8%
// v1.0.217：① 新增「采购清单」板块（排在入仓前）：Sheet1 采购需求录入 / Sheet2 采购清单，Excel 式 sheet 切换
//           ② Sheet1 像入仓一样录入（可粘贴 / 加行 / 下拉），提交后进 Sheet2，状态默认「未买」
//           ③ Sheet2 专给采购员看：采购状态列一键切 未买/已买 + 未买行醒目高亮 + 选中批量标记 + 可带回入仓录入
// v1.0.199：① 新增「入仓」板块（排在库存前）：Excel 式录入表格，可直接输入 / 从 Excel 粘贴
//           ② 入仓板块支持表头筛选 + 搜索（只筛显示，不影响提交范围）
//           ③ 「一键入仓」把已填行一次性写入库存（action: import，status=inventory）
// 依赖：auth.js（KKAuth）、js/vendor/xlsx.mini.min.js（SheetJS，导入用）
// v1.0.195：① 库存板块移除 合同号/备注/销售定价/负差/实卡厚 ② 操作按钮移到搜索栏（一键整行编辑）
//           ③ 表头 Excel 式筛选 ④ 搜索支持数字精确命中 ⑤ 导入按 Excel 状态列自动归位
// v1.0.196：① 「已接单」改名「生产中」；新增第三板块「生产进度」（同一批数据的精简视图）
//           ② 新增 客户名称 / 跟单员 / 预期交期 / 工序链 / 当前工序（工序库可维护，逐道跟踪）
//           ③ 批量操作（多选 + 批量编辑 / 批量设工序 / 批量转板块 / 批量删除）
//           ④ 关键词追踪（跟单员 → 客户 → 合同）+ 只看我的单 + 交期预警
(function () {
  var API = 'trackingTable';
  var items = [];
  var board = 'inventory';
  var kw = '';
  var colF = {};            // 列筛选：{ k: { vals: [], min: '', max: '' } }
  var sortKey = '', sortDir = '';   // '' | 'asc' | 'desc'
  var selId = null;         // 选中行 id
  var picks = {};           // 勾选的行：{ id: true }
  var editId = null;        // 行内编辑中的行 id
  var editMode = false;     // 整表编辑模式：所有行可逐格编辑
  var mods = {};            // 未保存改动 { 记录id: { 列key: 新值 } }
  var editingId = null;     // 弹窗编辑的记录 id（null = 新增）
  var editBoard = 'inventory';
  var impRows = null;
  var myOnly = false;       // 只看我的单
  var myName = '';          // 当前用户姓名（跟单员比对用）
  var procLib = [];         // 工序库
  var procTargets = [];     // 工序弹窗作用的目标行 id
  var procChain = [];       // 工序弹窗里正在编辑的链
  var trackOpen = true;     // 追踪卡显示开关

  // ---------- v1.0.199 入仓板块 ----------
  var inRows = [];          // 入仓录入行：[{ _r: 1, grade: '201', ... }]
  var inSeq = 0;            // 行号自增
  var IN_MIN = 20;          // 最少显示行数
  var IN_GO_LABEL = '📥 一键入仓';
  var IN_KEYS = ['purchase_date', 'warehouse_date', 'warehouse', 'grade', 'surface', 'film_status', 'thickness', 'width', 'length',
    'w_orig', 'w_now', 'w_gross', 'count', 'prod_status', 'code', 'type', 'origin', 'price_tax', 'price_notax',
    'amount_tax', 'amount_notax', 'supplier', 'note', 'follower'];
  var IN_MAP = [['purchase_date', 'purchaseDate'], ['warehouse_date', 'warehouseDate'], ['warehouse', 'warehouse'],
    ['grade', 'grade'], ['surface', 'surface'], ['film_status', 'filmStatus'], ['thickness', 'thickness'], ['width', 'width'], ['length', 'length'],
    ['w_orig', 'wOrig'], ['w_now', 'wNow'], ['w_gross', 'wGross'], ['count', 'count'], ['prod_status', 'prodStatus'],
    ['code', 'code'], ['type', 'type'], ['origin', 'origin'], ['price_tax', 'priceTax'], ['price_notax', 'priceNotax'],
    ['amount_tax', 'amountTax'], ['amount_notax', 'amountNotax'], ['supplier', 'supplier'], ['note', 'note'],
    ['follower', 'follower']];
  var COL_IN = [
    { k: 'purchase_date', t: '采购日期', kind: 'date' },
    { k: 'warehouse_date', t: '进仓日期', kind: 'date' },
    { k: 'warehouse', t: '仓库/加工厂' },
    { k: 'grade', t: '钢种' },
    { k: 'surface', t: '表面' },
    { k: 'film_status', t: '保护膜' },
    { k: 'thickness', t: '厚度', num: 1, kind: 'num' },
    { k: 'width', t: '宽度', num: 1, kind: 'num' },
    { k: 'length', t: '长度' },
    { k: 'w_orig', t: '原重/KG', num: 1, kind: 'num' },
    { k: 'w_now', t: '现重/KG', num: 1, kind: 'num' },
    { k: 'w_gross', t: '毛重/KG', num: 1, kind: 'num' },
    { k: 'count', t: '卷数/张数', num: 1, kind: 'num' },
    { k: 'prod_status', t: '生产状态' },
    { k: 'code', t: '编号', bold: 1 },
    { k: 'type', t: '类型' },
    { k: 'origin', t: '产地' },
    { k: 'price_tax', t: '单价(含税)', num: 1, kind: 'num' },
    { k: 'price_notax', t: '单价(不含税)', num: 1, kind: 'num' },
    { k: 'amount_tax', t: '总金额(含税)', num: 1, kind: 'num' },
    { k: 'amount_notax', t: '总金额(不含税)', num: 1, kind: 'num' },
    { k: 'supplier', t: '供应商' },
    { k: 'note', t: '备注', wide: 1 },
    { k: 'follower', t: '跟单员' }
  ];

  // ================= v1.0.217 采购清单板块（Sheet1 需求录入 / Sheet2 采购清单）=================
  var ENUM_PUR = ['未买', '已买'];
  var purSheet = 'req';          // 'req' = Sheet1 采购需求录入 | 'list' = Sheet2 采购清单
  var puRows = [];               // 采购需求录入行：[{ _r: 1, grade: '201', ... }]
  var puSeq = 0;                 // 录入行号自增
  var PU_MIN = 20;               // 最少显示行数
  var PU_GO_LABEL = '🛒 提交采购需求';
  var PU_KEYS = ['purchase_date', 'due_date', 'grade', 'surface', 'film_status', 'thickness', 'width', 'length', 'count',
    'w_orig', 'origin', 'supplier', 'type', 'code', 'customer', 'follower', 'note'];
  var PU_MAP = [['purchase_date', 'purchaseDate'], ['due_date', 'dueDate'], ['grade', 'grade'], ['surface', 'surface'],
    ['film_status', 'filmStatus'], ['thickness', 'thickness'], ['width', 'width'], ['length', 'length'], ['count', 'count'],
    ['w_orig', 'wOrig'], ['origin', 'origin'], ['supplier', 'supplier'], ['type', 'type'], ['code', 'code'],
    ['customer', 'customer'], ['follower', 'follower'], ['note', 'note']];
  // Sheet1 采购需求录入列（顺序 = 输入顺序）
  var COL_PUR_IN = [
    { k: 'purchase_date', t: '需求日期', kind: 'date' },
    { k: 'due_date', t: '到货期限', kind: 'date' },
    { k: 'grade', t: '钢种' },
    { k: 'surface', t: '表面' },
    { k: 'film_status', t: '保护膜' },
    { k: 'thickness', t: '厚度', num: 1, kind: 'num' },
    { k: 'width', t: '宽度', num: 1, kind: 'num' },
    { k: 'length', t: '长度' },
    { k: 'count', t: '卷数/张数', num: 1, kind: 'num' },
    { k: 'w_orig', t: '需求重量/KG', num: 1, kind: 'num' },
    { k: 'origin', t: '产地' },
    { k: 'supplier', t: '拟定供应商' },
    { k: 'type', t: '类型' },
    { k: 'code', t: '编号', bold: 1 },
    { k: 'customer', t: '客户名称' },
    { k: 'follower', t: '跟单员' },
    { k: 'note', t: '备注', wide: 1 }
  ];
  // Sheet2 采购清单列（采购状态在最前，采购员第一眼就看买了没买）
  var COL_PUR_LIST = [
    { k: 'pur_status', t: '采购状态', st: 1, enum: ENUM_PUR },
    { k: 'purchase_date', t: '需求日期', kind: 'date' },
    { k: 'due_date', t: '到货期限', kind: 'date', sp: 'due' },
    { k: 'grade', t: '钢种' },
    { k: 'surface', t: '表面' },
    { k: 'thickness', t: '厚度', num: 1, kind: 'num' },
    { k: 'width', t: '宽度', num: 1, kind: 'num' },
    { k: 'length', t: '长度' },
    { k: 'count', t: '卷数/张数', num: 1, kind: 'num' },
    { k: 'w_orig', t: '需求重量/KG', num: 1, kind: 'num' },
    { k: 'origin', t: '产地' },
    { k: 'supplier', t: '供应商' },
    { k: 'pur_buyer', t: '采购员' },
    { k: 'pur_date', t: '采购完成日期', kind: 'date' },
    { k: 'code', t: '编号', bold: 1 },
    { k: 'customer', t: '客户名称' },
    { k: 'follower', t: '跟单员' },
    { k: 'note', t: '备注', wide: 1 }
  ];

  // ---------- 状态枚举 ----------
  var ENUM_INV = ['在库', '已预订', '部分出库', '已售出'];
  var ENUM_ORD = ['采购下单', '原料到仓', '投入生产', '加工完成', '发货自提', '已交付'];
  var DEF_PROC = ['开平', '飞剪', '纵剪/分条', '修边', '整平/矫平', '剪板', '激光切割', '冲孔', '折弯', '焊接',
    '酸洗', '退火酸洗', '普通磨砂', '雪花砂', '短丝', '长丝', '拉丝', '油磨', '干磨', '水磨', '缎纹', '乱纹/和纹',
    '8K镜面', '喷砂', '压花', '蚀刻', 'PVD镀色', '仿古铜', '做旧', '抗指纹', '覆膜', '贴膜', '撕膜',
    '检验', '包装', '装车', '运输', '客户签收', '返工'];

  // ---------- 列定义 ----------
  var COL_CHK = [{ k: '_chk', t: '', ck: 1 }];
  // 公共列（入仓清单 22 项）
  var COL_BASE = [
    { k: 'purchase_date', t: '采购日期', kind: 'date' },
    { k: 'warehouse_date', t: '进仓日期', kind: 'date' },
    { k: 'warehouse', t: '仓库/加工厂' },
    { k: 'grade', t: '钢种' },
    { k: 'surface', t: '表面' },
    { k: 'film_status', t: '保护膜' },
    { k: 'thickness', t: '厚度', num: 1, kind: 'num' },
    { k: 'width', t: '宽度', num: 1, kind: 'num' },
    { k: 'length', t: '长度' },
    { k: 'w_orig', t: '原重/KG', num: 1, kind: 'num' },
    { k: 'w_now', t: '现重/KG', num: 1, kind: 'num' },
    { k: 'w_gross', t: '毛重/KG', num: 1, kind: 'num' },
    { k: 'count', t: '卷数/张数', num: 1, kind: 'num' },
    { k: 'prod_status', t: '生产状态' },
    { k: 'code', t: '编号', bold: 1 },
    { k: 'type', t: '类型' },
    { k: 'origin', t: '产地' },
    { k: 'price_tax', t: '单价(含税)', num: 1, kind: 'num' },
    { k: 'price_notax', t: '单价(不含税)', num: 1, kind: 'num' },
    { k: 'amount_tax', t: '总金额(含税)', num: 1, kind: 'num' },
    { k: 'amount_notax', t: '总金额(不含税)', num: 1, kind: 'num' },
    { k: 'supplier', t: '供应商' },
    { k: 'note', t: '备注', wide: 1 }
  ];
  // 生产相关列（库存板块不显示）
  var COL_PROD = [
    { k: 'contract_no', t: '合同编号' },
    { k: 'customer', t: '客户名称' },
    { k: 'follower', t: '跟单员' },
    { k: 'due_date', t: '预期交期', kind: 'date', sp: 'due' },
    { k: 'sale_price', t: '销售定价', num: 1, kind: 'num' }
  ];
  var COL_INV_ST = [{ k: 'inv_status', t: '库存状态', st: 1, enum: ENUM_INV }];
  var COL_ORD_ST = [{ k: 'ord_status', t: '订单状态', st: 1, enum: ENUM_ORD }];
  // 生产进度板块（数据少，聚焦"加工到哪一步"）
  var COL_PG = [
    { k: 'contract_no', t: '合同编号', bold: 1 },
    { k: 'customer', t: '客户名称' },
    { k: 'follower', t: '跟单员' },
    { k: 'grade', t: '钢种' },
    { k: 'spec', t: '规格', sp: 'spec' },
    { k: 'count', t: '卷数/张数', num: 1, kind: 'num' },
    { k: 'w_now', t: '现重/KG', num: 1, kind: 'num' },
    { k: 'warehouse', t: '所在仓库' },
    { k: 'proc', t: '当前工序', sp: 'proc' },
    { k: 'bar', t: '生产进度', sp: 'bar' },
    { k: 'due_date', t: '预期交期', kind: 'date', sp: 'due' },
    { k: 'ord_status', t: '订单状态', st: 1, enum: ENUM_ORD },
    { k: 'note', t: '备注', wide: 1 }
  ];
  function dataBoard(b) { return b === 'progress' ? 'ordered' : (b === 'intake' ? 'inventory' : b); }
  function colsCore(b) {
    if (b === 'progress') return COL_PG.slice();
    if (b === 'ordered') return COL_BASE.concat(COL_PROD, COL_ORD_ST);
    if (b === 'purchase') return COL_PUR_LIST.slice();
    return COL_BASE.concat(COL_INV_ST);
  }
  function colsOf(b) { return COL_CHK.concat(csApply(colsCore(b))); }
  function colsAll() {
    // v1.0.208 走列布局：顺序 / 隐藏 / 自定义列 全部生效（搜索、筛选、列设置面板共用）
    return csApply(csAllBase().concat([{ k: 'proc', t: '当前工序' }, { k: 'spec', t: '规格' }]));
  }
  // ---------- v1.0.208 列布局：顺序 / 隐藏 / 列名 / 自定义列（全体跟单共用，存云函数）----------
  var CS_MAX = 12;
  var LAYOUT = { order: [], hidden: [], custom: [], rename: {} };
  function csCopy(o) { var r = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; return r; }
  function csIsCustom(k) { return /^c([1-9]|1[0-2])$/.test(String(k)); }
  function csCustomCols() {
    return (LAYOUT.custom || []).map(function (c) {
      return { k: c.k, t: c.t || c.k, num: c.num ? 1 : 0, kind: c.kind || '', cs: 1 };
    });
  }
  function csAllBase() {
    var out = [], seen = {};
    [COL_BASE, COL_PROD, COL_PG, COL_INV_ST, COL_ORD_ST, COL_PUR_IN, COL_PUR_LIST].forEach(function (g) {
      g.forEach(function (c) { if (!seen[c.k]) { seen[c.k] = 1; out.push(c); } });
    });
    return out;
  }
  // v1.0.213 新增列自愈：已保存的列顺序里缺了新列时，插回它在基础列中的原位置
  function csHealOrder() {
    var o = LAYOUT.order || [];
    if (!o.length) return false;
    var want = csAllBase().map(function (c) { return c.k; });
    var have = {}; o.forEach(function (k) { have[k] = 1; });
    var miss = want.filter(function (k) { return !have[k]; });
    if (!miss.length) return false;
    miss.forEach(function (k) {
      var wi = want.indexOf(k), at = -1;
      for (var i = 0; i < o.length && at < 0; i++) { if (want.indexOf(o[i]) > wi) at = i; }
      if (at < 0) o.push(k); else o.splice(at, 0, k);
    });
    LAYOUT.order = o;
    return true;
  }
  // v1.0.213 宽列（备注等）历史量出的过窄宽度纠正一次
  function csHealWidth() {
    var W = LAYOUT.width || {}, ids = ['inventory', 'ordered', 'intake', 'progress', 'purchase'], n = 0;
    ids.forEach(function (b) {
      var m = W[b];
      if (!m) return;
      Object.keys(m).forEach(function (k) {
        var cd = csLookup(k);
        if (cd && cd.wide && Number(m[k]) < 180) { delete m[k]; n++; }
      });
    });
    return n > 0;
  }
  function csApply(cols, withCustom) {
    var list = cols.map(csCopy), i;
    if (withCustom !== false) {
      var have = {}; list.forEach(function (c) { have[c.k] = 1; });
      csCustomCols().forEach(function (c) { if (!have[c.k]) list.push(c); });
    }
    var hid = {}; (LAYOUT.hidden || []).forEach(function (k) { hid[k] = 1; });
    var pos = {}; (LAYOUT.order || []).forEach(function (k, n) { pos[k] = n; });
    for (i = 0; i < list.length; i++) list[i]._i = i;
    list.sort(function (a, b) {
      var pa = pos[a.k] == null ? 1e6 + a._i : pos[a.k];
      var pb = pos[b.k] == null ? 1e6 + b._i : pos[b.k];
      return pa - pb;
    });
    var rn = LAYOUT.rename || {}, out = [];
    list.forEach(function (c) {
      if (hid[c.k]) return;
      var t = rn[c.k];
      if (t) c.t = t;
      out.push(c);
    });
    return out;
  }
  function csLookup(k) {
    var all = csAllBase().concat(csCustomCols());
    for (var i = 0; i < all.length; i++) if (all[i].k === k) return all[i];
    return null;
  }
  function csLoad() {
    return api({ action: 'layoutget' }).then(function (r) {
      if (r && r.ok && r.layout) { LAYOUT = r.layout; csHealOrder(); csHealWidth(); }
    }).catch(function () { });
  }
  function csNorm(nl) {
    var ord = [], cus = [], ren = {};
    (nl.order || []).forEach(function (k) { if (ord.indexOf(k) < 0) ord.push(k); });
    (nl.custom || []).forEach(function (c) { cus.push({ k: c.k, t: c.t, num: c.num ? 1 : 0, kind: c.kind || '' }); });
    Object.keys(nl.rename || {}).forEach(function (k) { if (nl.rename[k]) ren[k] = nl.rename[k]; });
    return { order: ord, hidden: (nl.hidden || []).slice(), custom: cus, rename: ren, width: csNormW(nl.widthClear ? {} : (nl.width || LAYOUT.width || {})) };
  }
  async function csPersist(nl) {
    var body = csNorm(nl);
    var r = await api({ action: 'layoutsave', layout: body });
    LAYOUT = (r && r.ok && r.layout) ? r.layout : body;
    return LAYOUT;
  }
  var csDraft = null;
  function csDefaultOrder() {
    var seen = {}, out = [];
    csAllBase().concat(csCustomCols()).forEach(function (c) { if (!seen[c.k]) { seen[c.k] = 1; out.push(c.k); } });
    return out;
  }
  function csTitleOf(k) {
    if (csDraft) {
      if (csDraft.rename[k]) return csDraft.rename[k];
      var dl = csDraft.custom || [];
      for (var i = 0; i < dl.length; i++) if (dl[i].k === k) return dl[i].t;
    }
    var c = csLookup(k);
    return c ? (c.t || k) : k;
  }
  function csOpen() {
    var seen = {}, ord = [];
    (LAYOUT.order || []).forEach(function (k) { if (!seen[k]) { seen[k] = 1; ord.push(k); } });
    csDefaultOrder().forEach(function (k) { if (!seen[k]) { seen[k] = 1; ord.push(k); } });
    csDraft = {
      order: ord, hidden: (LAYOUT.hidden || []).slice(),
      custom: JSON.parse(JSON.stringify(LAYOUT.custom || [])),
      rename: JSON.parse(JSON.stringify(LAYOUT.rename || {}))
    };
    csDraw();
    var m = $('colSetMask');
    if (m) m.classList.add('show');
  }
  function csClose() { var m = $('colSetMask'); if (m) m.classList.remove('show'); csDraft = null; }
  function csDraw() {
    if (!csDraft) return;
    var box = $('colSetList');
    if (!box) return;
    box.innerHTML = csDraft.order.map(function (k) {
      var c = csLookup(k) || { k: k, t: k };
      var isC = csIsCustom(k);
      var hide = csDraft.hidden.indexOf(k) >= 0;
      var kindTxt = isC ? '自定义' : (c.st ? '状态列' : (c.sp ? '系统列' : '内置'));
      return '<div class="cs-row" data-k="' + esc(k) + '">' +
        '<button class="mv" data-mv="up" title="上移">↑</button>' +
        '<button class="mv" data-mv="down" title="下移">↓</button>' +
        '<input class="t" data-t="1" maxlength="20" value="' + esc(csTitleOf(k)) + '">' +
        '<span class="tag">' + kindTxt + '</span>' +
        '<label><input type="checkbox" data-vis="1"' + (hide ? '' : ' checked') + '>显示</label>' +
        (isC ? '<button class="del" data-del="1">删</button>' : '') +
        '</div>';
    }).join('') || '<div class="cs-tip">没有可配置的列</div>';
    var btn = $('csAddBtn');
    if (btn) btn.disabled = !!(csDraft && csDraft.custom.length >= CS_MAX);
  }
  function csMove(k, dir) {
    var i = csDraft.order.indexOf(k);
    if (i < 0) return;
    var j = dir === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= csDraft.order.length) return;
    var t = csDraft.order[i];
    csDraft.order[i] = csDraft.order[j];
    csDraft.order[j] = t;
    csDraw();
  }
  function csAdd() {
    var el = $('csNewTitle');
    if (!el) return;
    var t = (el.value || '').trim();
    if (!t) { toast('请先填新列的标题', false); el.focus(); return; }
    if (csDraft.custom.length >= CS_MAX) { toast('最多只能加 ' + CS_MAX + ' 个自定义列', false); return; }
    var used = {}; csDraft.custom.forEach(function (c) { used[c.k] = 1; });
    var slot = '';
    for (var i = 1; i <= CS_MAX; i++) if (!used['c' + i]) { slot = 'c' + i; break; }
    if (!slot) { toast('没有空闲的自定义列位了', false); return; }
    var kind = ($('csNewType') || {}).value || 'text';
    csDraft.custom.push({ k: slot, t: t, num: kind === 'num' ? 1 : 0, kind: kind === 'num' ? 'num' : (kind === 'date' ? 'date' : '') });
    csDraft.order.push(slot);
    el.value = '';
    csDraw();
    toast('已添加列「' + t + '」，点「保存」后生效（默认加在最后一列，可用 ↑ 移到想要的位置）', true);
  }
  function csDel(k) {
    var t = csTitleOf(k);
    csDraft.custom = csDraft.custom.filter(function (c) { return c.k !== k; });
    csDraft.order = csDraft.order.filter(function (x) { return x !== k; });
    delete csDraft.rename[k];
    var h = csDraft.hidden.indexOf(k);
    if (h >= 0) csDraft.hidden.splice(h, 1);
    csDraw();
    toast('已移除列「' + t + '」：保存后表格不再显示，已有数据仍留在数据库', true);
  }
  function csReset() {
    csDraft = { order: csDefaultOrder(), hidden: [], custom: [], rename: {}, widthClear: 1 };
    csDraw();
    toast('已恢复默认列顺序与列名，点「保存」后生效', true);
  }
  async function csSavePanel() {
    try {
      await csPersist(csDraft);
      csClose();
      render();
      toast('列设置已保存（全体跟单共用）', true);
    } catch (e) { toast('保存失败：' + e.message, false); }
  }
  // ===== v1.0.209 列宽：表头右边缘拖动调整 / 双击按内容自动适配（Excel 式） =====
  var CW_MIN = 38, CW_MAX = 760, cwDrag = null, cwCv = null;

  function cwBoard() { return board || 'inventory'; }
  function cwOf() { var w = LAYOUT.width || {}; return w[cwBoard()] || {}; }
  function cwHas() { return Object.keys(cwOf()).length > 0; }
  function csNormW(nw) {
    var out = {};
    if (!nw || typeof nw !== 'object') return out;
    ['inventory', 'ordered', 'progress', 'intake', 'purchase'].forEach(function (b) {
      var src = nw[b];
      if (!src || typeof src !== 'object') return;
      var o = {};
      Object.keys(src).forEach(function (k) {
        if (!/^(_no|_chk|[a-z_][a-z0-9_]{0,39}|c([1-9]|1[0-2]))$/.test(k)) return;
        var v = Math.round(Number(src[k]) || 0);
        if (v >= 36 && v <= 800) o[k] = v;
      });
      if (Object.keys(o).length) out[b] = o;
    });
    return out;
  }
  function cwKeys() {
    var out = [], ths = document.querySelectorAll('#thead th');
    for (var i = 0; i < ths.length; i++) out.push(ths[i].dataset.cw || ('_c' + i));
    return out;
  }
  function cwRs() { return '<span class="cw-rs" title="拖动调整列宽，双击自动适配"></span>'; }
  function cwWrite() {
    var t = document.querySelector('table.tk');
    if (!t) return;
    var el = document.getElementById('cwStyle');
    if (!el) { el = document.createElement('style'); el.id = 'cwStyle'; document.head.appendChild(el); }
    var keys = cwKeys(), w = cwOf(), css = [], b = cwBoard(), ths = document.querySelectorAll('#thead th');
    var fixed = cwHas(), sum = 0, a, i;
    if (fixed) {
      var loose = false;
      for (a = 0; a < keys.length; a++) {
        if (!w[keys[a]]) {
          var cur = ths[a] ? Math.round(ths[a].getBoundingClientRect().width) : 0;
          w[keys[a]] = Math.max(60, cur || 100);
          loose = true;
        }
      }
      if (loose) { LAYOUT.width = LAYOUT.width || {}; LAYOUT.width[b] = w; }
    }
    for (i = 0; i < keys.length; i++) {
      var px = w[keys[i]];
      if (!px) continue;
      if (fixed) sum += px;
      css.push('table.tk.fb-' + b + ' tr > *:nth-child(' + (i + 1) + '){width:' + px + 'px;max-width:' + px + 'px;}');
    }
    el.textContent = css.join('');
    ['intake', 'inventory', 'ordered', 'progress', 'purchase'].forEach(function (x) { t.classList.remove('fb-' + x); });
    t.classList.add('fb-' + b);
    if (fixed && sum > 0) { t.classList.add('cwf'); t.style.minWidth = ''; t.style.width = sum + 'px'; }
    else { t.classList.remove('cwf'); t.style.width = ''; }
  }
  function cwPin() {
    if (cwHas()) return;
    var ths = document.querySelectorAll('#thead th'), keys = cwKeys(), w = {};
    for (var i = 0; i < ths.length; i++) {
      var px = Math.round(ths[i].getBoundingClientRect().width);
      if (px >= 20) w[keys[i]] = Math.min(CW_MAX, px);
    }
    if (!Object.keys(w).length) return;
    LAYOUT.width = LAYOUT.width || {};
    LAYOUT.width[cwBoard()] = w;
  }
  function cwApply() { try { cwWrite(); } catch (e) { } }
  function cwSet(k, px) {
    px = Math.max(CW_MIN, Math.min(CW_MAX, Math.round(px)));
    LAYOUT.width = LAYOUT.width || {};
    var b = cwBoard();
    LAYOUT.width[b] = LAYOUT.width[b] || {};
    LAYOUT.width[b][k] = px;
    cwWrite();
  }
  function cwSave() {
    var body = {
      order: LAYOUT.order || [], hidden: LAYOUT.hidden || [],
      custom: LAYOUT.custom || [], rename: LAYOUT.rename || {}, width: LAYOUT.width || {}
    };
    api({ action: 'layoutsave', layout: body }).then(function (r) {
      if (r && r.ok && r.layout) LAYOUT = r.layout;
    }).catch(function (e) { toast('列宽保存失败：' + e.message, false); });
  }
  function cwMeasure(txt, font) {
    if (!cwCv) cwCv = document.createElement('canvas').getContext('2d');
    if (font) cwCv.font = font;
    return cwCv.measureText(String(txt == null ? '' : txt)).width;
  }
  function cwFont(st) {
    return (st.fontStyle && st.fontStyle !== 'normal' ? st.fontStyle + ' ' : '') + (st.fontWeight || '400') + ' ' +
      (st.fontSize || '12px') + ' ' + (st.fontFamily || 'sans-serif');
  }
  function cwCellW(el) {
    var isTh = el.tagName === 'TH';
    var f = el.querySelector('input, select, textarea');
    if (f) {
      var st = getComputedStyle(f);
      return cwMeasure(f.value || f.placeholder || '', cwFont(st)) + 30;
    }
    var st2 = getComputedStyle(el);
    return cwMeasure(el.textContent || '', cwFont(st2)) + (isTh ? 50 : 34);
  }
  function cwFit(k) {
    if (!cwHas()) cwPin();
    var i = cwKeys().indexOf(k);
    if (i < 0) return;
    var ths = document.querySelectorAll('#thead th'), max = 0;
    if (ths[i]) max = Math.max(max, cwCellW(ths[i]));
    var trs = document.querySelectorAll('#tbody tr');
    for (var a = 0; a < trs.length; a++) {
      var td = trs[a].children[i];
      if (td) max = Math.max(max, cwCellW(td));
    }
    cwSet(k, max + 4);
    var j = cwKeys().indexOf(k);
    if (j >= 0) {
      var th2 = document.querySelectorAll('#thead th')[j];
      var tr0 = document.querySelector('#tbody tr[data-id]');
      var cell = tr0 ? tr0.children[j] : null;
      var over = 0;
      if (th2) {
        var ti = th2.querySelector('.th-in');
        if (ti) over = Math.max(over, ti.scrollWidth - ti.clientWidth);
      }
      if (cell) over = Math.max(over, cell.scrollWidth - cell.clientWidth);
      if (over > 0) cwSet(k, (cwOf()[k] || 0) + over + 6);
    }
    cwSave();
  }
  function cwEnd() {
    if (!cwDrag) return;
    var moved = cwDrag.moved;
    cwDrag = null;
    document.body.classList.remove('cw-dragging');
    if (moved) cwSave();
  }
  /* ===== v1.0.210 persistent bottom horizontal scrollbar for the table ===== */
  var HSB = { el: null, inner: null, on: false, lock: false, key: "", needSync: false };
  function hsbCard() { return document.getElementById("tblCard"); }
  function hsbBind() {
    if (HSB.el) return;
    var d = document.createElement("div");
    d.className = "vhbar";
    d.title = "\u2194 \u5de6\u53f3\u62d6\u52a8\u770b\u66f4\u591a\u5217";
    var s = document.createElement("div");
    s.className = "vhbar-in";
    d.appendChild(s);
    document.body.appendChild(d);
    HSB.el = d; HSB.inner = s;
    d.addEventListener("scroll", function () {
      if (HSB.lock) return;
      HSB.lock = true;
      var c = hsbCard();
      if (c) c.scrollLeft = d.scrollLeft;
      requestAnimationFrame(function () { HSB.lock = false; });
    });
    var c0 = hsbCard();
    if (c0) c0.addEventListener("scroll", function () {
      if (HSB.lock) return;
      HSB.lock = true;
      if (HSB.el) HSB.el.scrollLeft = c0.scrollLeft;
      requestAnimationFrame(function () { HSB.lock = false; });
    });
    window.addEventListener("scroll", hsbUpdate, true);
    window.addEventListener("resize", hsbUpdate);
    try {
      var ro = new ResizeObserver(function () { hsbUpdate(); });
      var tb = document.querySelector("table.tk");
      if (tb) ro.observe(tb);
    } catch (e) { }
  }
  function hsbUpdate() {
    if (!HSB.el) return;
    var c = hsbCard();
    if (!c) return;
    var need = c.scrollWidth - c.clientWidth;
    var r = c.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight;
    var show = need > 4 && r.bottom > 120 && r.top < vh - 40;
    if (!show) {
      if (HSB.on) { HSB.on = false; HSB.el.classList.remove("on"); document.body.classList.remove("vhbar-on"); }
      return;
    }
    if (!HSB.on) { HSB.on = true; HSB.el.classList.add("on"); document.body.classList.add("vhbar-on"); HSB.key = ""; }
    var dcw = document.documentElement.clientWidth;
    var L = Math.max(0, Math.round(r.left));
    var Wd = Math.round(Math.min(r.width, dcw - L));
    var k = L + "|" + Wd + "|" + need;
    if (k !== HSB.key) {
      HSB.key = k;
      HSB.el.style.left = L + "px";
      HSB.el.style.width = Wd + "px";
      HSB.inner.style.width = c.scrollWidth + "px";
      HSB.needSync = true;
    }
    if (HSB.needSync) {
      HSB.needSync = false;
      HSB.lock = true;
      HSB.el.scrollLeft = c.scrollLeft;
      requestAnimationFrame(function () { HSB.lock = false; });
    }
  }
  function hsbSoon() { setTimeout(hsbUpdate, 40); }
  function cwBind() {
    var th = $('thead');
    if (!th) return;
    th.addEventListener('mousedown', function (e) {
      var h = e.target.closest ? e.target.closest('.cw-rs') : null;
      if (!h) return;
      var cell = h.closest('th');
      if (!cell || !cell.dataset.cw) return;
      e.preventDefault();
      var k = cell.dataset.cw;
      if (!cwHas()) cwPin();
      cwDrag = { k: k, x: e.clientX, w: cwOf()[k] || Math.round(cell.getBoundingClientRect().width), moved: false };
      document.body.classList.add('cw-dragging');
    });
    th.addEventListener('dblclick', function (e) {
      var h = e.target.closest ? e.target.closest('.cw-rs') : null;
      if (!h) return;
      var cell = h.closest('th');
      if (!cell || !cell.dataset.cw) return;
      e.preventDefault();
      cwFit(cell.dataset.cw);
    });
    document.addEventListener('mousemove', function (e) {
      if (!cwDrag) return;
      var d = e.clientX - cwDrag.x;
      if (Math.abs(d) > 1) cwDrag.moved = true;
      cwSet(cwDrag.k, cwDrag.w + d);
    });
    document.addEventListener('mouseup', cwEnd);
    window.addEventListener('blur', cwEnd);
    var rb = $('cwResetBtn');
    if (rb) rb.addEventListener('click', function () {
      LAYOUT.width = {};
      cwWrite();
      toast('列宽已恢复默认', true);
    });
  }

  // ---------- v1.0.214 表头右键菜单 + 拖拽移动列（像 Excel 那样直接管列） ----------
  var CM = { key: null };
  var HDRAG = null, colDlgCb = null;
  function cmList() { return colsOf(board); }
  function cmIndexOf(key) { var l = cmList(); for (var i = 0; i < l.length; i++) if (l[i].k === key) return i; return -1; }
  function cmTitleOf(key) {
    var rn = LAYOUT.rename || {};
    if (rn[key]) return rn[key];
    var cl = csCustomCols();
    for (var i = 0; i < cl.length; i++) if (cl[i].k === key) return cl[i].t;
    var c = csLookup(key);
    return c ? (c.t || key) : key;
  }
  function cmClose() { var m = $('colMenu'); if (m) m.classList.remove('show'); CM.key = null; }
  function cmOpen(ev, key) {
    var m = $('colMenu');
    if (!m) return;
    CM.key = key;
    var hid = (LAYOUT.hidden || []).length;
    var i = cmIndexOf(key), n = cmList().length;
    var t = $('colMenuTitle');
    if (t) t.textContent = '列：' + cmTitleOf(key);
    var acts = m.querySelectorAll('[data-act]');
    for (var a = 0; a < acts.length; a++) {
      var act = acts[a].getAttribute('data-act'), dis = false;
      if (act === 'mvL') dis = i <= 1;
      if (act === 'mvR') dis = i < 0 || i >= n - 1;
      if (act === 'del') dis = !csIsCustom(key);
      if (act === 'del' && !dis) acts[a].textContent = '删除此列（自定义列）';
      if (act === 'del' && dis) acts[a].textContent = '删除此列（内置列不能删，可隐藏）';
      if (act === 'hidAll') {
        acts[a].textContent = '恢复隐藏的列' + (hid ? '（' + hid + '）' : '');
        acts[a].style.display = hid ? '' : 'none';
      }
      acts[a].disabled = dis;
    }
    m.classList.add('show');
    var w = m.offsetWidth || 232, hh = m.offsetHeight || 320;
    var x = Math.min(ev.clientX, window.innerWidth - w - 12);
    var y = Math.min(ev.clientY, window.innerHeight - hh - 12);
    m.style.left = Math.max(6, x) + 'px';
    m.style.top = Math.max(6, y) + 'px';
  }
  function colOrderList() {
    var seen = {}, out = [];
    (LAYOUT.order || []).forEach(function (k) { if (!seen[k]) { seen[k] = 1; out.push(k); } });
    csDefaultOrder().forEach(function (k) { if (!seen[k]) { seen[k] = 1; out.push(k); } });
    return out;
  }
  async function saveLayoutV(msg, ok) {
    try {
      await csPersist({
        order: colOrderList(), hidden: (LAYOUT.hidden || []).slice(),
        custom: JSON.parse(JSON.stringify(LAYOUT.custom || [])),
        rename: JSON.parse(JSON.stringify(LAYOUT.rename || {})),
        width: JSON.parse(JSON.stringify(LAYOUT.width || {}))
      });
      if (msg) toast(msg, ok !== false);
    } catch (e) { toast('列布局保存失败：' + e.message, false); }
  }
  // 插入位置按「当前板块看得见的列」算（避免被别的板块的列挤开）
  function colInsertPos(o, target, before) {
    var vl = cmList().map(function (c) { return c.k; });
    var ti = vl.indexOf(target);
    if (ti < 0) return o.length;
    if (before) {
      if (ti === 0) { var z = o.indexOf(target); return z < 0 ? 0 : z; }
      var pi = o.indexOf(vl[ti - 1]);
      return pi < 0 ? o.length : pi + 1;
    }
    if (ti + 1 < vl.length) { var ni = o.indexOf(vl[ti + 1]); if (ni >= 0) return ni; }
    var oi = o.indexOf(target);
    return oi < 0 ? o.length : oi + 1;
  }
  function colMoveTo(key, target, before) {
    var o = colOrderList();
    var at = colInsertPos(o, target, before);
    var i = o.indexOf(key);
    if (i >= 0) { o.splice(i, 1); if (i < at) at--; }
    if (at < 0) at = 0;
    if (at > o.length) at = o.length;
    o.splice(at, 0, key);
    var kn = cmTitleOf(key), tn = cmTitleOf(target);
    LAYOUT.order = o;
    render();
    saveLayoutV('已把「' + kn + '」移到「' + tn + '」的' + (before ? '左' : '右') + '边', true);
  }
  function cmMoveStep(key, dir) {
    var cur = cmList().map(function (c) { return c.k; });
    var i = cur.indexOf(key), j = i + dir;
    if (i < 0 || j < 0 || j >= cur.length) return;
    colMoveTo(key, cur[j], dir < 0);
  }
  function colHide(key) {
    var t = cmTitleOf(key);
    LAYOUT.hidden = (LAYOUT.hidden || []).slice();
    if (LAYOUT.hidden.indexOf(key) < 0) LAYOUT.hidden.push(key);
    render();
    saveLayoutV('已隐藏「' + t + '」；在表头任意位置右键可「恢复隐藏的列」', true);
  }
  async function colDel(key) {
    if (!csIsCustom(key)) { toast('内置列不能删除，可以选「隐藏此列」', false); return; }
    var t = cmTitleOf(key);
    if (!confirm('删除自定义列「' + t + '」？表格里不再显示它，已有的内容仍留在数据库里。')) return;
    LAYOUT.custom = (LAYOUT.custom || []).filter(function (c) { return c.k !== key; });
    LAYOUT.order = colOrderList().filter(function (k) { return k !== key; });
    LAYOUT.hidden = (LAYOUT.hidden || []).filter(function (k) { return k !== key; });
    if (LAYOUT.rename) delete LAYOUT.rename[key];
    render();
    saveLayoutV('已删除列「' + t + '」', true);
  }
  function colDlgOpen(title, name, kind, hint, cb) {
    var m = $('colDlgMask');
    if (!m) return;
    var tt = $('colDlgTitle'), nm = $('colDlgName'), kd = $('colDlgKind'), hn = $('colDlgHint');
    if (tt) tt.textContent = title;
    if (nm) nm.value = name || '';
    var isRen = title.indexOf('重命名') >= 0;
    if (kd) { kd.value = kind || 'text'; if (kd.parentNode) kd.parentNode.style.display = isRen ? 'none' : ''; }
    if (hn) hn.textContent = hint || '';
    colDlgCb = cb;
    m.classList.add('show');
    setTimeout(function () { var e = $('colDlgName'); if (e) { e.focus(); try { e.select(); } catch (x) { } } }, 60);
  }
  function colDlgClose() { var m = $('colDlgMask'); if (m) m.classList.remove('show'); colDlgCb = null; }
  function colDlgOk() {
    var el = $('colDlgName');
    var t = el ? String(el.value || '').trim() : '';
    if (!t) { toast('请先填列标题', false); if (el) el.focus(); return; }
    var kind = ($('colDlgKind') || {}).value || 'text';
    var cb = colDlgCb;
    colDlgClose();
    if (cb) cb(t, kind);
  }
  function colDlgNew(target, before) {
    var tn = cmTitleOf(target);
    colDlgOpen('新增一列', '', 'text',
      '新列会插在「' + tn + '」的' + (before ? '左' : '右') + '边；保存后全体跟单员都能看到，可以直接填内容。',
      function (title, kind) { colInsert(target, before, title, kind); });
  }
  function colDlgRename(key) {
    colDlgOpen('重命名此列', cmTitleOf(key), 'text', '只改显示的名字，里面的内容不受影响。',
      function (title) { colRename(key, title); });
  }
  async function colInsert(target, before, title, kind) {
    var used = {};
    (LAYOUT.custom || []).forEach(function (c) { used[c.k] = 1; });
    var slot = '';
    for (var i = 1; i <= CS_MAX; i++) if (!used['c' + i]) { slot = 'c' + i; break; }
    if (!slot) { toast('自定义列最多 ' + CS_MAX + ' 个，已经用满了；可以先删掉不用的列', false); return; }
    LAYOUT.custom = (LAYOUT.custom || []).slice();
    LAYOUT.custom.push({ k: slot, t: title, num: kind === 'num' ? 1 : 0, kind: kind === 'num' ? 'num' : (kind === 'date' ? 'date' : '') });
    var o = colOrderList().filter(function (k) { return k !== slot; });
    o.splice(Math.max(0, Math.min(o.length, colInsertPos(o, target, before))), 0, slot);
    LAYOUT.order = o;
    LAYOUT.hidden = (LAYOUT.hidden || []).filter(function (k) { return k !== slot; });
    var tn = cmTitleOf(target);
    render();
    var b = cwBoard();
    LAYOUT.width = LAYOUT.width || {};
    LAYOUT.width[b] = LAYOUT.width[b] || {};
    LAYOUT.width[b][slot] = 160;
    cwApply();
    await saveLayoutV('已新增列「' + title + '」（在「' + tn + '」的' + (before ? '左' : '右') + '边），直接双击单元格就能填内容', true);
  }
  function colRename(key, title) {
    if (csIsCustom(key)) {
      (LAYOUT.custom || []).forEach(function (c) { if (c.k === key) c.t = title; });
      if (LAYOUT.rename) delete LAYOUT.rename[key];
    } else {
      LAYOUT.rename = LAYOUT.rename || {};
      LAYOUT.rename[key] = title;
    }
    render();
    saveLayoutV('已把列名改成「' + title + '」', true);
  }
  function cmInit() {
    var m = $('colMenu');
    if (m && !m._b) {
      m._b = 1;
      m.addEventListener('click', function (e) {
        var b = (e.target && e.target.closest) ? e.target.closest('[data-act]') : null;
        if (!b || b.disabled) return;
        var act = b.getAttribute('data-act'), k = CM.key;
        cmClose();
        if (act === 'panel') { csOpen(); return; }
        if (act === 'hidAll') { LAYOUT.hidden = []; render(); saveLayoutV('已恢复显示全部隐藏的列', true); return; }
        if (!k) return;
        if (act === 'insL') colDlgNew(k, true);
        else if (act === 'insR') colDlgNew(k, false);
        else if (act === 'ren') colDlgRename(k);
        else if (act === 'mvL') cmMoveStep(k, -1);
        else if (act === 'mvR') cmMoveStep(k, 1);
        else if (act === 'hide') colHide(k);
        else if (act === 'del') colDel(k);
      });
    }
    document.addEventListener('contextmenu', function (e) {
      var th = (e.target && e.target.closest) ? e.target.closest('#thead th') : null;
      if (!th) { cmClose(); return; }
      var k = th.getAttribute('data-k');
      if (!k || k === '_chk' || k === '_no') { cmClose(); return; }
      e.preventDefault();
      cmOpen(e, k);
    });
    document.addEventListener('mousedown', function (e) {
      var m2 = $('colMenu');
      if (!m2 || !m2.classList.contains('show')) return;
      var t = e.target;
      if (t && t.closest && (t.closest('#colMenu') || t.closest('#thead'))) return;
      cmClose();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cmClose(); });
    window.addEventListener('blur', cmClose);
    var ok = $('colDlgOk'), ccl = $('colDlgCancel'), cx = $('colDlgX'), dm = $('colDlgMask'), dn = $('colDlgName');
    if (ok && !ok._b) { ok._b = 1; ok.addEventListener('click', colDlgOk); }
    if (ccl && !ccl._b) { ccl._b = 1; ccl.addEventListener('click', colDlgClose); }
    if (cx && !cx._b) { cx._b = 1; cx.addEventListener('click', colDlgClose); }
    if (dm && !dm._b) { dm._b = 1; dm.addEventListener('click', function (e) { if (e.target === dm) colDlgClose(); }); }
    if (dn && !dn._b) { dn._b = 1; dn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); colDlgOk(); } }); }
  }
  // 表头拖动左右移动整列（拖到目标列左半边 = 放左侧，右半边 = 放右侧）
  function hdInit() {
    var thead = $('thead');
    if (!thead || thead._hd) return;
    thead._hd = 1;
    thead.addEventListener('dragstart', function (e) { e.preventDefault(); });
    thead.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      var t = e.target;
      if (t && t.closest && (t.closest('.cw-rs') || t.closest('.fbtn') || t.closest('input') || t.closest('button'))) return;
      var th = (t && t.closest) ? t.closest('th') : null;
      if (!th) return;
      var k = th.getAttribute('data-k');
      if (!k || k === '_chk' || k === '_no') return;
      HDRAG = { k: k, x0: e.clientX, on: false, th: th, over: null, side: '' };
    });
    document.addEventListener('mousemove', function (e) {
      var d = HDRAG;
      if (!d) return;
      if (!d.on) {
        if (Math.abs(e.clientX - d.x0) < 7) return;
        d.on = true;
        document.body.classList.add('hd-dragging');
        if (d.th.classList) d.th.classList.add('hd-drag');
      }
      if (e.preventDefault) e.preventDefault();
      var el = document.elementFromPoint(e.clientX, e.clientY);
      var th2 = (el && el.closest) ? el.closest('#thead th') : null;
      if (d.over && d.over !== th2 && d.over.classList) d.over.classList.remove('hd-over-l', 'hd-over-r');
      d.over = null; d.side = '';
      if (th2 && th2 !== d.th) {
        var r = th2.getBoundingClientRect();
        d.side = (e.clientX < r.left + r.width / 2) ? 'l' : 'r';
        if (th2.classList) th2.classList.add(d.side === 'l' ? 'hd-over-l' : 'hd-over-r');
        d.over = th2;
      }
    });
    document.addEventListener('mouseup', function () {
      var d = HDRAG;
      if (!d) return;
      HDRAG = null;
      document.body.classList.remove('hd-dragging');
      if (d.th && d.th.classList) d.th.classList.remove('hd-drag');
      if (!d.on || !d.over) { if (d.over && d.over.classList) d.over.classList.remove('hd-over-l', 'hd-over-r'); return; }
      var tk = d.over.getAttribute('data-k');
      d.over.classList.remove('hd-over-l', 'hd-over-r');
      if (tk && tk !== d.k) colMoveTo(d.k, tk, d.side === 'l');
    });
  }
  function csBind() {
    cmInit();
    hdInit();
    if ($('colSetBtn')) $('colSetBtn').addEventListener('click', csOpen);
    if ($('colSetClose')) $('colSetClose').addEventListener('click', csClose);
    if ($('csCancelBtn')) $('csCancelBtn').addEventListener('click', csClose);
    if ($('csSaveBtn')) $('csSaveBtn').addEventListener('click', csSavePanel);
    if ($('csResetBtn')) $('csResetBtn').addEventListener('click', csReset);
    if ($('csAddBtn')) $('csAddBtn').addEventListener('click', csAdd);
    cwBind();
    var mask = $('colSetMask');
    if (mask) mask.addEventListener('click', function (e) { if (e.target === mask) csClose(); });
    var box = $('colSetList');
    if (!box) return;
    box.addEventListener('click', function (e) {
      var row = e.target.closest ? e.target.closest('.cs-row') : null;
      if (!row || !csDraft) return;
      var k = row.dataset.k;
      if (e.target.dataset && e.target.dataset.mv) { csMove(k, e.target.dataset.mv); return; }
      if (e.target.dataset && e.target.dataset.del) { csDel(k); }
    });
    box.addEventListener('change', function (e) {
      var row = e.target.closest ? e.target.closest('.cs-row') : null;
      if (!row || !csDraft) return;
      if (!(e.target.dataset && e.target.dataset.vis)) return;
      var k = row.dataset.k, idx = csDraft.hidden.indexOf(k);
      if (e.target.checked) { if (idx >= 0) csDraft.hidden.splice(idx, 1); }
      else if (idx < 0) csDraft.hidden.push(k);
    });
    box.addEventListener('input', function (e) {
      var row = e.target.closest ? e.target.closest('.cs-row') : null;
      if (!row || !csDraft) return;
      if (!(e.target.dataset && e.target.dataset.t)) return;
      var k = row.dataset.k, v = (e.target.value || '').trim(), c = csLookup(k);
      if (!v || (c && v === c.t)) delete csDraft.rename[k];
      else csDraft.rename[k] = v.slice(0, 20);
    });
  }

  function boardLabel(b) {
    if (b === 'intake') return '📥 入仓';
    if (b === 'purchase') return '🛒 采购清单';
    return b === 'progress' ? '🏭 生产进度' : (b === 'ordered' ? '⚙️ 生产中' : '📦 库存');
  }
  function boardShort(b) {
    if (b === 'intake') return '入仓';
    if (b === 'purchase') return '采购清单';
    return b === 'progress' ? '生产进度' : (b === 'ordered' ? '生产中' : '库存');
  }
  function boardRowsOf(b) {
    var st = dataBoard(b);
    return items.filter(function (i) { return i.status === st; });
  }

  // ---------- 工具 ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/[,，\s]/g, '')); return isFinite(n) ? n : 0; }
  function fmtNum(n, d) { return n.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: d == null ? 2 : d }); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function toast(msg, ok) {
    var d = document.createElement('div');
    d.className = 'toast ' + (ok === false ? 'err' : 'ok');
    d.textContent = msg;
    $('toasts').appendChild(d);
    setTimeout(function () { d.remove(); }, 2800);
  }
  async function api(data) {
    var auth = KKAuth.getAuth();
    if (!auth || !auth.token) throw new Error('未登录');
    var r = await KKAuth.call(API, Object.assign({ token: auth.token }, data || {}));
    if (!r || !r.ok) throw new Error((r && r.msg) || '请求失败');
    return r;
  }
  function normDate(s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return '';
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      var d = new Date(1899, 11, 30);
      d.setDate(d.getDate() + Math.floor(parseFloat(s)));
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    var m = s.match(/^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    return s;
  }
  function statusLabel(st) { return st === 'ordered' ? '生产中' : (st === 'purchase' ? '采购清单' : '库存'); }
  function val(it, k) {
    if (!it) return '';
    var v;
    if (k === 'w_orig' || k === 'weight_orig') v = it.weight_orig || it.orig_weight;
    else if (k === 'w_now' || k === 'weight_now') v = it.weight_now || it.weight;
    else if (k === 'w_gross' || k === 'weight_gross') v = it.weight_gross;
    else if (k === 'amount_notax') v = it.amount_notax || it.total_amount;
    else if (k === 'price_notax') v = it.price_notax || it.unit_price;
    else if (k === 'spec') v = specOf(it);
    else if (k === 'proc') v = procCur(it);
    else if (k === 'bar') v = (procPct(it) == null ? '' : procPct(it) + '%');
    else v = it[k];
    return v == null ? '' : v;
  }
  // 规格：厚 × 宽 × 长
  function specOf(it) {
    var a = [String(it.thickness || '').trim(), String(it.width || '').trim(), String(it.length || '').trim()];
    return a.filter(function (x) { return x; }).join(' × ');
  }

  // ---------- 工序（链 + 当前进行到第几道）----------
  function flowOf(it) {
    var a = [];
    try { a = JSON.parse((it && it.process_flow) || '[]'); } catch (e) { a = []; }
    if (!Array.isArray(a)) a = [];
    return a.map(function (x) { return String(x).trim(); }).filter(function (x) { return x; });
  }
  function stepOf(it) { var n = parseInt((it && it.process_step) || '0', 10); return (isFinite(n) && n > 0) ? n : 0; }
  function procCur(it) { var f = flowOf(it), s = stepOf(it); return (s > 0 && s <= f.length) ? f[s - 1] : ''; }
  function procPct(it) {
    var f = flowOf(it);
    if (!f.length) return null;
    var s = stepOf(it);
    if (s <= 0) return 0;
    return Math.min(100, Math.round(s / f.length * 100));
  }
  function flowText(it) { var f = flowOf(it); return f.length ? f.join(' → ') : ''; }

  // ---------- 交期预警 ----------
  function dueInfo(it) {
    var d = String((it && it.due_date) || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { cls: '', txt: '', dot: '', tag: '' };
    if (String(it.ord_status || '') === '已交付') return { cls: 'due-ok', txt: d, dot: 'g', tag: '' };
    var t = todayStr();
    if (d < t) return { cls: 'due-over', txt: d, dot: 'r', tag: '已超期' };
    var diff = (new Date(d + 'T00:00:00') - new Date(t + 'T00:00:00')) / 86400000;
    if (diff <= 3) return { cls: 'due-soon', txt: d, dot: 'y', tag: diff <= 0 ? '今天到期' : (diff + ' 天内') };
    return { cls: 'due-ok', txt: d, dot: '', tag: '' };
  }

  // ---------- 变更轨迹 ----------
  function stLogArr(it, field) {
    var a = [];
    try { a = JSON.parse((it && it.status_log) || '[]'); } catch (e) { a = []; }
    if (!Array.isArray(a)) a = [];
    if (!field) return a;
    return a.filter(function (l) { return (l.field || 'status') === field; });
  }
  function stLogText(l) {
    var f = l.field || 'status';
    if (l.action === 'created') return '新建 → ' + (f === 'status' ? statusLabel(l.to) : (l.to || '—'));
    if (l.action === 'import') return '导入 → ' + (f === 'status' ? statusLabel(l.to) : (l.to || '—'));
    if (f === 'status') return statusLabel(l.from) + ' → ' + statusLabel(l.to);
    return (l.from || '未设置') + ' → ' + (l.to || '—');
  }
  function fieldLabel(f) { return f === 'inv_status' ? '库存状态' : (f === 'ord_status' ? '订单状态' : (f === 'pur_status' ? '采购状态' : '板块')); }
  function stLast(it, field) {
    var a = stLogArr(it, field);
    if (!a.length) return '';
    var l = a[a.length - 1];
    return String(l.at || '').slice(5, 16) + ' · ' + (l.by || '—');
  }
  function stTitle(it, field) {
    var a = stLogArr(it, field);
    if (!a.length) return '';
    return a.map(function (l) { return String(l.at || '') + '  ' + stLogText(l) + '  ｜ ' + (l.by || '—'); }).join('\n');
  }
  function lastUpdate(it) {
    var a = stLogArr(it);
    if (!a.length) return '';
    var l = a[a.length - 1];
    return String(l.at || '').slice(5, 16) + ' · ' + (l.by || '—');
  }

  // ---------- 筛选 + 搜索 ----------
  function fActive(k) {
    var f = colF[k];
    return !!(f && ((f.vals && f.vals.length) || f.min !== '' || f.max !== ''));
  }
  function filterCount() { return Object.keys(colF).filter(fActive).length; }
  function fval(it, k) { return board === 'intake' ? (it[k] == null ? '' : String(it[k])) : val(it, k); }
  function passesFilter(it) {
    var keys = Object.keys(colF);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], f = colF[k];
      if (!f) continue;
      var raw = String(fval(it, k));
      if (f.vals && f.vals.length) {
        var hit = f.vals.some(function (v) { return v === raw || (v === '（空白）' && raw === ''); });
        if (!hit) return false;
      }
      if (f.kind === 'date') {
        if (f.min && raw && raw < f.min) return false;
        if (f.max && raw && raw > f.max) return false;
      } else if (f.min !== '' || f.max !== '') {
        var n = num(raw);
        if (f.min !== '' && n < num(f.min)) return false;
        if (f.max !== '' && n > num(f.max)) return false;
      }
    }
    return true;
  }
  function hayOf(it) {
    var parts = colsAll().map(function (c) { return String(val(it, c.k)); });
    var s = parts.join(' ');
    return (s + ' ' + s.replace(/[,，\s]/g, '')).toLowerCase();
  }
  function passesKw(it) {
    if (!kw) return true;
    var hay = hayOf(it);
    var words = kw.split(/\s+/).filter(function (w) { return w; });
    return words.every(function (w) { return hay.indexOf(w) >= 0; });
  }
  function passesMy(it) {
    if (!myOnly) return true;
    return String(it.follower || '').trim() === myName;
  }
  function visibleRows() {
    var rows = boardRowsOf(board).filter(function (it) { return passesFilter(it) && passesKw(it) && passesMy(it); });
    if (sortKey && sortDir) {
      var desc = sortDir === 'desc';
      rows = rows.slice().sort(function (a, b) {
        var av = val(a, sortKey), bv = val(b, sortKey);
        var c = num(av) - num(bv);
        if (!num(av) && !num(bv)) c = String(av).localeCompare(String(bv), 'zh-CN');
        return desc ? -c : c;
      });
    }
    return rows;
  }

  // ---------- 渲染 ----------
  // ---------- v1.0.198 基础数据词典 ----------
  function hasDictCol(k) { return !!(dictAll.cols && Object.prototype.hasOwnProperty.call(dictAll.cols, k)); }
  function dictCols(k) { return (dictAll.cols && Array.isArray(dictAll.cols[k])) ? dictAll.cols[k] : []; }
  function dictExtra(k) { return (dictAll.extra && Array.isArray(dictAll.extra[k])) ? dictAll.extra[k] : []; }
  function dataVals(k) {
    var out = [];
    items.forEach(function (it) { var v = String(val(it, k) || '').trim(); if (v && out.indexOf(v) < 0) out.push(v); });
    return out;
  }
  // 候选 = 词典值（按词典顺序在前）+ 表格里已出现过的值
  // v1.0.238（用户规则）：产地「德龙」改名「象屿」，历史单据里存的是旧名，下拉展示时归一
  var ORIGIN_LEGACY_ALIAS = { '德龙': '象屿', '德龙304': '象屿' };
  function normalizeOriginVal(v) {
    var s = String(v == null ? '' : v).trim();
    return ORIGIN_LEGACY_ALIAS[s] || s;
  }
  // v1.0.241 性能优化：combinedVals 结果按「字典版本 + 数据版本」缓存。
  // 原来每渲染一个字典单元格就要遍历全部 items 去重（O(n²)），
  // 1000 条数据 × 500 行 × 8 个字典列 = 4000 次全表扫描，进入编辑模式要等数百毫秒。
  var _cvCache = {};
  function invalidateCombinedVals() { _cvCache = {}; }
  function combinedVals(k) {
    if (_cvCache[k]) return _cvCache[k];
    var out = dictCols(k).slice();
    dataVals(k).forEach(function (v) { if (out.indexOf(v) < 0) out.push(v); });
    // v1.0.238：产地统一归一，历史单据里的「德龙」并入「象屿」，避免下拉重复出现旧名
    if (k === 'origin') {
      var seen = {};
      out = out.map(normalizeOriginVal).filter(function (v) { if (!v || seen[v]) return false; seen[v] = 1; return true; });
    }
    _cvCache[k] = out;
    return out;
  }
  async function loadDict() {
    try {
      var r = await api({ action: 'dictget' });
      if (r && r.dict) { dictAll = r.dict; if (!dictAll.cols) dictAll.cols = {}; if (!dictAll.extra) dictAll.extra = {}; }
      invalidateCombinedVals();   // v1.0.241 词典变了，缓存失效
      if (r && r.label) dictLabel = r.label;
      if (r && r.defaults) dictDef = r.defaults;
    } catch (e) { /* 词典拉取失败不影响主流程 */ }
    refreshDatalists();
    fillStatusSelects();
  }
  function fillStatusSelects() {
    [['f_invStatus', 'inv_status'], ['f_ordStatus', 'ord_status']].forEach(function (p) {
      var el = $(p[0]);
      if (!el) return;
      var cur = el.value;
      var vals = combinedVals(p[1]);
      el.innerHTML = '<option value="">\u2014</option>' + vals.map(function (v) {
        return '<option value="' + esc(v) + '">' + esc(v) + '</option>';
      }).join('');
      if (cur) el.value = cur;
    });
  }
  function refreshDatalists() {
    var fill = function (id, arr) { var el = $(id); if (el) el.innerHTML = arr.map(function (v) { return '<option value="' + esc(v) + '"></option>'; }).join(''); };
    fill('dl_warehouse', combinedVals('warehouse'));
    fill('dl_grade', combinedVals('grade'));
    fill('dl_surface', combinedVals('surface'));
    fill('dl_filmStatus', combinedVals('film_status'));
    fill('dl_type', combinedVals('type'));
    fill('dl_origin', combinedVals('origin'));
    fill('dl_supplier', combinedVals('supplier'));
    fill('dl_prod', combinedVals('prod_status'));
    fill('dl_customer', combinedVals('customer'));
    fill('dl_follower', combinedVals('follower'));
  }
  // 单元格下拉面板（Excel 手感：点右下角箭头选值，也能手输/搜索）
  function closeDD() {
    var p = $('ddPanel');
    if (p) { p.classList.remove('show'); p.innerHTML = ''; }
    ddTarget = null; ddKey = ''; ddHit = []; ddIdx = -1;
  }
  function ddMark() {
    var box = $('ddPanel');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('.dditem'), function (el, i) { if (el.dataset.v !== undefined && i === ddIdx) el.classList.add('cur'); else el.classList.remove('cur'); });
    var c = box.querySelector('.dditem.cur');
    if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' });
  }
  function ddRenderList(q) {
    var vals = combinedVals(ddKey);
    var cur = ddTarget ? String(ddTarget.value || '') : '';
    var ql = String(q || '').trim().toLowerCase();
    ddHit = vals.filter(function (v) { return !ql || v.toLowerCase().indexOf(ql) >= 0; });
    ddIdx = ddHit.indexOf(cur);
    var list = $('ddList');
    if (list) {
      list.innerHTML = ddHit.length
        ? ddHit.map(function (v) { return '<div class="dditem' + (v === cur ? ' on' : '') + '" data-v="' + esc(v) + '">' + esc(v) + '</div>'; }).join('')
        : '<div class="dditem ddempty">词典里没有匹配值（可直接手输）</div>';
    }
    ddMark();
  }

  // ===== v1.0.240：状态选择浮层（替代每格 <select>，大幅降低 DOM 规模）=====
  var stPickerEl = null;
  function stPickerClose() {
    if (stPickerEl && stPickerEl.parentNode) stPickerEl.parentNode.removeChild(stPickerEl);
    stPickerEl = null;
  }
  function stPickerOpen(target) {
    stPickerClose();
    var k = target.getAttribute('data-k');
    var id = target.getAttribute('data-id');
    var col = (typeof cols !== 'undefined' ? cols : []).find(function (c) { return c.k === k; }) || {};
    var it = items.find(function (x) { return String(x.id) === String(id); });
    var cur = it ? String((mods[id] || {})[k] != null ? mods[id][k] : (it[k] || '')) : '';
    var vals = combinedVals(k);
    if (!vals.length) vals = col.enum || [];
    var box = document.createElement('div');
    box.className = 'stpicker';
    box.innerHTML = '<div class="stpicker-hd">选择状态</div><div class="stpicker-list">' +
      '<div class="stpicker-item' + (cur === '' ? ' on' : '') + '" data-v="">\u2014</div>' +
      vals.map(function (v) {
        return '<div class="stpicker-item' + (v === cur ? ' on' : '') + '" data-v="' + esc(v) + '">' + esc(v) + '</div>';
      }).join('') + '</div>';
    document.body.appendChild(box);
    var r = target.getBoundingClientRect();
    var bw = 200, bh = Math.min(window.innerHeight - 24, 380);
    var left = Math.min(r.left + window.scrollX, window.scrollX + window.innerWidth - bw - 12);
    var top = r.bottom + window.scrollY + 4;
    if (top + bh > window.scrollY + window.innerHeight - 12) top = Math.max(window.scrollY + 8, r.top + window.scrollY - bh - 4);
    box.style.left = left + 'px';
    box.style.top = top + 'px';
    box.style.width = bw + 'px';
    box.style.maxHeight = bh + 'px';
    stPickerEl = box;
    // v1.0.240 修复：用 mousedown 选中，避免与外部关闭监听冲突
    box.addEventListener('mousedown', function (ev) {
      ev.stopPropagation();
      var item = ev.target.closest ? ev.target.closest('.stpicker-item') : null;
      if (!item) return;
      ev.preventDefault();
      var v = item.getAttribute('data-v');
      document.removeEventListener('mousedown', stPickerOutside, true);
      stPickerClose();
      applyStPick(id, k, v, target);
    });
    setTimeout(function () {   // v1.0.240：延迟注册，避免与选中冲突
      document.addEventListener('mousedown', stPickerOutside, true);
      }, 120);
  }
  function stPickerOutside(ev) {
    if (stPickerEl && !stPickerEl.contains(ev.target)) {
      stPickerClose();
      document.removeEventListener('mousedown', stPickerOutside, true);
    }
  }
  // 把选中的值写回：编辑模式写 mods；非编辑模式直接走字段更新
  function applyStPick(id, k, v, target) {
    if (editMode) {
      var it = items.find(function (x) { return String(x.id) === String(id); });
      var orig = String(it ? val(it, k) : '').trim();
      mods[id] = mods[id] || {};
      if (String(v) === orig) delete mods[id][k]; else mods[id][k] = v;
      if (!Object.keys(mods[id]).length) delete mods[id];
      var dirty = !!(mods[id] && mods[id][k] != null);
      if (target && target.classList) {
        target.textContent = v ? v : '\u2014';
        if (dirty) target.classList.add('dirty'); else target.classList.remove('dirty');
        if (k === 'pur_status') {
          target.classList.remove('bought', 'todo');
          if (v === '已买') target.classList.add('bought'); else if (v) target.classList.add('todo');
        }
      }
      syncBar();
    } else {
      // v1.0.240：先本地更新单元格，再异步提交后端；成功不重载整表（避免闪烁与卡顿）
      if (target && target.classList) {
        target.textContent = v ? v : '\u2014';
      }
      (async function () {
        try {
          await api({ action: 'setfield', id: parseInt(id, 10), field: k, value: v });
          var it2 = items.find(function (x) { return String(x.id) === String(id); });
          if (it2) it2[k] = v;
          toast(fieldLabel(k) + '已更新为「' + (v || '—') + '」');
        } catch (err) {
          toast(err.message, false);
          if (target && target.classList) {
            var it3 = items.find(function (x) { return String(x.id) === String(id); });
            target.textContent = it3 && it3[k] ? String(it3[k]) : '\u2014';
          }
        }
      })();
    }
  }
  function ddApply(v) {
    if (!ddTarget) return;
    ddTarget.value = v;
    ddTarget.dispatchEvent(new Event('input', { bubbles: true }));
    closeDD();
  }
  function ddKeyNav(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (ddIdx < ddHit.length - 1) ddIdx++; ddMark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (ddIdx > 0) ddIdx--; ddMark(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (ddIdx >= 0 && ddHit[ddIdx] != null) ddApply(ddHit[ddIdx]); }
    else if (e.key === 'Escape') { e.preventDefault(); closeDD(); }
  }
  function openDD(btn) {
    var wrap = btn.closest ? btn.closest('.cell-dd') : null;
    var inp = wrap ? wrap.querySelector('input.cellin') : null;
    if (!inp) return;
    var k = inp.dataset.k;
    if (!combinedVals(k).length) { toast('「' + (dictLabel[k] || k) + '」还没有候选值，可点「📚 数据词典」添加', false); return; }
    var box = $('ddPanel');
    box.dataset.k = k;
    box.innerHTML = '<div class="dds"><input id="ddSearch" placeholder="在词典里搜索…" autocomplete="off"></div>' +
      '<div class="ddlist" id="ddList"></div>' +
      '<div class="ddfoot"><span id="ddCnt"></span><span style="flex:1"></span>' +
      '<button data-dd-act="clear">清空</button><button data-dd-act="dict">📚 词典</button></div>';
    ddTarget = inp; ddKey = k;
    ddRenderList('');
    var cnt = $('ddCnt');
    if (cnt) cnt.textContent = combinedVals(k).length + ' 个候选';
    var card = $('tblCard').getBoundingClientRect();
    var r = inp.getBoundingClientRect();
    var left = r.left - card.left + $('tblCard').scrollLeft;
    var top = r.bottom - card.top + $('tblCard').scrollTop + 2;
    box.style.left = Math.max(6, Math.min(left, Math.max(6, $('tblCard').clientWidth - 262))) + 'px';
    box.style.top = top + 'px';
    box.classList.add('show');
    var si = $('ddSearch');
    if (si) {
      si.addEventListener('input', function () { ddRenderList(this.value); });
      si.addEventListener('keydown', ddKeyNav);
      si.focus();
    }
  }
  // 词典维护弹窗
  function dictCatList() {
    var out = [];
    Object.keys(dictAll.cols || {}).forEach(function (k) { out.push({ key: k, label: dictLabel[k] || k, kind: 'col' }); });
    Object.keys(dictAll.extra || {}).forEach(function (k) { out.push({ key: k, label: k, kind: 'extra' }); });
    return out;
  }
  function curDictArr() { return dictCatKind === 'col' ? dictCols(dictCat) : dictExtra(dictCat); }
  function renderDictSide() {
    var cats = dictCatList();
    var row = function (c) {
      var n = (c.kind === 'col' ? dictCols(c.key) : dictExtra(c.key)).length;
      return '<div class="dict-cat' + (c.key === dictCat && c.kind === dictCatKind ? ' on' : '') + '" data-cat="' + esc(c.key) + '" data-kind="' + c.kind + '">' + esc(c.label) + '<span class="cn">' + n + ' 项</span></div>';
    };
    $('dictSide').innerHTML = '<div class="dict-cat-head">表格列（单元格可下拉）</div>' +
      cats.filter(function (c) { return c.kind === 'col'; }).map(row).join('') +
      '<div class="dict-cat-head">预留类别（系统暂无对应列）</div>' +
      cats.filter(function (c) { return c.kind === 'extra'; }).map(row).join('');
  }
  function fillDictText() {
    var label = dictCatKind === 'col' ? (dictLabel[dictCat] || dictCat) : dictCat;
    $('dictTitle').textContent = label + (dictCatKind === 'extra' ? '（预留类别）' : '');
    var arr = curDictArr();
    $('dictText').value = arr.join('\n');
    $('dictCount').textContent = arr.length + ' 个候选值（一行一个）';
  }
  function readDictText() {
    var arr = $('dictText').value.split('\n').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
    var uniq = [];
    arr.forEach(function (v) { if (uniq.indexOf(v) < 0) uniq.push(v); });
    if (dictCatKind === 'col') dictAll.cols[dictCat] = uniq; else dictAll.extra[dictCat] = uniq;
    return uniq;
  }
  function openDict() {
    if (!dictCat) { var first = dictCatList()[0]; dictCat = first ? first.key : ''; dictCatKind = first ? first.kind : 'col'; }
    $('dictMask').classList.add('show');
    renderDictSide();
    fillDictText();
  }
  async function saveDict() {
    readDictText();
    try {
      var r = await api({ action: 'dictset', dict: dictAll });
      $('dictMask').classList.remove('show');
      toast('词典已保存（列词典 ' + r.colItems + ' 项 / 预留类别 ' + r.extraItems + ' 项）');
      await loadDict();
      render();
    } catch (e) { toast(e.message, false); }
  }

  function renderStats() {
    var np = items.filter(function (i) { return i.status === 'purchase'; });
    var npTodo = np.filter(function (i) { return String(i.pur_status || '') !== '已买'; }).length;
    if ($('nPur')) $('nPur').textContent = npTodo;
    if ($('nPurMini')) $('nPurMini').textContent = '未买 ' + npTodo + ' / 共 ' + np.length;
    if (board === 'purchase' && purSheet !== 'list') {
      var sp = puSum();
      $('nInv').textContent = items.filter(function (i) { return i.status === 'inventory'; }).length;
      $('nOrd').textContent = items.filter(function (i) { return i.status === 'ordered'; }).length;
      $('nPg').textContent = items.filter(function (i) { return i.status === 'ordered'; }).length;
      $('nAll').textContent = items.length;
      $('sumLine').innerHTML = '<b>🛒 采购需求录入（Sheet1）</b>：已填 <b>' + sp.n + '</b> 行 · <b>' + fmtNum(sp.cnt, 0) +
        '</b> 卷/张 · 需求 <b>' + fmtNum(sp.kg / 1000, 3) + '</b> 吨（' + fmtNum(sp.kg, 0) + ' KG）' +
        '<span style="color:#64748b">　（提交后进 Sheet2 采购清单，采购状态默认「未买」）</span>';
      return;
    }
    if (board === 'intake') {
      var s0 = inSum();
      if ($('nIn')) $('nIn').textContent = s0.n;
      var n1 = items.filter(function (i) { return i.status === 'inventory'; }).length;
      var n2 = items.filter(function (i) { return i.status === 'ordered'; }).length;
      $('nInv').textContent = n1;
      $('nOrd').textContent = n2;
      $('nPg').textContent = n2;
      $('nAll').textContent = items.length;
      $('sumLine').innerHTML = '<b>📥 入仓录入</b>：已填 <b>' + s0.n + '</b> 行 · <b>' + fmtNum(s0.cnt, 0) + '</b> 卷/张 · 合计 <b>' +
        fmtNum(s0.kg / 1000, 3) + '</b> 吨（' + fmtNum(s0.kg, 0) + ' KG） · 不含税金额 <b>' + fmtNum(s0.amt, 2) + '</b> 元' +
        '<span style="color:#64748b">　（筛选只影响显示，一键入仓提交全部已填行）</span>';
      return;
    }
    var inv = items.filter(function (i) { return i.status === 'inventory'; });
    var ord = items.filter(function (i) { return i.status === 'ordered'; });
    $('nInv').textContent = inv.length;
    $('nOrd').textContent = ord.length;
    $('nPg').textContent = ord.length;
    $('nAll').textContent = items.length;
    if (board === 'purchase') {
      var r0 = visibleRows();
      var cnt0 = 0, kg0 = 0;
      r0.forEach(function (it) { cnt0 += num(val(it, 'count')); kg0 += num(val(it, 'w_orig')); });
      var todo0 = r0.filter(function (i) { return String(i.pur_status || '') !== '已买'; }).length;
      $('sumLine').innerHTML = '<b>🛒 采购清单</b>：共 <b>' + r0.length + '</b> 条 · <b style="color:#b45309">未买 ' + todo0 +
        '</b> · <b style="color:#047857">已买 ' + (r0.length - todo0) + '</b> · <b>' + fmtNum(cnt0, 0) + '</b> 卷/张 · 需求 <b>' +
        fmtNum(kg0 / 1000, 3) + '</b> 吨<span style="color:#64748b">　（点「采购状态」下拉直接切 未买/已买；未买行左侧橘色标）</span>';
      return;
    }
    var rows = visibleRows();
    var sumCount = 0, sumKg = 0, sumAmt = 0;
    rows.forEach(function (it) {
      sumCount += num(val(it, 'count'));
      sumKg += num(val(it, 'w_now')) || num(val(it, 'w_orig'));
      sumAmt += num(val(it, 'amount_notax'));
    });
    var all = boardRowsOf(board);
    var extra = (rows.length !== all.length || filterCount() || myOnly) ? '（已筛选 ' + rows.length + '/' + all.length + ' 条）' : '';
    var due = ord.filter(function (i) {
      var d = dueInfo(i);
      return d.tag === '已超期';
    }).length;
    var soon = ord.filter(function (i) { return dueInfo(i).dot === 'y'; }).length;
    var warn = (board !== 'inventory') && (due || soon)
      ? ' · 交期预警：<b style="color:#b91c1c">' + due + '</b> 条已超期 / <b style="color:#b45309">' + soon + '</b> 条临近'
      : '';
    $('sumLine').innerHTML = '<b>' + boardLabel(board) + '</b> 板块：共 <b>' + all.length + '</b> 条记录' + extra +
      ' · <b>' + fmtNum(sumCount, 0) + '</b> 卷/张 · 合计 <b>' + fmtNum(sumKg / 1000, 3) + '</b> 吨（' + fmtNum(sumKg, 0) + ' KG） · 不含税金额合计 <b>' + fmtNum(sumAmt, 2) + '</b> 元' + warn;
  }

  // ---------- v1.0.199 入仓录入 ----------
  // v1.0.203 日期列有默认值（当天），判定「这一行是否已填」时忽略日期，避免空行被当成数据
  var IN_KEYS_DATA = IN_KEYS.filter(function (k) { return k !== 'purchase_date' && k !== 'warehouse_date'; });
  function inHas(r) {
    for (var i = 0; i < IN_KEYS_DATA.length; i++) { var v = String(r[IN_KEYS_DATA[i]] == null ? '' : r[IN_KEYS_DATA[i]]).trim(); if (v) return true; }
    return false;
  }
  function inValid(r) {
    return ['code', 'grade', 'supplier', 'warehouse', 'contract_no', 'warehouse_date', 'customer'].some(function (k) {
      return String(r[k] == null ? '' : r[k]).trim();
    });
  }
  // v1.0.203 空白行的采购日期 / 进仓日期默认当天，省掉手输
  function inBlank() { return { _r: ++inSeq, purchase_date: todayStr(), warehouse_date: todayStr() }; }
  function initInRows(n) {
    if (inRows.length) return;
    for (var i = 0; i < (n || IN_MIN); i++) inRows.push(inBlank());
  }
  function inRowHtml(r) {
    return '<tr data-r="' + r._r + '" class="inrow">' + '<td class="in-no">' + r._r + '</td>' +
      COL_IN.map(function (c) { return '<td' + (c.num ? ' class="num-r"' : '') + '>' + inCellHtml(r, c) + '</td>'; }).join('') + '</tr>';
  }
  function inPh(c) {
    if (c.kind === 'date') return todayStr();
    if (c.k === 'thickness') return '0.63';
    if (c.k === 'width') return '1219';
    if (c.k === 'length') return '如 C';
    if (c.k === 'count') return '1';
    return '';
  }
  // 录入表列宽（按字段给最小宽度，避免编号/日期被截断）
  function inW(c) {
    if (c.k === 'note') return 150;
    if (c.k === 'code' || c.k === 'contract_no') return 96;
    if (c.kind === 'date') return 92;
    if (c.k === 'warehouse' || c.k === 'customer' || c.k === 'supplier') return 96;
    if (c.k === 'grade' || c.k === 'surface' || c.k === 'origin') return 82;
    if (c.k === 'prod_status' || c.k === 'type') return 70;
    if (c.k === 'length') return 62;
    if (c.kind === 'num') return 74;
    return 0;
  }
  function inCellHtml(r, c) {
    var v = r[c.k] == null ? '' : r[c.k];
    var w = inW(c);
    var inp = '<input class="cellin" data-r="' + r._r + '" data-k="' + c.k + '" value="' + esc(v) + '" placeholder="' + esc(inPh(c)) + '"' + (w ? ' style="min-width:' + w + 'px"' : '') + '>';
    if (hasDictCol(c.k) && combinedVals(c.k).length) return '<div class="cell-dd">' + inp + '<button class="ddbtn" data-dd="' + c.k + '" tabindex="-1" title="从词典选择">▼</button></div>';
    return inp;
  }
  function inAdd(n) {
    var added = [];
    for (var i = 0; i < (n || 10); i++) { var r = inBlank(); inRows.push(r); added.push(r); }
    if (board !== 'intake' || filterCount()) { renderStats(); return; }
    var tb = $('tbody');
    if (!tb || tb.querySelector('td.empty')) { render(); return; }
    added.forEach(function (r) { tb.insertAdjacentHTML('beforeend', inRowHtml(r)); });
    renderStats();
  }
  function inVisible() {
    var rows = inRows.filter(function (r) { return !filterCount() || passesFilter(r); });
    if (sortKey && sortDir) {
      var desc = sortDir === 'desc';
      rows = rows.slice().sort(function (a, b) {
        var av = a[sortKey] == null ? '' : a[sortKey], bv = b[sortKey] == null ? '' : b[sortKey];
        var c = num(av) - num(bv);
        if (!num(av) && !num(bv)) c = String(av).localeCompare(String(bv), 'zh-CN');
        return desc ? -c : c;
      });
    }
    return rows;
  }
  // v1.0.203 录入表行号重排（导入/追加后保持 1..n 连续，粘贴定位才准）
  function inRenumber() {
    inRows.forEach(function (r, i) { r._r = i + 1; });
    inSeq = inRows.length;
  }
  // v1.0.203 把导入解析出来的行灌进入仓录入表格（不写库）—— 用户补充数据后再点「一键入仓」
  function impToIntake() {
    var filled = inRows.filter(inHas);
    var add = impRows.map(function (it) {
      var r = { _r: 0 };
      IN_MAP.forEach(function (p) { r[p[0]] = String(it[p[1]] == null ? '' : it[p[1]]).trim(); });
      r.purchase_date = normDate(r.purchase_date) || todayStr();
      r.warehouse_date = normDate(r.warehouse_date) || todayStr();
      r.due_date = normDate(r.due_date);
      return r;
    });
    inRows = filled.concat(add);
    notaxApply(inRows);
    for (var i = 0; i < IN_MIN; i++) inRows.push(inBlank());
    inRenumber();
    colF = {}; sortKey = ''; sortDir = ''; closeFPanel();
    if (board !== 'intake') board = 'intake';
    render();
    toast('已把 ' + add.length + ' 条放进入仓表格 —— 核对/补充后点「📥 一键入仓」再进库存');
  }
  // v1.0.217 采购需求导入：同样先进录入表，不直接写库
  function impToPur() {
    var filled = puRows.filter(puHas);
    var add = impRows.map(function (it) {
      var r = { _r: 0 };
      PU_MAP.forEach(function (p) {
        var v = it[p[1]];
        if (v == null || v === '') v = it[p[0]];
        r[p[0]] = String(v == null ? '' : v).trim();
      });
      r.purchase_date = normDate(r.purchase_date) || todayStr();
      r.due_date = normDate(r.due_date);
      return r;
    });
    puRows = filled.concat(add);
    for (var i = 0; i < PU_MIN; i++) puRows.push(puBlank());
    puRenumber();
    colF = {}; sortKey = ''; sortDir = ''; closeFPanel();
    board = 'purchase';
    purSheet = 'req';
    render();
    toast('已把 ' + add.length + ' 条放进采购需求表格 —— 核对/补充后点「🛒 提交采购需求」');
  }

  function inSum() {
    var o = { n: 0, cnt: 0, kg: 0, amt: 0 };
    inRows.forEach(function (r) {
      if (!inHas(r)) return;
      o.n++;
      o.cnt += num(r.count);
      o.kg += num(r.w_now) || num(r.w_orig);
      o.amt += num(r.amount_notax);
    });
    return o;
  }
  function renderIntake() {
    renderThead();
    renderStats();
    syncBar();
    var t = document.querySelector('table.tk');
    if (t) { t.className = 'tk inin'; t.style.minWidth = (COL_IN.length * 92 + 46) + 'px'; }
    cwApply(); hsbSoon();
    if ($('trackCard')) { $('trackCard').className = 'track'; $('trackCard').innerHTML = ''; }
    var rows = inVisible();
    if (!rows.length) {
      $('tbody').innerHTML = '<tr><td colspan="' + (COL_IN.length + 1) + '" class="empty">' +
        (filterCount() ? '当前筛选没有匹配的行 —— 点列头 ▼ 可以清除筛选' : '点「＋ 加 10 行」开始录入，或直接从 Excel 复制后粘贴进来') + '</td></tr>';
      return;
    }
    $('tbody').innerHTML = rows.map(inRowHtml).join('');
  }
  function inPaste(e) {
    if (board !== 'intake') return;
    var cd = e.clipboardData || window.clipboardData;
    if (!cd) return;
    var txt = cd.getData('text') || '';
    if (!txt || (txt.indexOf('\t') < 0 && txt.indexOf('\n') < 0)) return;
    e.preventDefault();
    var aoa = txt.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim() !== ''; })
      .map(function (l) { return l.split('\t').map(function (x) { return x.trim(); }); });
    var el = e.target;
    var c0 = (el && el.dataset && el.dataset.k) ? IN_KEYS.indexOf(el.dataset.k) : 0;
    if (c0 < 0) c0 = 0;
    var r0 = (el && el.dataset && el.dataset.r) ? (parseInt(el.dataset.r, 10) - 1) : 0;
    if (!(r0 >= 0)) r0 = 0;
    while (inRows.length < r0 + aoa.length) inRows.push(inBlank());
    var cells = 0;
    aoa.forEach(function (arr, ri) {
      var row = inRows[r0 + ri];
      if (!row) return;
      arr.forEach(function (v, ci) {
        var k = IN_KEYS[c0 + ci];
        if (!k) return;
        row[k] = v;
        cells++;
      });
    });
    notaxApply(inRows);
    render();
    toast('已粘贴 ' + aoa.length + ' 行 · ' + cells + ' 格' + (filterCount() ? '（筛选中，部分行可能不显示）' : ''));
  }
  // ===== v1.0.211 分批提交 =====
  // 网关（CloudBase HTTP 访问服务）单次请求体上限约 100KB，实测 96KB 通过 / 128KB 被拒；
  // 1513 条入仓数据的 JSON 约 700KB，一次性提交必然被 413 拒绝 → 拆成多批串行提交。
  var BATCH_MAX_ROWS = 30;          // 每批最多条数（云函数是逐条写库，控制单次执行时长）
  var BATCH_MAX_BYTES = 40 * 1024;  // 每批请求体字节上限（网关约 100KB，留足余量）
  function byteLen(s) {
    try { return new TextEncoder().encode(s).length; } catch (e) { return s.length * 3; }
  }
  function splitBatches(items, srcs) {
    var out = [], cur = [], curs = [], cb = 0;
    for (var i = 0; i < items.length; i++) {
      var b = byteLen(JSON.stringify(items[i])) + 1;
      if (cur.length && (cur.length >= BATCH_MAX_ROWS || cb + b > BATCH_MAX_BYTES)) {
        out.push({ items: cur, src: curs }); cur = []; curs = []; cb = 0;
      }
      cur.push(items[i]);
      curs.push(srcs ? srcs[i] : null);
      cb += b;
    }
    if (cur.length) out.push({ items: cur, src: curs });
    return out;
  }

  async function doIntake() {
    var rows = inRows.filter(inHas);
    if (!rows.length) { toast('还没有填任何数据 —— 直接在表格里输入，或从 Excel 复制后粘贴', false); return; }
    var bad = [];
    rows.forEach(function (r) { if (!inValid(r)) bad.push(r._r); });
    if (bad.length) {
      toast('第 ' + bad.slice(0, 6).join('、') + (bad.length > 6 ? ' 等 ' + bad.length + ' 行' : ' 行') + ' 缺少关键字段：编号 / 钢种 / 供应商 / 仓库 / 合同号 / 进仓日期 / 客户名称 至少填一个', false);
      return;
    }
    var payload = rows.map(function (r) {
      var o = { status: 'inventory' };
      IN_MAP.forEach(function (p) { o[p[1]] = String(r[p[0]] == null ? '' : r[p[0]]).trim(); });
      o.purchaseDate = normDate(o.purchaseDate);
      o.warehouseDate = normDate(o.warehouseDate);
      o.dueDate = normDate(o.dueDate);
      return o;
    });
    notaxApply(payload);

    var groups = splitBatches(payload, rows);
    var btn = $('inGoBtn');
    if (btn) { btn.disabled = true; btn.textContent = '入仓中 0/' + rows.length; }
    if (groups.length > 1) toast('数据较多（' + rows.length + ' 条），正在分 ' + groups.length + ' 批提交，请勿关闭页面');

    var done = 0, skipped = 0, failAt = -1, emsg = '';
    for (var gi = 0; gi < groups.length; gi++) {
      var okk = false;
      for (var at = 0; at < 3 && !okk; at++) {
        try {
          var rr = await api({ action: 'import', rows: groups[gi].items });
          done += (rr.imported || 0); skipped += (rr.skipped || 0); okk = true;
        } catch (e) {
          emsg = (e && e.message) ? e.message : String(e);
          if (at < 2) await new Promise(function (res) { setTimeout(res, 900); });
        }
      }
      if (!okk) { failAt = gi; break; }
      if (btn) btn.textContent = '入仓中 ' + done + '/' + rows.length;
    }

    if (failAt < 0) {
      toast('已入仓 ' + done + ' 条' + (skipped ? '，跳过 ' + skipped + ' 条' : '') + ' → 已进库存板块');
      inRows = []; inSeq = 0;
      initInRows(IN_MIN);
      colF = {}; sortKey = ''; sortDir = ''; closeFPanel();
      await load();
      board = 'inventory';
      var st = Array.prototype.slice.call(document.querySelectorAll('.stat')).filter(function (x) { return x.dataset.st === 'inventory'; })[0];
      paintStats(st || null);
      render();
    } else {
      // 只清掉已经成功的批次，失败批次的数据留在录入表，避免让用户重新录一遍
      var rest = [];
      for (var k2 = failAt; k2 < groups.length; k2++) {
        (groups[k2].src || []).forEach(function (r0) { if (r0) rest.push(r0); });
      }
      var restN = rest.length;
      inRows = rest;
      for (var m2 = 0; m2 < IN_MIN; m2++) inRows.push(inBlank());
      inRows.forEach(function (r, i) { r._r = i + 1; });
      inSeq = inRows.length;
      render();
      toast('已入仓 ' + done + ' 条；剩余 ' + restN + ' 条没提交成功（' + emsg + '），已经留在录入表里，请再点一次「一键入仓」', false);
    }
    if (btn) { btn.disabled = false; btn.textContent = IN_GO_LABEL; }
  }

  // ================= v1.0.217 采购：Sheet1 录入表 / Sheet2 清单 =================
  function puHas(r) {
    for (var i = 0; i < PU_KEYS.length; i++) {
      var k = PU_KEYS[i];
      if (k === 'purchase_date' || k === 'due_date') continue;
      if (String(r[k] == null ? '' : r[k]).trim()) return true;
    }
    return false;
  }
  // 提交校验：至少要能看懂「要买什么」
  function puValid(r) {
    return ['grade', 'surface', 'thickness', 'width', 'code', 'supplier', 'origin', 'customer', 'note', 'count'].some(function (k) {
      return String(r[k] == null ? '' : r[k]).trim();
    });
  }
  function puBlank() { return { _r: ++puSeq, purchase_date: todayStr() }; }
  function initPuRows(n) {
    if (puRows.length) return;
    for (var i = 0; i < (n || PU_MIN); i++) puRows.push(puBlank());
  }
  function puRenumber() { puRows.forEach(function (r, i) { r._r = i + 1; }); puSeq = puRows.length; }
  function puPh(c) {
    if (c.kind === 'date') return '如 2026-09-20';
    if (c.k === 'thickness') return '0.63';
    if (c.k === 'width') return '1219';
    if (c.k === 'length') return '如 C';
    if (c.k === 'count') return '1';
    return '';
  }
  function puCellHtml(r, c) {
    var v = r[c.k] == null ? '' : r[c.k];
    var w = inW(c);
    var inp = '<input class="cellin" data-r="' + r._r + '" data-k="' + c.k + '" value="' + esc(v) + '" placeholder="' + esc(puPh(c)) + '"' + (w ? ' style="min-width:' + w + 'px"' : '') + '>';
    if (hasDictCol(c.k) && combinedVals(c.k).length) return '<div class="cell-dd">' + inp + '<button class="ddbtn" data-dd="' + c.k + '" tabindex="-1" title="从词典选择">▼</button></div>';
    return inp;
  }
  function puRowHtml(r) {
    return '<tr data-r="' + r._r + '" class="inrow">' + '<td class="in-no">' + r._r + '</td>' +
      COL_PUR_IN.map(function (c) { return '<td' + (c.num ? ' class="num-r"' : '') + '>' + puCellHtml(r, c) + '</td>'; }).join('') + '</tr>';
  }
  function puAdd(n) {
    var added = [];
    for (var i = 0; i < (n || 10); i++) { var r = puBlank(); puRows.push(r); added.push(r); }
    if (board !== 'purchase' || purSheet !== 'req' || filterCount()) { renderStats(); return; }
    var tb = $('tbody');
    if (!tb || tb.querySelector('td.empty')) { render(); return; }
    added.forEach(function (r) { tb.insertAdjacentHTML('beforeend', puRowHtml(r)); });
    renderStats(); syncBar();
  }
  function puVisible() {
    var rows = puRows.filter(function (r) { return !filterCount() || passesFilter(r); });
    if (sortKey && sortDir) {
      var desc = sortDir === 'desc';
      rows = rows.slice().sort(function (a, b) {
        var av = a[sortKey] == null ? '' : a[sortKey], bv = b[sortKey] == null ? '' : b[sortKey];
        var c = num(av) - num(bv);
        if (!num(av) && !num(bv)) c = String(av).localeCompare(String(bv), 'zh-CN');
        return desc ? -c : c;
      });
    }
    return rows;
  }
  function puSum() {
    var o = { n: 0, cnt: 0, kg: 0 };
    puRows.forEach(function (r) {
      if (!puHas(r)) return;
      o.n++;
      o.cnt += num(r.count);
      o.kg += num(r.w_orig);
    });
    return o;
  }
  function renderPurReq() {
    renderThead();
    renderStats();
    syncBar();
    var t = document.querySelector('table.tk');
    if (t) { t.className = 'tk inin'; t.style.minWidth = (COL_PUR_IN.length * 96 + 46) + 'px'; }
    cwApply(); hsbSoon();
    if ($('trackCard')) { $('trackCard').className = 'track'; $('trackCard').innerHTML = ''; }
    var rows = puVisible();
    if (!rows.length) {
      $('tbody').innerHTML = '<tr><td colspan="' + (COL_PUR_IN.length + 1) + '" class="empty">' +
        (filterCount() ? '当前筛选没有匹配的行 —— 点列头 ▼ 可以清除筛选' : '点「＋ 加 10 行」开始录采购需求，或直接从 Excel 复制后粘贴进来') + '</td></tr>';
      return;
    }
    $('tbody').innerHTML = rows.map(puRowHtml).join('');
  }
  function puPaste(e) {
    var cd = e.clipboardData || window.clipboardData;
    if (!cd) return;
    var txt = cd.getData('text') || '';
    if (!txt || (txt.indexOf('\t') < 0 && txt.indexOf('\n') < 0)) return;
    e.preventDefault();
    var aoa = txt.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim() !== ''; })
      .map(function (l) { return l.split('\t').map(function (x) { return x.trim(); }); });
    var el = e.target;
    var c0 = (el && el.dataset && el.dataset.k) ? PU_KEYS.indexOf(el.dataset.k) : 0;
    if (c0 < 0) c0 = 0;
    var r0 = (el && el.dataset && el.dataset.r) ? (parseInt(el.dataset.r, 10) - 1) : 0;
    if (!(r0 >= 0)) r0 = 0;
    while (puRows.length < r0 + aoa.length) puRows.push(puBlank());
    var cells = 0;
    aoa.forEach(function (arr, ri) {
      var row = puRows[r0 + ri];
      if (!row) return;
      arr.forEach(function (v, ci) {
        var k = PU_KEYS[c0 + ci];
        if (!k) return;
        row[k] = v;
        cells++;
      });
    });
    while (puRows.length < r0 + aoa.length + 6) puRows.push(puBlank());
    puRenumber();
    render();
    toast('已粘贴 ' + aoa.length + ' 行 · ' + cells + ' 格' + (filterCount() ? '（筛选中，部分行可能不显示）' : ''));
  }
  async function doPurSubmit() {
    var rows = puRows.filter(puHas);
    if (!rows.length) { toast('还没有填任何采购需求 —— 直接在表格里输入，或从 Excel 复制后粘贴', false); return; }
    var bad = [];
    rows.forEach(function (r) { if (!puValid(r)) bad.push(r._r); });
    if (bad.length) {
      toast('第 ' + bad.slice(0, 6).join('、') + (bad.length > 6 ? ' 等 ' + bad.length + ' 行' : ' 行') +
        ' 看不出要买什么：钢种 / 表面 / 厚度 / 宽度 / 编号 / 供应商 / 产地 / 客户 / 备注 至少填一个', false);
      return;
    }
    var payload = rows.map(function (r) {
      var o = { status: 'purchase', pur_status: '未买' };
      PU_MAP.forEach(function (p) { o[p[1]] = String(r[p[0]] == null ? '' : r[p[0]]).trim(); });
      o.purchaseDate = normDate(o.purchaseDate);
      o.dueDate = normDate(o.dueDate);
      o.pur_status = '未买';
      o.follower = o.follower || myName;
      return o;
    });
    var groups = splitBatches(payload, rows);
    var btn = $('puGoBtn');
    if (btn) { btn.disabled = true; btn.textContent = '提交中 0/' + rows.length; }
    if (groups.length > 1) toast('数据较多（' + rows.length + ' 条），正在分 ' + groups.length + ' 批提交，请勿关闭页面');
    var done = 0, skipped = 0, failAt = -1, emsg = '';
    for (var gi = 0; gi < groups.length; gi++) {
      var okk = false;
      for (var at = 0; at < 3 && !okk; at++) {
        try {
          var rr = await api({ action: 'import', rows: groups[gi].items });
          done += (rr.imported || 0); skipped += (rr.skipped || 0); okk = true;
        } catch (e) {
          emsg = (e && e.message) ? e.message : String(e);
          if (at < 2) await new Promise(function (res) { setTimeout(res, 900); });
        }
      }
      if (!okk) { failAt = gi; break; }
      if (btn) btn.textContent = '提交中 ' + done + '/' + rows.length;
    }
    if (failAt < 0) {
      toast('已提交 ' + done + ' 条采购需求' + (skipped ? '，跳过 ' + skipped + ' 条' : '') + ' → 已进 Sheet2 采购清单（未买）');
      puRows = []; puSeq = 0;
      initPuRows(PU_MIN);
      colF = {}; sortKey = ''; sortDir = ''; closeFPanel();
      await load();
      purSheet = 'list';
      var st = Array.prototype.slice.call(document.querySelectorAll('.stat')).filter(function (x) { return x.dataset.st === 'purchase'; })[0];
      paintStats(st || null);
      render();
    } else {
      var rest = [];
      for (var k2 = failAt; k2 < groups.length; k2++) {
        (groups[k2].src || []).forEach(function (r0) { if (r0) rest.push(r0); });
      }
      var restN = rest.length;
      puRows = rest;
      for (var m2 = 0; m2 < PU_MIN; m2++) puRows.push(puBlank());
      puRenumber();
      render();
      toast('已提交 ' + done + ' 条；剩余 ' + restN + ' 条没提交成功（' + emsg + '），已留在录入表，请再点一次「提交采购需求」', false);
    }
    if (btn) { btn.disabled = false; btn.textContent = PU_GO_LABEL; }
  }
  // 采购清单 → 入仓录入：买好的货直接带进 Sheet1（免重复录入）
  function puToIntake() {
    var ids = pickIds();
    if (!ids.length && selId != null) ids = [selId];
    if (!ids.length) { toast('请先勾选要入仓的采购行（或点一行选中后再点）', false); return; }
    var src = items.filter(function (i) { return ids.indexOf(i.id) >= 0; });
    if (!src.length) { toast('没找到对应记录', false); return; }
    var filled = inRows.filter(inHas);
    var add = src.map(function (it) {
      var r = { _r: 0 };
      IN_MAP.forEach(function (p) {
        var v = it[p[1]];
        if (v == null || v === '') v = it[p[0]];
        r[p[0]] = String(v == null ? '' : v).trim();
      });
      r.purchase_date = normDate(r.purchase_date) || todayStr();
      r.warehouse_date = normDate(r.warehouse_date) || todayStr();
      return r;
    });
    inRows = filled.concat(add);
    notaxApply(inRows);
    for (var i = 0; i < IN_MIN; i++) inRows.push(inBlank());
    inRenumber();
    colF = {}; sortKey = ''; sortDir = ''; closeFPanel();
    picks = {}; selId = null;
    board = 'intake';
    var st = Array.prototype.slice.call(document.querySelectorAll('.stat')).filter(function (x) { return x.dataset.st === 'intake'; })[0];
    paintStats(st || null);
    render();
    toast('已把 ' + add.length + ' 条带进入仓录入表 —— 核对/补充后点「📥 一键入仓」');
  }
  async function puMark(status) {
    var ids = pickIds();
    if (!ids.length && selId != null) ids = [selId];
    if (!ids.length) { toast('请先勾选行（或点一行选中后再点）', false); return; }
    try {
      await api({ action: 'batchset', ids: ids, fields: { pur_status: status } });
      toast('已把 ' + ids.length + ' 条标记为「' + status + '」');
      picks = {};
      await load();
      render();
    } catch (e) { toast(e.message, false); }
  }
  function setPurSheet(s) {
    purSheet = (s === 'list') ? 'list' : 'req';
    if (purSheet === 'req') initPuRows(PU_MIN);
    selId = null; picks = {}; colF = {}; sortKey = ''; sortDir = ''; editMode = false;
    closeFPanel();
    render();
    toast(purSheet === 'req' ? 'Sheet1 · 采购需求录入' : 'Sheet2 · 采购清单（采购员视角）');
  }

  function renderThead() {
    var isReq = board === 'purchase' && purSheet === 'req';
    var cols = board === 'intake' ? COL_IN : (isReq ? COL_PUR_IN : colsOf(board));
    $('thead').innerHTML = '<tr>' + ((board === 'intake' || isReq) ? '<th class="th-no" data-cw="_no" title="行号">' + cwRs() + '</th>' : '') + cols.map(function (c) {
      if (c.ck) return '<th class="th-ck" data-cw="_chk"><div class="th-in"><input type="checkbox" class="ckb" id="ckAll" title="全选本页"></div>' + cwRs() + '</th>';
      var cls = c.st ? 'th-st' : (c.num ? 'num-r' : '');
      if (c.wide) cls = (cls ? cls + ' ' : '') + 'wide';
      return '<th class="' + cls + '" data-k="' + c.k + '" data-cw="' + c.k + '"><div class="th-in"><span>' + esc(c.t) + '</span>' +
        '<button class="fbtn' + (fActive(c.k) ? ' on' : '') + '" data-fk="' + c.k + '" title="筛选 / 排序">▼</button></div>' + cwRs() + '</th>';
    }).join('') + '</tr>';
    var t = document.querySelector('table.tk');
    if (t) {
      if (board !== 'intake' && !isReq) t.className = 'tk';
      t.style.minWidth = cols.length > 18 ? (cols.length * 108) + 'px' : '';
    }
    var ca = $('ckAll');
    if (ca) ca.checked = false;
    cwApply(); hsbSoon();
  }

  // v1.0.240 性能优化：状态列不再为每个单元格渲染 <select>+全部<option>（500 行×20 列时可产生 5 万个 option，
  // 导致编辑模式下滚动严重卡顿）。改为轻量文本 + 点击后弹出浮层列表选择。
  function stSelect(it, c, inline) {
    var m = inline ? (mods[it.id] || {}) : {};
    var dirty = m[c.k] != null;
    var cur = dirty ? String(m[c.k]) : String(it[c.k] || '');
    var lg = stLast(it, c.k);
    var cls = (c.k === 'inv_status' ? 'inv' : (c.k === 'pur_status' ? ('pur ' + (cur === '已买' ? 'bought' : (cur ? 'todo' : ''))) : 'ord'));
    var attr = inline
      ? ('data-act="stpick" data-k="' + c.k + '" data-id="' + it.id + '"')
      : ('data-act="setf" data-f="' + c.k + '" data-id="' + it.id + '"');
    var shown = cur ? esc(cur) : '\u2014';
    return '<div class="st-cell">' +
      '<span class="stsel-static ' + cls + (dirty ? ' dirty' : '') + '" ' + attr + ' tabindex="0" title="点击选择">' + shown + '</span>' +
      (lg ? '<div class="st-log" title="' + esc(stTitle(it, c.k)) + '">' + esc(lg) + '</div>' : '') +
      '</div>';
  }

  // 工序单元：当前工序 + 「下一道」按钮 + 设工序按钮
  function procCell(it) {
    var f = flowOf(it), s = stepOf(it);
    if (!f.length) return '<td><span class="proc-none">未设工序</span> <button class="proc-edit" data-act="proc" data-id="' + it.id + '">设工序</button></td>';
    var cur = procCur(it);
    var next = s + 1 <= f.length ? f[s] : '';
    return '<td><div class="proc-cell">' +
      (cur ? '<span class="proc-cur" title="' + esc(f.join(' → ')) + '">' + esc(cur) + '</span>'
        : '<span class="proc-none">未开始</span>') +
      (next ? '<button class="proc-next" data-act="nextproc" data-id="' + it.id + '" title="推进到「' + esc(next) + '」">下一道 →</button>'
        : '<span class="proc-none">已完成</span>') +
      '<button class="proc-edit" data-act="proc" data-id="' + it.id + '">改</button>' +
      '</div></td>';
  }
  function barCell(it) {
    var p = procPct(it), f = flowOf(it), s = stepOf(it);
    if (p == null) return '<td><span class="proc-none">—</span></td>';
    var done = p >= 100;
    return '<td><div class="pbar' + (done ? ' done' : '') + '"><i style="width:' + p + '%"></i></div>' +
      '<div class="ptxt">第 ' + Math.min(s, f.length) + '/' + f.length + ' 道<span class="ppct">' + p + '%</span></div></td>';
  }
  function dueCell(it) {
    var d = dueInfo(it);
    if (!d.txt) return '<td><span class="proc-none">—</span></td>';
    return '<td><span class="' + d.cls + '">' + (d.dot ? '<span class="dot ' + d.dot + '"></span>' : '') + esc(d.txt) +
      (d.tag ? ' <span style="font-size:11px">(' + esc(d.tag) + ')</span>' : '') + '</span></td>';
  }

  function inputHtml(it, k, v) {
    var m = mods[it.id] || {};
    var dirty = m[k] != null;
    var inp = '<input class="cellin' + (dirty ? ' dirty' : '') + '" data-k="' + k + '" value="' + esc(dirty ? m[k] : v) + '">';
    if (hasDictCol(k) && combinedVals(k).length) return '<div class="cell-dd">' + inp + '<button class="ddbtn" data-dd="' + k + '" tabindex="-1" title="从词典选择">\u25bc</button></div>';
    return inp;
  }
  function specEditCell(it) {
    var m = mods[it.id] || {};
    function one(k, w) {
      var d = m[k] != null;
      return '<input class="cellin' + (d ? ' dirty' : '') + '" data-k="' + k + '" value="' + esc(d ? m[k] : (it[k] || '')) + '" style="width:' + w + 'px">';
    }
    return '<div class="spec-edit">' + one('thickness', 46) + '<span>\u00d7</span>' + one('width', 52) + '<span>\u00d7</span>' + one('length', 52) + '</div>';
  }
  function cellHtml(it, c, inline) {
    var m = mods[it.id] || {};
    if (c.ck) return '<td class="ck"><input type="checkbox" class="ckb rowck" data-id="' + it.id + '"' + (picks[it.id] ? ' checked' : '') + '></td>';
    if (c.st) return '<td>' + stSelect(it, c, inline) + '</td>';
    if (c.sp === 'proc') {
      if (!inline) return procCell(it);
      var f = flowOf(it);
      return '<td><div class="proc-edit-inline">' +
        (procCur(it) ? '<span class="proc-cur">' + esc(procCur(it)) + '</span>' : '<span class="proc-none">未设工序</span>') +
        '<button class="proc-edit" data-act="proc" data-id="' + it.id + '">' + (f.length ? '改' : '设工序') + '</button></div></td>';
    }
    if (c.sp === 'bar') return '<td class="ro">' + (inline ? esc(procPct(it) == null ? '\u2014' : procPct(it) + '%') : barCell(it).replace(/^<td>|<\/td>$/g, '')) + '</td>';
    if (c.sp === 'due') {
      if (!inline) return dueCell(it);
      var dd = m.due_date != null;
      return '<td><input type="date" class="cellin' + (dd ? ' dirty' : '') + '" data-k="due_date" value="' + esc(dd ? m.due_date : (it.due_date || '')) + '"></td>';
    }
    if (c.sp === 'spec') return inline ? ('<td>' + specEditCell(it) + '</td>') : ('<td>' + esc(specOf(it)) + '</td>');
    var v = val(it, c.k);
    if (inline) return '<td' + (c.num ? ' class="num-r"' : '') + '>' + inputHtml(it, c.k, v) + '</td>';
    if (c.wide) return '<td class="wide" title="' + esc(v) + '">' + esc(v) + '</td>';
    if (c.bold) return '<td><b>' + esc(v) + '</b></td>';
    if (c.num) return '<td class="num-r">' + esc(v) + '</td>';
    return '<td>' + esc(v) + '</td>';
  }

  function render() {
    if (board === 'purchase' && purSheet === 'req') {
      var _cq = $('tblCard');
      if (_cq) _cq.classList.remove('tf-empty');
      renderPurReq();
      return;
    }
    if (board === 'intake') {
      var _c0 = $('tblCard');
      if (_c0) _c0.classList.remove('tf-empty');
      renderIntake();
      return;
    }
    renderThead();
    renderStats();
    syncBar();
    renderTrack();
    var rows = visibleRows();
    var tb = $('tbody');
    var cardEl = $('tblCard');
    if (cardEl) cardEl.classList[rows.length ? 'remove' : 'add']('tf-empty');
    var cols = colsOf(board);
    if (!rows.length) {
      tb.innerHTML = '';
      var et = $('emptyText');
      if (et) et.textContent = (boardRowsOf(board).length ? '当前筛选 / 搜索无匹配' : (board === 'progress' ? '生产进度板块显示「生产中」的货，先到生产中板块录入或转过来' : '该板块暂无数据，点「＋ 入仓」或「📥 导入 Excel/CSV」开始'));
      return;
    }
    // v1.0.241 性能优化：数据量大时启用虚拟滚动——只渲染可视区域的行（上下留缓冲），    // 避免一次性创建上万行 × 20 列的 input 节点导致进入编辑模式卡顿。    renderRowsVirtual(rows, cols);
    var ca = $('ckAll');
    if (ca) {
      var ids = rows.map(function (r) { return r.id; });
      ca.checked = ids.length > 0 && ids.every(function (i) { return !!picks[i]; });
    }
  }

  // ===== v1.0.241 虚拟滚动 =====
  var VIRTUAL_THRESHOLD = 120;      // 超过这个行数启用虚拟滚动
  var VIRTUAL_BUFFER = 30;          // 可视区上下各多渲染多少行
  var _vrRows = [], _vrCols = [], _vrRenderedFrom = -1, _vrRenderedTo = -1, _vrRowH = 34;

  function renderRowsVirtual(rows, cols) {
    var tb = $('tbody');
    _vrRows = rows; _vrCols = cols;
    if (rows.length <= VIRTUAL_THRESHOLD) {
      _vrRenderedFrom = -1; _vrRenderedTo = -1;
      tb.innerHTML = rows.map(function (it) { return rowHtml(it, cols); }).join('');
      return;
    }
    // 数据多：先按默认行高铺一次，然后下一帧量真实行高再校正
    paintVirtual(true);
    (window.requestAnimationFrame || function (f) { setTimeout(f, 16); })(function () {
      var fr = tb.querySelector('tr:not(.vr-pad)');
      if (fr && fr.offsetHeight > 20 && Math.abs(fr.offsetHeight - _vrRowH) > 1) {
        _vrRowH = fr.offsetHeight;
        paintVirtual(true);
      }
    });
  }

  function paintVirtual(force) {
    var tb = $('tbody'), card = $('tblCard');
    if (!tb || !card || !_vrRows.length) return;
    var total = _vrRows.length;
    var h = _vrRowH || 34;
    var viewTop = card.scrollTop;
    var viewH = card.clientHeight || 600;
    var start = Math.max(0, Math.floor(viewTop / h) - VIRTUAL_BUFFER);
    var end = Math.min(total, Math.ceil((viewTop + viewH) / h) + VIRTUAL_BUFFER);
    if (!force && start === _vrRenderedFrom && end === _vrRenderedTo) return;
    _vrRenderedFrom = start; _vrRenderedTo = end;
    var padTop = start * h;
    var padBottom = Math.max(0, (total - end) * h);
    var cols = _vrCols;
    var html = '';
    if (padTop > 0) html += '<tr class="vr-pad" style="height:' + padTop + 'px"><td colspan="' + cols.length + '" style="padding:0;border:none"></td></tr>';
    for (var i = start; i < end; i++) html += rowHtml(_vrRows[i], cols);
    if (padBottom > 0) html += '<tr class="vr-pad" style="height:' + padBottom + 'px"><td colspan="' + cols.length + '" style="padding:0;border:none"></td></tr>';
    tb.innerHTML = html;
  }

  // v1.0.241：把渲染窗口移动到指定数据索引附近，并返回该行元素（键盘导航跨出渲染区时用）
  function seekVirtualTo(idx) {
    if (!_vrRows.length || _vrRows.length <= VIRTUAL_THRESHOLD) return null;
    var tb = $('tbody'), card = $('tblCard');
    if (!tb) return null;
    var h = _vrRowH || 34;
    var viewH = (card && card.clientHeight) || 600;
    var per = Math.ceil(viewH / h) + VIRTUAL_BUFFER * 2;
    var start = Math.max(0, idx - Math.floor(per / 2));
    var end = Math.min(_vrRows.length, start + per);
    if (start === _vrRenderedFrom && end === _vrRenderedTo) return tb.querySelector('tr[data-id="' + _vrRows[idx].id + '"]');
    _vrRenderedFrom = start; _vrRenderedTo = end;
    var padTop = start * h;
    var padBottom = Math.max(0, (_vrRows.length - end) * h);
    var html = '';
    if (padTop > 0) html += '<tr class="vr-pad" style="height:' + padTop + 'px"><td colspan="' + _vrCols.length + '" style="padding:0;border:none"></td></tr>';
    for (var i = start; i < end; i++) html += rowHtml(_vrRows[i], _vrCols);
    if (padBottom > 0) html += '<tr class="vr-pad" style="height:' + padBottom + 'px"><td colspan="' + _vrCols.length + '" style="padding:0;border:none"></td></tr>';
    tb.innerHTML = html;
    if (card) card.scrollTop = Math.max(0, (idx - VIRTUAL_BUFFER) * h);
    return tb.querySelector('tr[data-id="' + _vrRows[idx].id + '"]');
  }

  // 滚动时重绘可视区（rAF 节流）
  var _vrScrollPending = false;
  function onTblScroll() {
    if (!_vrRows.length || _vrRows.length <= VIRTUAL_THRESHOLD) return;
    if (_vrScrollPending) return;
    _vrScrollPending = true;
    (window.requestAnimationFrame || function (f) { setTimeout(f, 16); })(function () {
      _vrScrollPending = false;
      paintVirtual(false);
    });
  }

  function syncBar() {
    var sel = selId != null ? items.find(function (x) { return String(x.id) === String(selId); }) : null;
    var editing = editMode;
    var nMod = modCount();
    $('rowEditBtn').style.display = editing ? 'none' : '';
    $('rowSaveBtn').style.display = editing ? '' : 'none';
    $('rowCancelBtn').style.display = editing ? '' : 'none';
    $('rowEditBtn').disabled = editing;
    $('rowSaveBtn').disabled = !nMod;
    $('rowSaveBtn').textContent = nMod ? ('\ud83d\udcbe 保存全部（' + nMod + '）') : '\ud83d\udcbe 保存全部';
    $('rowCancelBtn').textContent = nMod ? ('取消编辑（' + nMod + '）') : '取消编辑';
    $('rowAdvBtn').style.display = (board === 'ordered' && !editing) ? '' : 'none';
    $('rowAdvBtn').disabled = !sel || editing || !(sel && nextOrd(sel));
    $('rowProcBtn').style.display = ((board === 'ordered' || board === 'progress') && !editing) ? '' : 'none';
    $('rowProcBtn').disabled = !sel || editing;
    $('rowBackBtn').disabled = !sel || editing;
    $('rowDelBtn').disabled = !sel || editing;
    $('rowBackBtn').textContent = (board === 'inventory') ? '转生产中' : '转库存';
    $('myOnlyBtn').className = 'btn sm' + (myOnly ? ' on' : '');
    var f = filterCount();
    $('selHint').className = 'hint' + (editing ? ' hot' : '');
    $('selHint').textContent = editing
      ? ('编辑中 · 改动 ' + nMod + ' 处 / ' + modRowCount() + ' 条 · 回车跳下行 · 方向键移动单元格 · Ctrl+Enter 保存')
      : sel ? ('已选中 #' + sel.id + (sel.code ? ' · ' + sel.code : ''))
        : (f ? ('筛选中：' + f + ' 列') : '未选中行');
    var pids = Object.keys(picks).filter(function (k) { return picks[k]; });
    $('batchCnt').textContent = '已选 ' + pids.length + ' 条';
    $('batchBar').className = 'batch' + (!editing && pids.length ? ' show' : '');
    $('batchOrdBtn').disabled = !pids.length;
    $('batchInvBtn').disabled = !pids.length;
    $('batchDelBtn').disabled = !pids.length;
    // v1.0.199 入仓板块 / v1.0.217 采购需求录入：只留录入相关的按钮
    var isIn = board === 'intake';
    var purReq = board === 'purchase' && purSheet === 'req';
    var lean = isIn || purReq;
    if ($('inGrp')) $('inGrp').style.display = isIn ? '' : 'none';
    if ($('puGrp')) $('puGrp').style.display = purReq ? '' : 'none';
    if ($('puListGrp')) $('puListGrp').style.display = (board === 'purchase' && purSheet === 'list') ? '' : 'none';
    if ($('purSheetBar')) {
      $('purSheetBar').style.display = (board === 'purchase') ? '' : 'none';
      if ($('shReq')) $('shReq').className = 'sh' + (purSheet === 'req' ? ' active' : '');
      if ($('shList')) $('shList').className = 'sh' + (purSheet === 'list' ? ' active' : '');
      var ph = $('purSheetHint');
      if (ph) {
        var pq = items.filter(function (i) { return i.status === 'purchase'; });
        var pqTodo = pq.filter(function (i) { return String(i.pur_status || '') !== '已买'; }).length;
        ph.textContent = purSheet === 'req'
          ? 'Sheet1 · 录入采购需求：像入仓表一样输入或粘贴，填完点「🛒 提交采购需求」'
          : 'Sheet2 · 采购员视角：共 ' + pq.length + ' 条，未买 ' + pqTodo + ' 条（点采购状态下拉即可标记）';
      }
    }
    if ($('addBtn')) $('addBtn').style.display = lean ? 'none' : '';
    if ($('myOnlyBtn')) $('myOnlyBtn').style.display = lean ? 'none' : '';
    if ($('expBtn')) $('expBtn').style.display = purReq ? 'none' : '';
    if (lean) {
      $('rowEditBtn').style.display = 'none';
      $('rowProcBtn').style.display = 'none';
      $('rowAdvBtn').style.display = 'none';
      $('rowBackBtn').style.display = 'none';
      $('rowDelBtn').style.display = 'none';
      $('selHint').className = 'hint hot';
      $('selHint').textContent = purReq
        ? ('采购需求录入 · 已填 ' + puSum().n + ' 行（可直接输入，或从 Excel 粘贴）')
        : ('入仓录入 · 已填 ' + inSum().n + ' 行（可直接输入，或从 Excel 粘贴）');
      $('batchBar').className = 'batch';
    }
  }
  function nextOrd(it) {
    var cur = String(it.ord_status || '');
    if (!cur) return ENUM_ORD[0];
    var i = ENUM_ORD.indexOf(cur);
    if (i < 0) return ENUM_ORD[0];
    return i < ENUM_ORD.length - 1 ? ENUM_ORD[i + 1] : '';
  }

  // ---------- 追踪卡（跟单员 → 客户 → 合同）----------
  function groupBy(arr, key) {
    var m = {};
    arr.forEach(function (it) {
      var k = String(it[key] || '').trim() || '（未填）';
      (m[k] = m[k] || []).push(it);
    });
    return m;
  }
  function statsOf(arr) {
    var cnt = 0, kg = 0, contracts = {}, custs = {};
    arr.forEach(function (it) {
      cnt += num(val(it, 'count')) || 0;
      kg += num(val(it, 'w_now')) || num(val(it, 'w_orig'));
      var c = String(it.contract_no || '').trim(); if (c) contracts[c] = 1;
      var cu = String(it.customer || '').trim(); if (cu) custs[cu] = 1;
    });
    return { n: arr.length, cnt: cnt, ton: (kg / 1000), contracts: Object.keys(contracts), custs: Object.keys(custs) };
  }
  function renderTrack() {
    var box = $('trackCard');
    if (!kw || !trackOpen) { box.className = 'track'; box.innerHTML = ''; return; }
    var all = items;
    var q = kw;
    var hitF = [], hitC = [], hitK = [];
    var folMap = groupBy(all, 'follower');
    Object.keys(folMap).forEach(function (k) { if (k !== '（未填）' && k.toLowerCase().indexOf(q) >= 0) hitF.push(k); });
    var cusMap = groupBy(all, 'customer');
    Object.keys(cusMap).forEach(function (k) { if (k !== '（未填）' && k.toLowerCase().indexOf(q) >= 0) hitC.push(k); });
    var conMap = groupBy(all, 'contract_no');
    Object.keys(conMap).forEach(function (k) { if (k && k.toLowerCase().indexOf(q) >= 0) hitK.push(k); });
    if (!hitF.length && !hitC.length && !hitK.length) { box.className = 'track'; box.innerHTML = ''; return; }

    var html = '<div class="tk-h"><b>🔎 追踪「' + esc(kw) + '」</b><span class="sp"></span>' +
      '<button data-tk="close">收起</button></div>';

    hitF.slice(0, 6).forEach(function (name) {
      var rows = folMap[name] || [];
      var st = statsOf(rows);
      html += '<div class="grp-row"><div class="grp-head"><span class="gname">👤 ' + esc(name) + '</span>' +
        '<span class="gmeta">负责 ' + st.custs.length + ' 个客户 · ' + st.contracts.length + ' 个合同 · ' + st.n + ' 条货 · 合计 ' + fmtNum(st.ton, 3) + ' 吨</span>' +
        '<button class="go" data-tk="only" data-by="follower" data-v="' + esc(name) + '">只看他的单</button></div>';
      // 客户 → 合同
      var byCust = groupBy(rows, 'customer');
      html += '<div class="grp-sub">';
      Object.keys(byCust).forEach(function (cn) {
        var cr = byCust[cn], cst = statsOf(cr);
        html += '<div class="sub-row"><span class="sname">🏢 ' + esc(cn) + '</span>' +
          '<span class="smeta">' + cst.contracts.length + ' 个合同 · ' + cr.length + ' 条 · ' + fmtNum(cst.ton, 3) + ' 吨</span>' +
          '<button class="go" data-tk="only" data-by="customer" data-v="' + esc(cn) + '">只看</button>' +
          '<span class="smeta">合同：' + (cst.contracts.length ? cst.contracts.map(function (c) {
            var kr = cr.filter(function (x) { return String(x.contract_no || '').trim() === c; });
            var ks = statsOf(kr);
            return '<button class="go" data-tk="only" data-by="contract_no" data-v="' + esc(c) + '">' + esc(c) + '</button>(' + kr.length + '条/' + fmtNum(ks.ton, 3) + '吨)';
          }).join(' ') : '—') + '</span></div>';
      });
      html += '</div></div>';
    });

    hitC.slice(0, 6).forEach(function (cn) {
      var rows = cusMap[cn], st = statsOf(rows);
      html += '<div class="grp-row"><div class="grp-head"><span class="gname">🏢 ' + esc(cn) + '</span>' +
        '<span class="gmeta">' + st.contracts.length + ' 个合同 · ' + rows.length + ' 条货 · 合计 ' + fmtNum(st.ton, 3) + ' 吨</span>' +
        '<button class="go" data-tk="only" data-by="customer" data-v="' + esc(cn) + '">只看该客户</button></div>' +
        '<div class="grp-sub"><div class="sub-row"><span class="smeta">合同：' + (st.contracts.length ? st.contracts.map(function (c) {
          var kr = rows.filter(function (x) { return String(x.contract_no || '').trim() === c; });
          var ks = statsOf(kr);
          return '<button class="go" data-tk="only" data-by="contract_no" data-v="' + esc(c) + '">' + esc(c) + '</button>(' + kr.length + '条/' + fmtNum(ks.ton, 3) + '吨)';
        }).join(' ') : '—') + '</span>' +
          '<span class="smeta">跟单员：' + (function () {
            var fm = groupBy(rows, 'follower');
            return Object.keys(fm).map(function (f) { return esc(f) + '(' + fm[f].length + ')'; }).join('、') || '—';
          })() + '</span></div></div></div>';
    });

    hitK.slice(0, 6).forEach(function (ck) {
      var rows = conMap[ck], st = statsOf(rows);
      var procs = {};
      rows.forEach(function (r) { var p = procCur(r) || '未设工序'; procs[p] = (procs[p] || 0) + 1; });
      html += '<div class="grp-row"><div class="grp-head"><span class="gname">📄 ' + esc(ck) + '</span>' +
        '<span class="gmeta">' + esc(st.custs.join('、') || '—') + ' · ' + rows.length + ' 条货 · 合计 ' + fmtNum(st.ton, 3) + ' 吨</span>' +
        '<button class="go" data-tk="only" data-by="contract_no" data-v="' + esc(ck) + '">只看该合同</button></div>' +
        '<div class="grp-sub"><div class="sub-row"><span class="smeta">工序分布：' + Object.keys(procs).map(function (p) { return esc(p) + '(' + procs[p] + ')'; }).join('、') + '</span>' +
        '<span class="smeta">跟单员：' + (function () {
          var fm = groupBy(rows, 'follower');
          return Object.keys(fm).map(function (f) { return esc(f) + '(' + fm[f].length + ')'; }).join('、') || '—';
        })() + '</span></div></div></div>';
    });

    box.innerHTML = html;
    box.className = 'track show';
  }

  // ---------- 表头筛选面板 ----------
  // 筛选/搜索的取值来源：入仓板块看录入行，其它板块看当前板块记录
  function srcRows() { return board === 'intake' ? inRows : ((board === 'purchase' && purSheet === 'req') ? puRows : boardRowsOf(board)); }
  function uniqueVals(k) {
    var d = dictCols(k);
    var s = [];
    if (d.length) {
      // 有词典：词典全部值在前（这就是「对应标题可以筛选词典中的所有品种」），再补表格里出现过的其它值
      d.forEach(function (v) { if (s.indexOf(v) < 0) s.push(v); });
      srcRows().forEach(function (it) {
        var v = String(val(it, k) || '').trim();
        if (v && s.indexOf(v) < 0) s.push(v);
      });
      if (s.indexOf('') < 0) s.push('');
      return s;
    }
    srcRows().forEach(function (it) {
      var v = String(val(it, k) || '').trim();
      if (s.indexOf(v) < 0) s.push(v);
    });
    s.sort(function (a, b) { return String(a).localeCompare(String(b), 'zh-CN'); });
    return s;
  }
  function closeFPanel() { $('fPanel').classList.remove('show'); $('fPanel').innerHTML = ''; }
  function openFPanel(k, btn) {
    var c = csLookup(k);
    if (!c) return;
    var cur = colF[k] || { vals: [], min: '', max: '', kind: c.kind };
    var vals = uniqueVals(k);
    var box = $('fPanel');
    var list = vals.map(function (v) {
      var txt = v === '' ? '（空白）' : String(v);
      return '<label title="' + esc(txt) + '"><input type="checkbox" value="' + esc(v) + '"' + (cur.vals && cur.vals.length && cur.vals.indexOf(v) >= 0 ? ' checked' : '') + '><span>' + esc(txt) + '</span></label>';
    }).join('');
    var emptyTip = hasDictCol(k)
      ? '在表格里填一次，或在「📚 数据词典」里给这一列加点值'
      : '该列没有候选值，用下面的最小 / 最大范围来筛';
    // 一个真实候选值都没有（只剩「（空白）」）时，不给空瘪小框，直接走空态说明
    var realN = vals.filter(function (v) { return v !== ''; }).length;
    if (!realN) list = '';
    box.innerHTML = '<div class="fp-t"><span>' + esc(c.t) + '</span><span class="sp"></span><button data-fp="close">✕</button></div>' +
      '<input class="fp-s" id="fpSearch" placeholder="在值里搜索…">' +
      '<div class="fp-list" id="fpList">' + (list || '<div class="fp-empty"><b>该列暂无可选值</b><i>' + emptyTip + '</i></div>') + '</div>' +
      (c.kind === 'date' || c.kind === 'num' ?
        '<div class="fp-row"><span class="lbl">' + (c.kind === 'date' ? '起' : '最小') + '</span><input id="fpMin" value="' + esc(cur.min || '') + '" placeholder="' + (c.kind === 'date' ? '2026-01-01' : '') + '">' +
        '<span class="lbl">' + (c.kind === 'date' ? '止' : '最大') + '</span><input id="fpMax" value="' + esc(cur.max || '') + '" placeholder="' + (c.kind === 'date' ? '2026-12-31' : '') + '"></div>' : '') +
      '<div class="fp-f">' +
      '<button data-fp="all"' + (realN ? '' : ' disabled') + '>全选</button><button data-fp="none"' + (realN ? '' : ' disabled') + '>清空</button>' +
      '<button data-fp="asc">↑ 升序</button><button data-fp="desc">↓ 降序</button>' +
      '</div>' +
      '<div class="fp-f"><button data-fp="clear">清除此列</button><button class="pri" data-fp="apply">应用</button></div>';
    box.dataset.k = k;
    box.classList.add('show');
    var tw = $('tblCard');
    var card = tw.getBoundingClientRect();
    var r = btn.getBoundingClientRect();
    var pw = box.offsetWidth || 340;
    var left = r.left - card.left + tw.scrollLeft;
    var top = r.bottom - card.top + tw.scrollTop + 4;
    var lx = Math.max(4, Math.min(left - 60, tw.clientWidth - pw - 8));
    box.style.left = lx + 'px';
    box.style.top = top + 'px';
    // 面板可能越过窗口右边界 → 左移
    var rect = box.getBoundingClientRect();
    var over = rect.right - (window.innerWidth - 8);
    if (over > 0) box.style.left = Math.max(4, lx - over) + 'px';
  }
  function readFPanel() {
    var box = $('fPanel'), k = box.dataset.k;
    var c = csLookup(k);
    var vals = Array.prototype.slice.call(box.querySelectorAll('#fpList input[type=checkbox]')).filter(function (cb) { return cb.checked; }).map(function (cb) { return cb.value; });
    var all = Array.prototype.slice.call(box.querySelectorAll('#fpList input[type=checkbox]')).map(function (cb) { return cb.value; });
    var min = $('fpMin') ? $('fpMin').value.trim() : '';
    var max = $('fpMax') ? $('fpMax').value.trim() : '';
    if (vals.length === all.length) vals = [];
    if (!vals.length && min === '' && max === '') delete colF[k];
    else colF[k] = { vals: vals, min: min, max: max, kind: c ? c.kind : '' };
  }

  // ---------- v1.0.227 打开秒显示：本地缓存 + 分批加载 ----------
  var CACHE_LIMIT = 3500000;   // 超过 3.5MB 就不缓存（localStorage 有配额）
  var cacheKey = '';
  var cacheInitDone = false;
  var _renderedInLoad = false; // load() 内是否已经渲染过（避免启动时重复整表渲染）
  var _loadGen = 0;            // 加载代次：新的 load 开始时，旧的补齐循环自动退出
  var LOAD_FIRST = 500;        // 首批（先显示）
  var LOAD_CHUNK = 1000;       // 后台补齐每批
  function cacheSetKey(u) { cacheKey = 'kk_track_cache_v1' + (u ? '_' + u : ''); }
  function cacheSave(list) {
    if (!cacheKey) return;
    try {
      var s = JSON.stringify({ ts: Date.now(), items: list || [] });
      if (s.length > CACHE_LIMIT) { try { localStorage.removeItem(cacheKey); } catch (e0) { } return; }
      localStorage.setItem(cacheKey, s);
    } catch (e) { }
  }
  function cacheLoad() {
    if (!cacheKey) return null;
    try {
      var s = localStorage.getItem(cacheKey);
      if (!s) return null;
      var o = JSON.parse(s);
      return (o && Array.isArray(o.items) && o.items.length) ? o : null;
    } catch (e) { return null; }
  }
  function rowHtml(it, cols) {
    var tds = cols.map(function (c) { return cellHtml(it, c, editMode); }).join('');
    var cls = (String(it.id) === String(selId) ? 'sel ' : '') + (editMode ? 'editing ' : '') + (picks[it.id] ? 'picked' : '');
    if (board === 'purchase') cls += (String(it.pur_status || '') === '已买' ? 'pu-bought ' : 'pu-todo ');
    return '<tr data-id="' + it.id + '" class="' + cls.trim() + '">' + tds + '</tr>';
  }
  function canAppendNow() {
    if (editMode || Object.keys(mods).length) return false;
    if (sortKey && sortDir) return false;
    if (board === 'intake') return false;
    if (board === 'purchase' && purSheet === 'req') return false;
    if (!$('tbody')) return false;
    return true;
  }
  // v1.0.228：只重画单行（配合局部更新，避免整表重载造成卡顿）
  function repaintRow(it) {
    var tb = $('tbody');
    if (!tb || !it) return false;
    var tr = tb.querySelector('tr[data-id="' + it.id + '"]');
    if (!tr) return false;
    tr.outerHTML = rowHtml(it, colsOf(board));
    return true;
  }
  function appendRows(add) {
    if (!add || !add.length) return;
    // v1.0.228：必须按当前板块过滤，否则分页补齐会把其它板块（如库存）的行追加进当前表格
    var _bs = dataBoard(board);
    var rows = add.filter(function (it) { return it.status === _bs && passesFilter(it) && passesKw(it) && passesMy(it); });
    if (!rows.length) { renderStats(); return; }
    if (!$('tbody').children.length) { render(); return; }
    var cols = colsOf(board);
    $('tbody').insertAdjacentHTML('beforeend', rows.map(function (it) { return rowHtml(it, cols); }).join(''));
    var ca = $('ckAll');
    if (ca) { var ids = visibleRows().map(function (r0) { return r0.id; }); ca.checked = ids.length > 0 && ids.every(function (i) { return !!picks[i]; }); }
    renderStats();
  }
  async function loadRest(before, gen) {
    try {
      var guard = 0;
      while (guard++ < 30) {
        if (gen !== _loadGen) return;
        var r = await api({ action: 'list', limit: LOAD_CHUNK, before: before });
        var more = (r && r.items) || [];
        if (!more.length) break;
        var have = {};
        items.forEach(function (x) { have[x.id] = 1; });
        var add = more.filter(function (x) { return !have[x.id]; });
        if (!add.length) break;   // v1.0.228：没有新数据即停止，避免游标异常时空转
        items = items.concat(add);
        invalidateCombinedVals();   // v1.0.241 items 变了，缓存失效
        before = more[more.length - 1].id;
        if (canAppendNow()) { try { appendRows(add); } catch (e0) { } }
        if (!r.hasMore) break;
      }
      if (gen === _loadGen) {
        if (!canAppendNow()) { try { render(); _renderedInLoad = true; } catch (e1) { } }
        cacheSave(items);
      }
    } catch (e) { }
  }
  // v1.0.227：静默补齐（不渲染），返回全部数据；被新一代 load 取代时返回 null
  async function fetchAll(first, gen) {
    var all = first.slice();
    if (!all.length) return all;
    // v1.0.228：与 loadRest 保持一致，按 id 去重；游标异常或接口重复返回时不会把数据翻倍
    var seen = {};
    all.forEach(function (x) { seen[x.id] = 1; });
    var before = all[all.length - 1].id;
    var guard = 0;
    while (guard++ < 30) {
      if (gen !== _loadGen) return null;
      var r = await api({ action: 'list', limit: LOAD_CHUNK, before: before });
      var more = (r && r.items) || [];
      if (!more.length) break;
      var add = more.filter(function (x) { return !seen[x.id]; });
      if (!add.length) break;   // 没有新数据即停止，避免空转
      add.forEach(function (x) { seen[x.id] = 1; });
      all = all.concat(add);
      before = more[more.length - 1].id;
      if (!r.hasMore) break;
    }
    return all;
  }
  function sameData(a, b) {
    if (!a || !b) return false;
    if (a.length !== b.length) return false;
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
  }
  // ---------- 数据 ----------
  async function load() {
    invalidateCombinedVals();   // v1.0.241 数据变了，候选值缓存失效
    _loadGen++;
    var gen = _loadGen;
    try {
      // v1.0.227 首次加载：先用本地缓存秒开（不闪烁），后台静默刷新；数据有变化才重绘
      // v1.0.228：hadCache 原来是函数内局部变量，第二次及以后调用 load() 时恒为 false，
      // 于是每次刷新都走「无缓存全量重载」分支：先只渲染首批少量行，再逐批把剩余行追加进当前表格，
      // 既产生跨板块混入（点「下一道」时库存货被塞进生产进度板块），又造成明显卡顿。
      // 现在：首屏渲染完成后的每次刷新都按「已渲染过」走静默补齐 + 有变化才重绘。
      var hadCache = cacheInitDone && _renderedInLoad;
      if (!cacheInitDone) {
        cacheInitDone = true;
        var c = cacheLoad();
        if (c) {
          hadCache = true;
          try {
            items = c.items;
            invalidateCombinedVals();   // v1.0.241 items 变了，缓存失效
            render();
            _renderedInLoad = true;
            toast('已用上次数据秒开（' + c.items.length + ' 条），正在后台刷新最新数据…');
          } catch (e0) { hadCache = false; }
        }
      }
      var pr = await Promise.all([api({ action: 'list', limit: LOAD_FIRST }), csLoad()]);
      var r = pr[0];
      var first = (r && r.items) || [];
      if (!hadCache) {
        // 无缓存（首次打开）：首批立即显示，后台增量补齐（追加渲染）
        items = first;
        invalidateCombinedVals();   // v1.0.241 items 变了，缓存失效
        if (selId != null && !items.some(function (x) { return String(x.id) === String(selId); })) selId = null;
        if (editId != null && !items.some(function (x) { return String(x.id) === String(editId); })) editId = null;
        if (!editMode) mods = {};
        Object.keys(picks).forEach(function (k) { if (!items.some(function (x) { return String(x.id) === String(k); })) delete picks[k]; });
        refreshDatalists();
        if (bootSkipRender) { bootSkipRender = false; } else { render(); _renderedInLoad = true; }
        cacheSave(items);
        if (r.hasMore && first.length) { loadRest(first[first.length - 1].id, gen); }
      } else {
        // 有缓存：静默补齐全部 → 与缓存比对 → 有变化才重绘（避免 2500→500→2500 的降级闪烁）
        var all = await fetchAll(first, gen);
        if (all === null) return;
        var changed = !sameData(items, all);
        if (changed) {
          items = all;
          invalidateCombinedVals();   // v1.0.241 items 变了，缓存失效
          if (selId != null && !items.some(function (x) { return String(x.id) === String(selId); })) selId = null;
          if (editId != null && !items.some(function (x) { return String(x.id) === String(editId); })) editId = null;
          if (!editMode) mods = {};
          Object.keys(picks).forEach(function (k) { if (!items.some(function (x) { return String(x.id) === String(k); })) delete picks[k]; });
          refreshDatalists();
          if (!editMode && !Object.keys(mods).length) { render(); _renderedInLoad = true; }
        } else {
          _renderedInLoad = true;
        }
        bootSkipRender = false;
        cacheSave(items);
      }
    } catch (e) {
      $('tbody').innerHTML = '<tr><td colspan="' + colsOf(board).length + '" class="empty">加载失败：' + esc(e.message) + '</td></tr>';
      toast(e.message, false);
    }
  }
  async function loadLib() {
    try {
      var r = await api({ action: 'libget', key: 'processLib' });
      procLib = Array.isArray(r.value) && r.value.length ? r.value : DEF_PROC.slice();
    } catch (e) { procLib = DEF_PROC.slice(); }
  }

  // ---------- 弹窗：入仓 / 编辑 ----------
  var FORM_FIELDS = ['purchaseDate', 'warehouseDate', 'warehouse', 'grade', 'surface', 'filmStatus', 'thickness', 'width', 'length',
    'wOrig', 'wNow', 'wGross', 'count', 'prodStatus', 'code', 'type', 'origin',
    'priceTax', 'priceNotax', 'amountTax', 'amountNotax', 'supplier',
    'contractNo', 'customer', 'follower', 'dueDate', 'note', 'salePrice'];
  var F2DB = {
    purchaseDate: 'purchase_date', warehouseDate: 'warehouse_date', wOrig: 'weight_orig', wNow: 'weight_now',
    wGross: 'weight_gross', prodStatus: 'prod_status', contractNo: 'contract_no', priceTax: 'price_tax',
    priceNotax: 'price_notax', amountTax: 'amount_tax', amountNotax: 'amount_notax',
    salePrice: 'sale_price', customer: 'customer', follower: 'follower', dueDate: 'due_date'
  };
  var dlgBase = null;   // 弹窗编辑时的原记录（保留未显示字段）
  function openEdit(it) {
    editingId = it ? it.id : null;
    dlgBase = it || null;
    editBoard = it ? it.status : (board === 'progress' ? 'ordered' : board);
    $('dlgTitle').textContent = it ? ('编辑记录 #' + it.id + (it.code ? ' · ' + it.code : '')) : ('入仓 · 新增' + boardShort(editBoard) + '货物');
    FORM_FIELDS.forEach(function (f) {
      var el = $('f_' + f);
      if (!el) return;
      var v = it ? val(it, F2DB[f] || f) : '';
      if (!it) {
        if (f === 'follower') v = myName;
        if (f === 'warehouseDate') v = todayStr();
        if (f === 'purchaseDate') v = todayStr();
      }
      el.value = v == null ? '' : String(v);
    });
    $('f_invStatus').value = (it && it.inv_status) || '在库';
    $('f_ordStatus').value = (it && it.ord_status) || '采购下单';
    $('f_flowText').value = flowText(it || {}) || '';
    fillCurProcSelect(it);
    renderStPick();
    renderStHistory(it);
    $('editMask').classList.add('show');
  }
  function fillCurProcSelect(it) {
    var sel = $('f_curProc');
    if (!sel) return;
    var f = flowOf(it || {});
    var s = stepOf(it || {});
    sel.innerHTML = '<option value="0">—（未开始）</option>' + f.map(function (p, i) {
      return '<option value="' + (i + 1) + '"' + ((i + 1) === s ? ' selected' : '') + '>' + esc(p) + '</option>';
    }).join('');
    sel.value = String(s || 0);
  }
  function renderStPick() {
    var isOrd = editBoard === 'ordered';
    Array.prototype.forEach.call(document.querySelectorAll('#editMask .ord-only'), function (el) { el.style.display = isOrd ? '' : 'none'; });
    $('secOrdOnly').style.display = isOrd ? '' : 'none';
    $('secProgress').style.display = isOrd ? '' : 'none';
    $('fgInvSt').style.display = isOrd ? 'none' : '';
    $('fgOrdSt').style.display = isOrd ? '' : 'none';
    $('secStatus').textContent = isOrd
      ? '⑤ 状态（改动会记录时间与操作账号）'
      : '③ 状态（改动会记录时间与操作账号）';
    Array.prototype.forEach.call($('stPick').children, function (b) {
      b.className = b.dataset.v === editBoard ? (editBoard === 'ordered' ? 'on-ord' : 'on-inv') : '';
    });
    if (editingId === null) $('dlgTitle').textContent = '入仓 · 新增' + boardShort(editBoard) + '货物';
  }
  function renderStHistory(it) {
    var box = $('stHistory');
    if (!box) return;
    var a = it ? stLogArr(it) : [];
    if (!a.length) { box.innerHTML = '<div class="sh-t">状态变更记录</div><div class="sh-i sh-none">暂无记录（保存后开始记录）</div>'; return; }
    box.innerHTML = '<div class="sh-t">状态变更记录</div>' + a.slice().reverse().map(function (l) {
      return '<div class="sh-i"><span class="sh-at">' + esc(String(l.at || '')) + '</span>' +
        '<span class="sh-tag">' + esc(fieldLabel(l.field || 'status')) + '</span>' +
        '<span class="sh-w">' + esc(stLogText(l)) + '</span>' +
        '<span class="sh-by">' + esc(l.by || '—') + '</span></div>';
    }).join('');
  }
  async function saveEdit() {
    if (!$('editMask').classList.contains('show')) return;
    var it = { status: editBoard };
    // 以原记录为基底（保留工序链/负差等未在表单里的字段）
    if (dlgBase) {
      Object.keys(dlgBase).forEach(function (k) {
        if (['id', 'status_log', 'created_at', 'updated_at', 'created_by', 'status'].indexOf(k) >= 0) return;
        it[k] = dlgBase[k];
      });
      it.status_log = dlgBase.status_log;
    }
    FORM_FIELDS.forEach(function (f) { var el = $('f_' + f); it[f] = el ? el.value.trim() : ''; });
    it.purchaseDate = normDate(it.purchaseDate);
    it.warehouseDate = normDate(it.warehouseDate);
    it.dueDate = normDate(it.dueDate);
    if (editBoard === 'inventory') {
      it.invStatus = $('f_invStatus').value; it.ordStatus = '';
      it.contractNo = ''; it.customer = ''; it.follower = ''; it.note = ''; it.salePrice = ''; it.dueDate = '';
    } else {
      it.ordStatus = $('f_ordStatus').value; it.invStatus = '';
      it.processStep = String($('f_curProc').value || '0');
    }
    if (!(it.code || it.grade || it.supplier || it.warehouse || it.contractNo || it.warehouseDate)) {
      toast('至少填写 编号/钢种/供应商/仓库/合同编号/进仓日期 之一', false);
      return;
    }
    if (editingId > 0) it.id = editingId;
    try {
      await api({ action: 'save', item: it });
      $('editMask').classList.remove('show');
      toast(editingId > 0 ? '已保存' : '已入仓');
      await load();
    } catch (e) { toast(e.message, false); }
  }
  // v1.0.203 弹窗里填含税 → 自动带出不含税（用户自己填过的不覆盖）
  function autoTaxFill() {
    var pt = $('f_priceTax'), pn = $('f_priceNotax'), at = $('f_amountTax'), an = $('f_amountNotax');
    var wo = $('f_wOrig'), wn = $('f_wNow');
    var kgv = num(wo && wo.value) || num(wn && wn.value);
    // v1.0.205 tax price + weight -> tax amount
    if (pt && at && String(pt.value).trim() && kgv > 0) {
      var av = amountTaxOf(String(pt.value).trim(), kgv);
      if (isFinite(av) && (!String(at.value).trim() || at.dataset.auto === '1')) { at.value = av; at.dataset.auto = '1'; }
    }
    if (pt && pn && String(pt.value).trim()) {
      if (!String(pn.value).trim() || pn.dataset.auto === '1') {
        var nv = notaxOf(String(pt.value).trim());
        if (isFinite(nv)) { pn.value = nv; pn.dataset.auto = '1'; }
      }
    }
    if (at && an && String(at.value).trim()) {
      if (!String(an.value).trim() || an.dataset.auto === '1') {
        var nv2 = notaxOf(String(at.value).trim());
        if (isFinite(nv2)) { an.value = nv2; an.dataset.auto = '1'; }
      }
    }
  }
  function autoAmount() {
    autoTaxFill();
    var amountEl = $('f_amountNotax');
    if (!amountEl || amountEl.value.trim()) return;
    var p = num($('f_priceNotax').value);
    var kg = num($('f_wNow').value) || num($('f_wOrig').value);
    if (p > 0 && kg > 0) amountEl.value = (p * kg).toFixed(2);
  }

  // ---------- 编辑模式（整表逐格编辑，最后统一保存）----------
  var K2DB = { w_orig: 'weight_orig', w_now: 'weight_now', w_gross: 'weight_gross' };

  // v1.0.198 基础数据词典：列 -> 候选值；单元格点右下角箭头从这里选
  var dictAll = { cols: {}, extra: {} };
  var dictLabel = {};
  var dictDef = null;
  var dictCat = '';
  var dictCatKind = 'col';
  var ddTarget = null, ddKey = '', ddHit = [], ddIdx = -1;
  function modCount() {
    var n = 0;
    Object.keys(mods).forEach(function (id) { n += Object.keys(mods[id]).length; });
    return n;
  }
  function modRowCount() {
    return Object.keys(mods).filter(function (id) { return Object.keys(mods[id]).length; }).length;
  }
  function startRowEdit() {
    if (editMode) return;
    editMode = true;
    mods = {};
    render();
    toast('编辑模式：点任意格子直接改，回车跳同列下一行，方向键上下左右移动（Shift+Enter 上一行 / Ctrl+Enter 保存 / Esc 取消）');
  }
  // ---------- v1.0.203 税点（%）：不含税 = 含税 × (1 - 税点) ----------
  var TAX_DEFAULT = '8';    // v1.0.221 全公司统一默认税点（%）
  var taxRate = TAX_DEFAULT;
  function round2v(n) { return Math.round((n + 1e-9) * 100) / 100; }
  function taxPct() { var t = num(taxRate); return isFinite(t) ? t : 0; }
  function notaxOf(v) { var n = num(v); return isFinite(n) ? round2v(n * (1 - taxPct() / 100)) : NaN; }
  // v1.0.207 amount(CNY) = price(CNY per KG) x orig weight(KG)  (unit rule confirmed by user)
  var AMOUNT_TAX_SRC = [['price_tax', 'amount_tax'], ['priceTax', 'amountTax']];
  var WEIGHT_KEYS = ['weight_orig', 'w_orig', 'wOrig'];
  function origOf(o) {
    if (!o) return '';
    for (var i = 0; i < WEIGHT_KEYS.length; i++) {
      var v = o[WEIGHT_KEYS[i]];
      if (v != null && String(v).trim() !== '') return v;
    }
    return '';
  }
  function amountTaxOf(pt, w) {
    var p = num(pt), kg = num(w);
    return (isFinite(p) && isFinite(kg) && p > 0 && kg > 0) ? round2v(p * kg) : NaN;
  }
  // v1.0.204 batch entries (import / paste / one-click intake) also fill notax from tax-included values
  var NOTAX_PAIRS = [['price_tax', 'price_notax'], ['amount_tax', 'amount_notax'], ['priceTax', 'priceNotax'], ['amountTax', 'amountNotax']];
  function notaxFillRow(o, force) {
    var n = 0;
    if (!o) return 0;
    AMOUNT_TAX_SRC.forEach(function (p) {
      var t = String(o[p[0]] == null ? '' : o[p[0]]).trim();
      if (!t) return;
      var a = String(o[p[1]] == null ? '' : o[p[1]]).trim();
      if (a && !force) return;
      var v = amountTaxOf(t, origOf(o));
      if (!isFinite(v)) return;
      if (String(v) === a) return;
      o[p[1]] = String(v);
      n++;
    });
    NOTAX_PAIRS.forEach(function (p) {
      var t = String(o[p[0]] == null ? '' : o[p[0]]).trim();
      if (!t) return;
      var c = String(o[p[1]] == null ? '' : o[p[1]]).trim();
      if (c && !force) return;
      var v = notaxOf(t);
      if (!isFinite(v)) return;
      if (String(v) === c) return;
      o[p[1]] = String(v);
      n++;
    });
    return n;
  }
  function notaxFillRows(rows, force) {
    var n = 0;
    (rows || []).forEach(function (r) { n += notaxFillRow(r, force); });
    return n;
  }
  function notaxApply(rows) {
    var n = notaxFillRows(rows);
    if (n) toast('已按税点 ' + (String(taxRate).trim() === '' ? '0' : taxRate) + '% 自动算出不含税 ' + n + ' 处');
    return n;
  }
  function taxNum(v) { var s = String(v == null ? '' : v).trim(); return s === '' ? 0 : num(s); }
  // v1.0.221 从云端取统一税点；云端还没有值时写入默认 8%（作为全公司基线）
  function loadTaxRemote(retry) {
    var el = $('taxRate');
    return api({ action: 'libget', key: 'taxRate' }).then(function (r) {
      var v = (r && r.ok) ? r.value : null;
      if (v === null || v === undefined || String(v).trim() === '') {
        return api({ action: 'libset', key: 'taxRate', value: taxNum(TAX_DEFAULT) }).then(function () {
          taxRate = TAX_DEFAULT; if (el) el.value = TAX_DEFAULT;
        });
      }
      var s = String(v).trim();
      if (isFinite(num(s))) { taxRate = s; if (el) el.value = s; }
    }).catch(function () {
      if (retry) setTimeout(function () { loadTaxRemote(false); }, 3000);
    });
  }
  function initTax() {
    var el = $('taxRate');
    // v1.0.221：税点不再按本机记，清掉旧值避免各机器不一致（13% 那批）
    try { localStorage.removeItem('kk_tax_rate'); } catch (e) { }
    if (!el) return;
    el.value = taxRate;
    el.addEventListener('input', function () { taxRate = el.value; });
    el.addEventListener('change', function () {
      taxRate = el.value;
      var t = String(taxRate).trim() === '' ? '0' : String(taxRate).trim();
      api({ action: 'libset', key: 'taxRate', value: taxNum(t) }).then(function (r) {
        if (r && r.ok) toast('税点已统一设为 ' + t + '% —— 所有人同步生效，填含税单价 / 总金额会自动算出不含税');
        else toast('税点没存上：' + ((r && r.msg) || '请重试'));
      }).catch(function () { toast('税点没存上，请检查网络后重试'); });
    });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
    loadTaxRemote(true);
  }
  // 编辑模式：把不含税结果写进 mods（与原值相同则清理该改动）
  function autoNotaxMod(it, id, pair, rawVal) {
    var s = String(rawVal == null ? '' : rawVal).trim();
    if (!s) return null;
    var nv = notaxOf(s);
    if (!isFinite(nv)) return null;
    var ov = String(val(it, pair) == null ? '' : val(it, pair)).trim();
    mods[id] = mods[id] || {};
    if (String(nv) === ov) delete mods[id][pair]; else mods[id][pair] = String(nv);
    if (!Object.keys(mods[id]).length) delete mods[id];
    return nv;
  }
  // 录入表：直接写行数据
  function autoNotaxRow(row, pair, rawVal) {
    var s = String(rawVal == null ? '' : rawVal).trim();
    if (!s) return null;
    var nv = notaxOf(s);
    if (!isFinite(nv)) return null;
    row[pair] = String(nv);
    return nv;
  }
  function fillPairInput(tr, pair, pv) {
    if (!tr || pv === null || !tr.querySelector) return;
    var pi = tr.querySelector('input.cellin[data-k="' + pair + '"]');
    if (!pi) return;
    pi.value = pv;
    if (pi.classList) pi.classList.add('dirty');
    var ptd = pi.closest ? pi.closest('td') : null;
    if (ptd) ptd.classList.add('dirty-td');
  }
  // v1.0.203 回车跳到同列下一行（Excel 手感）：在 tbody 里按「列的位置」往下找可编辑格
  function cellEditableIn(td) {
    if (!td) return null;
    return td.querySelector('input.cellin, select.stsel[data-k]');
  }
  function moveCellVert(el, dir) {
    var tr = el.closest ? el.closest('tr') : null;
    if (!tr || !tr.parentNode) return false;
    var rows = Array.prototype.slice.call(tr.parentNode.children);
    var ri = rows.indexOf(tr);
    var td = el.closest ? el.closest('td') : null;
    if (ri < 0 || !td) return false;
    var ci = Array.prototype.slice.call(tr.children).indexOf(td);
    if (ci < 0) return false;
    for (var r = ri + dir; r >= 0 && r < rows.length; r += dir) {
      var tds = rows[r].children;
      if (!tds || ci >= tds.length) continue;
      var t = cellEditableIn(tds[ci]);
      if (t) {
        t.focus();
        try { if (t.select) t.select(); } catch (e) { }
        return true;
      }
    }
    // v1.0.241：虚拟滚动下，到渲染区边界时按数据顺序移动到下一/上一行
    if (_vrRows.length > VIRTUAL_THRESHOLD && _vrRenderedFrom >= 0 && tr.dataset && tr.dataset.id) {
      var _cid = String(tr.dataset.id);
      var _idx = -1;
      for (var _q = 0; _q < _vrRows.length; _q++) { if (String(_vrRows[_q].id) === _cid) { _idx = _q; break; } }
      var _ni = _idx + dir;
      if (_idx >= 0 && _ni >= 0 && _ni < _vrRows.length) {
        var _tr2 = seekVirtualTo(_ni);
        if (_tr2) {
          var _td2 = _tr2.children[ci];
          var _t2 = _td2 ? cellEditableIn(_td2) : null;
          if (_t2) { _t2.focus(); try { if (_t2.select) _t2.select(); } catch (_e) { } return true; }
        }
      }
    }
    return false;
  }
  // v1.0.207 arrow-key navigation: left/right jump to the neighbour editable cell
  function moveCellHoriz(el, dir) {
    var tr = el.closest ? el.closest('tr') : null;
    if (!tr) return false;
    var td = el.closest ? el.closest('td') : null;
    if (!td) return false;
    var tds = Array.prototype.slice.call(tr.children);
    var ci = tds.indexOf(td);
    if (ci < 0) return false;
    for (var i = ci + dir; i >= 0 && i < tds.length; i += dir) {
      var t = cellEditableIn(tds[i]);
      if (t) {
        t.focus();
        try { if (t.select) t.select(); } catch (e) { }
        return true;
      }
    }
    return false;
  }
  // ---------- v1.0.206 Excel 式填充柄：拖动单元格右下角小方块，把该格内容复制到同列其它行 ----------
  var fhEl = null, fhSrc = null, fhLast = null, fhTargets = [], fhDragging = false;
  function fhTr(el) { return (el && el.closest) ? el.closest('tr') : null; }
  function fhTd(el) { return (el && el.closest) ? el.closest('td') : null; }
  function fhCol(el) {
    var td = fhTd(el), tr = fhTr(el);
    if (!td || !tr) return -1;
    return Array.prototype.slice.call(tr.children).indexOf(td);
  }
  function fhCellAt(tr, ci, k) {
    var td = (tr && tr.children) ? tr.children[ci] : null;
    return td ? td.querySelector('input.cellin[data-k="' + k + '"]') : null;
  }
  function fhEnsure() {
    if (fhEl) return fhEl;
    fhEl = document.createElement('div');
    fhEl.className = 'fillhandle';
    fhEl.title = '拖动可把本格内容复制到下面若干行（双击自动填到底）';
    fhEl.addEventListener('mousedown', fhDown);
    fhEl.addEventListener('dblclick', function (e) { e.preventDefault(); fhFillDown(); });
    document.body.appendChild(fhEl);
    return fhEl;
  }
  function fhMove(el) {
    if (!el || !el.getBoundingClientRect) return;
    var h = fhEnsure(), r = el.getBoundingClientRect();
    h.style.left = (r.right - 5) + 'px';
    h.style.top = (r.bottom - 5) + 'px';
    h.style.display = 'block';
    fhSrc = el;
    fhLast = el;
  }
  function fhClearHl() {
    fhTargets.forEach(function (x) { var td = fhTd(x); if (td && td.classList) td.classList.remove('fh-hl'); });
    fhTargets = [];
  }
  function fhHide() {
    if (fhEl) fhEl.style.display = 'none';
    fhClearHl();
    fhSrc = null;
  }
  function fhOnMove(e) {
    if (!fhDragging || !fhSrc) return;
    var el = document.elementFromPoint(e.clientX, e.clientY);
    var tr = fhTr(el), srcTr = fhTr(fhSrc);
    if (!tr || !srcTr) return;
    var rows = srcTr.parentNode ? Array.prototype.slice.call(srcTr.parentNode.children) : [];
    var i0 = rows.indexOf(srcTr), i1 = rows.indexOf(tr);
    var ci = fhCol(fhSrc), k = fhSrc.dataset ? fhSrc.dataset.k : '';
    if (i0 < 0 || i1 < 0 || ci < 0 || !k) return;
    fhClearHl();
    var step = i1 >= i0 ? 1 : -1;
    for (var i = i0 + step; step > 0 ? i <= i1 : i >= i1; i += step) {
      var t = fhCellAt(rows[i], ci, k);
      if (t) { var td = fhTd(t); if (td && td.classList) td.classList.add('fh-hl'); fhTargets.push(t); }
    }
  }
  function fhDown(e) {
    var src0 = fhSrc || fhLast;
    if (!src0) return;
    fhSrc = src0;
    e.preventDefault();
    e.stopPropagation();
    fhDragging = true;
    document.addEventListener('mousemove', fhOnMove);
    document.addEventListener('mouseup', fhUp);
  }
  function fhUp() {
    document.removeEventListener('mousemove', fhOnMove);
    document.removeEventListener('mouseup', fhUp);
    if (!fhDragging) return;
    fhDragging = false;
    var els = fhTargets.slice(), src = fhSrc;
    fhClearHl();
    if (src && els.length) fhFill(src, els);
  }
  function fhFill(src, inputs) {
    var v = src.value, n = 0;
    inputs.forEach(function (t) {
      if (!t || !t.dataset) return;
      t.value = v;
      try { t.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { }
      n++;
    });
    if (n) toast('已向下填充 ' + n + ' 行');
    return n;
  }
  // 双击填充柄：一直填到本列下面第一个已有值的行之前
  function fhFillDown() {
    var src1 = fhSrc || fhLast;
    if (!src1) return;
    fhSrc = src1;
    var srcTr = fhTr(fhSrc), ci = fhCol(fhSrc), k = fhSrc.dataset ? fhSrc.dataset.k : '';
    if (!srcTr || ci < 0 || !k) return;
    var rows = srcTr.parentNode ? Array.prototype.slice.call(srcTr.parentNode.children) : [];
    var i0 = rows.indexOf(srcTr), out = [];
    for (var i = i0 + 1; i < rows.length; i++) {
      var t = fhCellAt(rows[i], ci, k);
      if (!t) break;
      if (String(t.value == null ? '' : t.value).trim()) break;
      out.push(t);
    }
    if (out.length) fhFill(fhSrc, out); else toast('下面已经没有空行可填');
  }

  // 逐格改动记入 mods（未保存），并高亮该格
  function onCellEdit(e) {
    var el = e.target;
    if (!editMode || !el || !el.dataset) return;
    var isIn = !!(el.classList && el.classList.contains('cellin'));
    var isSel = !!(el.classList && el.classList.contains('stsel') && el.dataset.k);
    if (!isIn && !isSel) return;
    var tr = el.closest ? el.closest('tr') : null;
    if (!tr || !tr.dataset.id) return;
    var id = tr.dataset.id, k = el.dataset.k;
    if (!k) return;
    var it = items.find(function (x) { return String(x.id) === String(id); });
    var ov = it ? val(it, k) : '';
    var orig = String(ov == null ? '' : ov).trim();
    var v = String(el.value == null ? '' : el.value).trim();
    mods[id] = mods[id] || {};
    if (v === orig) delete mods[id][k]; else mods[id][k] = v;
    if (!Object.keys(mods[id]).length) delete mods[id];
    var dirty = !!(mods[id] && mods[id][k] != null);
    if (el.classList) { if (dirty) el.classList.add('dirty'); else el.classList.remove('dirty'); }
    var td = el.closest ? el.closest('td') : null;
    if (td) { if (dirty) td.classList.add('dirty-td'); else td.classList.remove('dirty-td'); }
    // v1.0.203 填了含税单价 / 总金额 → 按税点自动算出不含税
    if (k === 'price_tax' || k === 'amount_tax' || k === 'w_orig') {
      var _mt = mods[id] || {};
      var _ptv = String(k === 'price_tax' ? v : (_mt['price_tax'] != null ? _mt['price_tax'] : (val(it, 'price_tax') || ''))).trim();
      var _wv = String(k === 'w_orig' ? v : (_mt['w_orig'] != null ? _mt['w_orig'] : (val(it, 'w_orig') || ''))).trim();
      var _atv = String(k === 'amount_tax' ? v : (_mt['amount_tax'] != null ? _mt['amount_tax'] : (val(it, 'amount_tax') || ''))).trim();
      // price_tax changed -> always recompute amount_tax ; w_orig changed -> only fill when amount_tax empty
      if (k === 'price_tax' || k === 'w_orig') {
        var _calc = amountTaxOf(_ptv, _wv);
        if (isFinite(_calc)) {
          var _old = String(val(it, 'amount_tax') == null ? '' : val(it, 'amount_tax')).trim();
          mods[id] = mods[id] || {};
          if (String(_calc) === _old) delete mods[id]['amount_tax']; else mods[id]['amount_tax'] = String(_calc);
          if (!Object.keys(mods[id]).length) delete mods[id];
          _atv = String(_calc);
          fillPairInput(tr, 'amount_tax', _atv);
        }
      }
      if (dirty && k === 'price_tax') {
        var _pvA = autoNotaxMod(it, id, 'price_notax', v);
        fillPairInput(tr, 'price_notax', _pvA);
      }
      if (dirty && k === 'amount_tax') {
        var _pvB = autoNotaxMod(it, id, 'amount_notax', v);
        fillPairInput(tr, 'amount_notax', _pvB);
      }
      if (k !== 'amount_tax' && _atv) {
        var _pvC = autoNotaxMod(it, id, 'amount_notax', _atv);
        fillPairInput(tr, 'amount_notax', _pvC);
      }
    }
    syncBar();
  }
  // 统一保存：每条记录只提交自己改动过的字段（各条可以不同）
  async function saveAllEdits() {
    var ids = Object.keys(mods).filter(function (id) { return Object.keys(mods[id]).length; });
    if (!ids.length) { toast('没有改动'); return; }
    var payload = ids.map(function (id) {
      var f = {};
      Object.keys(mods[id]).forEach(function (k) {
        var v = mods[id][k];
        if (k === 'purchase_date' || k === 'warehouse_date' || k === 'due_date') v = normDate(v);
        f[K2DB[k] || k] = v;
      });
      return { id: parseInt(id, 10), fields: f };
    });
    var n = modCount();
    $('rowSaveBtn').disabled = true;
    try {
      var bgroups = splitBatches(payload, null);
      var updated = 0, cells = 0;
      for (var bg = 0; bg < bgroups.length; bg++) {
        var bres = await api({ action: 'batchsave', items: bgroups[bg].items });
        updated += (bres.updated || 0); cells += (bres.cells || 0);
      }
      mods = {}; editMode = false; selId = null;
      toast('已保存 ' + updated + ' 条记录、共 ' + (cells || n) + ' 处改动');
      await load();
    } catch (e) { toast(e.message, false); $('rowSaveBtn').disabled = false; }
  }
  function cancelEditMode() {
    var n = modCount();
    if (n && !confirm('放弃 ' + n + ' 处未保存的改动？')) return;
    mods = {}; editMode = false;
    render();
    toast(n ? ('已放弃 ' + n + ' 处改动') : '已退出编辑');
  }

  // ---------- 单行动作 ----------
  async function doAdvance() {
    var it = items.find(function (x) { return String(x.id) === String(selId); });
    var nx = it ? nextOrd(it) : '';
    if (!nx) { toast('已是最后阶段', false); return; }
    try {
      await api({ action: 'setfield', id: it.id, field: 'ord_status', value: nx });
      toast('订单状态已推进到「' + nx + '」');
      await load();
    } catch (e) { toast(e.message, false); }
  }
  async function doNextProc(id) {
    var it = items.find(function (x) { return String(x.id) === String(id); });
    if (!it) return;
    var f = flowOf(it), s = stepOf(it);
    if (!f.length) { openProc([it.id]); return; }
    if (s >= f.length) { toast('工序已全部完成', false); return; }
    try {
      await api({ action: 'batchset', ids: [it.id], fields: { process_step: String(s + 1) } });
      // v1.0.228：本地即时生效，只重画这一行，不再整表重载（原 await load() 要重新拉全量分页，慢且会闪）
      it.process_step = String(s + 1);
      repaintRow(it);
      renderStats();
      cacheSave(items);
      toast('工序已推进到「' + f[s] + '」');
    } catch (e) { toast(e.message, false); }
  }
  async function doSwitchBoard() {
    var it = items.find(function (x) { return String(x.id) === String(selId); });
    if (!it) return;
    var to = it.status === 'ordered' ? 'inventory' : 'ordered';
    try {
      await api({ action: 'setfield', id: it.id, field: 'status', value: to });
      toast('已转为' + statusLabel(to));
      await load();
    } catch (e) { toast(e.message, false); }
  }
  async function doDelete() {
    var it = items.find(function (x) { return String(x.id) === String(selId); });
    if (!it) return;
    if (!confirm('确认删除该条记录？不可恢复。')) return;
    try {
      await api({ action: 'delete', id: it.id });
      selId = null;
      toast('已删除');
      await load();
    } catch (e) { toast(e.message, false); }
  }

  // ---------- 批量操作 ----------
  function pickIds() { return Object.keys(picks).filter(function (k) { return picks[k]; }).map(function (k) { return parseInt(k, 10); }); }
  async function batchBoard(to) {
    var ids = pickIds();
    if (!ids.length) return;
    var label = to === 'ordered' ? '生产中' : '库存';
    if (!confirm('把选中的 ' + ids.length + ' 条转为「' + label + '」？')) return;
    try {
      var r = await api({ action: 'batchset', ids: ids, fields: { status: to } });
      toast('已转 ' + r.updated + ' 条到「' + label + '」');
      picks = {};
      await load();
    } catch (e) { toast(e.message, false); }
  }
  async function batchDelete() {
    var ids = pickIds();
    if (!ids.length) return;
    if (!confirm('确认删除选中的 ' + ids.length + ' 条记录？不可恢复。')) return;
    try {
      var r = await api({ action: 'batchdel', ids: ids });
      toast('已删除 ' + r.deleted + ' 条');
      picks = {}; selId = null;
      await load();
    } catch (e) { toast(e.message, false); }
  }
  // （v1.0.197 起批量改值弹窗取消，改为整表逐格编辑）

  // ---------- 工序编辑 ----------
  function openProc(ids) {
    procTargets = ids && ids.length ? ids : pickIds();
    if (!procTargets.length && selId != null) procTargets = [selId];
    if (!procTargets.length) { toast('请先选中要设工序的行', false); return; }
    var first = items.find(function (x) { return String(x.id) === String(procTargets[0]); });
    procChain = first ? flowOf(first).slice() : [];
    $('procTitle').textContent = procTargets.length > 1
      ? ('设置工序链（应用到 ' + procTargets.length + ' 条）')
      : ('设置工序链 · ' + (first && first.code ? first.code : ('#' + procTargets[0])));
    $('procSearch').value = '';
    renderProcLib();
    renderProcChain(first);
    $('procMask').classList.add('show');
  }
  function renderProcLib() {
    var q = String($('procSearch').value || '').trim().toLowerCase();
    $('procLib').innerHTML = procLib.filter(function (p) { return !q || p.toLowerCase().indexOf(q) >= 0; })
      .map(function (p) {
        var on = procChain.indexOf(p) >= 0;
        return '<span data-p="' + esc(p) + '" class="' + (on ? 'on' : '') + '">' + esc(p) + '</span>';
      }).join('') || '<span style="border:none;color:#94a3b8">无匹配工序</span>';
  }
  function renderProcChain(first) {
    $('procChain').innerHTML = procChain.length ? procChain.map(function (p, i) {
      var s = first ? stepOf(first) : 0;
      var isCur = (i + 1) === s;
      return '<div class="ci' + (isCur ? ' cur' : '') + '"><span class="no">' + (i + 1) + '</span><span class="nm">' + esc(p) + (isCur ? ' <span style="color:#1d4ed8;font-size:11px">进行中</span>' : '') + '</span>' +
        '<button data-pc="up" data-i="' + i + '" title="上移">↑</button>' +
        '<button data-pc="down" data-i="' + i + '" title="下移">↓</button>' +
        '<button data-pc="del" data-i="' + i + '" title="移除">✕</button></div>';
    }).join('') : '<div class="none">还没有选工序 —— 从左侧点选，按加工先后顺序排列</div>';
    var sel = $('procCur');
    var cur = first ? stepOf(first) : 0;
    sel.innerHTML = '<option value="0">—（未开始）</option>' + procChain.map(function (p, i) {
      return '<option value="' + (i + 1) + '">' + esc('第' + (i + 1) + '道：' + p) + '</option>';
    }).join('');
    sel.value = String(Math.min(cur, procChain.length) || 0);
    $('procHint').textContent = procChain.length ? ('共 ' + procChain.length + ' 道工序，当前进度 ' + Math.round(Math.min(cur, procChain.length) / procChain.length * 100) + '%') : '';
  }
  async function saveProc(sameContract) {
    if (!procChain.length) { toast('请至少选择一道工序', false); return; }
    var step = parseInt($('procCur').value, 10) || 0;
    if (step < 1) step = 1;
    var ids = procTargets.slice();
    var first = items.find(function (x) { return String(x.id) === String(ids[0]); });
    if (sameContract && first && String(first.contract_no || '').trim()) {
      var ck = String(first.contract_no).trim();
      ids = items.filter(function (x) { return String(x.contract_no || '').trim() === ck; }).map(function (x) { return x.id; });
    }
    try {
      var r = await api({ action: 'batchset', ids: ids, fields: { process_flow: JSON.stringify(procChain), process_step: String(step) } });
      $('procMask').classList.remove('show');
      toast('工序已保存（' + r.updated + ' 条 · ' + procChain.length + ' 道 · 进行到第 ' + step + ' 道）');
      picks = {};
      await load();
    } catch (e) { toast(e.message, false); }
  }
  async function openLib() {
    await loadLib();
    $('libText').value = procLib.join('\n');
    $('libMask').classList.add('show');
  }
  async function saveLib() {
    var arr = $('libText').value.split('\n').map(function (s) { return s.trim(); }).filter(function (s) { return s; });
    if (!arr.length) { toast('工序库不能为空', false); return; }
    try {
      await api({ action: 'libset', key: 'processLib', value: arr });
      procLib = arr;
      $('libMask').classList.remove('show');
      toast('工序库已保存（' + arr.length + ' 项）');
    } catch (e) { toast(e.message, false); }
  }

  // ---------- 导入 ----------
  var IMP_COLS = ['purchaseDate', 'warehouseDate', 'warehouse', 'grade', 'surface', 'filmStatus', 'thickness', 'width', 'length',
    'wOrig', 'wNow', 'wGross', 'count', 'prodStatus', 'code', 'type', 'origin',
    'priceTax', 'priceNotax', 'amountTax', 'amountNotax', 'supplier',
    'contractNo', 'customer', 'follower', 'dueDate', 'note', 'salePrice',
    'processFlow', 'processStep', 'invStatus', 'ordStatus', 'status'];
  var H2F = [
    [/客户名称|客户单位|客户/, 'customer'],
    [/跟单员|跟单人|业务员|负责人/, 'follower'],
    [/预期交期|交货日期|交期|交货期/, 'dueDate'],
    [/采购日期|采购时间|进货日期|采购/, 'purchaseDate'],
    [/进仓日期|入仓日期|入库日期|仓库日期|进仓/, 'warehouseDate'],
    [/仓库|加工厂|存放/, 'warehouse'],
    [/钢种|材质|牌号/, 'grade'],
    [/表面|surface/i, 'surface'],
    [/保护膜状态|保护膜|贴膜/, 'filmStatus'],
    [/厚度/, 'thickness'],
    [/宽度/, 'width'],
    [/长度/, 'length'],
    [/原重|原始重量|出厂重量/, 'wOrig'],
    [/现重|当前重量|实际重量/, 'wNow'],
    [/毛重/, 'wGross'],
    [/卷数|张数|数量|件数/, 'count'],
    [/工序链|工序流程|加工工序/, 'processFlow'],
    [/当前工序|工序进度|加工进度/, 'processStep'],
    [/生产状态|加工状态|生产/, 'prodStatus'],
    [/编号|货号|卷号|流水/, 'code'],
    [/合同号|合同编号|合同/, 'contractNo'],
    [/备注|说明/, 'note'],
    [/类型|品名|品类/, 'type'],
    [/产地|厂家|钢厂/, 'origin'],
    [/含税.*单价|单价.*含税/, 'priceTax'],
    [/不含税.*单价|单价.*不含税/, 'priceNotax'],
    [/单价/, 'priceNotax'],
    [/含税.*(总金额|金额)|(总金额|金额).*含税/, 'amountTax'],
    [/不含税.*(总金额|金额)|(总金额|金额).*不含税/, 'amountNotax'],
    [/总金额|金额/, 'amountNotax'],
    [/供应商|供货商|卖家/, 'supplier'],
    [/销售定价|销售价|售价|定价/, 'salePrice'],
    [/库存状态/, 'invStatus'],
    [/订单状态/, 'ordStatus'],
    [/状态|入仓类型|板块|货物/, 'statusRaw']
  ];
  function fieldOfHeader(h) {
    h = String(h || '').trim();
    if (!h) return '';
    for (var i = 0; i < H2F.length; i++) if (H2F[i][0].test(h)) return H2F[i][1];
    return '';
  }
  function fuzzyIn(v, arr) {
    v = String(v == null ? '' : v).trim();
    if (!v) return '';
    if (arr.indexOf(v) >= 0) return v;
    for (var i = 0; i < arr.length; i++) if (v.indexOf(arr[i]) >= 0 || arr[i].indexOf(v) >= 0) return arr[i];
    return '';
  }
  function mapStatusRaw(v) {
    v = String(v == null ? '' : v).trim();
    if (!v) return {};
    var i = fuzzyIn(v, ENUM_INV);
    if (i) return { invStatus: i, status: 'inventory' };
    var o = fuzzyIn(v, ENUM_ORD);
    if (o) return { ordStatus: o, status: 'ordered' };
    if (v.indexOf('生产') >= 0 || v.indexOf('接单') >= 0 || /ordered/i.test(v)) return { status: 'ordered' };
    if (v.indexOf('库存') >= 0 || /inventory/i.test(v)) return { status: 'inventory' };
    return {};
  }
  function applyStatusMap(it) {
    var sr = mapStatusRaw(it.statusRaw);
    var defBoard = $('impDefStatus').value || 'inventory';
    if (it.invStatus) it.invStatus = fuzzyIn(it.invStatus, ENUM_INV) || '';
    if (it.ordStatus) it.ordStatus = fuzzyIn(it.ordStatus, ENUM_ORD) || '';
    if (sr.invStatus) it.invStatus = it.invStatus || sr.invStatus;
    if (sr.ordStatus) it.ordStatus = it.ordStatus || sr.ordStatus;
    if (it.invStatus && it.ordStatus) it.ordStatus = '';
    if (it.ordStatus) it.status = 'ordered';
    else if (it.invStatus) it.status = 'inventory';
    else it.status = sr.status || defBoard;
    // 工序链：文本 "开平/飞剪" → JSON 数组
    if (it.processFlow && typeof it.processFlow === 'string') {
      var arr = it.processFlow.split(/[→>\-,\/，、|]+/).map(function (s) { return s.trim(); }).filter(function (s) { return s; });
      it.processFlow = arr.length ? JSON.stringify(arr) : '';
      if (!it.processStep && arr.length) it.processStep = '0';
    }
    it.statusRaw = '';
    return it;
  }
  function buildRowsFromAoA(aoa, hasHeader) {
    if (!aoa || !aoa.length) return null;
    var start = hasHeader ? 1 : 0;
    var warn = '';
    var map = {};
    if (hasHeader) {
      var used = {};
      (aoa[0] || []).forEach(function (h, j) {
        var f = fieldOfHeader(h);
        if (f && !used[f]) { used[f] = 1; map[j] = f; }
      });
      if (Object.keys(map).length < 3) { map = {}; hasHeader = false; start = 0; }
    }
    if (!hasHeader) {
      var n = (aoa[0] || []).length;
      if (n > IMP_COLS.length) warn = '检测到 ' + n + ' 列，模板是 ' + IMP_COLS.length + ' 列：多出的列会被忽略。';
      else if (n < IMP_COLS.length) warn = '⚠️ 没有识别到表头，已按「列顺序」导入。当前表只有 ' + n + ' 列，模板是 ' + IMP_COLS.length + ' 列 —— 列数不一致时字段会错位（例如把「类型」的值填进「合同编号」）。建议：勾选「第一行是表头」让系统按列名对应，或先把列补齐。';
      for (var j2 = 0; j2 < IMP_COLS.length; j2++) map[j2] = IMP_COLS[j2];
    }
    var out = [];
    for (var i = start; i < aoa.length; i++) {
      var row = aoa[i];
      if (!row || !row.length) continue;
      var allEmpty = row.every(function (c) { return c == null || String(c).trim() === ''; });
      if (allEmpty) continue;
      var it = {};
      for (var jj in map) { if (row[jj] !== undefined) it[map[jj]] = row[jj]; }
      applyStatusMap(it);
      out.push(it);
    }
    return out.length ? { rows: out, warn: warn } : null;
  }
  function showPrev(res) {
    impRows = res.rows;
    var rows = res.rows;
    var _notaxN = notaxApply(rows);
    var prev = $('impPrev');
    prev.style.display = 'block';
    var showCols = ['purchaseDate', 'warehouseDate', 'warehouse', 'grade', 'surface', 'thickness', 'width', 'length', 'wOrig', 'wNow', 'count', 'contractNo', 'customer', 'follower', 'dueDate'];
    var heads = ['采购日期', '进仓日期', '仓库/加工厂', '钢种', '表面', '厚度', '宽度', '长度', '原重/KG', '现重/KG', '卷数/张数', '合同编号', '客户名称', '跟单员', '预期交期'];
    var body = rows.slice(0, 5).map(function (it) {
      return '<tr>' + showCols.map(function (c) { return '<td>' + esc(it[c]) + '</td>'; }).join('') +
        '<td>…</td><td>' + esc(boardLabel(it.status)) + '</td><td>' + esc(it.invStatus || '') + '</td><td>' + esc(it.ordStatus || '') + '</td></tr>';
    }).join('');
    prev.innerHTML = '<table><thead><tr>' + heads.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '<th>…</th><th>入仓类型</th><th>库存状态</th><th>订单状态</th></tr></thead><tbody>' + body + '</tbody></table>' +
      '<div style="padding:8px 10px;font-size:12px;color:#475569;background:#f8fafc">共解析 <b>' + rows.length + '</b> 条（预览前 5 条，日期自动规范为 YYYY-MM-DD，状态列已按清单归位）</div>';
    var _tip = prev.querySelector('div');
    if (_tip && typeof _notaxN === 'number' && _notaxN > 0) _tip.textContent += ' · 含税价已按 ' + (String(taxRate).trim() === '' ? '0' : taxRate) + '% 税点自动算出不含税 ' + _notaxN + ' 处';
    var w = $('impWarn');
    if (res.warn) { w.innerHTML = res.warn; w.className = 'imp-warn show'; }
    else { w.innerHTML = ''; w.className = 'imp-warn'; }
    $('impGo').disabled = false;
  }
  function openImp() {
    impRows = null;
    $('impFile').value = '';
    $('impPaste').value = '';
    $('impPrev').style.display = 'none';
    $('impPrev').innerHTML = '';
    $('impWarn').className = 'imp-warn';
    $('impGo').disabled = true;
    $('impZone').className = 'imp-zone';
    $('impZone').innerHTML = $('impZone').getAttribute('data-html') || $('impZone').innerHTML;
    $('impDefStatus').value = dataBoard(board);
    var _isIn = board === 'intake';
    var _isPurReq = board === 'purchase' && purSheet === 'req';
    var _toSheet = _isIn || _isPurReq;
    var _tip = $('impIntakeTip');
    if (_tip) {
      if (!_tip.getAttribute('data-orig')) _tip.setAttribute('data-orig', _tip.innerHTML);
      _tip.innerHTML = _isPurReq
        ? '🛒 <b>当前是「采购清单 · Sheet1 采购需求录入」</b>：导入的数据会先放进<b>采购需求表格</b>（不会直接变成采购清单）—— 核对后点「🛒 提交采购需求」。'
        : _tip.getAttribute('data-orig');
      _tip.style.display = _toSheet ? '' : 'none';
    }
    if ($('impDefStatus') && $('impDefStatus').closest) {
      var _lb = $('impDefStatus').closest('label');
      if (_lb) _lb.style.display = _toSheet ? 'none' : '';
    }
    if ($('impGo')) $('impGo').textContent = _isPurReq ? '导入到采购需求表格' : (_isIn ? '导入到入仓表格' : '确认导入');
    $('impMask').classList.add('show');
  }
  async function handleFile(file) {
    if (typeof XLSX === "undefined") {
      toast("\u6b63\u5728\u51c6\u5907 Excel \u89e3\u6790\u6a21\u5757\u2026");
      try { await ensureXlsx(); } catch (e) { toast(e.message, false); return; }
    }
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var wb = XLSX.read(e.target.result, { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        var hasHeader = $('impHasHeader').checked;
        if (aoa.length && !hasHeader) {
          var hits = 0;
          (aoa[0] || []).forEach(function (c) { if (fieldOfHeader(c)) hits++; });
          if (hits >= 3) hasHeader = true;
        }
        var res = buildRowsFromAoA(aoa, hasHeader);
        if (!res) { toast('未解析到有效数据行', false); return; }
        res.rows.forEach(function (it) {
          it.purchaseDate = normDate(it.purchaseDate) || todayStr();
          it.warehouseDate = normDate(it.warehouseDate) || todayStr();
          it.dueDate = normDate(it.dueDate);
        });
        $('impZone').className = 'imp-zone has';
        $('impZone').innerHTML = '✅ ' + esc(file.name) + ' · ' + res.rows.length + ' 条';
        showPrev(res);
      } catch (err) {
        toast('解析失败：' + err.message, false);
      }
    };
    reader.readAsArrayBuffer(file);
  }
  function handlePaste() {
    var txt = $('impPaste').value;
    if (!txt.trim()) { toast('请先粘贴表格内容', false); return; }
    var lines = txt.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim() !== ''; });
    var aoa = lines.map(function (l) {
      return (l.indexOf('\t') >= 0 ? l.split('\t') : l.split(',')).map(function (c) { return c.replace(/^"|"$/g, '').trim(); });
    });
    var hits = 0;
    (aoa[0] || []).forEach(function (c) { if (fieldOfHeader(c)) hits++; });
    var res = buildRowsFromAoA(aoa, hits >= 3);
    if (!res) { toast('未解析到有效数据行', false); return; }
    res.rows.forEach(function (it) {
      it.purchaseDate = normDate(it.purchaseDate) || todayStr();
      it.warehouseDate = normDate(it.warehouseDate) || todayStr();
      it.dueDate = normDate(it.dueDate);
    });
    showPrev(res);
  }
  async function doImport() {
    if (!impRows || !impRows.length) return;
    // v1.0.203 入仓板块 / v1.0.217 采购需求录入：数据先进录入表格（还能补/改），提交后才写库
    if (board === 'intake') { impToIntake(); $('impMask').classList.remove('show'); return; }
    if (board === 'purchase' && purSheet === 'req') { impToPur(); $('impMask').classList.remove('show'); return; }
    $('impGo').disabled = true;
    $('impGo').textContent = '导入中…';
    try {
      var payload = impRows.map(function (it) {
        var o = {};
        IMP_COLS.forEach(function (c) { o[c] = it[c]; });
        return o;
      });
      notaxApply(payload);
      // v1.0.217 导入同样分批，避免大数据量撞网关 413
      var groups = splitBatches(payload, null);
      var done = 0, skipped = 0, failAt = -1, emsg = '';
      for (var gi = 0; gi < groups.length; gi++) {
        var okk = false;
        for (var at = 0; at < 3 && !okk; at++) {
          try {
            var rr = await api({ action: 'import', rows: groups[gi].items });
            done += (rr.imported || 0); skipped += (rr.skipped || 0); okk = true;
          } catch (e) {
            emsg = (e && e.message) ? e.message : String(e);
            if (at < 2) await new Promise(function (res) { setTimeout(res, 900); });
          }
        }
        if (!okk) { failAt = gi; break; }
        $('impGo').textContent = '导入中 ' + done + '/' + payload.length;
      }
      $('impMask').classList.remove('show');
      if (failAt < 0) {
        toast('导入成功 ' + done + ' 条' + (skipped ? '，跳过 ' + skipped + ' 条' : ''));
      } else {
        toast('已导入 ' + done + ' 条；剩下的批次没成功（' + emsg + '），请重新导入未成功的行', false);
      }
      await load();
    } catch (e) {
      toast(e.message, false);
    }
    $('impGo').disabled = false;
    $('impGo').textContent = '确认导入';
  }

  // ---------- 导出 ----------
  function doExport() {
    var rows = visibleRows();
    var cols = colsCore(board).filter(function (c) { return ['proc', 'bar'].indexOf(c.sp) < 0; });
    var head = cols.map(function (c) { return c.t; }).concat(['入仓类型']).map(function (h) { return '"' + h + '"'; });
    var lines = [head.join(',')];
    rows.forEach(function (it) {
      var arr = cols.map(function (c) {
        if (c.k === 'proc') return procCur(it);
        if (c.k === 'spec') return specOf(it);
        return val(it, c.k);
      }).concat([boardShort(it.status)]);
      lines.push(arr.map(function (c) {
        var s = c == null ? '' : String(c);
        return '"' + s.replace(/"/g, '""') + '"';
      }).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '跟单_' + boardShort(board) + '_' + todayStr() + '.csv';
    a.click();
  }

  // ---------- 事件 ----------
  function bind() {
    $('logoutBtn').addEventListener('click', function () { KKAuth.logout(); });
    Array.prototype.forEach.call(document.querySelectorAll('.stat'), function (el) {
      if (!el.dataset.st) return;
      el.addEventListener('click', function () {
        if (editMode) { toast('请先点「保存全部」或「取消编辑」', false); return; }
        board = el.dataset.st || 'inventory';
        if (board === 'intake') initInRows(IN_MIN);
        if (board === 'purchase') initPuRows(PU_MIN);
        selId = null;
        colF = {}; sortKey = ''; sortDir = '';
        closeFPanel();
        paintStats(el);
        render();
      });
    });
    $('kw').addEventListener('input', function () { kw = this.value.trim().toLowerCase(); renderTrack(); render(); });
    $('addBtn').addEventListener('click', function () { openEdit(null); });
    // v1.0.199 入仓板块
    if ($('inAddBtn')) $('inAddBtn').addEventListener('click', function () { inAdd(10); });
    if ($('inClearBtn')) $('inClearBtn').addEventListener('click', function () {
      if (!inRows.some(inHas)) { toast('表格本来就是空的'); return; }
      if (!confirm('清空入仓表格里已填的内容？（不会影响库存里的数据）')) return;
      inRows = []; inSeq = 0;
      initInRows(IN_MIN);
      render();
      toast('已清空');
    });
    if ($('inGoBtn')) { $('inGoBtn').textContent = IN_GO_LABEL; $('inGoBtn').addEventListener('click', doIntake); }
    // v1.0.217 采购清单：Sheet1 录入 / Sheet2 清单
    if ($('puAddBtn')) $('puAddBtn').addEventListener('click', function () { puAdd(10); });
    if ($('puClearBtn')) $('puClearBtn').addEventListener('click', function () {
      if (!puRows.some(puHas)) { toast('表格本来就是空的'); return; }
      if (!confirm('清空采购需求表格里已填的内容？（不会影响 Sheet2 已提交的采购清单）')) return;
      puRows = []; puSeq = 0;
      initPuRows(PU_MIN);
      render();
      toast('已清空');
    });
    if ($('puGoBtn')) { $('puGoBtn').textContent = PU_GO_LABEL; $('puGoBtn').addEventListener('click', doPurSubmit); }
    if ($('shReq')) $('shReq').addEventListener('click', function () { setPurSheet('req'); });
    if ($('shList')) $('shList').addEventListener('click', function () { setPurSheet('list'); });
    if ($('puBoughtBtn')) $('puBoughtBtn').addEventListener('click', function () { puMark('已买'); });
    if ($('puNotBtn')) $('puNotBtn').addEventListener('click', function () { puMark('未买'); });
    if ($('puToIntakeBtn')) $('puToIntakeBtn').addEventListener('click', puToIntake);
    $('tbody').addEventListener('paste', function (e) {
      if (board === 'intake') { inPaste(e); return; }
      if (board === 'purchase' && purSheet === 'req') puPaste(e);
    }, true);
    // v1.0.206 填充柄：单元格获得焦点时在右下角显示小方块，拖动即可向上/向下填充
    $('tbody').addEventListener('focusin', function (e) {
      var el = e.target;
      if (!el || !el.classList || !el.classList.contains('cellin')) { fhHide(); return; }
      fhMove(el);
    });
    $('tbody').addEventListener('focusout', function (e) {
      var el = e.target;
      if (!el || !el.classList || !el.classList.contains('cellin')) return;
      setTimeout(function () {
        if (fhDragging) return;
        var a = document.activeElement;
        if (a && a.classList && a.classList.contains('cellin')) { fhMove(a); return; }
        fhHide();
      }, 140);
    });
    document.addEventListener('scroll', fhHide, true);
    window.addEventListener('resize', fhHide);
    $('tbody').addEventListener('input', function (e) {
      var el = e.target;
      if (!el || !el.dataset || !el.dataset.r || el.dataset.id) return;
      var k = el.dataset.k;
      if (!k) return;
      var isPurReq = board === 'purchase' && purSheet === 'req';
      var srcAll = isPurReq ? puRows : inRows;
      var row = srcAll.filter(function (x) { return String(x._r) === String(el.dataset.r); })[0];
      if (!row) return;
      row[k] = el.value;
      // v1.0.203 含税 → 不含税自动填
      var _tr2 = el.closest ? el.closest('tr') : null;
      if (k === 'price_tax') {
        var _amtv = amountTaxOf(el.value, origOf(row));
        var _keep = String(row['amount_tax'] == null ? '' : row['amount_tax']).trim();
        if (isFinite(_amtv)) { row['amount_tax'] = String(_amtv); _keep = String(_amtv); fillPairInput(_tr2, 'amount_tax', _keep); }
        var _p1 = autoNotaxRow(row, 'price_notax', el.value);
        fillPairInput(_tr2, 'price_notax', _p1);
        if (_keep) { var _p2 = autoNotaxRow(row, 'amount_notax', _keep); fillPairInput(_tr2, 'amount_notax', _p2); }
      } else if (k === 'amount_tax') {
        var _p3 = autoNotaxRow(row, 'amount_notax', el.value);
        fillPairInput(_tr2, 'amount_notax', _p3);
      } else if (k === 'w_orig') {
        var _a2 = amountTaxOf(row['price_tax'], el.value);
        if (isFinite(_a2)) {
          row['amount_tax'] = String(_a2);
          fillPairInput(_tr2, 'amount_tax', String(_a2));
          var _p4 = autoNotaxRow(row, 'amount_notax', String(_a2));
          fillPairInput(_tr2, 'amount_notax', _p4);
        }
      }
      var last = srcAll[srcAll.length - 1];
      if (last && (isPurReq ? puHas(last) : inHas(last)) && !filterCount()) {
        if (isPurReq) puAdd(10); else inAdd(10);
      }
      renderStats();
      syncBar();
    });
    $('dlgClose').addEventListener('click', function () { $('editMask').classList.remove('show'); });
    $('dlgCancel').addEventListener('click', function () { $('editMask').classList.remove('show'); });
    $('editMask').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('show'); });
    $('dlgSave').addEventListener('click', saveEdit);
    $('dlgProcBtn').addEventListener('click', function () {
      var id = editingId;
      if (!id) { toast('请先保存该记录，再设置工序链', false); return; }
      openProc([id]);
    });
    Array.prototype.forEach.call($('stPick').children, function (b) {
      b.addEventListener('click', function () { editBoard = b.dataset.v; renderStPick(); });
    });
    ['f_wNow', 'f_wOrig'].forEach(function (id) {
      var el = $(id); if (el) el.addEventListener('input', autoTaxFill);
    });
    ['f_priceNotax', 'f_wNow', 'f_wOrig'].forEach(function (id) {
      var el = $(id); if (el) el.addEventListener('blur', autoAmount);
    });
    ['f_priceTax', 'f_amountTax'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', autoTaxFill);
      el.addEventListener('blur', autoTaxFill);
    });
    // 单行工具
    $('rowEditBtn').addEventListener('click', startRowEdit);
    $('rowSaveBtn').addEventListener('click', saveAllEdits);
    $('rowCancelBtn').addEventListener('click', cancelEditMode);
    $('rowAdvBtn').addEventListener('click', doAdvance);
    $('rowProcBtn').addEventListener('click', function () { if (selId != null) openProc([selId]); });
    $('rowBackBtn').addEventListener('click', doSwitchBoard);
    $('rowDelBtn').addEventListener('click', doDelete);
    // 我的单 / 工序库
    $('myOnlyBtn').addEventListener('click', function () {
      myOnly = !myOnly;
      if (myOnly && !myName) { toast('没取到你的姓名，请先在用户管理里设置姓名', false); myOnly = false; }
      else toast(myOnly ? ('只看我的单（跟单员 = ' + myName + '）') : '已取消「只看我的单」');
      render();
    });
    $('procLibBtn').addEventListener('click', openLib);
    // 批量
    $('batchProcBtn').addEventListener('click', function () { openProc(pickIds()); });
    $('batchOrdBtn').addEventListener('click', function () { batchBoard('ordered'); });
    $('batchInvBtn').addEventListener('click', function () { batchBoard('inventory'); });
    $('batchDelBtn').addEventListener('click', batchDelete);
    $('batchClearBtn').addEventListener('click', function () { picks = {}; render(); });
    $('batchAllBtn').addEventListener('click', function () {
      visibleRows().forEach(function (r) { picks[r.id] = true; });
      render();
    });
    // 追踪卡
    $('trackCard').addEventListener('click', function (e) {
      var t = e.target.closest('[data-tk]');
      if (!t) return;
      var act = t.dataset.tk;
      if (act === 'close') { trackOpen = false; renderTrack(); return; }
      if (act === 'only') {
        var by = t.dataset.by, v = t.dataset.v;
        colF = {}; colF[by] = { vals: [v], min: '', max: '' };
        render();
        toast('已筛选：' + by + ' = ' + v);
      }
    });
    // 表格：勾选 / 选中 / 工序按钮 / 双击
    // v1.0.241：表格滚动 → 虚拟滚动重绘可视区
    if ($('tblCard')) $('tblCard').addEventListener('scroll', onTblScroll, { passive: true });

    $('tbody').addEventListener('click', function (e) {
      // v1.0.240：状态单元格点击 → 弹出轻量浮层选择（替代原生 select）
      var stc = e.target.closest('.stsel-static');
      if (stc) {
        e.preventDefault(); e.stopPropagation();
        var trSt = e.target.closest('tr');
        if (trSt && trSt.dataset.id && !editMode) selId = parseInt(trSt.dataset.id, 10);
        stPickerOpen(stc);
        return;
      }
      var db = e.target.closest('.ddbtn');
      if (db) { e.preventDefault(); e.stopPropagation(); openDD(db); return; }
      var ck = e.target.closest('.rowck');
      if (ck) {
        var id = parseInt(ck.dataset.id, 10);
        if (ck.checked) picks[id] = true; else delete picks[id];
        selId = id;
        render();
        return;
      }
      var pb = e.target.closest('[data-act]');
      if (pb) {
        var act = pb.dataset.act, pid = parseInt(pb.dataset.id, 10);
        if (act === 'nextproc') { doNextProc(pid); return; }
        if (act === 'proc') { selId = pid; openProc([pid]); return; }
      }
      if (editMode) return;
      var tr = e.target.closest('tr');
      if (!tr || !tr.dataset.id) return;
      selId = parseInt(tr.dataset.id, 10);
      render();
    });
    $('thead').addEventListener('click', function (e) {
      if (e.target.id === 'ckAll') return;
      var b = e.target.closest('.fbtn');
      if (!b) return;
      var k = b.dataset.fk;
      if ($('fPanel').classList.contains('show') && $('fPanel').dataset.k === k) { closeFPanel(); return; }
      openFPanel(k, b);
    });
    $('thead').addEventListener('change', function (e) {
      if (e.target.id !== 'ckAll') return;
      var on = e.target.checked;
      visibleRows().forEach(function (r) { if (on) picks[r.id] = true; else delete picks[r.id]; });
      render();
    });
    $('tbody').addEventListener('input', onCellEdit);
    $('tbody').addEventListener('dblclick', function (e) {
      var tr = e.target.closest('tr');
      if (!tr || !tr.dataset.id) return;
      if (editMode) return;
      selId = parseInt(tr.dataset.id, 10);
      startRowEdit();
    });
    $('tbody').addEventListener('change', async function (e) {
      // v1.0.240：状态列已改为轻量文本 + 浮层选择，不再产生 select.stsel；
      // 此处仅保留兼容旧 DOM 的兜底逻辑（历史页面缓存里可能还有 select）
      if (editMode && e.target.closest && e.target.closest('select.stsel[data-k]')) { onCellEdit(e); return; }
      var sel = e.target.closest('select[data-act="setf"]');
      if (!sel) return;
      try {
        await api({ action: 'setfield', id: parseInt(sel.dataset.id, 10), field: sel.dataset.f, value: sel.value });
        toast(fieldLabel(sel.dataset.f) + '已更新为「' + (sel.value || '—') + '」');
      } catch (err) { toast(err.message, false); }
      await load();
    });
    $('tbody').addEventListener('keydown', function (e) {
      var t = e.target;
      var tcls = (t && t.classList) ? t.classList : null;
      var editable = !!tcls && (tcls.contains('cellin') || (tcls.contains('stsel') && t.dataset && t.dataset.k));
      if (e.key === 'Enter' && editable) {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) { saveAllEdits(); return; }
        var dir = e.shiftKey ? -1 : 1;
        if (!moveCellVert(t, dir)) toast(e.shiftKey ? '已经是本列第一行' : '已经是本列最后一行');
        return;
      }
      if (e.key === 'Escape' && editMode) { e.preventDefault(); cancelEditMode(); }
      // v1.0.207 arrow-key cell navigation (inputs only; selects keep native behaviour)
      if (editable && t.tagName === 'INPUT') {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          moveCellVert(t, e.key === 'ArrowDown' ? 1 : -1);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          var s0 = t.selectionStart, e0 = t.selectionEnd;
          var atEdge = (e.key === 'ArrowLeft') ? (s0 === 0 && e0 === 0) : (s0 === t.value.length && e0 === t.value.length);
          if (atEdge) { if (moveCellHoriz(t, e.key === 'ArrowLeft' ? -1 : 1)) e.preventDefault(); }
          return;
        }
      }
    });
    // 筛选面板
    $('fPanel').addEventListener('click', function (e) {
      var t = e.target.closest('[data-fp]');
      if (!t) return;
      var act = t.dataset.fp;
      var box = this;
      if (act === 'close') { closeFPanel(); return; }
      if (act === 'all') { Array.prototype.forEach.call(box.querySelectorAll('#fpList input[type=checkbox]'), function (cb) { cb.checked = true; }); return; }
      if (act === 'none') { Array.prototype.forEach.call(box.querySelectorAll('#fpList input[type=checkbox]'), function (cb) { cb.checked = false; }); return; }
      if (act === 'asc' || act === 'desc') { sortKey = box.dataset.k; sortDir = act; readFPanel(); closeFPanel(); render(); return; }
      if (act === 'apply') { readFPanel(); closeFPanel(); render(); return; }
      if (act === 'clear') { delete colF[box.dataset.k]; sortKey = ''; sortDir = ''; closeFPanel(); render(); return; }
    });
    $('fPanel').addEventListener('input', function (e) {
      if (e.target.id !== 'fpSearch') return;
      var q = e.target.value.trim().toLowerCase();
      Array.prototype.forEach.call(this.querySelectorAll('#fpList label'), function (l) {
        l.style.display = !q || l.textContent.toLowerCase().indexOf(q) >= 0 ? '' : 'none';
      });
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('#fPanel') && !e.target.closest('.fbtn')) closeFPanel();
    });
    // 工序弹窗
    $('procClose').addEventListener('click', function () { $('procMask').classList.remove('show'); });
    $('procCancel').addEventListener('click', function () { $('procMask').classList.remove('show'); });
    $('procMask').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('show'); });
    $('procSearch').addEventListener('input', renderProcLib);
    $('procLib').addEventListener('click', function (e) {
      var s = e.target.closest('[data-p]');
      if (!s) return;
      var p = s.dataset.p;
      var i = procChain.indexOf(p);
      if (i >= 0) procChain.splice(i, 1);
      else procChain = procChain.concat([p]);
      renderProcLib();
      renderProcChain(items.find(function (x) { return String(x.id) === String(procTargets[0]); }));
    });
    $('procChain').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pc]');
      if (!b) return;
      var i = parseInt(b.dataset.i, 10);
      var act = b.dataset.pc;
      if (act === 'up' && i > 0) { var t = procChain[i - 1]; procChain[i - 1] = procChain[i]; procChain[i] = t; }
      if (act === 'down' && i < procChain.length - 1) { var t2 = procChain[i + 1]; procChain[i + 1] = procChain[i]; procChain[i] = t2; }
      if (act === 'del') procChain.splice(i, 1);
      renderProcChain(items.find(function (x) { return String(x.id) === String(procTargets[0]); }));
    });
    $('procSave').addEventListener('click', function () { saveProc(false); });
    $('procSameBtn').addEventListener('click', function () { saveProc(true); });
    $('procClear').addEventListener('click', function () {
      procChain = [];
      renderProcLib();
      renderProcChain(items.find(function (x) { return String(x.id) === String(procTargets[0]); }));
      toast('已清空工序链，重新从左侧点选');
    });
    // 工序库
    $('libClose').addEventListener('click', function () { $('libMask').classList.remove('show'); });
    $('libCancel').addEventListener('click', function () { $('libMask').classList.remove('show'); });
    $('libMask').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('show'); });
    $('libSave').addEventListener('click', saveLib);
    // v1.0.198 下拉面板
    $('ddPanel').addEventListener('click', function (e) {
      var it = e.target.closest('.dditem');
      if (it && it.dataset.v !== undefined && !it.classList.contains('ddempty')) { ddApply(it.dataset.v); return; }
      var a = e.target.closest('[data-dd-act]');
      if (!a) return;
      if (a.dataset.ddAct === 'clear') { if (ddTarget) { ddTarget.value = ''; ddTarget.dispatchEvent(new Event('input', { bubbles: true })); } closeDD(); }
      if (a.dataset.ddAct === 'dict') { closeDD(); openDict(); }
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('#ddPanel') && !e.target.closest('.ddbtn')) closeDD();
    });
    // v1.0.198 词典弹窗
    $('dictBtn').addEventListener('click', openDict);
    csBind();
    hsbBind();   // v1.0.210 fixed bottom horizontal scrollbar   // v1.0.208 列设置
    $('dictClose').addEventListener('click', function () { $('dictMask').classList.remove('show'); });
    $('dictCancel').addEventListener('click', function () { $('dictMask').classList.remove('show'); });
    $('dictMask').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('show'); });
    $('dictSide').addEventListener('click', function (e) {
      var c = e.target.closest('.dict-cat');
      if (!c) return;
      readDictText();
      dictCat = c.dataset.cat;
      dictCatKind = c.dataset.kind;
      renderDictSide();
      fillDictText();
    });
    $('dictText').addEventListener('input', function () {
      var n = this.value.split('\n').map(function (x) { return x.trim(); }).filter(function (x) { return x; }).length;
      $('dictCount').textContent = n + ' 个候选值（一行一个）';
    });
    $('dictDedup').addEventListener('click', function () {
      var arr = readDictText();
      var uniq = [];
      arr.forEach(function (v) { if (uniq.indexOf(v) < 0) uniq.push(v); });
      if (dictCatKind === 'col') dictAll.cols[dictCat] = uniq; else dictAll.extra[dictCat] = uniq;
      fillDictText();
      toast('已去重：' + arr.length + ' → ' + uniq.length);
    });
    $('dictSort').addEventListener('click', function () {
      var arr = readDictText().slice().sort(function (a, b) { return String(a).localeCompare(String(b), 'zh-CN'); });
      if (dictCatKind === 'col') dictAll.cols[dictCat] = arr; else dictAll.extra[dictCat] = arr;
      fillDictText();
    });
    $('dictRestore').addEventListener('click', function () {
      if (!dictDef) { toast('默认词典未加载', false); return; }
      if (!confirm('把「' + (dictCatKind === 'col' ? (dictLabel[dictCat] || dictCat) : dictCat) + '」恢复成系统默认值？')) return;
      var d = dictCatKind === 'col' ? dictDef.cols[dictCat] : dictDef.extra[dictCat];
      $('dictText').value = (d || []).join('\n');
      $('dictCount').textContent = (d || []).length + ' 个候选值（一行一个）';
      toast('已填入默认值，点「保存词典」生效');
    });
    $('dictResetAll').addEventListener('click', function () {
      if (!dictDef) { toast('默认词典未加载', false); return; }
      if (!confirm('把整个词典恢复成系统默认（含你自己加的值会丢）？')) return;
      dictAll = { cols: JSON.parse(JSON.stringify(dictDef.cols)), extra: JSON.parse(JSON.stringify(dictDef.extra)) };
      renderDictSide();
      fillDictText();
      toast('已填入全部默认值，点「保存词典」生效');
    });
    $('dictSave').addEventListener('click', saveDict);
    // 导入
    $('impBtn').addEventListener('click', openImp);
    $('impClose').addEventListener('click', function () { $('impMask').classList.remove('show'); });
    $('impCancel').addEventListener('click', function () { $('impMask').classList.remove('show'); });
    $('impMask').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('show'); });
    $('impZone').addEventListener('click', function () { $('impFile').click(); });
    $('impZone').setAttribute('data-html', $('impZone').innerHTML);
    $('impZone').addEventListener('dragover', function (e) { e.preventDefault(); this.style.borderColor = '#2c5282'; });
    $('impZone').addEventListener('dragleave', function () { this.style.borderColor = ''; });
    $('impZone').addEventListener('drop', function (e) {
      e.preventDefault(); this.style.borderColor = '';
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    });
    $('impFile').addEventListener('change', function () { if (this.files && this.files[0]) handleFile(this.files[0]); });
    $('impPaste').addEventListener('input', handlePaste);
    $('impGo').addEventListener('click', doImport);
    $('expBtn').addEventListener('click', doExport);
    initTax();
  }
  function paintStats(active) {
    Array.prototype.forEach.call(document.querySelectorAll('.stat'), function (x) {
      var st = x.dataset.st;
      x.className = 'stat' + (x === active ? ' active' : '') + (st === 'intake' ? ' st-intake' : st === 'inventory' ? ' st-inv' : st === 'ordered' ? ' st-ord' : st === 'progress' ? ' st-pg' : st === 'purchase' ? ' st-pur' : '');
    });
  }

  // ---------- 启动 ----------
  // v1.0.212: lazy-load the Excel parser only when needed (273KB off first paint)
  var bootSkipRender = false;
  function ensureXlsx() {
    if (typeof XLSX !== "undefined") return Promise.resolve(true);
    if (window.KKAuth && KKAuth.loadLib) return KKAuth.loadLib("js/vendor/xlsx.mini.min.js?v=1.0.212", function () { return typeof XLSX !== "undefined"; });
    return Promise.reject(new Error("Excel \u6a21\u5757\u4e0d\u53ef\u7528"));
  }
  window.addEventListener("load", function () {
    setTimeout(function () { try { ensureXlsx().catch(function () { }); } catch (e) { } }, 2500);
  });

  (async function init() {
    bind();
    // v1.0.212 loading-hint-v212
    try {
      var tb0 = $("tbody");
      if (tb0) tb0.innerHTML = '<tr><td colspan="' + colsOf(board).length + '" class="empty">\u6b63\u5728\u52a0\u8f7d\u6570\u636e\u2026</td></tr>';
    } catch (e) { }
    var auth = await KKAuth.requireLogin();
    if (!auth) return;
    myName = String(auth.realName || auth.username || '').trim();
    cacheSetKey(auth.username || '');
    $('curUser').textContent = '当前：' + myName + (auth.realName ? '' : '（未设姓名，跟单员请填真实姓名）');
    bootSkipRender = true;
    await Promise.all([loadLib(), loadDict(), load()]);
    if (!_renderedInLoad) render();   // v1.0.227：load 内已渲染过（缓存/新数据）就不再重复整表渲染
  })();
})();
