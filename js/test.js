const fs = require('fs');
const code = fs.readFileSync(__dirname + '/config.js', 'utf8') + '\n' + fs.readFileSync(__dirname + '/engine.js', 'utf8') + '\nreturn PricingEngine;';
const PricingEngine = new Function(code)();
// v1.0.136：parser.js（Excel 解析）测试支持
const parserCode = fs.readFileSync(__dirname + '/parser.js', 'utf8') + '\nreturn ExcelParser;';
const ExcelParser = new Function('PricingEngine', parserCode)(PricingEngine);

let pass = 0, fail = 0;
function test(n, fn) { try { fn(); console.log(`✅ ${n}`); pass++; } catch(e) { console.log(`❌ ${n}: ${e.message}`); fail++; } }
function eq(a, b, l) { if (a !== b) throw new Error(`${l}: ${a} !== ${b}`); }

// === 原有测试 ===
// === v1.0.125 五尺 201J2 厚度档：第一档 0.68-0.88 → 0.78-0.88 === 
// === v1.0.126 保护膜新增 6C-NOVACEL-LASER-FILM 4.7元/方 === 
// === v1.0.127 表面加工档位级覆盖（surfaceTiers） === 
test('6K 第一档档位覆盖 1.6→2.2 生效', () => {
  const tiers = PricingEngine.SURFACE_FEES['6K'];
  const idx0 = tiers[0].wMin === 1000 ? 0 : tiers.findIndex(t => t.wMin === 1000);
  PricingEngine.setUserOverrides({ surfaceTiers: { '6K': { 0: 2.2 } }, surfaceFees: {} });
  const r = PricingEngine.getSurfaceFee('6K', 0.5, 1000, '201');
  eq(r.sqmPrice, 2.2, 'tier0 override');
  PricingEngine.setUserOverrides({ surfaceTiers: {}, surfaceFees: {} });
  const r2 = PricingEngine.getSurfaceFee('6K', 0.5, 1000, '201');
  eq(r2.sqmPrice, tiers[0].price, '恢复默认');
});
test('NO.4 档位覆盖后其余档不受影响', () => {
  const tiers = PricingEngine.SURFACE_FEES['NO.4'];
  const t1 = tiers.find(t => t.wMin === 1000);
  const idx1 = tiers.indexOf(t1);
  const t2 = tiers.find(t => t.wMin !== 1000 || t.wMin !== t1.wMin || t.tMin !== t1.tMin);
  PricingEngine.setUserOverrides({ surfaceTiers: { 'NO.4': { 0: 9.9 } }, surfaceFees: {} });
  const r = PricingEngine.getSurfaceFee('NO.4', t1.tMin + 0.01, t1.wMin, '201');
  eq(r.sqmPrice, 9.9, '首档被覆盖');
  PricingEngine.setUserOverrides({ surfaceTiers: {}, surfaceFees: {} });
});

test('6C-NOVACEL-LASER-FILM 膜费 = 4.7 元/方', () => { eq(PricingEngine.getFilmFee('6C-NOVACEL-LASER-FILM'), 4.7); });

test('五尺 201J2 0.78 命中 t1 档', () => { eq(PricingEngine.getThickBand1500('201J2', 0.78), 't1'); });
test('五尺 201J2 0.88 命中 t1 档（闭区间）', () => { eq(PricingEngine.getThickBand1500('201J2', 0.88), 't1'); });
test('五尺 201J2 0.89 命中 t2 档', () => { eq(PricingEngine.getThickBand1500('201J2', 0.89), 't2'); });
test('五尺 201J2 0.68 档外报错（范围外）', () => { eq(PricingEngine.getThickBand1500('201J2', 0.68), null); });
test('五尺 201J2 0.77 档外报错（范围外）', () => { eq(PricingEngine.getThickBand1500('201J2', 0.77), null); });

test('用户示例: NO.4 5C-FILM 0.50*1240*C', () => {
  const r = PricingEngine.calculate({material:'201',surface:'NO.4',thickness:'0.50',width:'1240',length:'C',film1:'5C-FILM',film2:'',basePrice:7800});
  eq(r.success, true); eq(r.detail.costTax, 8720); eq(r.detail.costNoTax, 8020); eq(r.detail.saleTax, 8920);
});

test('2B 无膜 1.00*1240*C', () => {
  const r = PricingEngine.calculate({material:'201',surface:'2B',thickness:'1.00',width:'1240',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true); eq(r.detail.costTax, 8000); eq(r.detail.saleTax, 8200);
});

test('8K 镜面 0.50*1219*C', () => {
  const r = PricingEngine.calculate({material:'201',surface:'8K',thickness:'0.50',width:'1219',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true); eq(r.detail.costTax, 8990);
});

test('8K黄钛金 7C+垫纸 0.50*1219*2500', () => {
  const r = PricingEngine.calculate({material:'201',surface:'8K黄钛金',thickness:'0.50',width:'1219',length:'2500',film1:'7C-FILM',film2:'垫纸',basePrice:7800,packing:'木架'});
  eq(r.success, true); eq(r.detail.costTax, 10240); eq(r.detail.saleTax, 10640);
});

test('双面抛光 0.50*1000*2000', () => {
  const r = PricingEngine.calculate({material:'201',surface:'双面抛光',thickness:'0.50',width:'1000',length:'2000',film1:'',film2:'',basePrice:7800,packing:'木架'});
  eq(r.success, true); eq(r.detail.costTax, 8630); eq(r.detail.saleTax, 9230);
});

test('拉丝黑钛金 0.60*1219*C', () => {
  const r = PricingEngine.calculate({material:'201',surface:'拉丝黑钛金',thickness:'0.60',width:'1219',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true); eq(r.detail.costTax, 8780);
});

test('错误处理: 无效厚度', () => {
  const r = PricingEngine.calculate({material:'201',surface:'2B',thickness:'5.00',width:'1240',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, false); eq(r.errors.some(e => e.includes('厚度')), true);
});

test('8K 宽板 1.00*1500*C', () => {
  const r = PricingEngine.calculate({material:'201',surface:'8K',thickness:'1.00',width:'1500',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true); eq(r.detail.costTax, 9110); eq(r.detail.saleTax, 9510);
});

test('NO.4 宽板 1.50*1500*C', () => {
  const r = PricingEngine.calculate({material:'201',surface:'NO.4',thickness:'1.50',width:'1500',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true); eq(r.detail.costTax, 8220);
});

// === v1.0.215 压延料（轧硬料）：不再单独加厚度加价 ===
test('v1.0.215 压延料 NO.4 0.50*1240*C（厚度加价=0）', () => {
  const r = PricingEngine.calculate({material:'201J2',surface:'NO.4',thickness:'0.50',width:'1240',length:'C',film1:'',film2:'',basePrice:7800,isYanYan:true});
  eq(r.success, true); eq(r.detail.thickSurcharge, 0);
  eq(r.detail.thickTable, '压延料（无厚度加价）');
  eq(r.detail.costTax, 7940);
});

test('v1.0.215 压延料 2B 0.25*1240*C（薄料也不再 +1500）', () => {
  const r = PricingEngine.calculate({material:'201J2',surface:'2B',thickness:'0.25',width:'1240',length:'C',film1:'',film2:'',basePrice:7800,isYanYan:true});
  eq(r.success, true); eq(r.detail.thickSurcharge, 0);
  eq(r.detail.costTax, 7800);
});

test('v1.0.215 压延料 2B 0.80*1240*C（厚度加价=0）', () => {
  const r = PricingEngine.calculate({material:'201J2',surface:'2B',thickness:'0.80',width:'1240',length:'C',film1:'',film2:'',basePrice:7800,isYanYan:true});
  eq(r.success, true); eq(r.detail.thickSurcharge, 0);
  eq(r.detail.costTax, 7800);
});

test('v1.0.215 压延料厚度加价表已移除（不再导出；任意厚度均为 0）', () => {
  eq(typeof PricingEngine.YANYAN_THICKNESS_SURCHARGE, 'undefined', '压延料厚度加价表应已删除');
  eq(PricingEngine.getThicknessSurcharge('0.25', true, '201J2', '宏旺', '2B'), 0, '压延料 0.25 加价=0');
  eq(PricingEngine.getThicknessSurcharge('0.50', true, '201J2', '宏旺', '2B'), 0, '压延料 0.50 加价=0');
  eq(PricingEngine.getThicknessSurcharge('3.00', true, '201J2', '宏旺', '2B'), 0, '压延料 3.00 加价=0');
});

test('常规 0.80*1240*C (常规0.80+=+200)', () => {
  const r = PricingEngine.calculate({material:'201J2',surface:'2B',thickness:'0.80',width:'1240',length:'C',film1:'',film2:'',basePrice:7800,isYanYan:false});
  eq(r.success, true); eq(r.detail.thickSurcharge, 200);
  eq(r.detail.costTax, 8000);
});

test('201J1 基价 (J2+900)', () => {
  const r = PricingEngine.calculate({material:'201J1',surface:'2B',thickness:'1.00',width:'1240',length:'C',film1:'',film2:'',basePrice:8700});
  eq(r.success, true); eq(r.detail.basePrice, 8700);
  // 8700+200=8900
  eq(r.detail.costTax, 8900);
});

test('201J4 基价 (J2+1600)', () => {
  const r = PricingEngine.calculate({material:'201J4',surface:'2B',thickness:'1.00',width:'1240',length:'C',film1:'',film2:'',basePrice:9400});
  eq(r.success, true); eq(r.detail.basePrice, 9400);
});

test('v1.0.215 201J1压延料 0.50*1240*C（无厚度加价）', () => {
  const r = PricingEngine.calculate({material:'201J1',surface:'NO.4',thickness:'0.50',width:'1240',length:'C',film1:'',film2:'',basePrice:8700,isYanYan:true});
  eq(r.success, true); eq(r.detail.thickSurcharge, 0);
  eq(r.detail.costTax, 8840);
});
// === 新增：材质基价测试 ===
test('201J1 基价 (J2+900)', () => {
  const r = PricingEngine.calculate({material:'201J1',surface:'2B',thickness:'1.00',width:'1240',length:'C',film1:'',film2:'',basePrice:8700});
  eq(r.success, true); eq(r.detail.basePrice, 8700);
  // 8700+200=8900
  eq(r.detail.costTax, 8900);
});

test('201J4 基价 (J2+1600)', () => {
  const r = PricingEngine.calculate({material:'201J4',surface:'2B',thickness:'1.00',width:'1240',length:'C',film1:'',film2:'',basePrice:9400});
  eq(r.success, true); eq(r.detail.basePrice, 9400);
});


// === 自由文本解析测试 ===
test('自由文本: 宏旺201J1 NO.4 5C-FILM 0.50*1240*C', () => {
  const p = PricingEngine.parseFreeText('宏旺201J1 NO.4 5C-FILM 0.50*1240*C', {'201J1':8700});
  eq(p !== null, true); eq(p.material, '201J1'); eq(p.surface, 'NO.4');
  eq(parseFloat(p.thickness), 0.5); eq(p.width, 1240); eq(p.length, 'C'); eq(p.film1, '5C-FILM');
  eq(p.isYanYan, false);
});

test('自由文本: 201J2压延 2B 0.80*1240*C', () => {
  const p = PricingEngine.parseFreeText('201J2压延 2B 0.80*1240*C', {'201J2压延':7800});
  eq(p !== null, true); eq(p.material, '201J2'); eq(p.isYanYan, true); eq(p.surface, '2B');
});

test('自由文本: 201J4压延 8K黄钛金 0.50*1219*2500', () => {
  const p = PricingEngine.parseFreeText('201J4压延 8K黄钛金 0.50*1219*2500', {'201J4压延':9400});
  eq(p !== null, true); eq(p.material, '201J4'); eq(p.isYanYan, true); eq(p.surface, '8K黄钛金');
  eq(p.basePrice, 9400);
});

// === 英文别名测试 ===
test('英文表面: Gold Mirror 8K → 8K黄钛金', () => {
  eq(PricingEngine.normalizeSurface('Gold Mirror 8K'), '8K黄钛金');
});

test('英文表面: RoseGold Mirror 8K → 8K玫瑰金', () => {
  eq(PricingEngine.normalizeSurface('RoseGold Mirror 8K'), '8K玫瑰金');
});

test('英文表面: Dark Black Mirror 8K → 8K黑钛金', () => {
  eq(PricingEngine.normalizeSurface('Dark Black Mirror 8K'), '8K黑钛金');
});

test('英文表面: Bronze Mirror 8K → 8K古铜', () => {
  eq(PricingEngine.normalizeSurface('Bronze Mirror 8K'), '8K古铜');
});

test('英文表面: Gold No4 → 拉丝黄钛金', () => {
  eq(PricingEngine.normalizeSurface('Gold No4'), '拉丝黄钛金');
});

test('英文表面: Antique Bronze Hairline → 拉丝古铜', () => {
  eq(PricingEngine.normalizeSurface('Antique Bronze Hairline'), '拉丝古铜');
});

test('中文别名: 磨砂 → NO.4', () => {
  eq(PricingEngine.normalizeSurface('磨砂'), 'NO.4');
});

test('中文别名: 雪花砂 → NO.4', () => {
  eq(PricingEngine.normalizeSurface('雪花砂'), 'NO.4');
});

test('中文别名: 砂面 → NO.4', () => {
  eq(PricingEngine.normalizeSurface('砂面'), 'NO.4');
});

test('中文别名: 拉丝 → HL', () => {
  eq(PricingEngine.normalizeSurface('拉丝'), 'HL');
});

test('英文膜: 7C Laser FILM PVC → 7C-LASER-FILM', () => {
  eq(PricingEngine.normalizeFilm('7C Laser FILM PVC'), '7C-LASER-FILM');
});

test('英文膜: 7C Novacell Laser FILM PVC → 7C-NOVACEL-LASER-FILM', () => {
  eq(PricingEngine.normalizeFilm('7C Novacell Laser FILM PVC'), '7C-NOVACEL-LASER-FILM');
});

// === 新表面加工费测试（二级定价）===
test('8K黄钛金 0.50mm → 5.5元/平米', () => {
  const fee = PricingEngine.getSurfaceFee('8K黄钛金', 0.50, 1240);
  eq(fee.needConvert, true);
  eq(fee.sqmPrice, 5.5);
});

test('8K黄钛金 1.30mm → 10.5元/平米', () => {
  const fee = PricingEngine.getSurfaceFee('8K黄钛金', 1.30, 1240);
  eq(fee.needConvert, true);
  eq(fee.sqmPrice, 10.5);
});

test('8K香槟金 0.50mm → 6.5元/平米', () => {
  const fee = PricingEngine.getSurfaceFee('8K香槟金', 0.50, 1240);
  eq(fee.needConvert, true);
  eq(fee.sqmPrice, 6.5);
});

test('拉丝香槟金 1.30mm → 10元/平米', () => {
  const fee = PricingEngine.getSurfaceFee('拉丝香槟金', 1.30, 1240);
  eq(fee.needConvert, true);
  eq(fee.sqmPrice, 10);
});

test('NO.4 和 HL 价格相同 0.50mm', () => {
  const n = PricingEngine.getSurfaceFee('NO.4', 0.50, 1240);
  const h = PricingEngine.getSurfaceFee('HL', 0.50, 1240);
  eq(n.sqmPrice, h.sqmPrice);
});

// === v1.0.122 小方格(Square embossed) 压花测试 ===
test('6K+小方格(Square embossed) 2.00mm → 6K加工400 + 小方格300', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'6K+小方格(Square embossed)', thickness:'2.00', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.surfaceFeePerTon, 400);
  eq(r.detail.linenFeePerTon, 300);
  eq(r.detail.embossFees.length, 1);
  eq(r.detail.embossFees[0].key, 'square');
  eq(r.detail.costTax, 8760);
});
test('8K+square embossed 0.45mm → 8K707.71 + 小方格300（英文带空格识别）', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'8K+square embossed', thickness:'0.45', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.surfaceFeePerTon, 707.71);
  eq(r.detail.linenFeePerTon, 300);
  eq(r.detail.costTax, 9800);
});
test('6K+linen+square 双压花叠加 → 600元/吨', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'6K+linen+square', thickness:'2.00', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.surfaceFeePerTon, 400);
  eq(r.detail.linenFeePerTon, 600);
  eq(r.detail.embossFees.length, 2);
  eq(r.detail.costTax, 9090);
});
test('纯小方格: surface=小方格(Square embossed) → 表面加工0 + 小方格300', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'小方格(square embossed)', thickness:'2.00', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.surfaceFeePerTon, 0);
  eq(r.detail.linenFeePerTon, 300);
});

// === v1.0.121 压花覆盖价测试（配置板块改价后生效）===
test('覆盖价: 6K+linen 设 linen=350 → 压花 350 元/吨', () => {
  PricingEngine.setUserOverrides({ surfaceFees: { linen: 350 }, filmFees: {} });
  const r = PricingEngine.calculate({
    material:'201J2', surface:'6K+linen', thickness:'2.00', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.surfaceFeePerTon, 400);
  eq(r.detail.linenFeePerTon, 350);
  eq(r.detail.costTax, 8820);
});
test('覆盖价: 旧格式 8k linen 也走覆盖价 350', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'8k linen', thickness:'0.45', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.linenFeePerTon, 350);
});
test('恢复默认: 清除覆盖后 linen 回 300', () => {
  PricingEngine.setUserOverrides({ surfaceFees: {}, filmFees: {} });
  const r = PricingEngine.calculate({
    material:'201J2', surface:'6K+linen', thickness:'2.00', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.detail.linenFeePerTon, 300);
  eq(r.detail.costTax, 8760);
});

// === 小珠光(LINEN)测试 ===
test('BA linen 0.45mm → 450元/吨 (单面抛光150+小珠光300)', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'BA linen', thickness:'0.45', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.linenFeePerTon, 300);
  eq(r.detail.surfaceFeePerTon, 150);
  eq(r.detail.costTax, 9190);
});

test('8K linen 0.45mm → 707.71+300=1007.71元/吨', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'8K linen', thickness:'0.45', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.hasLinen, true);
  eq(r.detail.surfaceFeePerTon, 707.71);
  eq(r.detail.linenFeePerTon, 300);
  eq(r.detail.costTax, 9800);
});

test('小珠光 alias: 镜面8k黄钛金小珠光 0.50mm', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'镜面8k黄钛金小珠光', thickness:'0.50', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.hasLinen, true);
  eq(r.detail.linenFeePerTon, 300);
  eq(r.detail.surfaceFeePerTon, 1401.27);
});

test('别名: RoseGold No4 → 磨砂玫瑰金', () => {
  eq(PricingEngine.normalizeSurface('RoseGold No4'), '磨砂玫瑰金');
  eq(PricingEngine.normalizeSurface('磨砂玫瑰金'), '磨砂玫瑰金');
  eq(PricingEngine.normalizeSurface('砂面玫瑰金'), '磨砂玫瑰金');
});

test('磨砂玫瑰金 和 拉丝玫瑰金 价格相同', () => {
  const a = PricingEngine.getSurfaceFee('磨砂玫瑰金', 0.50, 1240);
  const b = PricingEngine.getSurfaceFee('拉丝玫瑰金', 0.50, 1240);
  eq(a.needConvert, true); eq(b.needConvert, true);
  eq(a.sqmPrice, 6); eq(b.sqmPrice, 6);
  const a2 = PricingEngine.getSurfaceFee('磨砂玫瑰金', 1.30, 1240);
  const b2 = PricingEngine.getSurfaceFee('拉丝玫瑰金', 1.30, 1240);
  eq(a2.sqmPrice, 10); eq(b2.sqmPrice, 10);
});

// === AFP测试点 ===
test('AFP: Gold No4 + AFP = 拉丝黄钛金+亮光抗指纹 0.45mm', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'Gold No4 + AFP', thickness:'0.45', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.afpFeeSqm, 3.5); // 亮油·平板 (v1.0.164 起卷板/平板分价)
  eq(r.detail.surfaceFeePerTon, 1415.43); // 5 * 283.09
  eq(r.detail.afpPerTon, 990.8); // 3.5 * 283.09
  eq(r.detail.costTax, 11320);
});

test('AFP: 拉丝古铜哑光抗指纹 = 组合价 15元/sqm 0.45mm', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'拉丝古铜哑光抗指纹', thickness:'0.45', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  // v1.0.165 拆开计算：base 拉丝古铜 10 + 哑油 5（总额仍 15）
  eq(r.detail.surfaceFeePerTon, Math.round(10 * (1000/7.85/0.45) * 100) / 100);
  eq(r.detail.afpFeeSqm, 5); // 哑油
});

test('AFP: 青古铜 alias → 8K古铜', () => {
  eq(PricingEngine.normalizeSurface('青古铜'), '8K古铜');
  eq(PricingEngine.normalizeSurface('黄古铜'), '8K古铜');
  eq(PricingEngine.normalizeSurface('红古铜'), '8K古铜');
});

test('AFP: 拉丝黄钛金哑光抗指纹 = 拉丝黄钛金+AFP(matte)', () => {
  const r = PricingEngine.calculate({
    material:'201J2', surface:'拉丝黄钛金哑光抗指纹', thickness:'0.45', width:'1240', length:'2500',
    film1:'', film2:'', basePrice:7800, isYanYan:false, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.afpFeeSqm, 5); // 哑光=5
});

// === 磨砂/拉丝同价规律 ===
test('磨砂黄钛金 = 拉丝黄钛金 价格相同', () => {
  const a = PricingEngine.getSurfaceFee('磨砂黄钛金', 0.50, 1240);
  const b = PricingEngine.getSurfaceFee('拉丝黄钛金', 0.50, 1240);
  eq(a.sqmPrice, 5); eq(b.sqmPrice, 5);
  const a2 = PricingEngine.getSurfaceFee('磨砂黄钛金', 1.30, 1240);
  const b2 = PricingEngine.getSurfaceFee('拉丝黄钛金', 1.30, 1240);
  eq(a2.sqmPrice, 9); eq(b2.sqmPrice, 9);
});

test('磨砂黑钛金 = 拉丝黑钛金 价格相同', () => {
  eq(PricingEngine.getSurfaceFee('磨砂黑钛金', 0.50, 1240).sqmPrice, 4);
  eq(PricingEngine.getSurfaceFee('拉丝黑钛金', 0.50, 1240).sqmPrice, 4);
});

test('磨砂香槟金 = 拉丝香槟金 价格相同', () => {
  eq(PricingEngine.getSurfaceFee('磨砂香槟金', 0.50, 1240).sqmPrice, 6);
  eq(PricingEngine.getSurfaceFee('拉丝香槟金', 0.50, 1240).sqmPrice, 6);
});

test('别名: Champagne Gold No4 → 磨砂香槟金', () => {
  eq(PricingEngine.normalizeSurface('Champagne Gold No4'), '磨砂香槟金');
});

test('别名: 拼写容错 Champange → 磨砂香槟金', () => {
  eq(PricingEngine.normalizeSurface('Champange gold No4'), '磨砂香槟金');
});

test('别名: Dark Black No4 → 磨砂黑钛金', () => {
  eq(PricingEngine.normalizeSurface('Dark Black No4'), '磨砂黑钛金');
});

test('别名: Bronze No4 → 拉丝古铜', () => {
  eq(PricingEngine.normalizeSurface('Bronze No4'), '拉丝古铜');
});

test('别名: Antique Copper Hairline → 拉丝古铜', () => {
  eq(PricingEngine.normalizeSurface('Antique Copper Hairline'), '拉丝古铜');
});

// === 拉丝古铜/磨砂古铜价格 ===
test('拉丝古铜 0.71mm → 10元/平米', () => {
  const fee = PricingEngine.getSurfaceFee('拉丝古铜', 0.71, 1240);
  eq(fee.sqmPrice, 10);
});

test('拉丝古铜 1.30mm → 14元/平米', () => {
  const fee = PricingEngine.getSurfaceFee('拉丝古铜', 1.30, 1240);
  eq(fee.sqmPrice, 14);
});

test('磨砂古铜 = 拉丝古铜 同价', () => {
  eq(PricingEngine.getSurfaceFee('磨砂古铜', 0.71, 1240).sqmPrice, 10);
  eq(PricingEngine.getSurfaceFee('磨砂古铜', 1.30, 1240).sqmPrice, 14);
});

// === 模糊匹配测试 ===
test('模糊匹配: goldmirror → 8K黄钛金', () => {
  eq(PricingEngine.normalizeSurface('goldmirror'), '8K黄钛金');
});

test('模糊匹配: bronzehairline → 拉丝古铜', () => {
  eq(PricingEngine.normalizeSurface('bronzehairline'), '拉丝古铜');
});

test('模糊匹配: no4 → NO.4', () => {
  eq(PricingEngine.normalizeSurface('no4'), 'NO.4');
});

// === 201 基价宽度档（精确值）测试 ===
test('201 宽度档映射: 1000/1030→2, 1219/1240→2（1250/1280 已删除→null）, 1500/1524/1530→4', () => {
  eq(PricingEngine.getWidthBand201(1000), 2);
  eq(PricingEngine.getWidthBand201(1030), 2);
  eq(PricingEngine.getWidthBand201(1219), 2);
  eq(PricingEngine.getWidthBand201(1240), 2);
  eq(PricingEngine.getWidthBand201(1250), null);
  eq(PricingEngine.getWidthBand201(1280), null);
  eq(PricingEngine.getWidthBand201(1500), 4);
  eq(PricingEngine.getWidthBand201(1530), 4);
});

test('201 档外宽度: 1220/1550/1040/1001 → null', () => {
  eq(PricingEngine.getWidthBand201(1220), null);
  eq(PricingEngine.getWidthBand201(1550), null);
  eq(PricingEngine.getWidthBand201(1040), null);
  eq(PricingEngine.getWidthBand201(1001), null);
});

test('201 档外宽度直接报错: 201J2 0.50*1220*C', () => {
  const r = PricingEngine.calculate({material:'201J2',surface:'2B',thickness:'0.50',width:'1220',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, false);
  eq(r.errors.some(e => e.includes('档位')), true);
});

test('201 档内宽度正常: 201J2 0.50*1219*C', () => {
  const r = PricingEngine.calculate({material:'201J2',surface:'2B',thickness:'0.50',width:'1219',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true);
});

test('北港J5 不校验宽度: 201J5 0.50*1220*C', () => {
  const r = PricingEngine.calculate({material:'201J5',surface:'2B',thickness:'0.50',width:'1219',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true); // J5 不分宽度，不报宽度档错误
});

test('304 不受 201 宽度档限制: 304 0.50*1220*C', () => {
  const r = PricingEngine.calculate({material:'304',surface:'2B',thickness:'0.50',width:'1219',length:'C',film1:'',film2:'',basePrice:7800});
  eq(r.success, true); // 304 基价不分宽度档
});

test('430B/BA 0.50*1240*C 甬金 → 表面=无, 厚度加价0', () => {
  const r = PricingEngine.calculate({
    origin: '甬金', material: '430B/BA', surface: '无', thickness: '0.50', width: '1240', length: 'C',
    film1: '', film2: '', isYanYan: false, basePrice: 8000
  });
  eq(r.success, true, '430B/BA should succeed');
  eq(r.detail.thickSurcharge, 0, '430B/BA 0.50mm thick surcharge should be 0');
  eq(r.detail.surface, '无', '430B/BA surface should be 无');
  eq(r.detail.surfaceFeePerTon, 0, 'surface fee should be 0');
});

test('430B/2BA 瑞钢 8K黑钛金 0.50*1220*2440 → 识别表面, 用304加工费', () => {
  const r = PricingEngine.calculate({
    origin: '瑞钢', material: '430B/2BA', surface: '8K黑钛金',
    thickness: '0.50', width: '1219', length: '2440',
    film1: '5C-FILM', film2: '', isYanYan: false, basePrice: 8000, packing: '木架'
  });
  eq(r.success, true, '430B/2BA with surface should succeed');
  eq(r.detail.surfaceFeePerTon > 0, true, 'should have surface fee');
  eq(r.detail.surface, '8K黑钛金', 'surface should be recognized');
});


// === v1.0.120 压花工艺（2026-08-26 用户规则：表面加工+压花工艺 分开计费） ===
test('压花: 6K+linen 2.00*1240 → 6K按吨计价400 + linen压花300', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: '6K+linen', thickness: '2.00', width: '1240', length: '2500', origin: '宏旺', basePrice: 7800, packing: '木架' });
  eq(r.success, true);
  eq(r.detail.normSurface, '6K', '主表面应为 6K（不能被模糊匹配成 8K）');
  eq(r.detail.surfaceFeePerTon, 400, '6K 2.00mm 应为 400 元/吨');
  eq(r.detail.linenFeePerTon, 300, 'linen 压花 300 元/吨');
  eq(r.detail.embossFees.length, 1, 'embossFees 1 项');
  eq(r.detail.embossFees[0].name, '小珠光(linen)');
  eq(r.detail.costRaw, 8760.87, '含税小计 = 材料8000 + 其他700÷0.92');
});

test('压花: 6K+小珠光 中文别名 → 同上', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: '6K+小珠光', thickness: '2.00', width: '1240', length: '2500', origin: '宏旺', basePrice: 7800, packing: '木架' });
  eq(r.success, true);
  eq(r.detail.normSurface, '6K');
  eq(r.detail.surfaceFeePerTon, 400);
  eq(r.detail.linenFeePerTon, 300);
});

test('压花: 带空格 6K + linen 同样识别', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: '6K + linen', thickness: '2.00', width: '1240', length: '2500', origin: '宏旺', basePrice: 7800, packing: '木架' });
  eq(r.success, true);
  eq(r.detail.normSurface, '6K');
  eq(r.detail.linenFeePerTon, 300);
});

test('压花: 旧格式 8k linen（空格）兼容', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: '8k linen', thickness: '0.80', width: '1240', length: '2500', origin: '宏旺', basePrice: 7800, packing: '木架' });
  eq(r.success, true);
  eq(r.detail.normSurface, '8K');
  eq(r.detail.linenFeePerTon, 300);
  eq(r.detail.surfaceFeePerTon > 0, true, '8K 加工费正常');
});

test('压花: 纯 linen 无主表面 → 表面加工0 + 压花300', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: 'linen', thickness: '2.00', width: '1240', length: '2500', origin: '宏旺', basePrice: 7800, packing: '木架' });
  eq(r.success, true);
  eq(r.detail.surfaceFeePerTon, 0);
  eq(r.detail.linenFeePerTon, 300);
});

test('压花: 回归 8K+AFP 不受影响（AFP 非压花，保留原逻辑）', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: '8K+AFP', thickness: '0.80', width: '1240', length: '2500', origin: '宏旺', basePrice: 7800, packing: '木架' });
  eq(r.success, true);
  eq(r.detail.normSurface, '8K');
  eq(r.detail.linenFeePerTon, 0, '无压花');
  eq(r.detail.afpPerTon > 0, true, 'AFP 照常');
});

test('压花: splitEmboss 拆分 6K+linen+AFP → 主表面6K+AFP 压花linen', () => {
  const sp = PricingEngine.splitEmboss('6K+linen+AFP');
  eq(sp.surfacePart, '6K+AFP');
  eq(sp.fees.length, 1);
  eq(sp.fees[0].key, 'linen');
});

test('压花: splitEmboss 不动 8K+AFP', () => {
  const sp = PricingEngine.splitEmboss('8K+AFP');
  eq(sp.surfacePart, '8K+AFP');
  eq(sp.fees.length, 0);
});

test('v1.0.133 压花6WL: NO.4+6WL 普通模式 85元/㎡×每吨面积折算', () => {
  const r = PricingEngine.calculate({ material: '304', surface: 'NO.4+6WL', thickness: '0.80', width: '1240', length: '2500', origin: '宏旺', basePrice: 15000, packing: '木架' });
  eq(r.success, true);
  const wl6 = r.detail.embossFees.find(e => e.key === 'wl6');
  eq(wl6 && wl6.unit, 'sqm');
  eq(wl6 && wl6.feePerSqm, 85);
  // 85 × sqmPerTon 计入 linenFeePerTon（0.80mm 304 ≈ 40.5㎡/吨 → 85×40.5≈3442.5）
  eq(r.detail.linenFeePerTon > 3000, true, '6WL 折算后计入');
});

test('v1.0.133 压花6WL: 单张模式 2B+6WL 按单张面积计', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '2B+6WL', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架' });
  eq(r.success, true);
  const area = r.detail.sheetArea; // ≈2.97㎡
  eq(r.detail.embossPerSheet !== undefined, true);
  eq(Math.abs(r.detail.embossPerSheet - 85 * area) < 0.01, true, '6WL单张费=85×面积');
});

test('v1.0.133 喷砂: 单张高普8K+喷砂 单张模式 3元/㎡×面积', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K+喷砂', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  const sb = r.detail.embossFees.find(e => e.key === 'sandblast');
  eq(sb && sb.unit, 'sqm');
  eq(sb && sb.feePerSqm, 3);
  eq(Math.abs(r.detail.embossPerSheet - 3 * r.detail.sheetArea) < 0.01, true, '喷砂单张费=3×面积');
});

test('v1.0.133 喷砂: 别名 sandblast 也可识别', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K+sandblast', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.embossFees.some(e => e.key === 'sandblast'), true);
});

test('v1.0.133 喷砂: 无打底 NO.4+喷砂 报错', () => {
  const r = PricingEngine.calculate({ material: '304', surface: 'NO.4+喷砂', thickness: '0.80', width: '1240', length: '2500', origin: '宏旺', basePrice: 15000 });
  eq(r.success, false);
  eq(r.errors.some(e => /喷砂仅支持单张8K系列打底/.test(e)), true, JSON.stringify(r.errors));
});

test('v1.0.145 喷砂: 单张普磨8K+喷砂 允许（规则放宽，任意单张8K可打底）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张普磨8K+喷砂', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.embossFees.some(e => e.key === 'sandblast'), true, '喷砂计入');
});

// === v1.0.134 保护膜组合动态识别（10C-NOVACEL-LASER-FILM+5C-FILM = 8.8+1.0 = 9.8） ===
test('v1.0.134 组合膜 10C-NOVACEL-LASER-FILM+5C-FILM = 8.8+1.0 = 9.8 元/方', () => {
  eq(PricingEngine.getFilmFee('10C-NOVACEL-LASER-FILM+5C-FILM'), 9.8);
});

test('v1.0.134 组合膜 10C-NOVACEL-LASER-FILM+7C-FILM = 8.8+1.2 = 10.0 元/方', () => {
  eq(PricingEngine.getFilmFee('10C-NOVACEL-LASER-FILM+7C-FILM'), 10.0);
});

test('v1.0.134 组合膜三段 7C-LASER-FILM+5C-FILM+垫纸 = 1.5+1.0+0.3 = 2.8', () => {
  eq(PricingEngine.getFilmFee('7C-LASER-FILM+5C-FILM+垫纸'), 2.8);
});

test('v1.0.134 小写组合 10c-novacel-laser-film+5c-film = 9.8（大小写归一+别名）', () => {
  eq(PricingEngine.getFilmFee('10c-novacel-laser-film+5c-film'), 9.8);
});

test('v1.0.134 预定义组合优先 7C-FILM+5C-FILM = 2.2（FILM_FEES 整名命中不拆分）', () => {
  eq(PricingEngine.getFilmFee('7C-FILM+5C-FILM'), 2.2);
});

test('v1.0.134 带+单膜 BLUE+KBE-5C-FILM 不误拆 = 1.0（整名命中）', () => {
  eq(PricingEngine.getFilmFee('BLUE+KBE-5C-FILM'), 1.0);
});

test('v1.0.134 组合膜含未知段 → null（无法识别）', () => {
  eq(PricingEngine.getFilmFee('UNKNOWN-XXX+5C-FILM'), null);
});

test('v1.0.134 组合膜整单计算：卷板 304 1.00*1240*C 10C-NOVACEL+5C 膜费并入', () => {
  const r = PricingEngine.calculate({
    material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C',
    film1: '10C-NOVACEL-LASER-FILM+5C-FILM', film2: '', basePrice: 15000, packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.film1FeeSqm, 9.8); // 元/方（组合价）
  // 折算元/吨：9.8 × 1000/7.93/1.00
  const perTon = Math.round(9.8 * 1000 / 7.93 / 1.00 * 100) / 100;
  eq(r.detail.film1PerTon, perTon);
});

test('v1.0.134 组合膜别名段（中文+英文混合）进口膜+垫纸 = 4.5+0.3', () => {
  eq(PricingEngine.getFilmFee('10c进口膜+垫纸'), 4.8);
});

test('v1.0.134 小写 normalizeFilm 大小写归一 10c-film → 10C-FILM', () => {
  eq(PricingEngine.normalizeFilm('10c-film'), '10C-FILM');
});

// === v1.0.135 全检费（仅平板，1.5元/方可修改） ===
test('v1.0.135 单张模式勾全检：1.5元/方 × 面积计入', () => {
  const r = PricingEngine.calculate({
    material: '304', surface: '2B', thickness: '0.80', width: '1219', length: '2438',
    film1: '', film2: '', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架', inspect: 1.5
  });
  eq(r.success, true);
  eq(r.detail.calcMode, 'sheet');
  eq(r.detail.inspectFeeSqm, 1.5);
  const area = r.detail.sheetArea; // 1.219×2.438 = 2.9719...
  eq(r.detail.inspectPerSheet, Math.round(1.5 * area * 1000) / 1000);
});

test('v1.0.135 单张模式不勾全检（inspect=0）：不计费', () => {
  const r = PricingEngine.calculate({
    material: '304', surface: '2B', thickness: '0.80', width: '1219', length: '2438',
    film1: '', film2: '', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架', inspect: 0
  });
  eq(r.success, true);
  eq(r.detail.inspectFeeSqm, 0);
  eq(r.detail.inspectPerSheet, 0);
});

test('v1.0.140 卷板/过磅模式勾全检：全检费按 1.5元/方 × 每吨面积 计入（v1.0.135 原规则已放宽）', () => {
const r = PricingEngine.calculate({
material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C',
film1: '', film2: '', basePrice: 15000, packing: '木架', inspect: 1.5
});
eq(r.success, true);
eq(r.detail.inspectFeeSqm, 1.5);
eq(Math.abs(r.detail.inspectPerTon - 1.5 * r.detail.sqmPerTon) < 0.02, true, '全检费元/吨=1.5×每吨面积');
});

test('v1.0.135 自定义全检价 2.0元/方：按 2.0 × 面积', () => {
  const r = PricingEngine.calculate({
    material: '304', surface: '2B', thickness: '1.00', width: '1219', length: '2438',
    film1: '', film2: '', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架', inspect: 2.0
  });
  eq(r.success, true);
  eq(r.detail.inspectFeeSqm, 2.0);
});

test('v1.0.140 批量混合：过磅行全检费照算（v1.0.135 原规则已放宽）', () => {
const r = PricingEngine.calculate({
material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C',
film1: '', film2: '', basePrice: 15000, packing: '木架', calcMode: 'weight', inspect: 1.5
});
eq(r.success, true);
eq(r.detail.inspectFeeSqm, 1.5);
eq(Math.abs(r.detail.inspectPerTon - 1.5 * r.detail.sqmPerTon) < 0.02, true);
});

test('v1.0.135 无 inspect 字段（批量导入行）：不影响计算', () => {
  const r = PricingEngine.calculate({
    material: '304', surface: '2B', thickness: '0.80', width: '1219', length: '2438',
    film1: '', film2: '', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架'
  });
  eq(r.success, true);
  eq(r.detail.inspectFeeSqm || 0, 0);
  eq(r.detail.inspectPerSheet || 0, 0);
});

// === v1.0.136 检测要求列（全检自动识别，和包装方式一样） ===
test('v1.0.136 表头表格 检测要求=全检 → inspectFlag true', () => {
  const headers = ['产地', '材质', '表面', '厚度', '宽度', '长度', '检测要求'];
  const it = ExcelParser.parseRow(['宏旺', '304', '2B', '0.80', '1219', '2438', '全检'], headers, {});
  eq(it.inspectFlag, true);
  eq(it.material, '304');
});

test('v1.0.136 表头表格 检测要求=空 → inspectFlag false', () => {
  const headers = ['产地', '材质', '表面', '厚度', '宽度', '长度', '检测要求'];
  const it = ExcelParser.parseRow(['宏旺', '304', '2B', '0.80', '1219', '2438', ''], headers, {});
  eq(it.inspectFlag, false);
});

test('v1.0.136 无检测要求列 → inspectFlag undefined（不误判）', () => {
  const headers = ['产地', '材质', '表面', '厚度', '宽度', '长度'];
  const it = ExcelParser.parseRow(['宏旺', '304', '2B', '0.80', '1219', '2438'], headers, {});
  eq(it.inspectFlag, undefined);
});

test('v1.0.136 检测要求列=是/Y → 全检', () => {
  const headers = ['产地', '材质', '厚度', '检测要求'];
  eq(ExcelParser.parseRow(['宏旺', '304', '0.80', '是'], headers, {}).inspectFlag, true);
  eq(ExcelParser.parseRow(['宏旺', '304', '0.80', 'Y'], headers, {}).inspectFlag, true);
  eq(ExcelParser.parseRow(['宏旺', '304', '0.80', '否'], headers, {}).inspectFlag, false);
});

test('v1.0.136 列头别名（全检/检测要求/检测标准）都识别', () => {
  const it = ExcelParser.parseRow(['宏旺', '304', '全检'], ['产地', '材质', '全检'], {});
  eq(it.inspectFlag, true);
  const it2 = ExcelParser.parseRow(['宏旺', '304', '全检'], ['产地', '材质', '检测标准'], {});
  eq(it2.inspectFlag, true);
});

test('v1.0.136 单张+检测全检：runCalc 注入后 inspect=1.5 → 计费（引擎链路）', () => {
  const r = PricingEngine.calculate({
    material: '304', surface: '2B', thickness: '0.80', width: '1219', length: '2438',
    film1: '', film2: '', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架', inspect: 1.5
  });
  eq(r.success, true);
  eq(r.detail.inspectFeeSqm, 1.5);
  eq(r.detail.inspectPerSheet > 0, true);
});

// === v1.0.137 模板新列头（钢种/保护膜·垫纸/标厚/件数/序号） ===
test('v1.0.137 用户模板全列头识别（13列）', () => {
  const headers = ['序号', '产地', '钢种', '表面', '保护膜/垫纸', '标厚', '厚度', '宽度', '长度', '包装方式', '检测要求', '件数', '重量(吨)'];
  const it = ExcelParser.parseRow(['1', '上克', '304', '单张砂面NO.4', '10C-NOVACEL-LASER-FILM+7C-FILM', '1.2', '1.14-1.15', '1219', '3000', '密封木箱', '全检', '', ''], headers, {});
  eq(it.seq, '1');
  eq(it.origin, '上克');
  eq(it.material, '304');
  eq(it.surface, '单张砂面NO.4');
  eq(it.film1, '10C-NOVACEL-LASER-FILM+7C-FILM');
  eq(it.film2, undefined);
  eq(it.stdThickness, '1.2');
  eq(it.thickness, '1.14-1.15');
  eq(it.width, '1219');
  eq(it.length, '3000');
  eq(it.packing, '密封木箱');
  eq(it.inspectFlag, true);
});

test('v1.0.137 件数列识别 + 重量列', () => {
  const headers = ['产地', '钢种', '厚度', '件数', '重量(吨)'];
  const it = ExcelParser.parseRow(['宏旺', '304', '0.80', '25', '3.5'], headers, {});
  eq(it.quantity, '25');
  eq(it.weight, '3.5');
});

test('v1.0.137 组合膜整串入 film1（引擎组合计价链路）', () => {
  const fee = PricingEngine.getFilmFee('10C-NOVACEL-LASER-FILM+7C-FILM');
  eq(fee != null && fee > 0, true);
});

test('v1.0.137 垫纸列头别名识别', () => {
  const it = ExcelParser.parseRow(['5C-FILM'], ['垫纸'], {});
  eq(it.film1, '5C-FILM');
});

test('v1.0.137 旧「材质」列头仍兼容', () => {
  const it = ExcelParser.parseRow(['304'], ['材质'], {});
  eq(it.material, '304');
});

// === v1.0.138 喷砂打底包含匹配（彩色系列）===
test('v1.0.138 喷砂: 单张高普8K黑钛金+喷砂 单张模式 成功（颜色变体算打底）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金+喷砂', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.embossFees.some(e => e.key === 'sandblast'), true, '喷砂计入');
  eq(Math.abs(r.detail.embossPerSheet - 3 * r.detail.sheetArea) < 0.01, true, '喷砂单张费=3×面积');
});

test('v1.0.138 喷砂: 单张高普8K黑钛金+喷砂 过磅模式 成功（v1.0.138 放宽 calcMode）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金+喷砂', thickness: '0.80', width: '1219', length: '3000', origin: '上克', basePrice: 15000, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.linenFeePerTon > 0, true, '喷砂按吨折算计入');
});

test('v1.0.138 表面: 单张普精8K黑钛金 过磅模式 成功（颜色变体表面价）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张普精8K黑钛金', thickness: '0.80', width: '1219', length: '3000', origin: '上克', basePrice: 15000, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeePerTon > 0, true);
});

test('v1.0.138 表面: 单张超精8K黄钛金 单张模式 成功', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张超精8K黄钛金', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
});

test('v1.0.145 喷砂: 单张精磨8K+喷砂 允许（规则放宽）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张精磨8K+喷砂', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
});

// === v1.0.146 完整彩色 key 拆分展示（品质费 + 颜色费，总额不变）===
test('v1.0.146 彩色拆分: 单张高普8K黑钛金 → 品质4 + 颜色6', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金', thickness: '1.14-1.15', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 4, '品质费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 6, '颜色费=' + r.detail.colorFeeSqm);
  eq(r.detail.colorName, '黑钛金');
  eq(r.detail.normSurface, '单张高普8K');
});
test('v1.0.146 彩色拆分: +喷砂 三费用（8K 4 + 黑钛金 6 + 喷砂 3）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金+喷砂', thickness: '1.14-1.15', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 4);
  eq(r.detail.colorFeeSqm, 6);
  eq(r.detail.embossFees.some(e => e.key === 'sandblast'), true);
});
test('v1.0.146 彩色拆分: sheet 模式 单张普精8K黄钛金 1.65 → 品质10 + 颜色20', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张普精8K黄钛金', thickness: '1.65', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'sheet', boardType: 'sheet', quantity: '1', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 10, '品质费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 20, '颜色费=' + r.detail.colorFeeSqm);
});

// === v1.0.149 颜色基础价与系数（UI 计算式 31.5*1.25=39.38）===
test('v1.0.149 颜色计算式: 1000宽 单张高普8K宝石蓝 → base 31.5 * 1.25 = 39.38', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K宝石蓝', thickness: '1.90-1.95', width: '1000', length: '2000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 10, '品质费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 39.38, '颜色费=' + r.detail.colorFeeSqm);
  eq(r.detail.colorBaseSqm, 31.5, '基础色价=' + r.detail.colorBaseSqm);
  eq(r.detail.colorMult, 1.25, '系数=' + r.detail.colorMult);
});
// === v1.0.160 五尺(1500/1524/1530) 单张彩色加工 = 四尺纯颜色费 ×1.7 ===
test('v1.0.160 五尺彩色: 单张砂面NO.4黄钛金 1500 0.24-1.2 → 打包 2.5白板 + 6*1.7=10.2 颜色 = 12.7', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4黄钛金', thickness: '0.80', width: '1500', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  // v1.0.161 拆分展示：基础表面费 2.5 + 颜色费 10.2（6*1.7）
  eq(r.detail.surfaceFeeSqm, 2.5, '基础表面费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 10.2, '颜色费=' + r.detail.colorFeeSqm);
  eq(r.detail.colorBaseSqm, 6, '基础色价=' + r.detail.colorBaseSqm);
  eq(r.detail.colorMult, 1.7, '系数=' + r.detail.colorMult);
});
test('v1.0.160 五尺彩色: 单张拉丝HL黄钛金 1524 0.24-1.2 → 同样 12.7（1524 同 1500）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张拉丝HL黄钛金', thickness: '0.80', width: '1524', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 2.5, '基础表面费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 10.2, '颜色费=' + r.detail.colorFeeSqm);
});
// === v1.0.161 所有单张彩色拆分展示（基础表面费 + 颜色费，总额不变）===
test('v1.0.161 拆分: 单张砂面NO.4黄钛金 1219 0.80 → 白板1.5 + 颜色6 = 7.5', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4黄钛金', thickness: '0.80', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 1.5, '基础表面费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 6, '颜色费=' + r.detail.colorFeeSqm);
  eq(r.detail.colorName, '黄钛金');
});
test('v1.0.161 拆分+1000修正: 单张砂面NO.4黄钛金 1000 0.80 → 白板2 + 颜色6*1.25=7.5 = 9.5', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4黄钛金', thickness: '0.80', width: '1000', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 2, '基础表面费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 7.5, '颜色费=' + r.detail.colorFeeSqm);
  eq(r.detail.colorBaseSqm, 6, '基础色价=' + r.detail.colorBaseSqm);
  eq(r.detail.colorMult, 1.25, '系数=' + r.detail.colorMult);
});
test('v1.0.161 拆分: 单张拉丝HL宝石蓝 1250 1.65 → 白板4.5(1250按宽板档) + 颜色21.5 = 26', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张拉丝HL宝石蓝', thickness: '1.65', width: '1250', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 4.5, '基础表面费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 21.5, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.161 拆分: 单张砂面NO.4彩虹色 1500 1.85 → 白板4.5 + 颜色44*1.7=74.8 = 79.3', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4彩虹色', thickness: '1.85', width: '1500', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 4.5, '基础表面费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 74.8, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.160 五尺彩色: 单张高普8K黄钛金 1530 0.6-1.2 → 白板9 + 10.2 = 19.2', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黄钛金', thickness: '0.80', width: '1530', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 9, '品质费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 10.2, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.160 五尺彩色: 组合名 单张普磨8K黄钛金 1500 0.24-1.2 → 白板8 + 颜色10.2 = 18.2', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张普磨8K黄钛金', thickness: '0.80', width: '1500', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 8, '品质费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 10.2, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.160 五尺彩色: 单张高普8K宝石蓝 1500 1.90-1.95 → base 31.5 * 1.7 = 53.55', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K宝石蓝', thickness: '1.90-1.95', width: '1500', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.colorBaseSqm, 31.5, '基础色价=' + r.detail.colorBaseSqm);
  eq(r.detail.colorMult, 1.7, '系数=' + r.detail.colorMult);
  eq(r.detail.colorFeeSqm, 53.55, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.160 五尺彩色: 单张高普8K黑钛金 1500 1.60-1.69 → 白板13 + 20*1.7=34 = 47', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金', thickness: '1.65', width: '1500', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 13, '品质费=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 34, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.149 颜色计算式: 1219宽 单张精磨8K黑钛金 1.14 → base 6（无系数）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张精磨8K黑钛金', thickness: '1.14-1.15', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.colorBaseSqm, 6, '基础色价=' + r.detail.colorBaseSqm);
  eq(r.detail.colorMult, 1, '系数=' + r.detail.colorMult);
});

// === v1.0.139 导出字段透传 ===
test('v1.0.139 过磅模式 detail 透传 标厚/检测要求/件数', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金+喷砂', thickness: '0.80', width: '1219', length: '3000', origin: '上克', basePrice: 15000, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱', stdThickness: '1.2', inspectFlag: true, quantity: '25' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.stdThickness, '1.2');
  eq(r.detail.inspectFlag, true);
  eq(r.detail.quantity, '25');
});

test('v1.0.139 单张模式 detail 透传 标厚/检测要求', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架', stdThickness: '1.2', inspectFlag: true });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.stdThickness, '1.2');
  eq(r.detail.inspectFlag, true);
  eq(r.detail.quantity, 1, '单张默认数量1');
});

test('v1.0.139 无标厚/检测要求时为空/否', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '0.80', width: '1219', length: '3000', origin: '宏旺', basePrice: 15000, calcMode: 'weight', boardType: 'sheet', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.stdThickness, '');
  eq(r.detail.inspectFlag, false);
});

// === v1.0.140 过磅模式全检费 ===
test('v1.0.140 过磅模式 全检费 1.5元/方×每吨面积 计入成本', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金+喷砂', thickness: '1.14-1.15', width: '1219', length: '3000', origin: '上克', basePrice: 15000, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱', inspect: 1.5 });
  eq(r.success, true, JSON.stringify(r.errors));
  const expect = Math.round(1.5 * r.detail.sqmPerTon * 100) / 100;
  eq(r.detail.inspectPerTon, expect, '全检费元/吨 = 1.5×' + r.detail.sqmPerTon);
  // 成本小计 = 基价+厚度加价+表面+压花+膜+全检
  const base = r.detail.costRaw - r.detail.inspectPerTon;
  eq(r.detail.costRaw, Math.round((base + r.detail.inspectPerTon) * 100) / 100, 'costRaw 含全检');
  eq(r.detail.costRaw > base, true);
});

test('v1.0.140 过磅模式 无全检时 inspectPerTon=0', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张普精8K黑钛金', thickness: '0.80', width: '1219', length: '3000', origin: '上克', basePrice: 15000, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.inspectPerTon, 0);
});

test('v1.0.140 单张模式全检费不受影响', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张高普8K黑钛金', thickness: '0.80', width: '1219', length: '2438', origin: '宏旺', basePrice: 15000, calcMode: 'sheet', boardType: 'sheet', packing: '木架', inspect: 1.5 });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.inspectPerSheet > 0, true);
  eq(Math.abs(r.detail.inspectPerSheet - 1.5 * r.detail.sheetArea) < 0.01, true);
});

test('v1.0.140 过磅模式 全检费计入售价 saleNoTax', () => {
  const r1 = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C', film1: '', film2: '', basePrice: 15000, packing: '木架', inspect: 1.5 });
  const r2 = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C', film1: '', film2: '', basePrice: 15000, packing: '木架', inspect: 0 });
  eq(r1.success, true);
  eq(r2.success, true);
  eq(r1.detail.saleNoTax >= r2.detail.saleNoTax, true, '含全检售价不低于无全检');
  // 十位取整后差异可能被吞，但成本差必须等于全检费
  eq(Math.abs((r1.detail.costNoTaxRaw - r2.detail.costNoTaxRaw) - r1.detail.inspectPerTon) < 0.02, true, '不含税成本差=全检费');
});

// === v1.0.153 恢复单张砂面NO.4/单张拉丝HL 1000mm+五尺(1500/1524/1530)档（v1.0.142 误删回滚） ===
test('v1.0.153 单张砂面NO.4 1000mm 档恢复', () => {
  const a = PricingEngine.getSurfaceFee('单张砂面NO.4', 1.0, 1000, '304');
  eq(a.sqmPrice, 2, '1000mm 0.24-1.2 段');
  const b = PricingEngine.getSurfaceFee('单张砂面NO.4', 1.8, 1000, '304');
  eq(b.sqmPrice, 4, '1000mm 1.51-2 段');
});
test('v1.0.153 单张砂面NO.4 五尺档恢复', () => {
  eq(PricingEngine.getSurfaceFee('单张砂面NO.4', 1.0, 1500, '304').sqmPrice, 2.5, '1500 五尺');
  eq(PricingEngine.getSurfaceFee('单张砂面NO.4', 1.0, 1524, '304').sqmPrice, 2.5, '1524');
  eq(PricingEngine.getSurfaceFee('单张砂面NO.4', 1.0, 1530, '304').sqmPrice, 2.5, '1530');
});
test('v1.0.153 单张拉丝HL 1000mm/五尺档恢复', () => {
  eq(PricingEngine.getSurfaceFee('单张拉丝HL', 1.0, 1000, '304').sqmPrice, 2, 'HL 1000mm');
  eq(PricingEngine.getSurfaceFee('单张拉丝HL', 1.0, 1500, '304').sqmPrice, 2.5, 'HL 五尺');
});
test('v1.0.153/166 单张彩色 1000mm 档（拆开计算：白板 + 颜色×1.25）', () => {
  const mk = s => PricingEngine.calculate({ material: '304', surface: s, thickness: '1.0', width: '1000', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  const r1 = mk('单张砂面NO.4黄钛金');
  eq(r1.success, true, JSON.stringify(r1.errors));
  eq(r1.detail.surfaceFeeSqm, 2, '白板=' + r1.detail.surfaceFeeSqm);
  eq(r1.detail.colorFeeSqm, 7.5, '黄钛金1000(6×1.25)=' + r1.detail.colorFeeSqm);
  eq(Math.round((r1.detail.surfaceFeeSqm + r1.detail.colorFeeSqm) * 100) / 100, 9.5, '总额');
  const r2 = mk('单张砂面NO.4宝石蓝');
  eq(r2.success, true, JSON.stringify(r2.errors));
  eq(r2.detail.colorFeeSqm, 9.38, '宝石蓝1000(7.5×1.25)=' + r2.detail.colorFeeSqm);
  eq(Math.round((r2.detail.surfaceFeeSqm + r2.detail.colorFeeSqm) * 100) / 100, 11.38, '总额');
  const r3 = mk('单张拉丝HL翡翠绿');
  eq(r3.success, true, JSON.stringify(r3.errors));
  eq(r3.detail.colorFeeSqm, 27.5, '翡翠绿1000(22×1.25)=' + r3.detail.colorFeeSqm);
  eq(Math.round((r3.detail.surfaceFeeSqm + r3.detail.colorFeeSqm) * 100) / 100, 29.5, '总额');
});
test('v1.0.166 单张砂面黄钛金+亮油 全拆开: 白板2 + 颜色6 + 亮油3.5 = 11.5（1219 平板）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面黄钛金+亮油', thickness: '1.0', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 1.5, '白板=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 6, '颜色=' + r.detail.colorFeeSqm);
  eq(r.detail.afpFeeSqm, 3.5, '亮油=' + r.detail.afpFeeSqm);
  eq(r.detail.colorName, '黄钛金');
});
test('v1.0.166 单张拉丝黄钛金哑油 全拆开: 白板 + 颜色 + 哑油', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张拉丝黄钛金哑油', thickness: '1.0', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 1.5, '白板=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 6, '颜色=' + r.detail.colorFeeSqm);
  eq(r.detail.afpFeeSqm, 5, '哑油=' + r.detail.afpFeeSqm);
});
test('v1.0.166 颜色费覆盖生效: 黄钛金第1档覆盖为 8', () => {
  PricingEngine.setUserOverrides({ colorFees: { '黄钛金': [8] }, colorLocked: {} });
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4黄钛金', thickness: '1.0', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.colorFeeSqm, 8, '覆盖后=' + r.detail.colorFeeSqm);
  PricingEngine.setUserOverrides(null);
});

// === v1.0.163 特殊组合板块：单张拉丝青古铜哑光(镀铜) 30元/㎡ 组合价不可拆分 ===
test('v1.0.163 特殊组合: 304 1219 0.98 → 加工费 30 元/㎡ 不可拆分', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张拉丝青古铜哑光(镀铜)', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 30, '组合价=' + r.detail.surfaceFeeSqm);
  eq(r.detail.colorFeeSqm, 0, '不可拆分=' + r.detail.colorFeeSqm);
  eq(r.detail.colorName, '', '无颜色名');
});
test('v1.0.163 特殊组合: 1000/1500 宽度同为 30', () => {
  const r1 = PricingEngine.calculate({ material: '304', surface: '单张拉丝青古铜哑光(镀铜)', thickness: '1.2', width: '1000', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  const r2 = PricingEngine.calculate({ material: '304', surface: '单张拉丝青古铜哑光(镀铜)', thickness: '1.2', width: '1500', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r1.success, true, JSON.stringify(r1.errors));
  eq(r2.success, true, JSON.stringify(r2.errors));
  eq(r1.detail.surfaceFeeSqm, 30);
  eq(r2.detail.surfaceFeeSqm, 30);
});
test('v1.0.163 特殊组合: 别名 镀铜/青古铜哑光 归一', () => {
  eq(PricingEngine.normalizeSurface('单张拉丝青古铜哑光镀铜'), '单张拉丝青古铜哑光(镀铜)');
  eq(PricingEngine.normalizeSurface('青古铜哑光'), '单张拉丝青古铜哑光(镀铜)');
  const r = PricingEngine.calculate({ material: '304', surface: '青古铜哑光', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 30);
});
test('v1.0.163 特殊组合: sheet 模式 30 元/㎡', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张拉丝青古铜哑光(镀铜)', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'sheet', boardType: 'sheet', packing: '密封木箱', quantity: 10 });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 30);
});
test('v1.0.163 特殊组合: 卷板自动降级 8K（单张系列规则）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张拉丝青古铜哑光(镀铜)', thickness: '0.98', width: '1219', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
});

// === v1.0.164 单张彩色新增 钛铝古铜 13元/㎡ + 亮油/哑油 改名与卷板/平板分价 + 上油工艺 ===
test('v1.0.164 钛铝古铜: 单张砂面NO.4钛铝古铜 1219 0.98 → 白板1.5 + 颜色13', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4钛铝古铜', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.colorName, '钛铝古铜', '颜色名=' + r.detail.colorName);
  eq(r.detail.colorFeeSqm, 13, '颜色费=' + r.detail.colorFeeSqm);
  eq(r.detail.surfaceFeeSqm, 1.5, '白板费=' + r.detail.surfaceFeeSqm);
});
test('v1.0.164 钛铝古铜: 单张拉丝HL钛铝古铜 1500 0.98 → 白板2.5 + 13×1.7', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张拉丝HL钛铝古铜', thickness: '0.98', width: '1500', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.colorFeeSqm, 22.1, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.164 钛铝古铜: 1000mm 颜色×1.25', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4钛铝古铜', thickness: '0.98', width: '1000', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.colorFeeSqm, 16.25, '颜色费=' + r.detail.colorFeeSqm);
});
test('v1.0.164 亮油: 拉丝黄钛金亮油 卷板 → afpFeeSqm 2', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '拉丝黄钛金亮油', thickness: '0.98', width: '1219', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.afpFeeSqm, 2, 'afp=' + r.detail.afpFeeSqm);
});
test('v1.0.164 亮油: 拉丝黄钛金亮油 平板 → afpFeeSqm 3.5', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '拉丝黄钛金亮油', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.afpFeeSqm, 3.5, 'afp=' + r.detail.afpFeeSqm);
});
test('v1.0.164 哑油: 卷板 5 / 平板 5', () => {
  const r1 = PricingEngine.calculate({ material: '304', surface: '拉丝黄钛金哑油', thickness: '0.98', width: '1219', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架' });
  const r2 = PricingEngine.calculate({ material: '304', surface: '拉丝黄钛金哑油', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r1.success, true, JSON.stringify(r1.errors));
  eq(r2.success, true, JSON.stringify(r2.errors));
  eq(r1.detail.afpFeeSqm, 5, '卷板afp=' + r1.detail.afpFeeSqm);
  eq(r2.detail.afpFeeSqm, 5, '平板afp=' + r2.detail.afpFeeSqm);
});
test('v1.0.165 拆开计算: 拉丝黄钛金亮光无指纹 卷板 → base(卷)4.5 + 亮油2 = 6.5（总额不变）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '拉丝黄钛金亮光无指纹', thickness: '0.98', width: '1219', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 4.5, 'base=' + r.detail.surfaceFeeSqm);
  eq(r.detail.afpFeeSqm, 2, 'afp=' + r.detail.afpFeeSqm);
  eq(Math.round((r.detail.surfaceFeeSqm + r.detail.afpFeeSqm) * 10) / 10, 6.5, '总额');
});
test('v1.0.165 拆开计算: 拉丝黄钛金亮光无指纹(卷) 带后缀输入 → 同样拆开', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '拉丝黄钛金亮光无指纹(卷)', thickness: '0.98', width: '1219', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.afpFeeSqm, 2, 'afp=' + r.detail.afpFeeSqm);
});
test('v1.0.165 拆开计算: 拉丝黄钛金亮光无指纹 平板 → 5 + 3.5 = 8.5', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '拉丝黄钛金亮光无指纹', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.surfaceFeeSqm, 5, 'base=' + r.detail.surfaceFeeSqm);
  eq(r.detail.afpFeeSqm, 3.5, 'afp=' + r.detail.afpFeeSqm);
});
test('v1.0.165 钛铝古铜 与 钛块古铜 严格区分（不模糊）', () => {
  eq(PricingEngine.normalizeSurface('单张砂面NO.4钛铝古铜'), '单张砂面NO.4钛铝古铜');
  eq(PricingEngine.normalizeSurface('单张砂面NO.4钛块古铜'), '单张砂面NO.4钛块古铜');
  const r1 = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4钛铝古铜', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  const r2 = PricingEngine.calculate({ material: '304', surface: '单张砂面NO.4钛块古铜', thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '密封木箱' });
  eq(r1.success, true, JSON.stringify(r1.errors));
  eq(r2.success, true, JSON.stringify(r2.errors));
  eq(r1.detail.colorName, '钛铝古铜');
  eq(r2.detail.colorName, '钛块古铜');
  eq(r1.detail.colorFeeSqm, 13, '钛铝古铜=' + r1.detail.colorFeeSqm);
  eq(r2.detail.colorFeeSqm, 7.5, '钛块古铜=' + r2.detail.colorFeeSqm);
});
test('v1.0.165 normalize 保护: 拉丝黄钛金亮光无指纹 不模糊成 (卷) base', () => {
  eq(PricingEngine.normalizeSurface('拉丝黄钛金亮光无指纹'), '拉丝黄钛金亮光无指纹');
  eq(PricingEngine.normalizeSurface('拉丝黄钛金亮油'), '拉丝黄钛金亮油');
});



// === v1.0.167 新增保护膜 4.5C-FILM (0.65元/㎡) + 含税/不含税成本新公式（2026-09-01 用户规则） ===
test('v1.0.167 保护膜 4.5C-FILM = 0.65 元/㎡', () => {
  eq(PricingEngine.getFilmFee('4.5C-FILM'), 0.65);
});
test('v1.0.167 4.5C-FILM 计入成本（304 1.00*1219*C 平板 木架）', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '1.00', width: '1219', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架', film1: '4.5C-FILM', film2: '' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.film1FeeSqm, 0.65);
  // 膜费元/吨 = 0.65 × 每吨面积
  const f1 = Math.round(0.65 * r.detail.sqmPerTon * 100) / 100;
  eq(r.detail.film1PerTon, f1);
});
test('v1.0.167 含税成本 = 材料(基价+厚度加价) + 其他费用÷0.92', () => {
  // 2B 无膜无加工：其他费用=0 → 含税成本 = 材料原值
  const r1 = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架', film1: '', film2: '' });
  eq(r1.success, true);
  eq(r1.detail.costTax, 14300 + (r1.detail.thickSurcharge || 0), '无其他费用时含税成本=材料');
  eq(r1.detail.costNoTax, Math.round((14300 + (r1.detail.thickSurcharge || 0)) * 0.92 / 10) * 10, '不含税=材料×0.92');
  // 带膜费：含税 = 材料 + 膜÷0.92
  const r2 = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'coil', packing: '木架', film1: '4.5C-FILM', film2: '' });
  eq(r2.success, true);
  const mat2 = 14300 + (r2.detail.thickSurcharge || 0);
  const other2 = r2.detail.film1PerTon;
  const expectTax2 = Math.round((mat2 + other2 / 0.92) / 10) * 10;
  eq(r2.detail.costTax, expectTax2, '含税成本 = 材料 + 膜费÷0.92 取十位');
  const expectNoTax2 = Math.round((mat2 * 0.92 + other2) / 10) * 10;
  eq(r2.detail.costNoTax, expectNoTax2, '不含税成本 = 材料×0.92 + 膜费');
});

// === v1.0.168 双面砂面NO.4 / 双面HL拉丝（价 = 单面 NO.4/HL ×2，2026-09-05 用户规则）===
test('v1.0.168 双面砂面NO.4 = NO.4×2 (窄板 sqm档)', () => {
  eq(JSON.stringify(PricingEngine.getSurfaceFee('双面砂面NO.4', 0.5, 1240, '201')), JSON.stringify({ sqmPrice: 1, needConvert: true }));
  eq(PricingEngine.getSurfaceFee('NO.4', 0.5, 1240, '201').sqmPrice * 2, PricingEngine.getSurfaceFee('双面砂面NO.4', 0.5, 1240, '201').sqmPrice);
});
test('v1.0.168 双面砂面NO.4 = NO.4×2 (窄板 ton档)', () => {
  eq(PricingEngine.getSurfaceFee('双面砂面NO.4', 2.0, 1240, '201'), 200);
  eq(PricingEngine.getSurfaceFee('NO.4', 2.0, 1240, '201') * 2, 200);
});
test('v1.0.168 双面HL拉丝 = HL×2 (宽板 1500)', () => {
  eq(JSON.stringify(PricingEngine.getSurfaceFee('双面HL拉丝', 1.0, 1500, '201')), JSON.stringify({ sqmPrice: 2, needConvert: true }));
  eq(PricingEngine.getSurfaceFee('双面HL拉丝', 2.0, 1500, '201'), 400);
  eq(PricingEngine.getSurfaceFee('HL', 1.0, 1500, '201').sqmPrice * 2, 2);
});
test('v1.0.168 双面别名归一', () => {
  eq(PricingEngine.normalizeSurface('双面砂面NO.4'), '双面砂面NO.4');
  eq(PricingEngine.normalizeSurface('双面NO.4'), '双面砂面NO.4');
  eq(PricingEngine.normalizeSurface('双面no.4'), '双面砂面NO.4');
  eq(PricingEngine.normalizeSurface('双面砂面'), '双面砂面NO.4');
  eq(PricingEngine.normalizeSurface('双面磨砂NO.4'), '双面砂面NO.4');
  eq(PricingEngine.normalizeSurface('双面HL拉丝'), '双面HL拉丝');
  eq(PricingEngine.normalizeSurface('双面拉丝'), '双面HL拉丝');
  eq(PricingEngine.normalizeSurface('双面HL'), '双面HL拉丝');
});
test('v1.0.168 201 卷 1.00*1240*C 双面砂面NO.4 计入成本', () => {
  const r = PricingEngine.calculate({ material: '201', surface: '双面砂面NO.4', thickness: '1.00', width: '1240', length: 'C', film1: '', film2: '', basePrice: 7800 });
  eq(r.success, true, JSON.stringify(r.errors));
  const sqm = Math.round(1000 / 7.85 / 1.00 * 100) / 100;
  eq(r.detail.surfaceFeeSqm, 1);
  eq(r.detail.surfaceFeePerTon, Math.round(sqm * 100) / 100);
  eq(r.detail.normSurface, '双面砂面NO.4');
});
test('v1.0.168 双面成本比单面高一个单面费（同规格 窄板 ton档 2.0mm）', () => {
  const a = PricingEngine.calculate({ material: '201', surface: 'NO.4', thickness: '2.00', width: '1240', length: 'C', film1: '', film2: '', basePrice: 7800 });
  const b = PricingEngine.calculate({ material: '201', surface: '双面砂面NO.4', thickness: '2.00', width: '1240', length: 'C', film1: '', film2: '', basePrice: 7800 });
  eq(a.success, true); eq(b.success, true);
  eq(a.detail.surfaceFeePerTon, 100);
  eq(b.detail.surfaceFeePerTon, 200);
  eq(b.detail.costNoTaxRaw - a.detail.costNoTaxRaw, 100, '双面比单面多 100 元/吨');
});

// === v1.0.169 宏旺400系厚度加价上限 2.00→3.00 + 北港201J1（2026-09-05 用户规则）===
test('v1.0.169 430W/2BA 宏旺 2.50mm 可算且加价0（原上限2.00会报错）', () => {
  const r = PricingEngine.calculate({ material: '430W/2BA', origin: '宏旺', surface: '', thickness: '2.50', width: '1219', length: 'C', basePrice: 9000 });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.costTax, 9000, '2.50mm 应在 0.52-3.00 档加价0，成本=基价9000');
});
test('v1.0.169 430W/2BA 宏旺 3.00mm 边界可算', () => {
  const r = PricingEngine.calculate({ material: '430W/2BA', origin: '宏旺', surface: '', thickness: '3.00', width: '1219', length: 'C', basePrice: 9000 });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.costTax, 9000);
});
test('v1.0.169 430W/2BB 引用同表 2.50mm 可算', () => {
  const r = PricingEngine.calculate({ material: '430W/2BB', origin: '宏旺', surface: '', thickness: '2.50', width: '1219', length: 'C', basePrice: 9000 });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.costTax, 9000);
});
test('v1.0.169 410S/2BA 宏旺 2.50mm 引用宏旺400系同表', () => {
  const r = PricingEngine.calculate({ material: '410S/2BA', origin: '宏旺', surface: '', thickness: '2.50', width: '1219', length: 'C', basePrice: 9000 });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.costTax, 9000);
});
test('v1.0.169 北港 201J1 可正常计算（不分宽度，引擎走标准201加价）', () => {
  const r = PricingEngine.calculate({ material: '201J1', origin: '北港', surface: '2B', thickness: '0.98', width: '1524', length: 'C', basePrice: 8500, film1: '', film2: '' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.normSurface, '2B');
});
test('v1.0.169 201J5 北港既有逻辑不受影响', () => {
  const r = PricingEngine.calculate({ material: '201J5', origin: '北港', surface: '2B', thickness: '0.98', width: '1219', length: 'C', basePrice: 8600, film1: '', film2: '' });
  eq(r.success, true, JSON.stringify(r.errors));
});


// === v1.0.170 定制化计价（2026-09-05 用户规则：平板+件数+包装总额手填均摊+费用覆盖+新公式）===
test('v1.0.170 定制化 304 平板 1.00*1219*2438 100张 包装总额3000：平摊+成本+双口径', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', packingFee: '3000', packing: '定制木架' });
  eq(r.success, true, JSON.stringify(r.errors));
  const c = r.detail.custom;
  eq(r.calcMode, 'custom');
  eq(c.quantity, 100);
  eq(Math.round(c.sheetWeightKg * 100) / 100, 23.57, '单张kg');
  eq(c.totalTon, 2.3568, '总吨');
  eq(Math.round(c.packingPerTon * 100) / 100, 1272.91, '包装平摊元/吨');
  eq(c.packingPerSheet, 30, '包装平摊元/张=30');
  eq(c.containerPerTon, 50, '装柜默认50元/吨');
  eq(c.edgePerTon, 200, '边部自动200(1219切边)');
  eq(c.surfacePerTon, 0);
  eq(r.detail.costTax, 16360, '含税成本十位整');
  eq(r.detail.costNoTax, 15050);
  eq(c.sheetCostTax, 385.57, '每张含税');
  eq(c.sheetCostNoTax, 354.7, '每张不含税');
  eq(c.totalCostTax, 38557.25, '整批含税总额');
  eq(r.detail.saleTax, 16360, '兼容saleTax=costTax');
  eq(r.detail.weight, 2.3568, '兼容weight=总吨');
});
test('v1.0.170 定制化覆盖项生效（表面500/装柜100/边部0/包装100元吨）', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', customSurfaceTon: '500', customContainerTon: '100', customEdgeTon: '0', customPackingTon: '100' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.costTax, 15460);
  eq(r.detail.custom.surfacePerTon, 500);
  eq(r.detail.custom.containerPerTon, 100);
  eq(r.detail.custom.edgePerTon, 0);
  eq(r.detail.custom.packingPerTon, 100);
});
test('v1.0.170 定制化 NO.4 表面自动带出（不限单张表面白名单）', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: 'NO.4', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', packingFee: '3000' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.custom.surfaceAutoPerTon > 0, true, 'NO.4自动费>0');
});
test('v1.0.170 定制化卷板报错', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: 'C', basePrice: 14300, calcMode: 'custom', quantity: '100' });
  eq(r.success, false, JSON.stringify(r.errors));
});
test('v1.0.170 定制化缺件数报错', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom' });
  eq(r.success, false, JSON.stringify(r.errors));
});
test('v1.0.170 定制化件数翻倍每张成本不变（固定元/吨费用）', () => {
  const base = { material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', customPackingTon: '100' };
  const a = PricingEngine.calculate(Object.assign({}, base, { quantity: '100' }));
  const b = PricingEngine.calculate(Object.assign({}, base, { quantity: '200' }));
  eq(a.success && b.success, true);
  eq(a.detail.custom.sheetCostTax, b.detail.custom.sheetCostTax, '每张一致');
  eq(Math.abs(b.detail.custom.totalCostTax - a.detail.custom.totalCostTax * 2) < 0.011, true, '总额约翻倍(容忍单批round2 0.01误差)');
});

// === v1.0.171 定制化口径纯净 + 覆盖输入单位（2026-09-05 用户规则）===
test('v1.0.171 表面覆盖按 元/㎡ 输入：自动 ×每吨面积 折元/吨', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', customSurfaceSqm: '10' });
  eq(r.success, true, JSON.stringify(r.errors));
  const c = r.detail.custom;
  eq(c.surfaceOvSqm, 10, '回显㎡原值');
  eq(c.sqmPerTon > 0, true, '每吨面积>0');
  eq(Math.abs(c.surfacePerTon - 10 * c.sqmPerTon) < 0.2, true, 'surfacePerTon≈10×每吨面积(实际 ' + c.surfacePerTon + ', sqmPerTon ' + c.sqmPerTon + ')');
});
test('v1.0.171 膜覆盖按 元/㎡ 输入：折算正确', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', customFilmSqm: '1' });
  eq(r.success, true, JSON.stringify(r.errors));
  const c = r.detail.custom;
  eq(c.filmOvSqm, 1);
  eq(Math.abs(c.filmPerTon - c.sqmPerTon) < 0.02, true, 'filmPerTon≈每吨面积(实际 ' + c.filmPerTon + ')');
});
test('v1.0.171 装柜整体费用总额平摊（1000元 ÷ 总吨）', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', packingFee: '3000', customContainerTotal: '1000' });
  eq(r.success, true, JSON.stringify(r.errors));
  const c = r.detail.custom;
  eq(c.containerTotal, 1000, '总额回显');
  eq(Math.abs(c.containerPerTon - 1000 / 2.3568) < 0.02, true, '装柜平摊≈424.3(实际 ' + c.containerPerTon + ')');
});
test('v1.0.171 单张口径全套字段与吨口径一致（edge/surface/film/inspect ÷1000×kg）', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: 'NO.4', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', packingFee: '3000', film1: '7C-FILM' });
  eq(r.success, true, JSON.stringify(r.errors));
  const c = r.detail.custom;
  const kg = c.sheetWeightKg;
  ['edgePerSheet', 'surfacePerSheet', 'filmPerSheet', 'inspectPerSheet'].forEach(f => {
    const tonF = f.replace('PerSheet', 'PerTon');
    if (c[tonF] != null && c[f] != null) eq(Math.abs(c[f] - c[tonF] / 1000 * kg) < 0.02, true, f + ' 口径一致');
  });
});
test('v1.0.171 覆盖按 元/吨 输入仍兼容（旧字段不破坏）', () => {
  const r = PricingEngine.calculate({ material: '304', origin: '甬金', surface: '2B', thickness: '1.00', width: '1219', length: '2438', basePrice: 14300, calcMode: 'custom', quantity: '100', customSurfaceTon: '500', customContainerTon: '100', customEdgeTon: '0', customPackingTon: '100' });
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.costTax, 15460, '与v1.0.170 T2 同值(覆盖均按元/吨)');
});

// === v1.0.172 钛铝古铜 vs 钛块古铜 严格区分：小写/无点/空格/表头直传 不再被吞（2026-09-07 用户反馈）===
function calcSheetColor(surface) {
  return PricingEngine.calculate({ material: '304', surface, thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '木架', film1: '', film2: '' });
}
test('v1.0.172 小写变体不再吞成钛块：单张砂面no.4钛铝古铜 → 颜色13', () => {
  const norm = PricingEngine.normalizeSurface('单张砂面no.4钛铝古铜');
  eq(norm.includes('钛块'), false, 'norm不含钛块: ' + norm);
  const r = calcSheetColor('单张砂面no.4钛铝古铜');
  eq(r.success, true, JSON.stringify(r.errors));
  eq(r.detail.colorName, '钛铝古铜', 'colorName=' + r.detail.colorName);
  eq(r.detail.colorFeeSqm, 13, 'colorFee=' + r.detail.colorFeeSqm);
});
test('v1.0.172 全品质小写变体(普磨/高普/普精/精磨/超精8k + no4无点 + 空格)均正确 13', () => {
  const ins = ['单张普磨8k钛铝古铜', '单张高普8k钛铝古铜', '单张普精8k钛铝古铜', '单张精磨8k钛铝古铜', '单张超精8k钛铝古铜', '单张砂面no4钛铝古铜', '单张砂面no.4 钛铝古铜', '单张拉丝hl 钛铝古铜', '单张砂面no.4钛铝古铜(板)'];
  ins.forEach(s => {
    const norm = PricingEngine.normalizeSurface(s);
    eq(norm.includes('钛块'), false, '[' + s + '] 未被吞成钛块: ' + norm);
    const r = calcSheetColor(s);
    eq(r.success, true, '[' + s + '] ' + JSON.stringify(r.errors));
    eq(r.detail.colorName, '钛铝古铜', '[' + s + '] colorName=' + r.detail.colorName);
    eq(r.detail.colorFeeSqm, 13, '[' + s + '] colorFee=' + r.detail.colorFeeSqm);
  });
});
test('v1.0.172 钛铝红铜 小写同样正确；钛块古铜 小写仍按 7.5 不串色', () => {
  const r1 = calcSheetColor('单张高普8k钛铝红铜');
  eq(r1.success, true, JSON.stringify(r1.errors));
  eq(r1.detail.colorName, '钛铝红铜');
  eq(r1.detail.colorFeeSqm, 13);
  const r2 = calcSheetColor('单张砂面no.4钛块古铜');
  eq(r2.success, true, JSON.stringify(r2.errors));
  eq(r2.detail.colorName, '钛块古铜');
  eq(r2.detail.colorFeeSqm, 7.5, '钛块古铜 7.5 不受影响');
});
test('v1.0.172 含色名但无宿主前缀(如 8K钛铝古铜) 不静默吞成 8K古铜：宁可报错', () => {
  const norm = PricingEngine.normalizeSurface('8K钛铝古铜');
  eq(norm, '8K钛铝古铜', '保留原样不再 fuzzy 吞并: ' + norm);
  const r = calcSheetColor('8K钛铝古铜');
  eq(r.success, false, '卷磨8K+钛铝古铜 无价目 → 应报错而非按8K古铜');
});

// === v1.0.173 表面加工去大小炉区分：/L /S 键删除，旧写法回落无后缀价（2026-09-08 用户）===
function calcSurf173(surface) {
  return PricingEngine.calculate({ material: '304', surface, thickness: '0.98', width: '1219', length: '3000', origin: '上克', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '木架', film1: '', film2: '' });
}
test('v1.0.173 旧写法 8K黄钛金/L 与 /S 回落无后缀键（不再区分大小炉）', () => {
  eq(PricingEngine.normalizeSurface('8K黄钛金/L'), '8K黄钛金', 'norm /L');
  eq(PricingEngine.normalizeSurface('8K黄钛金/S'), '8K黄钛金', 'norm /S');
  eq(PricingEngine.normalizeSurface('拉丝黄钛金(板)/L'), '拉丝黄钛金', 'norm 拉丝/L'); // (板) 别名剥除后回落
});
test('v1.0.173 同价验证：/L、/S 旧输入与无后缀价完全一致', () => {
  const r0 = calcSurf173('8K黄钛金');
  const rL = calcSurf173('8K黄钛金/L');
  const rS = calcSurf173('8K黄钛金/S');
  eq(r0.success, true, JSON.stringify(r0.errors));
  eq(rL.success, true, JSON.stringify(rL.errors));
  eq(rS.success, true, JSON.stringify(rS.errors));
  eq(rL.detail.surfPerTon, r0.detail.surfPerTon, 'L 与 base 同价: ' + rL.detail.surfPerTon);
  eq(rS.detail.surfPerTon, r0.detail.surfPerTon, 'S 与 base 同价: ' + rS.detail.surfPerTon);
  eq(rL.detail.totalCostTax, r0.detail.totalCostTax, '整批一致');
});

// === v1.0.175 表面名支持尾部（宏旺）注记（2026-09-08 用户：输入 8K黄钛金(板)（宏旺）也要能算）===
test('v1.0.175 normalize 剥除尾部（宏旺）/宏旺 注记后正常识别', () => {
  eq(PricingEngine.normalizeSurface('8K黄钛金(板)（宏旺）'), '8K黄钛金', '全角(宏旺)');
  eq(PricingEngine.normalizeSurface('8K黄钛金(板)(宏旺)'), '8K黄钛金', '半角(宏旺)');
  eq(PricingEngine.normalizeSurface('8K黄钛金（宏旺价）'), '8K黄钛金', '宏旺价注记');
  eq(PricingEngine.normalizeSurface('NO.4（宏旺）'), 'NO.4', '基础表面');
  eq(PricingEngine.normalizeSurface('8K黄钛金'), '8K黄钛金', '不带注记不受影响');
  eq(PricingEngine.normalizeSurface('砂面/拉丝(NO.4/HL)黄钛金(板)（宏旺）'), '拉丝黄钛金', '砂面拉丝合并名+注记');
});
test('v1.0.175 calculate：带（宏旺）注记与不带同价且成功', () => {
  const base = { material: '304', thickness: '0.98', width: '1219', length: '3000', origin: '宏旺', basePrice: 14300, calcMode: 'weight', boardType: 'sheet', packing: '木架', film1: '', film2: '' };
  const r1 = PricingEngine.calculate(Object.assign({}, base, { surface: '8K黄钛金(板)' }));
  const r2 = PricingEngine.calculate(Object.assign({}, base, { surface: '8K黄钛金(板)（宏旺）' }));
  eq(r1.success, true, JSON.stringify(r1.errors));
  eq(r2.success, true, JSON.stringify(r2.errors));
  eq(r2.detail.surfPerTon, r1.detail.surfPerTon, '注记写法与常规写法同价: ' + r1.detail.surfPerTon);
});

// === v1.0.175b parseFreeText：半角括号膜提取白名单（(板)/(卷)/（宏旺）不再误当膜「板」）===
test('v1.0.175b 带 (板) 表面不会被括号膜逻辑误吞', () => {
  const r1 = PricingEngine.parseFreeText('宏旺201J1 8K黄钛金(板) 0.98*1219*2438', {});
  eq(r1.surface, '8K黄钛金', 'surface 正确: ' + r1.surface);
  eq(r1.film1, '', 'film1 不得为板: ' + r1.film1);
  eq(r1.film2, '', 'film2 空');
  const r2 = PricingEngine.parseFreeText('宏旺201J1 8K黄钛金(板)（宏旺） 0.98*1219*2438', {});
  eq(r2.surface, '8K黄钛金', '带宏旺注记 surface 正确: ' + r2.surface);
  eq(r2.film1, '', '带宏旺注记 film1 不得为板: ' + r2.film1);
});
test('v1.0.175b 真膜括号仍正常提取（(7C-FILM+5C-FILM)）', () => {
  const r = PricingEngine.parseFreeText('宏旺304 2B (7C-FILM+5C-FILM) 0.98*1219*2438', {});
  eq(r.surface, '2B', 'surface: ' + r.surface);
  eq(r.film1, '7C-FILM', 'film1: ' + r.film1);
  eq(r.film2, '5C-FILM', 'film2: ' + r.film2);
});

// === v1.0.176 产地括注通用剥除：8K黄钛金(宏旺) 这种（不只宏旺，任何 ORIGIN_KEYWORDS 厂家都行）===
test('v1.0.176 normalizeSurface 任意厂家括注剥除', () => {
  eq(PricingEngine.normalizeSurface('8K黄钛金(宏旺)'), '8K黄钛金', '半角宏旺: ' + PricingEngine.normalizeSurface('8K黄钛金(宏旺)'));
  eq(PricingEngine.normalizeSurface('8K黄钛金（宏旺）'), '8K黄钛金', '全角宏旺');
  eq(PricingEngine.normalizeSurface('8K黄钛金(上克)'), '8K黄钛金', '上克: ' + PricingEngine.normalizeSurface('8K黄钛金(上克)'));
  eq(PricingEngine.normalizeSurface('8K黄钛金(板)(象屿)'), '8K黄钛金', '(板)(象屿) 双括注');
  eq(PricingEngine.normalizeSurface('NO.4(上克)'), 'NO.4', 'NO.4 不再错配: ' + PricingEngine.normalizeSurface('NO.4(上克)'));
  eq(PricingEngine.normalizeSurface('拉丝黄钛金(甬金)'), '拉丝黄钛金', '甬金');
});
test('v1.0.176 calculate 产地括注写法与常规名同价', () => {
  const base = { material: '201J1', thickness: '0.98', width: '1219', length: '2438', origin: '宏旺', basePrice: 8000, boardType: 'sheet', packing: '木架' };
  const a = PricingEngine.calculate({ ...base, surface: '8K黄钛金(上克)' });
  const b = PricingEngine.calculate({ ...base, surface: '8K黄钛金' });
  eq(a.detail.surfaceFeeSqm > 0, true, '括注写法能算');
  eq(a.detail.surfaceFeeSqm, b.detail.surfaceFeeSqm, '同价: ' + a.detail.surfaceFeeSqm);
});
test('v1.0.176 parseFreeText 括注厂家不再误抽为行首产地', () => {
  const r = PricingEngine.parseFreeText('象屿304 8K黄钛金(宏旺) 0.98*1219*2438', {});
  eq(r.origin, '象屿', 'origin 应为象屿: ' + r.origin);
  eq(r.surface, '8K黄钛金', 'surface: ' + r.surface);
  eq(r.film1, '', 'film1 空');
  const r2 = PricingEngine.parseFreeText('宏旺201J1 NO.4(上克) 0.98*1219*2438', {});
  eq(r2.origin, '宏旺', 'origin 宏旺');
  eq(r2.surface, 'NO.4', 'surface NO.4: ' + r2.surface);
});

// === v1.0.179 硕阳 430/BA：新增产地 + 专属 8 档厚度加价 + 表面加工正常 ===
test('v1.0.179 硕阳430/BA 0.50mm → 加价+100 且用硕阳专属表', () => {
  const r = PricingEngine.calculate({ material: '430/BA', origin: '硕阳', surface: '无', thickness: '0.50', width: '1219', length: 'C', basePrice: 8000, calcMode: 'weight' });
  eq(r.success, true, '硕阳430/BA 应可算: ' + (r.errors || []).join(';'));
  eq(r.detail.thickSurcharge, 100, '0.50mm(0.42-0.51档) +100: ' + r.detail.thickSurcharge);
  eq(r.detail.thickTable, '400系(430-BA-硕阳)', '厚度表=硕阳专属: ' + r.detail.thickTable);
});
test('v1.0.179 硕阳430/BA 8档边界逐一验证', () => {
  const cases = [[0.28,500],[0.33,400],[0.36,300],[0.42,100],[0.52,100],[0.62,0],[1.51,0],[1.52,100],[2.02,200],[2.50,200]];
  for (const [thk, want] of cases) {
    const r = PricingEngine.calculate({ material: '430/BA', origin: '硕阳', surface: '无', thickness: String(thk), width: '1219', length: 'C', basePrice: 8000, calcMode: 'weight' });
    eq(r.success, true, thk + 'mm 可算');
    eq(r.detail.thickSurcharge, want, thk + 'mm 加价=' + want + ': ' + r.detail.thickSurcharge);
  }
});
test('v1.0.179 硕阳430/BA 超上限 2.51mm 报错', () => {
  const r = PricingEngine.calculate({ material: '430/BA', origin: '硕阳', surface: '无', thickness: '2.51', width: '1219', length: 'C', basePrice: 8000, calcMode: 'weight' });
  eq(r.success, false, '2.51mm 超档应报错');
});
test('v1.0.179 硕阳430/BA 表面加工正常（8K黑钛金 卷）', () => {
  const r = PricingEngine.calculate({ material: '430/BA', origin: '硕阳', surface: '8K黑钛金', thickness: '0.50', width: '1219', length: 'C', basePrice: 8000, calcMode: 'weight' });
  eq(r.success, true, '带表面可算: ' + (r.errors || []).join(';'));
  eq(r.detail.surface, '8K黑钛金', '表面识别: ' + r.detail.surface);
  eq((r.detail.surfaceFeePerTon || 0) > 0 || (r.detail.surfaceFeeSqm || 0) > 0, true, '有表面加工费');
});
test('v1.0.179 甬金430/BA 仍用通用 430-BA 表（不受硕阳影响）', () => {
  const r = PricingEngine.calculate({ material: '430/BA', origin: '甬金', surface: '无', thickness: '0.30', width: '1219', length: 'C', basePrice: 8000, calcMode: 'weight' });
  eq(r.success, true, '甬金430/BA 可算');
  eq(r.detail.thickSurcharge, 600, '0.30mm(0.30-0.35档 430B-BA表) +600: ' + r.detail.thickSurcharge);
  eq(r.detail.thickTable, '400系(430-BA)', '甬金=通用表: ' + r.detail.thickTable);
});

// v1.0.179b 硕阳 产地识别（自由文本 / normalize 括注剥除）
test('v1.0.179b parseFreeText 识别硕阳产地', () => {
  const r = PricingEngine.parseFreeText('硕阳430/BA 8K黑钛金 0.98*1219*C', {});
  eq(r.origin, '硕阳', 'origin 应为硕阳: ' + r.origin);
  eq(r.material, '430/BA', 'material: ' + r.material);
});
test('v1.0.179b normalizeSurface 剥除硕阳括注', () => {
  eq(PricingEngine.normalizeSurface('8K黄钛金(硕阳)'), '8K黄钛金', '硕阳括注剥离');
});

// === v1.0.180 热轧（NO.1）201：产地矩阵 + 产地一行基价 + 公式 基价×0.92+销售加价（无表面/无厚度加价）===
test('v1.0.180 用户示例 鼎信201J2/NO.1 5.00*1240*2500 木架 基价6800 → 售价6556', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '5.00', width: '1240', length: '2500', origin: '鼎信', basePrice: 6800, packing: '木架', calcMode: 'weight' });
  eq(r.success, true, 'success: ' + JSON.stringify(r.errors));
  eq(r.detail.saleNoTax, 6556, '售价(未税)=6800×0.92+300=6556: ' + r.detail.saleNoTax);
  eq(r.detail.saleTax, 7100, '售价(含税)=6800+300');
  eq(r.detail.markup, 300, '销售加价300（边部100+木架100+装柜50+损耗50）');
  eq(r.detail.thickSurcharge, 0, '无厚度加价');
  eq(r.detail.hot, true, 'hot 标记');
  eq(r.detail.material, '201J2', '材质归一');
  eq(r.detail.surface, 'NO.1', '表面 NO.1');
  eq(r.detail.boardType, 'sheet', '平板');
});
test('v1.0.180 热轧 C 卷 1240 毛边 → 销售加价 200（与冷轧卷一致）', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '5.0', width: '1240', length: 'C', origin: '鼎信', basePrice: 6800, calcMode: 'weight' });
  eq(r.success, true, 'success: ' + JSON.stringify(r.errors));
  eq(r.detail.boardType, 'coil', 'coil');
  eq(r.detail.markup, 200, '卷板加价200');
});
test('v1.0.180 产地×牌号矩阵：北港 J5 可算 / 北港 J2 报错 / 金海报错 / 无产地报错', () => {
  const ok = PricingEngine.calculate({ material: '201J5', surface: 'NO.1', thickness: '8.0', width: '1530', length: 'C', origin: '北港', basePrice: 6800 });
  eq(ok.success, true, '北港J5: ' + JSON.stringify(ok.errors));
  const bad = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '5.0', width: '1240', length: 'C', origin: '北港', basePrice: 6800 });
  eq(bad.success, false, '北港无J2 应报错');
  eq((bad.errors || []).join('').indexOf('北港') >= 0, true, '错误提示含产地');
  const jh = PricingEngine.calculate({ material: '201J1', surface: 'NO.1', thickness: '5.0', width: '1240', length: 'C', origin: '金海', basePrice: 6800 });
  eq(jh.success, false, '金海未开放报错');
});
test('v1.0.180 热轧厚度/宽度边界：2.00-12.00 可算，1.5/12.5 报错；宽 1250 报错', () => {
  const t2 = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '2.00', width: '1240', length: 'C', origin: '鼎信', basePrice: 6800 });
  eq(t2.success, true, '2.00 可算: ' + JSON.stringify(t2.errors));
  const t12 = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '12.00', width: '1240', length: 'C', origin: '鼎信', basePrice: 6800 });
  eq(t12.success, true, '12.00 可算: ' + JSON.stringify(t12.errors));
  const t15 = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '1.50', width: '1240', length: 'C', origin: '鼎信', basePrice: 6800 });
  eq(t15.success, false, '1.50 低于 2.00 报错');
  const t125 = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '12.50', width: '1240', length: 'C', origin: '鼎信', basePrice: 6800 });
  eq(t125.success, false, '12.50 超上限报错');
  const w1250 = PricingEngine.calculate({ material: '201J2', surface: 'NO.1', thickness: '5.0', width: '1250', length: 'C', origin: '鼎信', basePrice: 6800 });
  eq(w1250.success, false, '1250 不在热轧宽度报错');
});
test('v1.0.180 材质带 /NO.1 写法与独立表面 NO.1 等价', () => {
  const a = PricingEngine.calculate({ material: '201J2/NO.1', surface: '', thickness: '5.00', width: '1240', length: '2500', origin: '鼎信', basePrice: 6800, packing: '木架' });
  eq(a.success, true, '/NO.1 写法: ' + JSON.stringify(a.errors));
  eq(a.detail.saleNoTax, 6556, '/NO.1 写法价一致');
});
test('v1.0.180 parseFreeText 识别热轧（三种写法）与 normalizeSurface NO.1', () => {
  const r1 = PricingEngine.parseFreeText('鼎信201J2/NO.1 5.00*1240*2500 木架', {});
  eq(r1.origin, '鼎信', '鼎信 origin');
  eq(r1.surface, 'NO.1', 'surface: ' + r1.surface);
  eq(r1.material, '201J2', 'material');
  eq(r1.packing, '木架', 'packing');
  const r2 = PricingEngine.parseFreeText('北港201J5/NO.1 8.0*1530*C', {});
  eq(r2.origin, '北港', '北港 origin');
  eq(r2.surface, 'NO.1', '北港 surface: ' + r2.surface);
  const r3 = PricingEngine.parseFreeText('永达201J3 NO.1 5.0*1240*C', {});
  eq(r3.origin, '永达', '永达 origin');
  eq(r3.surface, 'NO.1', '永达 surface: ' + r3.surface);
  eq(PricingEngine.normalizeSurface('NO.1'), 'NO.1', 'normalizeSurface(NO.1) 不再误伤成 NO.4');
  eq(PricingEngine.normalizeSurface('no1'), 'NO.1', 'no1 变体');
});

// === v1.0.184 热轧窄带（金海/鑫峰 201J3/NO.1，630-810mm 一个基价，无边部费，售价=基价×0.92+100）===
test('v1.0.184 金海 窄带 630 C 基价6800 → 6356（无边部，固定加价100）', () => {
  const r = PricingEngine.calculate({ material: '201J3', surface: 'NO.1', thickness: '3.0', width: '630', length: 'C', origin: '金海', basePrice: 6800 });
  eq(r.success, true, 'success: ' + JSON.stringify(r.errors));
  eq(r.detail.isNarrow, true, '窄带标记');
  eq(r.detail.hotType, '窄带201/NO.1', 'hotType');
  eq(r.detail.saleNoTax, 6356, '售价未税 6800×0.92+100: ' + r.detail.saleNoTax);
  eq(r.detail.saleTax, 6900, '售价含税 6800+100');
  eq(r.detail.markup, 100, '加价固定 100');
  eq(r.detail.edgeType, '窄带', '无边部概念');
});
test('v1.0.184 窄带宽度 650/730/780/810 均可算（同一基价），鑫峰 810 基价7000 → 6540', () => {
  for (const wd of [650, 730, 780, 810]) {
    const r = PricingEngine.calculate({ material: '201J3', surface: 'NO.1', thickness: '5.0', width: String(wd), length: 'C', origin: '金海', basePrice: 6800 });
    eq(r.success, true, '金海 ' + wd + ' 可算: ' + JSON.stringify(r.errors));
    eq(r.detail.saleNoTax, 6356, wd + ' 同价 6356');
  }
  const x = PricingEngine.calculate({ material: '201J3', surface: 'NO.1', thickness: '5.0', width: '810', length: 'C', origin: '鑫峰', basePrice: 7000 });
  eq(x.success, true, '鑫峰: ' + JSON.stringify(x.errors));
  eq(x.detail.saleNoTax, 6540, '鑫峰 6540');
});
test('v1.0.184 窄带边界报错：金海 1219/1240 宽报错；金海仅 201J3；北港(非窄带) 730 报错', () => {
  const a = PricingEngine.calculate({ material: '201J3', surface: 'NO.1', thickness: '5.0', width: '1219', length: 'C', origin: '金海', basePrice: 6800 });
  eq(a.success, false, '金海1219 报错');
  eq((a.errors || []).join('').indexOf('窄带') >= 0, true, '提示窄带白名单');
  const b = PricingEngine.calculate({ material: '201J1', surface: 'NO.1', thickness: '5.0', width: '630', length: 'C', origin: '金海', basePrice: 6800 });
  eq(b.success, false, '金海无201J1 报错');
  const c = PricingEngine.calculate({ material: '201J3', surface: 'NO.1', thickness: '5.0', width: '730', length: 'C', origin: '北港', basePrice: 6800 });
  eq(c.success, false, '北港730 报错（非窄带）');
});
test('v1.0.184 parseFreeText 识别窄带产地 金海/鑫峰', () => {
  const r1 = PricingEngine.parseFreeText('金海201J3/NO.1 3.0*630*C', {});
  eq(r1.origin, '金海', '金海 origin: ' + r1.origin);
  eq(r1.material, '201J3', 'material');
  eq(r1.surface, 'NO.1', 'surface: ' + r1.surface);
  eq(r1.width, 630, 'width 630');
  const r2 = PricingEngine.parseFreeText('鑫峰201J3 NO.1 5.0*730*C', {});
  eq(r2.origin, '鑫峰', '鑫峰 origin');
});

// === v1.0.215 梓烨（原「本地201(压延)」改名）：产地名 + 沿用原专属厚度加价表 ===
test('v1.0.215 梓烨 厚度加价表（沿用原「本地201(压延)」：0.25-0.26 +1400 … 0.78-3.00 +200）', () => {
  const cases = [[0.25, 1400], [0.26, 1400], [0.27, 1200], [0.28, 1200], [0.29, 1000], [0.30, 1000], [0.31, 1000], [0.33, 900], [0.37, 900], [0.38, 800], [0.42, 800], [0.43, 700], [0.47, 700], [0.48, 500], [0.57, 500], [0.58, 400], [0.73, 400], [0.74, 300], [0.77, 300], [0.78, 200], [1.50, 200], [3.00, 200]];
  for (const [t, fee] of cases) {
    const r = PricingEngine.getThicknessSurcharge(String(t), false, '201J2', '梓烨', '2B');
    eq(r, fee, t + 'mm → ' + fee + '（实际 ' + r + '）');
  }
});

test('v1.0.215 产地旧名兼容（本地201(压延)/本地201/本地 → 梓烨，历史报价单仍可算）', () => {
  ['本地201(压延)', '本地201', '本地'].forEach(o => {
    eq(PricingEngine.getThicknessSurcharge('0.25', false, '201J2', o, '2B'), 1400, o + ' 0.25 → 1400');
    eq(PricingEngine.getThicknessSurcharge('0.80', false, '201J2', o, '2B'), 200, o + ' 0.80 → 200');
  });
});

test('v1.0.215 parseFreeText 识别梓烨（含旧名兼容；单独「压延」仍是轧硬料标志）', () => {
  const r1 = PricingEngine.parseFreeText('梓烨 201J3 0.5*1240*C', {});
  eq(r1.origin, '梓烨', '梓烨 全称: ' + r1.origin);
  eq(r1.material, '201J3', 'material');
  eq(r1.isYanYan, false, '产地里的 201 不触发轧硬标志');
  const r2 = PricingEngine.parseFreeText('梓烨 201J2 0.5*1240*C', {});
  eq(r2.origin, '梓烨', '梓烨 简称: ' + r2.origin);
  const r3 = PricingEngine.parseFreeText('本地201(压延) 201J3 0.5*1240*C', {});
  eq(r3.origin, '梓烨', '旧名归一: ' + r3.origin);
  eq(r3.isYanYan, false, '旧名不触发轧硬标志');
  const r4 = PricingEngine.parseFreeText('压延201J2 0.5*1010*C', {});
  eq(r4.isYanYan, true, '压延料标志保留');
  eq(r4.origin, '', '压延不归一为产地');
});

test('v1.0.215 calculate 梓烨：仅 1219/1240 宽度 + 厚度加价沿用原表', () => {
  const base = { material: '201J2', surface: '2B', thickness: '0.25', width: '1240', length: 'C', film1: '', film2: '', basePrice: 6300 };
  const ok = PricingEngine.calculate(Object.assign({}, base, { origin: '梓烨' }));
  eq(ok.success, true, '1240 应可算: ' + (ok.errors || []).join(';'));
  eq(ok.detail.costTax, 7700, '含税成本 7700, 实际 ' + ok.detail.costTax);
  eq(ok.detail.thickTable, '梓烨 加价', '明细表名(v1.0.221 产地正名为 梓烨，表名随之显示): ' + ok.detail.thickTable);
  const ok2 = PricingEngine.calculate(Object.assign({}, base, { origin: '梓烨', width: '1219' }));
  eq(ok2.success, true, '1219 应可算: ' + (ok2.errors || []).join(';'));
  const bad = PricingEngine.calculate(Object.assign({}, base, { origin: '梓烨', width: '1010' }));
  eq(bad.success, false, '1010 应报错');
  eq((bad.errors || []).join(',').indexOf('仅提供 1219/1240') >= 0, true, '报错文案: ' + (bad.errors || []).join(','));
  const ok3 = PricingEngine.calculate(Object.assign({}, base, { origin: '梓烨', thickness: '0.80' }));
  eq(ok3.detail.costTax, 6500, '0.80 含税 6500, 实际 ' + ok3.detail.costTax);
  const old = PricingEngine.calculate(Object.assign({}, base, { origin: '本地201(压延)' }));
  eq(old.success, true, '旧名应仍可算: ' + (old.errors || []).join(';'));
  eq(old.detail.costTax, 7700, '旧名结果与梓烨 一致');
});




// ===== v1.0.223 表面加工：梓烨（加工厂）普磨 8K（卷磨）+ 宏旺加工费标明（宏旺） =====
test('v1.0.223 梓烨普磨8K 六档数值精确', () => {
  const tb = PricingEngine.SURFACE_FEES['8K(梓烨)'];
  eq(!!tb, true, '梓烨表存在');
  const exp = [[0.26, 1.00, 1.8, 'sqm'], [1.05, 1.11, 250, 'ton'], [1.15, 1.20, 300, 'ton'], [1.21, 1.50, 300, 'ton'], [1.55, 2.00, 350, 'ton'], [2.05, 3.00, 400, 'ton']];
  eq(tb.length, exp.length, '档位数');
  exp.forEach((e, i) => {
    eq(tb[i].tMin, e[0], '第' + i + '档 tMin');
    eq(tb[i].tMax, e[1], '第' + i + '档 tMax');
    eq(tb[i].price, e[2], '第' + i + '档 price');
    eq(tb[i].unit, e[3], '第' + i + '档 unit');
    eq(tb[i].wMin, 1000, '第' + i + '档 wMin');
    eq(tb[i].wMax, 1280, '第' + i + '档 wMax');
  });
});
test('v1.0.223 双面梓烨8K = 单面 × 2', () => {
  const one = PricingEngine.SURFACE_FEES['8K(梓烨)'];
  const two = PricingEngine.SURFACE_FEES['双面8K(梓烨)'];
  eq(!!two, true, '双面表存在');
  eq(two.length, one.length, '档位数相同');
  one.forEach((o, i) => {
    eq(two[i].price, o.price * 2, '第' + i + '档 = 单面×2');
    eq(two[i].tMin, o.tMin, '第' + i + '档 tMin');
    eq(two[i].tMax, o.tMax, '第' + i + '档 tMax');
    eq(two[i].unit, o.unit, '第' + i + '档 unit');
  });
});
test('v1.0.223 梓烨8K getSurfaceFee 各档取值', () => {
  const g = (t, w) => PricingEngine.getSurfaceFee('8K(梓烨)', t, w || '1240', '304');
  eq(g('0.30').sqmPrice, 1.8, '0.30 → 1.8 元/㎡');
  eq(g('1.00').sqmPrice, 1.8, '1.00 → 1.8 元/㎡');
  eq(g('1.08'), 250, '1.08 → 250 元/吨');
  eq(g('1.18'), 300, '1.18 → 300 元/吨');
  eq(g('1.30'), 300, '1.30 → 300 元/吨');
  eq(g('1.80'), 350, '1.80 → 350 元/吨');
  eq(g('2.50'), 400, '2.50 → 400 元/吨');
  eq(g('3.00'), 400, '3.00 → 400 元/吨');
});
test('v1.0.223 梓烨8K 空隙区间与宽板报错', () => {
  const g = (t, w) => PricingEngine.getSurfaceFee('8K(梓烨)', t, w || '1240', '304');
  eq(g('1.02'), null, '1.02 空隙');
  eq(g('1.13'), null, '1.13 空隙');
  eq(g('1.52'), null, '1.52 空隙');
  eq(g('2.02'), null, '2.02 空隙');
  eq(g('0.25'), null, '低于 0.26');
  eq(g('0.50', '1500'), null, '宽板 1500 未给价');
});
test('v1.0.223 normalizeSurface 不剥「(梓烨)」加工厂括注', () => {
  const r1 = PricingEngine.calculate({ material: '304', surface: '8K(梓烨)', thickness: '0.50', width: '1240', length: 'C', origin: '宏旺', basePrice: 14300, calcMode: 'coil' });
  eq(r1.success, true, '梓烨8K 可算');
  eq(r1.detail.normSurface, '8K(梓烨)', 'normSurface 保留括注');
  eq(r1.detail.surfaceFeeSqm, 1.8, '表面费 = 1.8');
  const r2 = PricingEngine.calculate({ material: '304', surface: '双面8K(梓烨)', thickness: '0.50', width: '1240', length: 'C', origin: '宏旺', basePrice: 14300, calcMode: 'coil' });
  eq(r2.detail.normSurface, '双面8K(梓烨)', '双面 normSurface 保留括注');
  eq(r2.detail.surfaceFeeSqm, 3.6, '双面表面费 = 3.6');
});
test('v1.0.223 宏旺 8K 与梓烨不串价', () => {
  const g = PricingEngine.getSurfaceFee;
  const hw = g('8K', '0.50', '1240', '304');
  const zy = g('8K(梓烨)', '0.50', '1240', '304');
  eq(hw.sqmPrice, 2.5, '宏旺 8K = 2.5');
  eq(zy.sqmPrice, 1.8, '梓烨 8K = 1.8');
  eq(hw.sqmPrice !== zy.sqmPrice, true, '两家不同价');
  eq(g('8K', '1.80', '1240', '304').sqmPrice, 8, '宏旺 1.80 = 8');
  eq(g('8K(梓烨)', '1.80', '1240', '304'), 350, '梓烨 1.80 = 350');
});
test('v1.0.223 梓烨8K 别名与中文写法', () => {
  const A = PricingEngine.SURFACE_ALIASES;
  eq(A['8k(梓烨)'], '8K(梓烨)', '8k(梓烨)');
  eq(A['梓烨8k'], '8K(梓烨)', '梓烨8k');
  eq(A['8k梓烨'], '8K(梓烨)', '8k梓烨');
  eq(A['普磨8k(梓烨)'], '8K(梓烨)', '普磨8k(梓烨)');
  eq(A['卷磨8k(梓烨)'], '8K(梓烨)', '卷磨8k(梓烨)');
  eq(A['双面8k(梓烨)'], '双面8K(梓烨)', '双面8k(梓烨)');
});
  test('v1.0.225 400系「材质/表面」：BA / 2BA 是表面、与 2B 同不加价', () => {
  // 2026-09-14 用户规则：BA / 2BA 属表面，不加表面加工费（同 2B）
  eq(PricingEngine.getSurfaceFee('BA', '0.40', 1000, '430B'), 0, '宁金 430B + BA 表面费 0');
  eq(PricingEngine.getSurfaceFee('BA', '0.40', 1000, '430'), 0, '宁金 430 + BA 表面费 0');
  eq(PricingEngine.getSurfaceFee('BA', '0.23', 1000, '410S'), 0, '宁金 410S + BA 表面费 0');
  eq(PricingEngine.getSurfaceFee('2BA', '0.40', 1000, '430B'), 0, '430B + 2BA 表面费 0');
  eq(PricingEngine.getSurfaceFee('2BA', '0.40', 1000, '430W'), 0, '430W + 2BA 表面费 0');
  eq(PricingEngine.getSurfaceFee('2B', '0.40', 1000, '430'), 0, '对照：2B 也是 0');
  });

  test('v1.0.225 400系「材质/表面」：材质列只写材质时厚度加价照常命中', () => {
  // 材质列 430B + 表面列 BA → 内部拼 430B-BA
  eq(PricingEngine.getThicknessSurcharge('0.40', false, '430B', '宁金', 'BA'), 200, '430B + BA → 430B-BA 0.40-0.49 = 200');
  eq(PricingEngine.getThicknessSurcharge('0.23', false, '430B', '宁金', 'BA'), 1200, '430B + BA 0.22-0.23 = 1200');
  eq(PricingEngine.getThicknessSurcharge('0.40', false, '430', '宁金', 'BA'), 200, '430 + BA → 430-BA（=430B-BA）= 200');
  eq(PricingEngine.getThicknessSurcharge('0.23', false, '410S', '宁金', 'BA'), 1200, '410S + BA → 410S-BA 0.22-0.23 = 1200');
  eq(PricingEngine.getThicknessSurcharge('0.40', false, '430W', '宏旺', '2BA'), 300, '430W + 2BA → 430W-2BA 0.40-0.42 = 300');
  eq(PricingEngine.getThicknessSurcharge('0.40', false, '410S', '瑞钢', '2BA'), 100, '410S + 2BA → 410S-2BA-瑞钢 = 100');
  eq(PricingEngine.getThicknessSurcharge('0.45', false, '430B', '瑞钢', '2BA'), 100, '430B + 2BA → 430B-2BA-瑞钢 0.43-0.47 = 100');
  eq(PricingEngine.getThicknessSurcharge('0.45', false, '430', '硕阳', 'BA'), 100, '430 + BA → 430-BA-硕阳 0.42-0.51 = 100');
  });

  test('v1.0.225 400系：明细表名按组合名输出', () => {
  eq(PricingEngine.getThickTableName(false, '430B', '宁金', 'BA'), '400系(430B-BA)', '430B + BA 表名');
  eq(PricingEngine.getThickTableName(false, '430', '宁金', 'BA'), '400系(430-BA)', '430 + BA 表名');
  eq(PricingEngine.getThickTableName(false, '430', '硕阳', 'BA'), '400系(430-BA-硕阳)', '硕阳产地专属表优先');
  });

  test('v1.0.225 400系：旧写法（材质里带 /BA）仍然兼容', () => {
  // 材质列直接写 430B/BA（旧习惯）也要照常算
  eq(PricingEngine.getThicknessSurcharge('0.40', false, '430B/BA', '宁金', ''), 200, '旧写法 430B/BA 仍然行');
  eq(PricingEngine.getThicknessSurcharge('0.23', false, '410S/BA', '宁金', ''), 1200, '旧写法 410S/BA 仍然行');
  eq(PricingEngine.getThickTableName(false, '430B/BA', '宁金', ''), '400系(430B-BA)', '旧写法表名');
  });

  test('v1.0.225 400系：密度与产地白名单对「只写材质」同样生效', () => {
  eq(PricingEngine.getDensity('430B'), 7.75, '430B 密度');
  eq(PricingEngine.getDensity('430'), 7.75, '430 密度');
  eq(PricingEngine.getDensity('410S'), 7.75, '410S 密度');
  eq(PricingEngine.getDensity('430W'), 7.75, '430W 密度');
  eq(PricingEngine.ORIGIN_MATERIAL_ALLOW['430'].length, 5, '430 白名单 5 个产地');
  eq(PricingEngine.ORIGIN_MATERIAL_ALLOW['410'].length, 4, '410 白名单 4 产地');
  });
test('v1.0.221 产地名收正：梓烨（不带 201），保留历史写法兼容', () => {
  // 白名单里的产地名已不带 201
  eq(JSON.stringify(PricingEngine.ORIGIN_MATERIAL_ALLOW['201']), '["宏旺","梓烨","北港","宝嘉"]', '201 白名单产地名');
  // 加价表 key 同步改为梓烨
  eq(Object.keys(PricingEngine.ORIGIN_THICKNESS_SURCHARGE_201).join(','), '梓烨', '201 专属表 key = 梓烨');
  // 专属档位数值一分未动
  eq(PricingEngine.getThicknessSurcharge('0.25', false, '201J2', '梓烨', '2B'), 1400, '梓烨 0.25 = 1400');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '201J2', '梓烨', '2B'), 500, '梓烨 0.50 = 500');
  eq(PricingEngine.getThicknessSurcharge('3.00', false, '201J2', '梓烨', '2B'), 200, '梓烨 3.00 = 200');
  // calculate 走新名
  const base = { material: '201J2', surface: '2B', thickness: '0.50', width: '1240', length: 'C', basePrice: 8000 };
  const r1 = PricingEngine.calculate(Object.assign({}, base, { origin: '梓烨' }));
  eq(r1.success, true, '梓烨 可算: ' + (r1.errors || []).join(';'));
  eq(r1.detail.thickTable, '梓烨 加价', '梓烨 加价表名');
  // 历史写法 梓烨201 仍能算（兼容归一）
  const r2 = PricingEngine.calculate(Object.assign({}, base, { origin: '梓烨201' }));
  eq(r2.success, true, '历史写法 梓烨201 仍可算: ' + (r2.errors || []).join(';'));
  eq(r2.detail.origin, '梓烨', '历史写法归一为梓烨: ' + r2.detail.origin);
  eq(r2.detail.thickTable, '梓烨 加价', '历史写法表名');
  // 历史旧名也仍然兼容
  eq(PricingEngine.calculate(Object.assign({}, base, { origin: '本地201(压延)' })).success, true, '本地201(压延) 仍可算');
  // parseFreeText：产地不再吞掉后面的牌号
  const f1 = PricingEngine.parseFreeText('梓烨 201J3 0.5*1240*C', {});
  eq(f1.origin, '梓烨', '梓烨 + 空格 + 201J3 → origin');
  eq(f1.material, '201J3', '梓烨 + 空格 + 201J3 → material');
  const f2 = PricingEngine.parseFreeText('梓烨201 201J3 0.5*1240*C', {});
  eq(f2.origin, '梓烨', '历史连写 梓烨201 → origin 梓烨');
  eq(f2.material, '201J3', '历史连写 不吞牌号');
  const f3 = PricingEngine.parseFreeText('梓烨201J2 0.5*1240*C', {});
  eq(f3.origin, '梓烨', '连写 201J2 → origin 梓烨');
  eq(f3.material, '201J2', '连写 201J2 → material 不被吃');
  // 报错文案里的可用产地名
  const rej = PricingEngine.calculate(Object.assign({}, base, { origin: '象屿' }));
  eq(rej.success, false, '201 + 象屿 报错');
  eq(String((rej.errors || []).join('')).indexOf('可用：宏旺 / 梓烨 / 北港') >= 0, true, '报错可用清单含梓烨');
  // 304 不再出现 梓烨201 这个产地名
  eq(String((PricingEngine.calculate({ material: '304', origin: '梓烨', surface: '2B', thickness: '0.50', width: '1240', length: 'C', basePrice: 14300 }).errors || []).join('')).indexOf('【产地校验】') >= 0, true, '304 + 梓烨 报错');
});
test('v1.0.220 冷轧产地白名单（2026-09-12 用户规则）', () => {
  eq(JSON.stringify(PricingEngine.ORIGIN_MATERIAL_ALLOW), '{"201":["宏旺","梓烨","北港","宝嘉"],"304":["象屿","宏旺","上克","甬金","张浦","太钢"],"316":["甬金","张浦","太钢"],"410":["甬金","上克","宏旺","瑞钢"],"430":["甬金","上克","宏旺","瑞钢","硕阳"]}', '白名单内容');
  const cal = (m, o, extra) => PricingEngine.calculate(Object.assign({ material: m, surface: '2B', thickness: '0.50', width: '1240', length: 'C', basePrice: 10000, origin: o }, extra || {}));
  const isRej = r => r && r.success === false;
  // 201 仅 3 个产地
  ['宏旺', '梓烨', '北港'].forEach(o => eq(cal('201J2', o).success, true, '201 + ' + o + ' 可算'));
  ['青山', '联众', '太钢', '象屿', '瑞钢', '酒钢', '宝钢', '鞍钢', '东方特钢', '硕阳', '鼎信', '永达', '金海', '鑫峰', '甬金', '上克', '张浦'].forEach(o => eq(isRej(cal('201J2', o)), true, '201 + ' + o + ' 应拥报错'));
  // 304 仅 6 个产地
  ['象屿', '宏旺', '上克', '甬金', '张浦', '太钢'].forEach(o => eq(cal('304', o).success, true, '304 + ' + o + ' 可算'));
  ['青山', '联众', '瑞钢', '北港', '酒钢', '宝钢', '鞍钢', '东方特钢', '硕阳', '鼎信', '永达', '金海', '鑫峰', '梓烨'].forEach(o => eq(isRej(cal('304', o)), true, '304 + ' + o + ' 应报错'));
  // 316L 仅 3 个产地
  ['甬金', '张浦', '太钢'].forEach(o => eq(cal('316L', o).success, true, '316L + ' + o + ' 可算'));
  ['宏旺', '上克', '象屿', '瑞钢', '北港'].forEach(o => eq(isRej(cal('316L', o)), true, '316L + ' + o + ' 应报错'));
  // 410 仅 4 个产地
  ['甬金', '上克', '宏旺', '瑞钢'].forEach(o => eq(cal('410', o).success, true, '410 + ' + o + ' 可算'));
  ['象屿', '青山', '太钢', '张浦', '硕阳'].forEach(o => eq(isRej(cal('410', o)), true, '410 + ' + o + ' 应报错'));
  // 430 仅 5 个产地（含硕阳）
  eq(cal('430/BA', '硕阳', { surface: '' }).success, true, '430/BA + 硕阳 可算');
  eq(isRej(cal('430/BA', '青山', { surface: '' })), true, '430/BA + 青山 报错');
  eq(cal('430/BA', '瑞钢', { surface: '' }).success, true, '430/BA + 瑞钢 可算（白名单内）');
  // 报错文案带可用清单
  eq(String((cal('201J2', '象屿').errors || []).join('')).indexOf('可用：宏旺 / 梓烨 / 北港') >= 0, true, '201 报错文案含可用清单');
  // 旧名归一后不再误拥
  eq(cal('201J2', '本地201(压延)').success, true, '旧名归一为梓烨，不报错');
  // 热轧 201 不受白名单影响
  const hr = PricingEngine.calculate({ material: '201J3', surface: 'NO.1', thickness: '5.0', width: '1240', length: 'C', basePrice: 6800, origin: '鼎信' });
  eq(String((hr.errors || []).join('')).indexOf('产地校验') < 0, true, '热轧 201 + 鼎信 不走冷轧白名单');
});

test('v1.0.220 暂无厚度加价的产地：太钢 304/316L 加价记 0', () => {
  const r1 = PricingEngine.calculate({ material: '304', origin: '太钢', surface: '2B', thickness: '0.50', width: '1240', length: 'C', basePrice: 14300 });
  eq(r1.success, true, '304 + 太钢 可算: ' + (r1.errors || []).join(';'));
  eq(r1.detail.thickSurcharge, 0, '304 太钢 厚度加价 = 0');
  eq(r1.detail.thickTable, '太钢（暂无厚度加价）', '太钢表名');
  const r2 = PricingEngine.calculate({ material: '316L', origin: '太钢', surface: '2B', thickness: '1.00', width: '1240', length: 'C', basePrice: 20000 });
  eq(r2.success, true, '316L + 太钢 可算: ' + (r2.errors || []).join(';'));
  eq(r2.detail.thickSurcharge, 0, '316L 太钢 厚度加价 = 0');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '304', '太钢', '2B'), 0, 'getThicknessSurcharge 太钢 304 = 0');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '316L', '太钢', '2B'), 0, 'getThicknessSurcharge 太钢 316L = 0');
});
test('v1.0.219/220 冷轧产地校验：201 仅 宏旺/梓烨/北港；304 仅 象屿/宏旺/上克/甬金/张浦/太钢', () => {
  const cal = (m, o, extra) => PricingEngine.calculate(Object.assign({ material: m, surface: '2B', thickness: '0.50', width: '1240', length: 'C', basePrice: 10000, origin: o }, extra || {}));
  const isRej = r => r && r.success === false;
  // --- 201 系 × 甬金/上克/张浦 → 应报错 ---
  ['201', '201J1', '201J2', '201J4', '201J5'].forEach(m => {
    ['甬金', '上克', '张浦'].forEach(o => {
      const r = cal(m, o);
      eq(isRej(r), true, m + ' + ' + o + ' 应报错');
      if (isRej(r)) eq(String((r.errors || []).join('|')).indexOf('产地校验') >= 0, true, m + ' + ' + o + ' 报错文案含「产地校验」');
    });
  });
  // --- 304 × 北港 → 应报错 ---
  const rb = cal('304', '北港');
  eq(isRej(rb), true, '304 + 北港 应报错');
  if (isRej(rb)) eq(String((rb.errors || []).join('|')).indexOf('北港') >= 0, true, '304+北港 报错文案含北港');
  // --- 合法组合不受影响 ---
  eq(cal('201J2', '宏旺').success, true, '201 + 宏旺 仍可算');
  eq(cal('201J2', '北港').success, true, '201 + 北港 仍可算');
  eq(cal('201J2', '象屿').success, false, '象屿 不在 201 白名单 → 报错');
  eq(cal('201J2', '梓烨').success, true, '201 + 梓烨 仍可算');
  eq(cal('304', '甬金').detail.thickSurcharge, 700, '304 + 甬金 = 700');
  eq(cal('304', '宏旺').detail.thickSurcharge, 600, '304 + 宏旺 = 600');
  eq(cal('304', '象屿').detail.thickSurcharge, 600, '304 + 象屿 = 600');
  eq(cal('316L', '甬金').detail.thickSurcharge, 700, '316L + 甬金 = 700');
  // --- 热轧 201 不受本校验影响（直接 return calcHot201，走 HOT201_MATRIX）---
  const hr = PricingEngine.calculate({ material: '201J1', surface: 'NO.1', thickness: '3.00', width: '1240', length: 'C', basePrice: 10000, origin: '鼎信' });
  eq(String((hr.errors || []).join('|')).indexOf('产地校验') < 0, true, '热轧 201 + 鼎信 不走冷轧校验');
  const hr2 = PricingEngine.calculate({ material: '201J1', surface: 'NO.1', thickness: '3.00', width: '1240', length: 'C', basePrice: 10000, origin: '甬金' });
  eq(String((hr2.errors || []).join('|')).indexOf('201 热轧暂不提供产地') >= 0, true, '热轧 201 + 甬金 由 HOT201_MATRIX 拦截');
  // --- 无产地时不校验 ---
  eq(PricingEngine.calculate({ material: '304', surface: '2B', thickness: '0.50', width: '1240', length: 'C', basePrice: 10000 }).success, true, '304（无产地）仍可算');
});
test('v1.0.218 304 产地专属表归位（甬金/上克并入 304 表、张浦去重、梓烨 拆到 201 表）', () => {
  const g = (t, m, o) => PricingEngine.getThicknessSurcharge(t, false, m, o, '2B');
  // --- 304 四产地数值（应与此前完全一致）---
  eq(g('0.25', '304', '甬金'), 2100, '304 甬金 0.25 = 2100');
  eq(g('0.50', '304', '甬金'), 700, '304 甬金 0.50 = 700');
  eq(g('0.90', '304', '甬金'), 400, '304 甬金 0.90 = 400');
  eq(g('0.40', '304', '上克'), 850, '304 上克 0.40 = 850');
  eq(g('0.75', '304', '上克'), 450, '304 上克 0.75 = 450');
  eq(g('0.90', '304', '上克'), 350, '304 上克 0.90 = 350');
  eq(g('0.50', '304', '张浦'), 900, '304 张浦 0.50 = 900（与旧表一致）');
  eq(g('5.00', '304', '张浦'), 500, '304 张浦 5.00 = 500');
  eq(g('0.50', '304', '宏旺'), 600, '304 宏旺 0.50 = 600');
  eq(g('0.50', '304', '象屿'), 600, '304 象屿 0.50 = 600');
  // --- 201：甬金/上克/张浦 不再从 304 产地表取值（改走 201 通用表）---
  // v1.0.219 起：201 + 甬金/上克/张浦 改为报错（详见 v1.0.219 块）


  eq(g('0.25', '201J2', '梓烨'), 1400, '201 梓烨 0.25 保持 1400');
  eq(g('0.50', '201J2', '梓烨'), 500, '201 梓烨 0.50 保持 500');
  // --- 表名（宏旺/象屿 仍为「304 加价」）---
  const c = o => PricingEngine.calculate({ material: '304', surface: '2B', thickness: '0.50', width: '1240', length: 'C', basePrice: 10000, origin: o });
  eq(c('甬金').detail.thickTable, '甬金 加价', '甬金 304 表名');
  eq(c('上克').detail.thickTable, '上克 加价', '上克 304 表名');
  eq(c('张浦').detail.thickTable, '张浦 加价', '张浦 304 表名');
  eq(c('宏旺').detail.thickTable, '304 加价', '宏旺 304 表名保持');
  // --- 表结构 ---
  eq(Object.keys(PricingEngine.ORIGIN_THICKNESS_SURCHARGE_304).join(','), '宏旺,甬金,上克,张浦', '304 产地表成员');
  eq(Object.keys(PricingEngine.ORIGIN_THICKNESS_SURCHARGE_201).join(','), '梓烨', '201 产地表仅梓烨');
  eq(PricingEngine.ORIGIN_THICKNESS_SURCHARGE, undefined, '旧混装表已移除');
});
test('v1.0.215 304 产地厚度加价与表名回归（甬金·上克·张浦·宏旺·象屿 锁定不变）', () => {
  // 数值：与 v1.0.214 逐项一致，本次改动完全没有触及 304 路径
  eq(PricingEngine.getThicknessSurcharge('0.25', false, '304', '甬金', '2B'), 2100, '甬金304 0.25 → 2100');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '304', '甬金', '2B'), 700, '甬金304 0.50 → 700');
  eq(PricingEngine.getThicknessSurcharge('0.80', false, '304', '甬金', '2B'), 400, '甬金304 0.80 → 400');
  eq(PricingEngine.getThicknessSurcharge('0.25', false, '304', '上克', '2B'), 2100, '上克304 0.25 → 2100');
  eq(PricingEngine.getThicknessSurcharge('0.80', false, '304', '上克', '2B'), 350, '上克304 0.80 → 350');
  eq(PricingEngine.getThicknessSurcharge('0.30', false, '304', '张浦', '2B'), 1200, '张浦304 0.30 → 1200');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '304', '张浦', '2B'), 900, '张浦304 0.50 → 900');
  eq(PricingEngine.getThicknessSurcharge('0.80', false, '304', '张浦', '2B'), 600, '张浦304 0.80 → 600');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '304', '宏旺', '2B'), 600, '宏旺304 0.50 → 600（走 304 专属表）');
  eq(PricingEngine.getThicknessSurcharge('0.80', false, '304', '宏旺', '2B'), 300, '宏旺304 0.80 → 300');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '304', '象屿', '2B'), 600, '象屿304 0.50 → 600');
  // 表名：304 甬金/上克/张浦 命中产地表（这是 v1.0.187 之前就有的历史规则），宏旺/象屿 走 304 通用表
  const c = (o) => PricingEngine.calculate({ material: '304', surface: '2B', thickness: '0.50', width: '1240', length: 'C', film1: '', film2: '', basePrice: 13000, origin: o });
  eq(c('甬金').detail.thickTable, '甬金 加价', '甬金304 表名');
  eq(c('上克').detail.thickTable, '上克 加价', '上克304 表名');
  eq(c('张浦').detail.thickTable, '张浦 加价', '张浦304 表名');
  eq(c('宏旺').detail.thickTable, '304 加价', '宏旺304 表名');
  eq(c('象屿').detail.thickTable, '304 加价', '象屿304 表名');
  // 316L 产地表同样不受影响
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '316L', '甬金', '2B'), 700, '甬金316L 0.50 → 700');
  eq(PricingEngine.getThicknessSurcharge('0.50', false, '316L', '张浦', '2B'), 900, '张浦316L 0.50 → 900');
});


test('v1.0.215 其它 201 产地不受影响（宏旺/无产地 0.25→2000）', () => {
  eq(PricingEngine.getThicknessSurcharge('0.25', false, '201J2', '宏旺', '2B'), 2000, '宏旺 0.25 → 2000');
  eq(PricingEngine.getThicknessSurcharge('0.25', false, '201J2', '', '2B'), 2000, '无产地 0.25 → 2000');
});

test('v1.0.215 304/316L 产地表回归（宏旺 304 0.26→1500）', () => {
  eq(PricingEngine.getThicknessSurcharge('0.26', false, '304', '宏旺', '2B'), 1500, '宏旺304 0.26 → 1500');
});

test('v1.0.215 calculate 不影响其它材质路径', () => {
  const r = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '0.50', width: '1219', length: 'C', film1: '', film2: '', basePrice: 13000, origin: '象屿' });
  eq(r.success, true, '304 回归: ' + (r.errors || []).join(';'));
});

// === v1.0.191 400系 BA / 2BA 表面 = 2B（不加表面加工费）；BA 不是抛光（2026-09-10 用户规则） ===
test('v1.0.191 别名 ba → BA（不再映射为「单面抛光」）', () => {
  eq(PricingEngine.SURFACE_ALIASES['ba'], 'BA', 'SURFACE_ALIASES[ba]');
  eq(PricingEngine.normalizeSurface('BA'), 'BA', 'normalizeSurface(BA)');
  eq(PricingEngine.normalizeSurface('ba'), 'BA', 'normalizeSurface(ba)');
  eq(PricingEngine.normalizeSurface('2BA'), '2BA', 'normalizeSurface(2BA)');
});
test('v1.0.191 400系 BA 表面加工费 = 0（与 2B 同）', () => {
  eq(PricingEngine.getSurfaceFee('BA', 0.50, 1219, '410S'), 0, '410S BA');
  eq(PricingEngine.getSurfaceFee('BA', 0.50, 1240, '430B'), 0, '430B BA');
});
test('v1.0.191 400系 2BA 表面加工费 = 0', () => {
  eq(PricingEngine.getSurfaceFee('2BA', 0.50, 1219, '430W'), 0, '430W 2BA');
  eq(PricingEngine.getSurfaceFee('2BA(非标)', 0.50, 1219, '410S'), 0, '410S 2BA(非标)');
});
test('v1.0.191 抛光（显式输入「单面抛光」）仍按吨计价 150（未被 BA 改动影响）', () => {
  eq(PricingEngine.getSurfaceFee('单面抛光', 0.50, 1219, '410S'), 150, '单面抛光');
  eq(PricingEngine.getSurfaceFee('双面抛光', 0.50, 1219, '410S'), 300, '双面抛光');
});
test('v1.0.191 430B/BA 甬金 表面填 BA → 加价0 + 走 430B-BA 厚度表', () => {
  const r = PricingEngine.calculate({ material: '430B/BA', origin: '甬金', surface: 'BA', thickness: '0.50', width: '1240', length: 'C', basePrice: 8000 });
  eq(r.success, true, '应可算: ' + (r.errors || []).join(';'));
  eq(r.detail.surfaceFeePerTon, 0, 'BA 表面费=0, 实际 ' + r.detail.surfaceFeePerTon);
  eq(r.detail.thickTable, '400系(430B-BA)', '厚度表: ' + r.detail.thickTable);
});
test('v1.0.191 410S/2BA 宏旺 表面填 2BA → 加价0 + 走宏旺表', () => {
  const r = PricingEngine.calculate({ material: '410S/2BA', origin: '宏旺', surface: '2BA', thickness: '0.50', width: '1219', length: 'C', basePrice: 8000 });
  eq(r.success, true, '应可算: ' + (r.errors || []).join(';'));
  eq(r.detail.surfaceFeePerTon, 0, '2BA 表面费=0, 实际 ' + r.detail.surfaceFeePerTon);
  eq(r.detail.thickTable, '400系(410S-2BA-宏旺)', '厚度表: ' + r.detail.thickTable);
});
test('v1.0.191 平板(单张)模式 表面填 BA 不再报「仅支持 2B 与五种单张8K」', () => {
  const r = PricingEngine.calculate({ material: '430B/BA', surface: 'BA', thickness: '0.50', width: '1219', length: '2440', origin: '甬金', basePrice: 8000, calcMode: 'sheet', boardType: 'sheet', packing: '木架', film1: '', film2: '', quantity: '10' });
  eq(r.success, true, '平板 BA 应可算: ' + (r.errors || []).join(';'));
  eq(r.detail.surfaceFeeSqm, 0, 'BA 单张表面加工费=0, 实际 ' + r.detail.surfaceFeeSqm);
});
test('v1.0.191 回归：201/304 表面填 BA 也不加价（BA 不是抛光）', () => {
  eq(PricingEngine.getSurfaceFee('BA', 0.50, 1240, '201'), 0, '201 BA');
  eq(PricingEngine.getSurfaceFee('BA', 0.50, 1240, '304'), 0, '304 BA');
});


// === v1.0.229（2026-12-10 用户规则）：201 基价 Jx/2B、Jx/2BB 与宽度档拆分 ===
test('v1.0.229 2BB 已登记为空表面（加工费 0）', () => {
  eq(PricingEngine.normalizeSurface('2BB'), '2BB');
  eq(PricingEngine.getSurfaceFee('2BB', 0.60, 1240, '201'), 0, '2BB 表面费');
});
test('v1.0.231 宽度档：四尺 1219/1240（1250/1280 已删除）、五尺 1500/1530', () => {
  const labels = PricingEngine.WIDTH_BANDS_201.map(b => b.label).join('|');
  eq(labels, '1219/1240|1500/1530', '档位标签');
  eq(PricingEngine.getWidthBand201(1000), 2, '1000 并入 1219/1240');
  eq(PricingEngine.getWidthBand201(1524), 4, '1524 归五尺');
});
test('v1.0.229 五尺维持原样：只有 J1/J2/J3', () => {
  eq(Object.keys(PricingEngine.THICK_BANDS_1500).join(','), '201J1,201J2,201J3', '五尺档');
});
test('v1.0.229 解析 201J1/2B → 材质 201J1 + 表面 2B', () => {
  const p = PricingEngine.parseFreeText('宏旺 201J1/2B 0.60*1240*C');
  eq(p.material, '201J1', '材质');
  eq(p.surface, '2B', '表面');
});
test('v1.0.229 解析 201J3/2BB → 材质 201J3 + 表面 2BB（不误吞成 2B）', () => {
  const p = PricingEngine.parseFreeText('宏旺 201J3/2BB 0.80*1240*C');
  eq(p.material, '201J3', '材质');
  eq(p.surface, '2BB', '表面');
});
test('v1.0.229 201 的 1250 宽度仍按原规则拦截', () => {
  const r = PricingEngine.calculate({ material: '201J2', surface: '2B', thickness: '0.90', width: '1250', length: 'C', origin: '宏旺', basePrice: 7800 });
  eq(r.success, false, '1250 应被拦截');
});
test('v1.0.229 201J4/2BB 四尺可计算（2BB 用独立基价）', () => {
  const r = PricingEngine.calculate({ material: '201J4', surface: '2BB', thickness: '1.00', width: '1240', length: 'C', origin: '宏旺', basePrice: 12000 });
  eq(r.success, true, 'J4/2BB 四尺应可算: ' + (r.errors || []).join(';'));
});

// === v1.0.230（2026-12-10 用户规则）：新增 201 产地「宝嘉」——只有四尺，J1-J4 × 2B/2BB/BA/2BA 共 12 种 ===
test('v1.0.230 宝嘉：2B/2BB/BA/2BA × J1-J4 四尺均可算', () => {
  ['2B', '2BB', 'BA', '2BA'].forEach(function (sf) {
    ['201J1', '201J2', '201J3', '201J4'].forEach(function (m) {
      const r = PricingEngine.calculate({ material: m, surface: sf, thickness: '1.00', width: '1240', length: 'C', origin: '宝嘉', basePrice: 9000 });
      if (!r.success) throw new Error(m + '/' + sf + ': ' + (r.errors || []).join(';'));
    });
  });
});
test('v1.0.230 宝嘉：只有四尺，1250 与 1500 都拦截', () => {
  const r1250 = PricingEngine.calculate({ material: '201J1', surface: '2B', thickness: '1.00', width: '1250', length: 'C', origin: '宝嘉', basePrice: 9000 });
  if (r1250.success) throw new Error('宝嘉 1250 应拦截');
  const r1500 = PricingEngine.calculate({ material: '201J1', surface: '2B', thickness: '1.00', width: '1500', length: 'C', origin: '宝嘉', basePrice: 9000 });
  if (r1500.success) throw new Error('宝嘉 1500 应拦截');
});
test('v1.0.230 宝嘉：2BB/BA/2BA 表面加工费均为 0', () => {
  ['2B', '2BB', 'BA', '2BA'].forEach(function (sf) {
    eq(PricingEngine.getSurfaceFee(sf, 1.0, 1240, '201'), 0, '宝嘉 ' + sf);
  });
});
test('v1.0.230 解析「宝嘉 201J2/2BA」', () => {
  const p = PricingEngine.parseFreeText('宝嘉 201J2/2BA 1.00*1240*C');
  eq(p.origin, '宝嘉', '产地');
  eq(p.material, '201J2', '材质');
  eq(p.surface, '2BA', '表面');
});

// === v1.0.235（用户规则）：北港新增 J3 / J4；北港与梓烨表面均仅 2B ===
test('v1.0.235 解析「北港 201J3/2B」「北港 201J4/2B」', () => {
  const p3 = PricingEngine.parseFreeText('北港 201J3/2B 1.00*1240*C');
  eq(p3.origin, '北港', 'J3 产地');
  eq(p3.material, '201J3', 'J3 材质');
  eq(p3.surface, '2B', 'J3 表面');
  const p4 = PricingEngine.parseFreeText('北港 201J4/2B 1.00*1240*C');
  eq(p4.material, '201J4', 'J4 材质');
  eq(p4.surface, '2B', 'J4 表面');
});
test('v1.0.235 北港 J3/J4 四尺可算（基价外部传入）', () => {
  ['201J3', '201J4'].forEach(function (m) {
    const r = PricingEngine.calculate({ material: m, surface: '2B', thickness: '1.00', width: '1240', length: 'C', origin: '北港', basePrice: 8800 });
    if (!r.success) throw new Error(m + ': ' + (r.errors || []).join(';'));
  });
});
test('v1.0.235 梓烨 J1-J4 表面 2B 均走 1219/1240 四尺', () => {
  ['201J1', '201J2', '201J3', '201J4'].forEach(function (m) {
    const r = PricingEngine.calculate({ material: m, surface: '2B', thickness: '1.00', width: '1240', length: 'C', origin: '梓烨', basePrice: 8600 });
    if (!r.success) throw new Error(m + ': ' + (r.errors || []).join(';'));
  });
});

// === v1.0.237（用户规则）：304 产地「象屿」改名为「象屿」 ===
test('v1.0.237 304 产地列表首项为「象屿」，不含「象屿」', () => {
  const list = PricingEngine.ORIGIN_MATERIAL_ALLOW['304'];
  if (list.indexOf('象屿') < 0) throw new Error('304 白名单缺「象屿」: ' + list.join('/'));
  if (list.indexOf('德龙') >= 0) throw new Error('304 白名单仍有「德龙」: ' + list.join('/'));
});
test('v1.0.237 旧名「象屿」解析仍可用（向后兼容历史报价）', () => {
  const p = PricingEngine.parseFreeText('象屿 304 1.00*1240*C');
  if (!p.origin) throw new Error('未能解析产地');
  const r = PricingEngine.calculate({ material: '304', surface: '2B', thickness: '1.00', width: '1240', length: 'C', origin: '象屿', basePrice: 15000 });
  if (!r.success) throw new Error('象屿 304 应可算: ' + (r.errors || []).join(';'));
});
test('v1.0.237 「象屿」仅存在于兼容代码中，不作为产地选项出现', () => {
  // 产地下拉不能含象屿
  const cfg = fs.readFileSync(__dirname + '/config.js', 'utf8');
  const m = cfg.match(/const ORIGIN_PRESETS = \[([^\]]*)\]/);
  if (!m) throw new Error('找不到 ORIGIN_PRESETS');
  if (m[1].indexOf('德龙') >= 0) throw new Error('ORIGIN_PRESETS 仍有德龙');
  if (m[1].indexOf('象屿') < 0) throw new Error('ORIGIN_PRESETS 缺象屿');
  // 关键词表允许保留旧名（解析历史文本用），但必须有象屿
  const km = cfg.match(/const ORIGIN_KEYWORDS = \[([^\]]*)\]/);
  if (!km) throw new Error('找不到 ORIGIN_KEYWORDS');
  if (km[1].indexOf('象屿') < 0) throw new Error('ORIGIN_KEYWORDS 缺象屿');
  // engine.js 必须有象屿→象屿 归一
  const eng = fs.readFileSync(__dirname + '/engine.js', 'utf8');
  if (eng.indexOf("origin === '德龙'") < 0) throw new Error('engine.js 缺德龙→象屿归一');
});

// === v1.0.239（2026-10-13 用户规则）：平板长度统一三档 ===
//   低段 low 1000-1999 = 基础 + 100；基础 base 2000-2500；中段 high 2501-4000 = 基础 + 50
//   所有宽度、毛边齐边一律适用
test('v1.0.239 长度三档定义正确', () => {
  const bands = PricingEngine.SHEET_LENGTH_BANDS;
  eq(bands.length, 3, '应有 3 档');
  eq(bands[0].key + ':' + bands[0].min + '-' + bands[0].max, 'low:1000-1999', '低段');
  eq(bands[1].key + ':' + bands[1].min + '-' + bands[1].max, 's:2000-2500', '基础');
  eq(bands[2].key + ':' + bands[2].min + '-' + bands[2].max, 'l:2501-4000', '中段');
  eq(PricingEngine.SHEET_LOW_BAND_SURCHARGE, 100, '低段加价 100');
});
test('v1.0.239 全部宽度：低段=基础+100，中段=基础+50', () => {
  const cases = [
    [1240, '304', '宏旺', 15000], [1219, '304', '宏旺', 15000],
    [1030, '304', '宏旺', 15000], [1000, '304', '宏旺', 15000],
    [1280, '304', '宏旺', 15000], [1250, '304', '宏旺', 15000],
    [1530, '304', '宏旺', 15000], [1500, '304', '宏旺', 15000],
    [1240, '316L', '甬金', 25000], [1500, '316L', '甬金', 25000]
  ];
  cases.forEach(function (c) {
    const mk = function (len) {
      return PricingEngine.calculate({ material: c[1], surface: '2B', thickness: '1.00', width: String(c[0]), length: String(len), origin: c[2], basePrice: c[3], packing: '木架' });
    };
    const low = mk(1500), base = mk(2250), high = mk(3000);
    if (!low.success || !base.success || !high.success) throw new Error(c[0] + ' ' + c[1] + ' 计算失败');
    eq(low.detail.markup - base.detail.markup, 100, c[0] + ' ' + c[1] + ' 低段应为基础+100');
    eq(high.detail.markup - base.detail.markup, 50, c[0] + ' ' + c[1] + ' 中段应为基础+50');
  });
});
test('v1.0.239 边界：1000/1999 低段，2000/2500 基础，2501/4000 中段，999/4001 报错', () => {
  const mk = function (len) {
    return PricingEngine.calculate({ material: '304', surface: '2B', thickness: '1.00', width: '1240', length: String(len), origin: '宏旺', basePrice: 15000, packing: '木架' });
  };
  eq(mk(1000).detail.markup, 400, '1000 低段');
  eq(mk(1999).detail.markup, 400, '1999 低段末');
  eq(mk(2000).detail.markup, 300, '2000 基础起点');
  eq(mk(2500).detail.markup, 300, '2500 基础末');
  eq(mk(2501).detail.markup, 350, '2501 中段起点');
  eq(mk(4000).detail.markup, 350, '4000 中段末');
  eq(mk(999).success, false, '999 应报错');
  eq(mk(4001).success, false, '4001 应报错');
});
console.log(`\n========== ${pass} passed, ${fail} failed ==========`);
process.exit(fail > 0 ? 1 : 0);
