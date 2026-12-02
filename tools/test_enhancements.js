'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const V = require('../src/viewer_core.js');

const ROOT = path.resolve(__dirname, '..');
const linesFC = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/lines.geojson'), 'utf8'));
const stopsFC = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/stops.geojson'), 'utf8'));
const idxRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/index.json'), 'utf8'));
const timeline = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/timeline.json'), 'utf8'));

// 1. Geodesic & polyline slicing contracts
const d = V.haversineKm([121.4737, 31.2304], [121.4837, 31.2304]);
assert(d > 0.9 && d < 1.05, '1/100 deg lon at Shanghai lat should be ~0.95 km, got ' + d);

const poly = [[121.40, 31.20], [121.45, 31.20], [121.50, 31.20]];
const cum = V.polylineCumDistKm(poly);
const tot = cum[cum.length - 1];
assert(Math.abs(tot - V.polylineLengthKm(poly)) < 1e-9);
const half = V.slicePolylineByRatio(poly, cum, tot, 0.5);
assert(half && Math.abs(half.tip[0] - 121.45) < 1e-4, 'midpoint tip should be near 121.45');
const quarter = V.slicePolylineByRatio(poly, cum, tot, 0.25);
assert(quarter && Math.abs(quarter.tip[0] - 121.425) < 1e-4, 'quarter tip should be near 121.425');
assert.strictEqual(V.slicePolylineByRatio(poly, cum, tot, 0), null, 'ratio=0 yields null');

// 2. Real Shanghai dataset integration: line metrics, network metrics, station metrics, timeline coverage
const parsedIdx = V.parseNetIndex(idxRaw);
const linesMap = V.normalizeLines(linesFC);
const stops = V.stopList(stopsFC);
const lineGroups = V.buildLineGroups(linesMap, parsedIdx.lineGroups || []);
const groupTree = V.buildGroupTree(parsedIdx.stationGroups, stops);
const view = V.buildStopView(stops, { linesMap, lineGroups, tree: groupTree });

// Line 1 metrics (authoritative researched mileage, zero chord estimation)
const m1 = V.computeLineMetrics('l0015', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m1.totalKm, undefined, 'Raw chord totalKm field must stay removed');
assert.strictEqual(m1.avgSpacingKm, undefined);
assert.strictEqual(m1.officialKm, 36.9, 'Line 1 officialKm expected 36.9, got ' + m1.officialKm);
assert.strictEqual(m1.existingKm, 36.9);
assert.strictEqual(m1.approvedKm, 0);
assert.strictEqual(m1.stopCount, 29, 'Line 1 stopCount expected 29, got ' + m1.stopCount);
assert.strictEqual(m1.firstOpen, '1993-05-28');
assert(m1.stages.length >= 5, 'Line 1 should have >=5 chronological stages');
assert(m1.stages.filter((s) => s.stage === 'opened').every((s) => Number.isFinite(s.km) && s.km > 0), 'Opened stages must carry authoritative km');
assert(m1.stages.filter((s) => s.stage === 'future').every((s) => s.km === null), 'Unapproved future stages must have km=null');

// Authoritative cross-line / shared-track / handover mileage contracts
const m2 = V.computeLineMetrics('l0016', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m2.existingKm, 62.2);
assert.strictEqual(m2.approvedKm, 3.6);
assert.strictEqual(m2.officialKm, 65.8);
const m4 = V.computeLineMetrics('l0018', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m4.officialKm, 33.7, 'Line 4 loop operating mileage should be 33.7 km');
assert(m4.kmNote.includes('22.0'), 'Line 4 kmNote should document 22.0 km independent track');
const m5 = V.computeLineMetrics('l0019', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m5.officialKm, 37.4, 'Line 5 current operating mileage incl. branch should be 37.4 km');
const m6 = V.computeLineMetrics('l0020', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m6.officialKm, 32.3, 'Line 6 official operating mileage should be 32.3 km');
const m17 = V.computeLineMetrics('l0032', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m17.officialKm, 41.6, 'Line 17 official operating mileage incl. Xicen ext should be 41.6 km');
const m18 = V.computeLineMetrics('l0033', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m18.officialKm, 44.8, 'Line 18 official operating mileage incl. phase 2 should be 44.8 km');
const mMag = V.computeLineMetrics('l0054', linesMap, stops, lineGroups, timeline);
assert.strictEqual(mMag.officialKm, 29.9, 'Maglev official mainline operating mileage should be 29.9 km');
const mAir = V.computeLineMetrics('l0011', linesMap, stops, lineGroups, timeline);
assert.strictEqual(mAir.existingKm, 58.5, 'Airport Link phase 1 operating mileage should be 58.5 km');
assert.strictEqual(mAir.approvedKm, 18.3, 'Airport Link posterior (10.1) + South Station branch (8.2) should be 18.3 km');
assert.strictEqual(mAir.officialKm, 76.8);
const m19 = V.computeLineMetrics('l0034', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m19.officialKm, 46.2);
const m22 = V.computeLineMetrics('l0037', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m22.officialKm, 42.2, 'Line 22 Chongming Line official mileage should be 42.2 km');
const m23 = V.computeLineMetrics('l0038', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m23.officialKm, 28.6);
const mSfq = V.computeLineMetrics('l0067', linesMap, stops, lineGroups, timeline);
assert.strictEqual(mSfq.officialKm, 52.4);
const mNf = V.computeLineMetrics('l0062', linesMap, stops, lineGroups, timeline);
assert.strictEqual(mNf.officialKm, 95.6);
const mNh = V.computeLineMetrics('l0065', linesMap, stops, lineGroups, timeline);
assert.strictEqual(mNh.officialKm, 34.9);
const m26 = V.computeLineMetrics('l0001', linesMap, stops, lineGroups, timeline);
assert.strictEqual(m26.officialKm, null, 'Unapproved future Line 26 must not fabricate mileage');

// Grouped line (Line 10 = main + branch)
const m10 = V.computeLineMetrics('l0025', linesMap, stops, lineGroups, timeline);
assert(m10.memberIds.length === 2 && m10.stopCount > 30 && m10.officialKm === 46.0, 'Line 10 grouped metrics should aggregate main + branch stops and 46.0 km');

// Network metrics (authoritative deduplicated mileage + physical station & line counts)
const netAll = V.computeNetworkMetrics(linesMap, stops, lineGroups, view, { phaseActive: false }, timeline);
const netEx = V.computeNetworkMetrics(linesMap, stops, lineGroups, view, { phaseActive: true, phases: new Set(['existing']) }, timeline);
const netAp = V.computeNetworkMetrics(linesMap, stops, lineGroups, view, { phaseActive: true, phases: new Set(['approved']) }, timeline);
const netFut = V.computeNetworkMetrics(linesMap, stops, lineGroups, view, { phaseActive: true, phases: new Set(['future']) }, timeline);
assert.strictEqual(netAll.total.km, undefined, 'Legacy chord total.km must stay absent');
assert.strictEqual(netAll.mileage.existing, 956.0, 'Deduplicated existing network mileage must be 956.0 km');
assert.strictEqual(netAll.mileage.metroOnlyExisting, 899.6, 'Metro-only (excl. Jinshan & off-map Pujiang 6.7) existing mileage must be 899.6 km');
assert(Math.abs((netAll.mileage.metroOnlyExisting + 6.7) - 906.0) <= 0.5, 'Metro-only + Pujiang 6.7 km must reconcile with 2025-end official 906 km');
assert.strictEqual(netAll.mileage.approved, 599.3, 'Approved + near-term mileage must be 599.3 km');
assert.strictEqual(netAll.mileage.total, 1555.3, 'Total authoritative mileage must be 1555.3 km');
assert.strictEqual(netEx.mileage.active, 956.0);
assert.strictEqual(netAp.mileage.active, 599.3);
assert.strictEqual(netFut.mileage.active, null, 'Unapproved future phase must not display fabricated km');
assert(netAll.total.stations > 700, 'Physical stations expected >700, got ' + netAll.total.stations);
assert(netEx.active.stations > 350 && netEx.active.stations < netAll.total.stations);

// Station metrics on People's Square (g0023 or similar multi-line station)
const peoplesSqPin = view.pins.find((p) => p.name === '人民广场') || (view.pills.find((pl) => pl.pin && pl.pin.name === '人民广场') || {}).pin;
assert(peoplesSqPin, 'People Square pin should exist');
const stFocus = V.stationFocusOf(peoplesSqPin, linesMap, lineGroups, groupTree, parsedIdx.indexOrder);
const stMetrics = V.computeStationMetrics(stFocus, peoplesSqPin, linesMap, stops, lineGroups, groupTree, timeline);
assert(stMetrics.lineDetails.length >= 3, 'People Square should have >=3 lines');
assert(stMetrics.transferLabel.includes('换乘站'));
assert(stMetrics.earliestOpen.startsWith('1995'), 'People Square opened 1995, got ' + stMetrics.earliestOpen);
assert(stMetrics.lineDetails.every((d) => d.cumKm === undefined && d.totalKm === undefined && d.prev && d.next && d.prev.km === undefined && d.next.km === undefined));

// UI cutover contract: authoritative #nsKm & #tlKm restored, while chord inter-station distances & cluttered build/approve km remain absent
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const viewerSrc = fs.readFileSync(path.join(ROOT, 'src/viewer.js'), 'utf8');
assert.strictEqual(typeof V.formatKm, 'function', 'formatKm must be exported from viewer_core');
assert.strictEqual(V.formatKm(956.0), '956.0');
assert.strictEqual(V.formatKm(null), '—');
assert(htmlSrc.includes('id="nsKm"') && htmlSrc.includes('id="tlKm"'), 'Authoritative mileage elements #nsKm and #tlKm must exist in index.html');
for (const forbidden of ['id="tlApproveKm"', 'id="tlBuildKm"', 'lp-seg-dist']) {
  assert(!htmlSrc.includes(forbidden), 'index.html must not contain removed chord/clutter token: ' + forbidden);
  assert(!viewerSrc.includes(forbidden), 'src/viewer.js must not contain removed chord/clutter token: ' + forbidden);
}

// Timeline milestone resolution
assert.strictEqual(V.timelineMilestoneAt(timeline, 1993.41).title, '1号线南段试运营');
assert(V.timelineMilestoneAt(timeline, 2025.99).title.includes('18号线二期'));
assert(V.timelineMilestoneAt(timeline, 2039.5).stage === 'corridor');

// Historical station name changes & line-scoped disambiguation (4号线 vs 6号线 浦电路)
assert.strictEqual(V.stationNameAt(timeline, '锦江乐园', ['l0015'], 1995.0), '虹梅路');
assert.strictEqual(V.stationNameAt(timeline, '锦江乐园', ['l0015'], 2002.0), '锦江乐园');
assert.strictEqual(V.stationNameAt(timeline, '世纪大道', ['l0016'], 2002.0), '东方路');
assert.strictEqual(V.stationNameAt(timeline, '世纪大道', ['l0016', 'l0018'], 2007.0), '世纪大道');
assert.strictEqual(V.stationNameAt(timeline, '浦东南路', ['l0016'], 2015.0), '东昌路');
assert.strictEqual(V.stationNameAt(timeline, '浦东南路', ['l0016', 'l0030'], 2024.8), '浦东南路');
assert.strictEqual(V.stationNameAt(timeline, '国家会展中心', ['l0016'], 2012.0), '徐泾东');
assert.strictEqual(V.stationNameAt(timeline, '国家会展中心', ['l0016', 'l0032'], 2020.0), '徐泾东 / 诸光路');
assert.strictEqual(V.stationNameAt(timeline, '国家会展中心', ['l0016', 'l0032'], 2025.0), '国家会展中心');
assert.strictEqual(V.stationNameAt(timeline, '浦电路', ['l0018'], 2010.0), '浦电路');
assert.strictEqual(V.stationNameAt(timeline, '浦电路', ['l0018'], 2025.0), '向城路');
assert.strictEqual(V.stationNameAt(timeline, '浦电路', ['l0020'], 2025.0), '浦电路');
assert.strictEqual(V.stationNameAt(timeline, '人民广场', ['l0015'], 1995.0), '人民广场');
assert.strictEqual(V.stationNameAt(timeline, '人民广场', ['l0016'], 2000.5), '人民公园');
assert.strictEqual(V.stationNameAt(timeline, '人民广场', ['l0016'], 2000.7), '人民广场');
assert.strictEqual(V.stationNameAt(timeline, '上海科技馆', ['l0033'], 2022.5), '迎春路');
assert.strictEqual(V.stationNameAt(timeline, '上海科技馆', ['l0016'], 2022.5), '上海科技馆');

// Line 5 branch -> Line 23 handover metadata, groundbreaking buildTime, and unapproved future/corridor ordering
const segL5Branch = V.segmentOpenMeta(timeline, 'l0038', 18);
assert(segL5Branch.handover && segL5Branch.handover.mainId === 'l0019' && segL5Branch.handover.beforeTime === 2028.95,
  'Line 5 branch (l0038 seg 18) should hand over from l0019 at 2028.95');
assert.strictEqual(segL5Branch.handover.color, '#944D9A');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0015', 20).buildTime, 1990.18, 'Line 1 groundbreaking should be 1990.18');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0015', 20).approveTime, 1986.62, 'Line 1 approval should be 1986.62');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0036', 6).buildTime, 2022.02, 'Line 21 groundbreaking should be 2022.02');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0036', 6).approveTime, 2018.95, 'Line 21 NDRC 3rd-round approval should be 2018.95');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0067', 0).approveTime, 2021.43, 'Shifanqu line approval should be 2021.43');
const seg20Mid = V.segmentOpenMeta(timeline, 'l0035', 10);
const seg26 = V.segmentOpenMeta(timeline, 'l0001', 0);
assert.strictEqual(seg20Mid.open, '预计2032-12');
assert.strictEqual(seg26.open, '远期规划', 'Line 26 should be 远期规划 without fabricated completion year');
assert.strictEqual(seg26.stage, 'future');
assert.strictEqual(seg26.approveTime, null, 'Unapproved Line 26 must not have an approveTime');
assert.strictEqual(seg26.buildTime, null, 'Unstarted Line 26 must not have a buildTime');
assert(seg26.time > seg20Mid.time, 'Line 26 must come strictly after all under-construction lines (20中段)');

// Plan approvals, near-term undated zone, deferred stations, and chronological key events contracts
assert(Array.isArray(timeline.planApprovals) && timeline.planApprovals.length >= 7, 'Should include all major construction plan approvals including 3rd-round re-adjustment');
assert(timeline.planApprovals.some((p) => p.title === '《上海轨道交通第三期建设规划》（2018年~2023年）'), 'Should include 3rd construction plan banner title');
assert(timeline.planApprovals.some((p) => p.title === '《上海轨道交通第三期建设规划再调整》（2018年~2032年）'), 'Should include 3rd construction plan re-adjustment (2018-2032)');
// Near-term undated planning zone strictly between 2032-12 (2032.95) and 远期规划 (2035.0)
for (const [lid, si, desc] of [
  ['l0016', 30, '2号线南延伸（T1/T2—T3）'],
  ['l0056', 22, '嘉闵线南延伸（银都路—旗忠网球中心）'],
  ['l0064', 2, '浦南线（上海科技馆—国际创新协同区）'],
  ['l0012', 0, '机场联络线南站支线（三林南—上海南站）'],
  ['l0051', 4, '奉贤线一期'],
  ['l0062', 0, '南枫线 亭林—四团段'],
  ['l0065', 5, '南枫线 四团—滴水湖北段'],
]) {
  const sm = V.segmentOpenMeta(timeline, lid, si);
  assert.strictEqual(sm.stage, 'near_term', `${desc} should be in near_term stage`);
  assert.strictEqual(sm.open, '近期规划', `${desc} should display 近期规划`);
  assert(sm.time > seg20Mid.time && sm.time < seg26.time, `${desc} (${sm.time}) must be strictly between 2032-12 and 远期规划`);
}
// Updated A68 schedules: 南枫线金山段 (2027开工, 2031通车), 示范区线全线 (2029-12), 19号线 (北2027-12 / 南2028-12 / 中2031-12), 20号线 (西东2030-12 / 中2032-12), 23号线 (2028-12)
const segNfJs = V.segmentOpenMeta(timeline, 'l0062', 7);
assert.strictEqual(segNfJs.stage, 'approved');
assert.strictEqual(segNfJs.buildTime, 2027.05, '南枫线金山段 buildTime should be 2027.05');
assert.strictEqual(segNfJs.open, '预计2031-12', '南枫线金山段 open should be 预计2031-12');
assert(timeline.keyEvents.some((e) => e.id === 'gb-2027-nfjs' && e.time === 2027.05), 'Should emit gb-2027-nfjs groundbreaking event');
for (const sfqId of ['l0067', 'l0068', 'l0069']) {
  const sfqMeta = V.segmentOpenMeta(timeline, sfqId, 0);
  assert.strictEqual(sfqMeta.open, '预计2029-12', `${sfqId} should open 预计2029-12`);
  assert.strictEqual(sfqMeta.stage, 'approved');
}
const l67 = linesMap.get('l0067');
assert(l67 && l67.segments.every((s) => s.segStatus === 'approved'), 'All segments of l0067 (示范区线) must be segStatus=approved');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0035', 2).open, '预计2030-12');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0035', 13).open, '预计2030-12');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0035', 8).open, '预计2032-12');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0038', 0).open, '预计2028-12');
// Airport Link South Station branch (l0012) must be segStatus=approved and approved in 2018-12
const l12 = linesMap.get('l0012');
assert(l12 && l12.segments.length === 1 && l12.segments[0].segStatus === 'approved', 'l0012 segStatus must be approved');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0012', 0).approveTime, 2018.95);

// Coincident 3-line stations 镇坪路 (g0052) and 金沙江路 (g0095) must render as big circle pins (not dropped into degenerate zero-length pills)
for (const [gid, nm] of [['g0052', '镇坪路'], ['g0095', '金沙江路']]) {
  const pin = view.pins.find((p) => p.groupId === gid);
  assert(pin && pin.big === true && pin.groupType === 'same-station' && pin.name === nm,
    `${nm} (${gid}) must exist in view.pins as a clickable big transfer circle`);
  assert(!view.pills.some((p) => p.groupId === gid), `${nm} (${gid}) must not emit a zero-length pill`);
}

// 潘广路 (g0343) must be a 2-line same-station transfer between 7号线 (l0021) and future 宝嘉线 (l0047)
const pgPin = view.pins.find((p) => p.name === '潘广路' && p.groupType === 'same-station');
assert(pgPin && pgPin.groupId === 'g0343' && pgPin.big === true, '潘广路 must be a same-station transfer pin (g0343)');
assert(pgPin.lineIds.includes('l0021') && pgPin.lineIds.includes('l0047'), '潘广路 must link 7号线 (l0021) and 宝嘉线 (l0047)');
const pgFocus = V.stationFocusOf(pgPin, linesMap, lineGroups, groupTree, parsedIdx.indexOrder);
const pgMetrics = V.computeStationMetrics(pgFocus, pgPin, linesMap, stops, lineGroups, groupTree, timeline);
assert.strictEqual(pgMetrics.lineDetails.length, 2, '潘广路 station page must list 2 lines');
assert(pgMetrics.lineDetails.some((d) => d.name === '7号线') && pgMetrics.lineDetails.some((d) => d.name === '宝嘉线'),
  '潘广路 station page must list both 7号线 and 宝嘉线');
assert.strictEqual(pgMetrics.earliestOpen, '2010-12-28');
assert(timeline.deferredStations && timeline.deferredStations['l0030-s08'] && timeline.deferredStations['l0026-s06'] && timeline.deferredStations['l0013-s32'],
  'Should include real deferred stations (14号线龙居路, 11号线陈翔公路, 15号线桂林路)');
// Line 19 updated schedule: 北段 2027-12, 南段 2028-12, 中段 2031-12; 18号线江杨南路同步 2027-12
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0034', 28).open, '预计2027-12', 'Line 19 北段 should open 预计2027-12');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0034', 34).open, '预计2027-12', 'Line 19 北段 end should open 预计2027-12');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0034', 2).open, '预计2028-12', 'Line 19 南段 should open 预计2028-12');
assert.strictEqual(V.segmentOpenMeta(timeline, 'l0034', 15).open, '预计2031-12', 'Line 19 中段 should open 预计2031-12');
assert.strictEqual(timeline.deferredStations['l0033-s29'].openTime, 2027.95, '18号线江杨南路 should open 2027.95 with 19北段');
for (const sid of ['l0034-s35', 'l0034-s36', 'l0034-s37', 'l0034-s38']) {
  assert(!timeline.deferredStations[sid], `Obsolete deferred station ${sid} must be removed`);
}
// Line 13 West -> Line 29 handover on l0044 seg 8..10
const seg13West = V.segmentOpenMeta(timeline, 'l0044', 8);
assert.strictEqual(seg13West.open, '预计2027-10', 'l0044 seg 8 (前湾公园—国家会展中心) should first open 2027-10 as 13西延');
assert(seg13West.handover && seg13West.handover.mainId === 'l0029' && seg13West.handover.beforeLineId === 'l0044' && seg13West.handover.color === '#E999C0',
  'l0044 seg 8 must carry Line 13 handover metadata before Line 29 opens');
// Line 20 北新园路—高东东 (l0035 seg 22) must be unapproved 远期规划
const seg20East = V.segmentOpenMeta(timeline, 'l0035', 22);
assert.strictEqual(seg20East.open, '远期规划', 'Line 20 北新园路—高东东 must be 远期规划');
assert.strictEqual(seg20East.approveTime, null, 'Line 20 北新园路—高东东 must not have approveTime');
assert.strictEqual(seg20East.buildTime, null, 'Line 20 北新园路—高东东 must not have buildTime');
// Key events: rename & deferred station openings must include close-up coords & pauseMs >= 1200
assert(Array.isArray(timeline.keyEvents) && timeline.keyEvents.length >= 60, 'Should generate rich chronological keyEvents feed');
const renameEvents = timeline.keyEvents.filter((e) => e.type === 'rename');
const stationEvents = timeline.keyEvents.filter((e) => e.type === 'station');
assert(renameEvents.length >= 10, 'Should emit individual station rename events');
assert(stationEvents.length >= 10, 'Should emit individual deferred-station opening events');
for (const e of renameEvents.concat(stationEvents)) {
  assert(Array.isArray(e.coord) && e.coord.length === 2 && Number.isFinite(e.coord[0]) && Number.isFinite(e.coord[1]),
    `Event ${e.id} must carry valid WGS84 coord for close-up focus`);
  assert(e.pauseMs >= 2000, `Event ${e.id} must carry pauseMs >= 2000 for 5-phase fade transition`);
}
for (const e of stationEvents) {
  assert(typeof e.sid === 'string' && e.sid.length > 0, `Station event ${e.id} must carry sid`);
}
for (let i = 1; i < timeline.keyEvents.length; i++) {
  assert(timeline.keyEvents[i].time >= timeline.keyEvents[i - 1].time, 'keyEvents must be sorted chronologically');
}
// Zero non-station-name middle-dot (·) in timeline.json
const rawTl = JSON.stringify(timeline);
const allowedDotNames = ['一大会址·黄陂南路', '一大会址·新天地', '蟠祥路·国家会计学院'];
let cleanedTl = rawTl;
for (const nm of allowedDotNames) cleanedTl = cleanedTl.split(nm).join('');
assert(!cleanedTl.includes('·'), 'timeline.json must not contain any non-station-name middle-dot (·)');

// Basemap menu opacity regression guard (A70) & V1.0b complete real-track / platform / construction alignment contract (A71-A74)
assert(htmlSrc.includes('background: rgba(255, 255, 255, 0.98);'), 'index.html #basemapMenu must use high-opacity background to prevent underlying line list text bleed');
const realLabels = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/real_labels.json'), 'utf8'));
assert(realLabels.calibration && realLabels.calibration.medianErrorM < 30, 'V1.0b PDF georeferencing median error must be <30m, got ' + (realLabels.calibration && realLabels.calibration.medianErrorM));
assert(realLabels.counts && realLabels.counts.pdfTracks > 10000 && realLabels.counts.fallbackExistingGapFills === 0, 'V1.0b PDF must provide complete existing tracks with 0 missing existing gap fills');
assert(realLabels.counts.platforms > 1000 && realLabels.counts.clippedDualPlatforms >= 40 && realLabels.counts.discardedStripeArtifacts >= 5000, 'Striped pattern artifacts must be replaced by crisp clipped real-scale platforms');
const realPlats = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/real_platforms.geojson'), 'utf8'));
for (const pf of realPlats.features) {
  const ring = pf.geometry.coordinates[0];
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const c of ring) {
    if (c[0] < minLon) minLon = c[0]; if (c[0] > maxLon) maxLon = c[0];
    if (c[1] < minLat) minLat = c[1]; if (c[1] > maxLat) maxLat = c[1];
  }
  const spanM = Math.max((maxLon - minLon) * 95100, (maxLat - minLat) * 111320);
  assert(spanM < 600, `Platform artifact oversized (${spanM.toFixed(1)}m) on ${pf.properties.lid}`);
}
const realConGeom = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/real_construction_geom.json'), 'utf8'));
const conData = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/construction_progress.json'), 'utf8'));
for (const ln of conData.lines) {
  for (const st of ln.stations) {
    const g = realConGeom.stations[st.id];
    assert(g && Array.isArray(g.polygons) && g.polygons.length >= 1 && g.polygons[0].length >= 4, `Construction station ${st.id} must carry real-scale polygon(s)`);
  }
  for (const iv of ln.intervals) {
    const g = realConGeom.intervals[iv.id];
    assert(g && Array.isArray(g.up) && g.up.length >= 2 && Array.isArray(g.down) && g.down.length >= 2, `Construction interval ${iv.id} must carry aligned separated track geometry`);
  }
}
assert(realLabels.counts.constructionStationsPdf >= 150 && realLabels.counts.constructionIntervalsPdfTwin >= 90, 'Majority of Shanghai construction stations & twin intervals must align directly to V1.0b PDF');
assert(Array.isArray(realLabels.timelineBatches) && realLabels.timelineBatches.length >= 80, 'real_labels.json must include exact index.html timelineBatches opening order');
// Verify exact opening order matches index.html (Line 1 south 1993.41 -> Line 1 north 1995.28 -> Line 2 phase 1 1999.72)
assert(realLabels.timelineBatches[0].lineName === '1号线' && realLabels.timelineBatches[0].openTime < 1994, 'First opening batch must be 1993 Line 1 South matching index.html');
assert(fs.existsSync(path.join(ROOT, 'docs/trackmap.html')) && fs.existsSync(path.join(ROOT, 'docs/src/trackmap.js')), 'Parallel trackmap.html and src/trackmap.js must exist in docs/');

// A86-A106 & A118-A122 QA overhaul regression contracts
assert(!htmlSrc.includes('class="cycle-link" href="construction.html"'), 'A86: duplicate 在建进度 button must be removed from #cycleBar');
assert(realLabels.counts.depotSheds >= 70 && realLabels.counts.fallbackPlatforms >= 50, 'A88/A91/A118: depotSheds and uncovered fallbackPlatforms must be populated without PDF-covered duplicates');
assert(realPlats.features.some((f) => f.properties.kind === 'depot_shed'), 'A88: depot_shed polygons must be tagged separately');
assert(realPlats.features.some((f) => f.properties.src === 'fallback' && f.properties.kind === 'platform'), 'A91: planned/fallback stations must have real-scale platforms');
// A118: zero phantom opened fallback platforms (no floating 龙阳路 磁浮 / 上海火车站 1号线 / 金山线 fallback rectangles)
const openedFbPlats = realPlats.features.filter((f) => f.properties.src === 'fallback' && f.properties.st === 'opened');
assert(openedFbPlats.length === 0, `A118: opened lines must have 0 phantom fallback platforms, found ${openedFbPlats.length}`);
// A119: 金山线 (l0009) must use real V1.0b PDF railway station platforms (not misplaced fallback boxes)
const jsPdfPlats = realPlats.features.filter((f) => f.properties.lid === 'l0009' && f.properties.src === 'pdf');
assert(jsPdfPlats.length >= 14, `A119: 金山线 must extract real V1.0b PDF dual railway platforms, found ${jsPdfPlats.length}`);
const realTracks = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/net/real_tracks.geojson'), 'utf8'));
// A120: 100% of non-rail tracks must carry approveTime (at) and trackmap.js must render 3-stage evolution (rt-approved dashed -> rt-building solid -> opaque surf/ug)
const nonRailTracks = realTracks.features.filter((f) => f.properties.lid !== 'national_rail');
const missingAtCount = nonRailTracks.filter((f) => f.properties.at === undefined).length;
assert(missingAtCount === 0, `A120: all non-rail tracks must have approveTime (at), missing ${missingAtCount}`);
const tmJsSrc = fs.readFileSync(path.join(ROOT, 'docs/src/trackmap.js'), 'utf8');
assert(tmJsSrc.includes("'rt-approved'") && tmJsSrc.includes("'rt-building'") && tmJsSrc.includes("'rt-fb-ug'") && tmJsSrc.includes("'rt-fb-surf'"), 'A120: trackmap.js must implement 3-stage evolution layers');
// A121 & A137: 示范区线 merged into ONE single continuous batch (虹桥→水乡客厅→省界), no l0068/l0069 split
const sfq68 = realLabels.timelineBatches.find((b) => b.key.startsWith('l0068:'));
const sfq67 = realLabels.timelineBatches.find((b) => b.key.startsWith('l0067:'));
const sfq69 = realLabels.timelineBatches.find((b) => b.key.startsWith('l0069:'));
assert(!sfq68 && !sfq69 && sfq67 && sfq67.lineName === '示范区线' && sfq67.label.includes('虹桥2号航站楼—水乡客厅—省界'),
  `A137: 示范区线 must be ONE unified batch l0067 (no separate l0068/l0069), got l0068=${!!sfq68} l0067=${sfq67 && sfq67.label} l0069=${!!sfq69}`);
const sfqTracks = realTracks.features.filter((f) => f.properties.lid === 'l0067');
const sfqEast = sfqTracks.filter((f) => f.geometry.coordinates[0][0] > 121.30);
const sfqWest = sfqTracks.filter((f) => f.geometry.coordinates[0][0] < 120.92);
assert(sfqEast.length > 0 && sfqWest.length > 0 && Math.min(...sfqEast.map((f) => f.properties.ot)) < Math.min(...sfqWest.map((f) => f.properties.ot)),
  'A121/A137: unified 示范区线 tracks must unfold progressively from 虹桥 (east) to 水乡客厅/省界 (west)');
// A122: all 3 水乡客厅 stations in construction_progress.json must share ONE exact hub coordinate
const sxkCoords = [];
for (const ln of conData.lines || []) {
  for (const st of ln.stations || []) {
    if (st.name.includes('水乡客厅')) sxkCoords.push(st.coord);
  }
}
assert(sxkCoords.length === 3 && sxkCoords.every((c) => Math.hypot(c[0] - sxkCoords[0][0], c[1] - sxkCoords[0][1]) < 1e-4),
  `A122: all 3 水乡客厅 stations must share one exact unified hub coordinate, got ${JSON.stringify(sxkCoords)}`);
const l5PingzhuangTracks = realTracks.features.filter((f) => f.properties.lid === 'l0019' && f.geometry.coordinates[0][1] < 30.914 && f.geometry.coordinates[0][1] >= 30.865);
assert(l5PingzhuangTracks.length >= 20 && l5PingzhuangTracks.every((f) => f.properties.st === 'opened' && f.properties.ot < 2020), 'A91: Line 5 平庄公路 & depot tracks must be opened (<2020)');
const plan2 = timeline.keyEvents.find((e) => e.id === 'plan-2');
assert(plan2 && Array.isArray(plan2.targets) && !plan2.targets.some((t) => t[0] === 'l0009'), 'A98: plan-2 must explicitly exclude 金山线 (l0009)');
const gb2014 = timeline.keyEvents.find((e) => e.id === 'gb-2014-l14l17');
assert(gb2014 && Array.isArray(gb2014.targets) && ['l0032', 'l0019', 'l0030'].every((id) => gb2014.targets.some((t) => t[0] === id)), 'A100: gb-2014-l14l17 must target 17号线, 5南延, and 14号线');
const gbL4 = timeline.keyEvents.find((e) => e.id === 'gb-2000-l4');
const gbL5 = timeline.keyEvents.find((e) => e.id === 'gb-2000-l5');
assert(gbL4 && gbL5 && gbL4.targets.some((t) => t[0] === 'l0018') && gbL5.targets.some((t) => t[0] === 'l0019'), 'A97: Line 4 and Line 5 groundbreaking events must be distinct and targeted');
const plan3Adj2 = timeline.planApprovals.find((p) => p.id === 'plan-3-adj2');
assert(plan3Adj2 && plan3Adj2.time === 2026.78 && plan3Adj2.date === '2026年10月', 'A104: plan-3-adj2 (三调调) must be at 2026.78 (2026年10月)');
const planYrd = timeline.keyEvents.find((e) => e.id === 'plan-yrd');
assert(planYrd && planYrd.targets.some((t) => t[0] === 'l0051'), 'A105: plan-yrd must explicitly target 奉贤线 (l0051)');

// A107-A109: 南枫线金山段 沪府规划〔2026〕165号 选线专项规划局部调整
const stJsb = stopsFC.features.find((f) => f.properties.sid === 'l0062-s10');
const stZjd = stopsFC.features.find((f) => f.properties.sid === 'l0062-s08');
const stZjd57 = stopsFC.features.find((f) => f.properties.sid === 'l0057-s12');
assert(stJsb && stJsb.geometry.coordinates[1] < 30.892 && stJsb.geometry.coordinates[1] > 30.889 && stJsb.geometry.coordinates[0] > 121.086 && stJsb.geometry.coordinates[0] < 121.095,
  `A107: 南枫线金山北站 must be relocated south to 兴豪路以东/乐缤路以北 (Legoland north), got ${JSON.stringify(stJsb && stJsb.geometry.coordinates)}`);
assert(stZjd && stZjd.geometry.coordinates[0] > 121.212 && stZjd.geometry.coordinates[0] < 121.2155,
  `A112: 南枫线朱泾东站 must sit east of G1503 and west of 鸿尊路 per official Sheet 5, got ${JSON.stringify(stZjd && stZjd.geometry.coordinates)}`);
assert(stZjd57 && Math.hypot(stZjd57.geometry.coordinates[0] - stZjd.geometry.coordinates[0], stZjd57.geometry.coordinates[1] - stZjd.geometry.coordinates[1]) < 0.0001,
  'A107: 嘉青松金线朱泾东站 (g0333) must stay co-located with 南枫线朱泾东站');
const nfJsbGeom = realConGeom.stations['nf-st2'];
assert(nfJsbGeom && nfJsbGeom.polygons && nfJsbGeom.polygons[0][0][1] < 30.892,
  'A109: trackmap real_construction_geom nf-st2 (金山北站) must reflect relocated Legoland-north site');
const nfFallbackPlats = realPlats.features.filter((f) => f.properties.lid === 'l0062');
assert(nfFallbackPlats.some((f) => {
  const c = f.geometry.coordinates[0][0];
  return Math.abs(c[0] - stJsb.geometry.coordinates[0]) < 0.003 && Math.abs(c[1] - stJsb.geometry.coordinates[1]) < 0.002;
}), 'A109: real_platforms.geojson must include a real-scale platform at the relocated 金山北站');

// A110, A114, A115, A116: Refined mainline segments must be dense C2-smooth curves (< 6 deg/vertex)
const smoothChecks = [
  ['l0062', 7], ['l0062', 8], ['l0062', 9], ['l0062', 10], ['l0062', 11],
  ['l0033', 28], ['l0013', 32], ['l0056', 21], ['l0057', 13], ['l0065', 4],
  ['l0065', 5], ['l0065', 6], ['l0034', 32], ['l0034', 33],
];
for (const [lid, si] of smoothChecks) {
  const segF = linesFC.features.find((f) => f.properties.lineId === lid && f.properties.segIndex === si);
  assert(segF, `${lid} seg ${si} must exist`);
  const pts = segF.geometry.coordinates;
  assert(pts.length >= 15, `${lid} seg ${si} must be a refined multi-vertex curve (>=15 pts), got ${pts.length}`);
  for (let i = 1; i < pts.length - 1; i++) {
    const b1 = Math.atan2((pts[i][0] - pts[i - 1][0]) * 95600, (pts[i][1] - pts[i - 1][1]) * 111100) * 180 / Math.PI;
    const b2 = Math.atan2((pts[i + 1][0] - pts[i][0]) * 95600, (pts[i + 1][1] - pts[i][1]) * 111100) * 180 / Math.PI;
    const turn = Math.abs(((b2 - b1 + 540) % 360) - 180);
    assert(turn < 6.0, `Abrupt kink (${turn.toFixed(2)} deg) on ${lid} seg ${si} idx ${i} at ${JSON.stringify(pts[i])}`);
  }
}

// A116-A117: NAS CAD选线规划 + 保护区核验回归契约
const dpHuadong = (conData.depots || []).find((d) => d.id === 'dp-huadong');
assert(dpHuadong && dpHuadong.coord[1] > 31.324 && dpHuadong.coord[0] < 121.644,
  `A116: dp-huadong must be relocated to 华东路北/集海路东 (20240311-D.pdf), got ${JSON.stringify(dpHuadong && dpHuadong.coord)}`);
const dpTieshan = (conData.depots || []).find((d) => d.id === 'dp-tieshan');
assert(dpTieshan && Math.hypot(dpTieshan.coord[0] - 121.44953, dpTieshan.coord[1] - 31.38254) < 0.001,
  `A116: dp-tieshan must sit at 20240725.pdf SW B-01 parcel [121.44953, 31.38254], got ${JSON.stringify(dpTieshan && dpTieshan.coord)}`);
const obsoleteTieshanNe = realPlats.features.filter((f) => {
  if (f.properties.lid !== 'l0034') return false;
  const c = f.geometry.coordinates[0][0];
  return c[0] >= 121.4545 && c[0] <= 121.4640 && c[1] >= 31.3880 && c[1] <= 31.3945;
});
assert(obsoleteTieshanNe.length === 0, `A116: obsolete pre-2024 NE 铁山路停车场 sheds must be suppressed, found ${obsoleteTieshanNe.length}`);
const stDsh65 = stopsFC.features.find((f) => f.properties.sid === 'l0065-s06');
assert(stDsh65 && Math.hypot(stDsh65.geometry.coordinates[0] - 121.92183, stDsh65.geometry.coordinates[1] - 30.91229) < 0.0005,
  `A116: 南枫线滴水湖站 must reflect 2024-04-12 2.8km adjustment, got ${JSON.stringify(stDsh65 && stDsh65.geometry.coordinates)}`);
const stTieshan = stopsFC.features.find((f) => f.properties.sid === 'l0034-s37');
assert(stTieshan && Math.hypot(stTieshan.geometry.coordinates[0] - 121.45133, stTieshan.geometry.coordinates[1] - 31.38674) < 0.0005,
  `A116: 19号线铁山路站 must sit on west side of 铁山路 north of 宝杨路, got ${JSON.stringify(stTieshan && stTieshan.geometry.coordinates)}`);
assert(sxkCoords.every((c) => Math.hypot(c[0] - 120.913052, c[1] - 31.043233) < 0.0005),
  `A116/A122: 水乡客厅 must be unified at EIA CK44+563 center [120.913052, 31.043233], got ${JSON.stringify(sxkCoords)}`);
const dpBeizhai = (conData.depots || []).find((d) => d.id === 'dp-beizhai');
assert(dpBeizhai && Array.isArray(dpBeizhai.leadTrack) && dpBeizhai.leadTrack.some((p) => p[0] > 121.335 && p[1] > 31.239),
  'A117: dp-beizhai leadTrack must follow 金沙江西路 corridor per 保护区 17.jpg');

// A123-A124: Existing-line coordinate decoupling (Jinshan Railway), recovered V1.0b PDF platforms, Kangheng Rd, and z17 Gaode station fixes
const stXq = stopsFC.features.find((f) => f.properties.sid === 'l0009-s02');
const stJsw = stopsFC.features.find((f) => f.properties.sid === 'l0009-s06');
assert(stXq && Math.hypot(stXq.geometry.coordinates[0] - 121.315922, stXq.geometry.coordinates[1] - 31.059349) < 0.0005,
  'A123: l0009-s02 新桥 must use Gaode z17 WGS-84 coordinate decoupled from V1.0b PDF');
assert(stJsw && Math.hypot(stJsw.geometry.coordinates[0] - 121.357991, stJsw.geometry.coordinates[1] - 30.730624) < 0.0005,
  'A123: l0009-s06 金山卫 must use Gaode z17 WGS-84 coordinate decoupled from V1.0b PDF');
const khPlat = realPlats.features.find((f) => f.properties.lid === 'l0026' && f.properties.stName === '康恒路');
assert(khPlat, 'A124: 11号线康恒路 (post-V1.0b PDF 2024-09-28) must have a real-scale platform in real_platforms.geojson');
assert((realLabels.labels || []).some((l) => l.name === '康恒路'), 'A124: real_labels.json must include 康恒路 station label');
const lxmStop = stopsFC.features.find((f) => f.properties.sid === 'l0025-s21');
const hasLxmPlat = realPlats.features.some((f) => {
  if (f.properties.lid !== 'l0025' || f.properties.kind === 'depot_shed') return false;
  const ring = f.geometry.coordinates[0];
  const n = Math.max(1, ring.length - 1);
  const cx = ring.slice(0, n).reduce((a, p) => a + p[0], 0) / n;
  const cy = ring.slice(0, n).reduce((a, p) => a + p[1], 0) / n;
  return Math.hypot((cx - lxmStop.geometry.coordinates[0]) * 95100, (cy - lxmStop.geometry.coordinates[1]) * 111320) < 120;
});
assert(hasLxmPlat, 'A124: 10号线老西门 (V1.0b PDF fs platform) must be recovered in real_platforms.geojson');
const stMagLy = stopsFC.features.find((f) => f.properties.sid === 'l0054-s08');
const stL2Ly = stopsFC.features.find((f) => f.properties.sid === 'l0016-s19');
const stL7Ly = stopsFC.features.find((f) => f.properties.sid === 'l0021-s32');
const stL16Ly = stopsFC.features.find((f) => f.properties.sid === 'l0031-s01');
const stL18Ly = stopsFC.features.find((f) => f.properties.sid === 'l0033-s12');
assert(stL7Ly && stL2Ly && stMagLy && stL16Ly && stL18Ly
  && Math.abs(stL7Ly.geometry.coordinates[0] - 121.55353) < 0.0001
  && Math.abs(stL2Ly.geometry.coordinates[0] - 121.55353) < 0.0001
  && Math.abs(stMagLy.geometry.coordinates[0] - 121.55353) < 0.0001
  && Math.abs(stL16Ly.geometry.coordinates[0] - 121.55353) < 0.0001
  && stL7Ly.geometry.coordinates[1] > stL2Ly.geometry.coordinates[1] + 0.0004
  && stL2Ly.geometry.coordinates[1] > stMagLy.geometry.coordinates[1] + 0.00035
  && stMagLy.geometry.coordinates[1] > stL16Ly.geometry.coordinates[1] + 0.0005
  && Math.abs(stL18Ly.geometry.coordinates[1] - stL16Ly.geometry.coordinates[1]) < 0.00005,
  'A142: 龙阳路 7/2/磁浮/16号线 must stack vertically at real station halls lon=121.55353 (N->S), with 18号线 aligned horizontally at lat=31.20415');
// A141: Straight transfer pills at 上海南站, 世纪大道, 上海科技馆, 浦东3号航站楼, 上海东站 & Maglev north of Line 16 east of 龙阳路
{
  const maxPerpM = (gid, sidA, sidB) => {
    const a = stopsFC.features.find((f) => f.properties.sid === sidA).geometry.coordinates;
    const b = stopsFC.features.find((f) => f.properties.sid === sidB).geometry.coordinates;
    const cosLat = Math.cos(a[1] * Math.PI / 180);
    const toM = (p) => [(p[0] - a[0]) * 111320 * cosLat, (p[1] - a[1]) * 110540];
    const B = toM(b);
    const len = Math.hypot(B[0], B[1]);
    let worst = 0;
    for (const f of stopsFC.features) {
      if (f.properties.groupId !== gid) continue;
      const P = toM(f.geometry.coordinates);
      const perp = Math.abs(P[0] * B[1] - P[1] * B[0]) / len;
      if (perp > worst) worst = perp;
    }
    return worst;
  };
  assert(maxPerpM('g0061', 'l0015-s25', 'l0017-s29') < 1.0, 'A141: 上海南站 (g0061) all 7 stops collinear (<1m)');
  assert(maxPerpM('g0024', 'l0023-s25', 'l0018-s06') < 1.0, 'A141: 世纪大道 (g0024) all 4 stops collinear (<1m)');
  assert(maxPerpM('g0082', 'l0016-s17', 'l0033-s13') < 1.0, 'A141: 上海科技馆 (g0082) all 4 stops collinear (<1m)');
  assert(maxPerpM('g0090', 'l0036-s02', 'l0016-s31') < 1.0, 'A141: 浦东3号航站楼 (g0090) all 5 stops collinear (<1m)');
  assert(maxPerpM('g0091', 'l0050-s12', 'l0016-s32') < 1.0, 'A141: 上海东站 (g0091) all 6 stops collinear (<1m)');
  // A143: 虹桥2号航站楼 (g0078) 4 western suburban stops + 10号线 collinear along Line 10
  {
    const a = stopsFC.features.find((f) => f.properties.sid === 'l0054-s01').geometry.coordinates;
    const b = stopsFC.features.find((f) => f.properties.sid === 'l0025-s35').geometry.coordinates;
    const cosLat = Math.cos(a[1] * Math.PI / 180);
    const toM = (p) => [(p[0] - a[0]) * 111320 * cosLat, (p[1] - a[1]) * 110540];
    const B = toM(b);
    const len = Math.hypot(B[0], B[1]);
    for (const sid of ['l0054-s01', 'l0011-s01', 'l0068-s01', 'l0056-s15', 'l0025-s35']) {
      const P = toM(stopsFC.features.find((f) => f.properties.sid === sid).geometry.coordinates);
      const perp = Math.abs(P[0] * B[1] - P[1] * B[0]) / len;
      assert(perp < 1.0, `A143: 虹桥2号航站楼 ${sid} must align on Line 10 axis (<1m), got ${perp.toFixed(2)}m`);
    }
  }
  // Maglev seg 3 stays strictly north of Line 16 seg 0 from lon 121.554..121.572
  const mSeg3 = linesFC.features.find((f) => f.properties.lineId === 'l0054' && f.properties.segIndex === 3).geometry.coordinates;
  const l16Seg0 = linesFC.features.find((f) => f.properties.lineId === 'l0031' && f.properties.segIndex === 0).geometry.coordinates;
  const interpLat = (pts, lon) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const x0 = pts[i][0], x1 = pts[i + 1][0];
      if ((x0 <= lon && lon <= x1) || (x1 <= lon && lon <= x0)) {
        const t = x1 === x0 ? 0 : (lon - x0) / (x1 - x0);
        return pts[i][1] + t * (pts[i + 1][1] - pts[i][1]);
      }
    }
    return null;
  };
  for (const lon of [121.556, 121.560, 121.5625, 121.565, 121.568, 121.571]) {
    const ym = interpLat(mSeg3, lon);
    const y16 = interpLat(l16Seg0, lon);
    assert(ym != null && y16 != null && ym > y16 + 0.0002,
      `A141: 磁浮线 must stay north of 16号线 at lon=${lon} (maglev=${ym}, l16=${y16})`);
  }
}
const stL16Ls = stopsFC.features.find((f) => f.properties.sid === 'l0031-s03');
assert(stL16Ls && Math.hypot(stL16Ls.geometry.coordinates[0] - 121.589143, stL16Ls.geometry.coordinates[1] - 31.155037) < 0.0005,
  'A124: 16号线罗山路 must sit at real z17 Gaode elevated interchange [121.589143, 31.155037]');
const stL1Shz = stopsFC.features.find((f) => f.properties.sid === 'l0015-s13');
assert(stL1Shz && stL1Shz.geometry.coordinates[1] < 31.2500,
  'A124: 1号线上海火车站 must sit at South Square (抹陵路), not on railway tracks');

// A127-A129: Under-construction trackmap platforms, Maglev (l0054) opened fix, and straightened jagged platforms
assert(tmJsSrc.includes("'rt-platforms-approved'") && tmJsSrc.includes("'rt-platforms-building'"),
  'A127: trackmap.js must render approved & under-construction station platform layers');
const ucPlats = realPlats.features.filter((f) => f.properties.kind !== 'depot_shed' && f.properties.st === 'approved');
assert(ucPlats.length >= 200 && ucPlats.every((f) => f.properties.at !== undefined && f.properties.bt !== undefined),
  `A127: all approved/under-construction platforms must carry at & bt (found ${ucPlats.length})`);
const magTracksFuture = realTracks.features.filter((f) => f.properties.lid === 'l0054' && f.properties.src === 'pdf' && f.properties.st !== 'opened');
const magPlatsFuture = realPlats.features.filter((f) => f.properties.lid === 'l0054' && f.properties.src === 'pdf' && f.properties.st !== 'opened');
assert(magTracksFuture.length === 0 && magPlatsFuture.length === 0,
  `A128: all V1.0b PDF Maglev tracks & platforms must be stage=opened (found ${magTracksFuture.length} tracks, ${magPlatsFuture.length} plats non-opened)`);
const magLongyangPlats = realPlats.features.filter((f) => {
  if (f.properties.lid !== 'l0054' || f.properties.kind === 'depot_shed') return false;
  const ring = f.geometry.coordinates[0];
  const xs = ring.slice(0, -1).map((p) => p[0]);
  const spanM = (Math.max(...xs) - Math.min(...xs)) * 95100;
  return xs[0] < 121.56 && spanM > 150 && f.properties.st === 'opened';
});
assert(magLongyangPlats.length === 3, `A128: Maglev 龙阳路 must render all 3 opened 200m platforms, found ${magLongyangPlats.length}`);
const l16LyPlats = realPlats.features.filter((f) => {
  if (f.properties.lid !== 'l0031' || f.properties.kind === 'depot_shed') return false;
  const ring = f.geometry.coordinates[0];
  return ring[0][1] > 31.202;
});
assert(l16LyPlats.length === 2 && l16LyPlats.every((f) => f.geometry.coordinates[0].length === 5),
  `A129: 16号线龙阳路 platforms must be straightened into crisp 4-corner rectangles (ring len=5), got ${JSON.stringify(l16LyPlats.map((f) => f.geometry.coordinates[0].length))}`);
const maxPlatVerts = Math.max(...realPlats.features.filter((f) => f.properties.kind !== 'depot_shed').map((f) => f.geometry.coordinates[0].length - 1));
assert(maxPlatVerts <= 20, `A129: jagged multi-vertex platforms must be straightened (max verts=${maxPlatVerts} > 20)`);

// A131-A133: Self-hosted OSM PMTiles vector basemap, zero Gaode (autonavi), zero Leaflet/flag icons, optional WGS-84 Tianditu
const prodFiles = [
  'docs/index.html', 'docs/construction.html', 'docs/trackmap.html',
  'docs/src/viewer.js', 'docs/src/construction.js', 'docs/src/trackmap.js', 'docs/src/pmtiles_basemap.js',
];
for (const rel of prodFiles) {
  const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert(!/autonavi\.com/i.test(txt), `A132: ${rel} must not contain any Gaode autonavi.com URLs`);
  assert(!/leaflet-attribution-flag|🇺🇦/i.test(txt), `A131: ${rel} must not contain Leaflet or Ukraine flag icon`);
}
assert(fs.statSync(path.join(ROOT, 'docs/basemap/shanghai.pmtiles')).size > 10 * 1024 * 1024,
  'A131: docs/basemap/shanghai.pmtiles must exist and contain Shanghai+YRD vector tiles');
assert(fs.existsSync(path.join(ROOT, 'docs/assets/vendor/pmtiles.js')), 'A131: local pmtiles.js vendor bundle must exist');
assert(fs.existsSync(path.join(ROOT, 'docs/assets/fonts/glyphs/Noto Sans Regular/0-255.pbf')),
  'A131: local Latin/digit glyph PBFs must exist for zero-external-font rendering');
assert(viewerSrc.includes("setBasemap('osm-vec')") && !viewerSrc.includes("setBasemap('gaode')"),
  'A131/A132: index.html viewer default basemap must be self-hosted osm-vec, not gaode');
const pmSrc = fs.readFileSync(path.join(ROOT, 'docs/src/pmtiles_basemap.js'), 'utf8');
assert(pmSrc.includes('tianditu.gov.cn') && pmSrc.includes('TILEMATRIXSET='),
  'A133: pmtiles_basemap.js must support optional WGS-84/CGCS2000 Tianditu Web Mercator WMTS');

// A135: Pre-launch assets (favicon, apple-touch-icon, og-cover, 404.html, site_meta.json, OG meta tags)
for (const rel of ['docs/404.html', 'docs/assets/favicon.ico', 'docs/assets/apple-touch-icon.png', 'docs/assets/og-cover.png', 'docs/net/site_meta.json']) {
  assert(fs.existsSync(path.join(ROOT, rel)) && fs.statSync(path.join(ROOT, rel)).size > 10, `A135: ${rel} must exist and be non-empty`);
}
for (const page of ['docs/index.html', 'docs/construction.html', 'docs/trackmap.html']) {
  const pTxt = fs.readFileSync(path.join(ROOT, page), 'utf8');
  assert(pTxt.includes('assets/logo.svg') && pTxt.includes('assets/guidao-favicon.ico') && pTxt.includes('og:image') && pTxt.includes('og-cover.png'),
    `A135/A140: ${page} must include Guidao favicon & OG share cover meta tags`);
}

// A136: Line 5 real elevated Dongchuan Rd + curved branch + distinct Line 5 vs Line 23 station positions
const stL5Dc = stopsFC.features.find((f) => f.properties.sid === 'l0019-s08');
const stL23Dc = stopsFC.features.find((f) => f.properties.sid === 'l0038-s18');
assert(stL5Dc && stL23Dc && stL5Dc.geometry.coordinates[1] > 31.019 && stL23Dc.geometry.coordinates[1] < 31.017,
  'A136: Line 5 东川路 (north elevated) and Line 23 东川路 (underground) must have distinct coordinates');
const g113 = (parsedIdx.stationGroups || []).find((g) => g.id === 'g0113');
assert(g113 && g113.type === 'out-of-station', 'A136: g0113 (东川路) must be out-of-station transfer between Line 5 & Line 23');
const histL5Branch = timeline.historicalAlignments && timeline.historicalAlignments['l0019-branch'];
assert(histL5Branch && histL5Branch.coords.length >= 20 && histL5Branch.stops.length === 4,
  'A136: timeline.json must include historicalAlignments["l0019-branch"] with curved viaduct & 4 elevated stops');
for (let k = 0; k < 4; k++) {
  const l5St = histL5Branch.stops[k];
  const l23St = stopsFC.features.find((f) => f.properties.sid === `l0038-s${19 + k}`);
  const sepM = Math.hypot((l5St.coord[0] - l23St.geometry.coordinates[0]) * 95100, (l5St.coord[1] - l23St.geometry.coordinates[1]) * 111320);
  assert(sepM > 100, `A136: Line 5 vs Line 23 ${l5St.name} must be clearly separated (>100m), got ${sepM.toFixed(1)}m`);
}

// A137: 示范区线 unified into one single 52.4km stage in computeLineMetrics
const mSfqUnified = V.computeLineMetrics('l0067', linesMap, stops, lineGroups, timeline);
const sfq2029Stages = (mSfqUnified.stages || []).filter((s) => s.open === '预计2029-12');
assert(sfq2029Stages.length === 1 && Math.abs(sfq2029Stages[0].km - 52.4) < 0.2,
  `A137: 示范区线 must have ONE unified 52.4km stage for 预计2029-12, got ${JSON.stringify(sfq2029Stages)}`);

// A138: Line 1 historical east-side ground 新龙华 alignment (1993 -> 2004-10-30 2.2km westward underground shift)
const histXlh = timeline.historicalAlignments && timeline.historicalAlignments['l0015-xinlonghua'];
assert(histXlh && histXlh.openTime === 1993.41 && histXlh.retireTime === 2004.83 && histXlh.stops.length === 1 && histXlh.stops[0].name === '新龙华',
  'A138: timeline.json must include historicalAlignments["l0015-xinlonghua"] retiring at 2004.83');
assert.strictEqual(V.stationNameAt(timeline, '上海南站', ['l0015'], 1995.0), '新龙华', 'A138: Line 1 Shanghai South was 新龙华 in 1995');
assert.strictEqual(V.stationNameAt(timeline, '上海南站', ['l0017'], 2001.5), '上海南站', 'A138: Line 3 Shanghai South was 上海南站 in 2001 (not 新龙华)');
assert.strictEqual(V.stationNameAt(timeline, '上海南站', ['l0015', 'l0017'], 2005.0), '上海南站', 'A138: Line 1/3 Shanghai South unified after 2004-10-30');

console.log('ALL ENHANCEMENT TESTS PASSED!');
console.log(JSON.stringify({
  physicalStations: netAll.total.stations,
  existingStations: netEx.active.stations,
  totalLines: netAll.total.lines,
  existingLines: netEx.active.lines,
}, null, 2));
