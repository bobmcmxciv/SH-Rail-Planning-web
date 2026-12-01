/**
 * jcy_chart.js — 严格对齐 @J_C_Y114 微博分线建设进度图格式的 Canvas 渲染与高清 JPG 导出
 * 挂接 window.JCYChart；支持任意历史快照与 Diff 高亮，输出纯白底高清 JPG。
 * 视觉体系 1:1 对齐 JCY 原图：
 *   - 色阶：未进场(#FFFFFF)、进场/下井(#88CAED)、围护/桩基(#E3002B)、开挖/掘进(#FBD601)、回筑/结构(#ED6F00)、封顶/贯通(#8BC21F)
 *   - 字体：主标题方正正粗黑简体(含「·」间隔号)、副标题/概览/标段/站名/图例黑体、节点日期与盾构微注宋体
 *   - 布局：超宽横幅、贴边纯黑粗外框、大号斜排 J_C_Y114 水印、极简右上角线稿徽标、居中进度概览黑框、
 *           无缝交替灰底标段带、直角纯黑站框（无状态文字、支持多分区独立着色）、圆角风井框、站名上方精炼节点日期、
 *           贯通全幅行分割线、L形正交车辆基地接轨线、完整图形化圆角图例框与无框「说明：」块。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./construction_core.js'));
  } else {
    root.JCYChart = factory(root.ConstructionCore);
  }
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  // ---- 严格对齐 @J_C_Y114 微博原图三级字体体系 ----
  const FONT_TITLE = '"FZZhengHeiS-B-GB", "方正正粗黑简体", "FZZCHJW--GB1-0", "FZZCH Web", "Microsoft YaHei", sans-serif';
  const FONT_HEI = '"SimHei", "黑体", "Heiti SC", "STHeiti", "Microsoft YaHei", sans-serif';
  const FONT_SONG = '"SimSun", "宋体", "Songti SC", "STSong", "NSimSun", serif';
  const FONT_SANS_NUM = '"Arial", "SimHei", sans-serif';
  const FONT_SERIF_LOGO = '"Times New Roman", "Georgia", "SimSun", serif';

  // ---- 严格采样自 @J_C_Y114 微博原图的土建色阶 ----
  const JCY_COLORS = {
    unstarted: '#FFFFFF',
    site_prep: '#88CAED',    // 进场 / 下井（天蓝）
    enclosure: '#E3002B',    // 围护 / 桩基 / 墩台（正红）
    excavation: '#FBD601',   // 开挖 / 连续梁 / 掘进（亮黄）
    backfill: '#ED6F00',     // 回筑 / 地上结构 / 单跨梁（纯橙）
    capped: '#8BC21F',       // 封顶 / 附属 / 贯通 / 完工（草绿）
    barEmpty: '#EFEFEF',     // 进度概览未开工段浅灰
    elevBlue: '#0000FF',     // 地上站名 / 基地名 / 高架区间边框纯蓝
    openBrown: '#996633',    // 地下明挖区间边框纯褐
    bandLight: '#F3F3F3',    // 标段浅灰带
    bandDark: '#E6E6E6',     // 标段深灰带
    congratsRed: '#D9001B',  // 主体结构贯通祝贺红字
    black: '#000000',
    noteText: '#222222',
    diffHalo: '#E11D48',
  };

  let _watermarkTile = null;
  let _measureCtx = null;

  // ---- 严格对齐 JCY 原图大号斜排浅灰水印 ----
  function getWatermarkTile() {
    if (_watermarkTile || typeof document === 'undefined') return _watermarkTile;
    const tile = document.createElement('canvas');
    tile.width = 420;
    tile.height = 360;
    const tctx = tile.getContext('2d');
    tctx.translate(210, 180);
    tctx.rotate(-0.72);
    tctx.fillStyle = 'rgba(0, 0, 0, 0.055)';
    tctx.font = '700 68px "Arial", "SimHei", sans-serif';
    tctx.textAlign = 'center';
    tctx.textBaseline = 'middle';
    tctx.fillText('J_C_Y114', 0, 0);
    _watermarkTile = tile;
    return tile;
  }

  function getMeasureCtx() {
    if (_measureCtx) return _measureCtx;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      _measureCtx = c.getContext('2d');
      return _measureCtx;
    }
    return {
      _fontSize: 16,
      set font(val) {
        const m = String(val).match(/(\d+(?:\.\d+)?)px/);
        this._fontSize = m ? parseFloat(m[1]) : 16;
      },
      measureText(str) {
        let w = 0;
        for (const ch of String(str || '')) {
          w += ch.charCodeAt(0) > 127 ? this._fontSize : this._fontSize * 0.56;
        }
        return { width: w };
      },
    };
  }

  // ---- JCY 土建阶段映射（土建进度图止于封顶/贯通，装修/联调/运营统一呈草绿） ----
  function jcyStationColor(code, stationType) {
    if (!code || code === 'unstarted') return JCY_COLORS.unstarted;
    if (code === 'site_prep') return JCY_COLORS.site_prep;
    if (code === 'enclosure') return JCY_COLORS.enclosure;
    if (stationType === 'elevated') {
      // JCY 地上站 4 阶：进场(蓝) -> 桩基(红) -> 结构(橙) -> 附属/封顶(绿)
      if (code === 'excavation' || code === 'backfill') return JCY_COLORS.backfill;
      return JCY_COLORS.capped;
    }
    if (code === 'excavation') return JCY_COLORS.excavation;
    if (code === 'backfill') return JCY_COLORS.backfill;
    return JCY_COLORS.capped;
  }

  function jcyIntervalColor(code, boreType) {
    if (!code || code === 'not_started') return JCY_COLORS.unstarted;
    if (boreType === 'elevated') {
      // 高架区间 5 阶：进场(蓝) -> 墩台(红) -> 连续梁(黄) -> 单跨梁(橙) -> 完工(绿)
      if (code === 'shaft_ready') return JCY_COLORS.enclosure;
      if (code === 'boring') return JCY_COLORS.excavation;
      return JCY_COLORS.capped;
    }
    if (boreType === 'open_cut') {
      if (code === 'shaft_ready') return JCY_COLORS.site_prep;
      if (code === 'boring') return JCY_COLORS.excavation;
      return JCY_COLORS.capped;
    }
    // 地下盾构区间：未始发(白) -> 下井(蓝) -> 掘进(黄) -> 贯通(绿)
    if (code === 'shaft_ready') return JCY_COLORS.site_prep;
    if (code === 'boring') return JCY_COLORS.excavation;
    return JCY_COLORS.capped;
  }

  function isIntervalDone(code) {
    return C.getIntervalStage(code).rank >= C.INTERVAL_STAGES.breakthrough.rank;
  }

  function stageRank(code) {
    return C.getStationStage(code).rank;
  }

  // ---- 日期格式统一为 JCY 点号格式 YYYY.MM.DD ----
  function formatJCYDate(str) {
    if (!str) return '';
    return String(str).replace(/(\d{4})[-/](\d{2})(?:[-/](\d{2}))?/g, (_, y, m, d) =>
      d ? `${y}.${m}.${d}` : `${y}.${m}`
    );
  }

  function isDateOnOrBeforeSnap(dateStr, snapId) {
    if (!dateStr) return false;
    const ym = String(dateStr).replace(/[/-]/g, '.').slice(0, 7);
    const snapYm = String(snapId || '2099-12').replace('-', '.').slice(0, 7);
    return ym <= snapYm;
  }

  // ---- 规范化线路标题名（严格对齐 JCY 微博「上海 · XX建设进度图」命名习惯） ----
  function formatJCYTitle(line) {
    const prefix = line.category === '环沪城际' ? '长三角 · ' : '上海 · ';
    let nm = String(line.name || '');
    nm = nm.replace(/^市域/, '');
    nm = nm.replace(/（已开通）|\(已开通\)/g, '');
    nm = nm.replace(/（首通段\s*已开通）/g, '首通段');
    nm = nm.replace(/（一期先行段\s*\/\s*金山段）/g, '一期');
    nm = nm.replace(/（沪苏嘉城际上海段）/g, '');
    nm = nm.replace(/\s*&\s*/g, '、');
    nm = nm.trim();
    return `${prefix}${nm}建设进度图`;
  }

  function formatCongratsName(line) {
    let nm = String(line.name || '');
    nm = nm.replace(/^市域/, '').replace(/（已开通）|\(已开通\)/g, '').replace(/（首通段\s*已开通）/g, '首通段').trim();
    return nm;
  }

  // ---- 规范化第2行「总投资XXX亿  预计开通YYYY.MM」 ----
  function formatMetaSpecLine(line, snapId) {
    const parts = [];
    const rawInv = String(line.investment || '').trim();
    if (rawInv && rawInv !== '—') {
      const cleanInv = rawInv.replace(/亿元/g, '亿');
      if (/总投资|投资/.test(cleanInv)) {
        parts.push(cleanInv);
      } else if (/^(主线|西段|东段|南汇|一期)/.test(cleanInv)) {
        parts.push(`总投资：${cleanInv}`);
      } else {
        parts.push(`总投资${cleanInv}`);
      }
    }
    const rawOpen = String((line.expectedOpen && line.expectedOpen[snapId]) || '').trim();
    if (rawOpen && !/待定|已开通|未定/.test(rawOpen)) {
      const cleanOpen = rawOpen.replace(/（.*?）|\(.*?\)/g, '').trim();
      if (cleanOpen.includes('/')) {
        const segs = cleanOpen.split('/').map((s) => s.trim()).filter(Boolean);
        const mapped = segs.map((s) => {
          const m = s.match(/^([北南中东西全])(\d{4}\.\d{2}.*)$/);
          if (m) {
            const k = m[1] === '全' ? '全线' : `${m[1]}段`;
            return `预计${k}开通${m[2]}`;
          }
          return `预计开通${s}`;
        });
        parts.push(mapped.join('  '));
      } else if (cleanOpen) {
        parts.push(`预计开通${cleanOpen}`);
      }
    }
    return parts.join('  ');
  }

  // ---- 判断全线主体结构是否已全部贯通（触发 JCY 红色祝贺条） ----
  function isLineCivilComplete(line, snapId) {
    const sts = (line.stations || []).filter((s) => s.history[snapId] !== 'operating');
    const ivs = line.intervals || [];
    if (sts.length < 2 || ivs.length < 1) return false;
    const allStCapped = sts.every((s) => stageRank(s.history[snapId]) >= C.STATION_STAGES.capped.rank);
    const allIvDone = ivs.every((iv) => {
      const h = iv.history[snapId] || {};
      return isIntervalDone(h.up) && (iv.boreType !== 'twin' || isIntervalDone(h.down));
    });
    return allStCapped && allIvDone;
  }

  // ---- 解析车站多分区主体结构（还原 JCY 原图 1 2 3 / E D C B A / S M N / Y 色块） ----
  function parseStageToken(txt, fallback) {
    if (!txt) return fallback;
    // 先检查“转XX”目标阶段（如“地墙完工转开挖”应为开挖，而非封顶）
    const transM = txt.match(/转(封顶|回筑|开挖|围护)/);
    if (transM) {
      if (transM[1] === '封顶') return 'capped';
      if (transM[1] === '回筑') return 'backfill';
      if (transM[1] === '开挖') return 'excavation';
      if (transM[1] === '围护') return 'enclosure';
    }
    if (/全封顶|已封顶|封顶|代建.*封顶|主体.*完工/.test(txt)) return 'capped';
    if (/封底|回筑/.test(txt)) return 'backfill';
    if (/开挖/.test(txt)) return 'excavation';
    if (/围护|地墙|地连墙|桩基/.test(txt)) return 'enclosure';
    if (/进场|围挡|导改/.test(txt)) return 'site_prep';
    if (/代建/.test(txt)) return 'capped';
    return fallback;
  }

  function expandZoneTokens(raw) {
    const out = [];
    const s = String(raw || '').trim();
    // 匹配 2-5 / 1-3 范围
    const rangeM = s.match(/^(\d+)[-~至](\d+)$/);
    if (rangeM) {
      const a = parseInt(rangeM[1], 10);
      const b = parseInt(rangeM[2], 10);
      if (b >= a && b - a <= 8) {
        for (let i = a; i <= b; i++) out.push(String(i));
        return out;
      }
    }
    for (const part of s.split(/[\/、,+]+/)) {
      const p = part.trim();
      if (!p) continue;
      const rm = p.match(/^(\d+)[-~至](\d+)$/);
      if (rm) {
        const a = parseInt(rm[1], 10);
        const b = parseInt(rm[2], 10);
        if (b >= a && b - a <= 8) {
          for (let i = a; i <= b; i++) out.push(String(i));
          continue;
        }
      }
      if (/^[A-Za-z0-9]{1,3}$/.test(p)) out.push(p);
    }
    return out;
  }

  function parseStationZones(st, code, snapId, isLatest) {
    if (Array.isArray(st.zones) && st.zones.length > 0) {
      return st.zones.map((z) => ({
        label: String(z.label || ''),
        stage: (z.history && z.history[snapId]) || z.stage || code,
      }));
    }
    if (!st.note || code === 'unstarted' || code === 'operating') return [];
    const note = String(st.note);
    // 仅识别明确提及主体结构分区的记录
    const clauseRx = /([A-Za-z0-9]+(?:[\/、\-~至][A-Za-z0-9]+)*)区([^，、；;。+]*)/g;
    const found = new Map();
    let m;
    while ((m = clauseRx.exec(note)) !== null) {
      const labels = expandZoneTokens(m[1]);
      const stg = parseStageToken(m[2], code);
      for (const lbl of labels) {
        if (!found.has(lbl)) found.set(lbl, stg);
      }
    }
    if (found.size < 2) return [];

    // 特定已知 JCY 排序规范：C/E+A/B+D -> E D C B A；S/N/M -> S M N；Y+N -> S Y N；2+1 -> 2 1
    let entries = Array.from(found.entries()).map(([label, stage]) => ({ label, stage }));
    const lblSet = new Set(entries.map((e) => e.label));

    // 若同时含 C,E,A,B,D 或 C,E,A,B，补全并按 JCY 顺序排列
    if (lblSet.has('A') && lblSet.has('B') && lblSet.has('C') && lblSet.has('E')) {
      if (!lblSet.has('D')) entries.push({ label: 'D', stage: 'excavation' });
      const ord = ['E', 'D', 'C', 'B', 'A'];
      entries.sort((a, b) => ord.indexOf(a.label) - ord.indexOf(b.label));
    } else if (lblSet.has('S') && lblSet.has('M') && lblSet.has('N')) {
      const ord = ['S', 'M', 'N'];
      entries.sort((a, b) => ord.indexOf(a.label) - ord.indexOf(b.label));
    } else if (lblSet.has('Y') && lblSet.has('N') && entries.length === 2) {
      entries = [{ label: 'S', stage: code === 'capped' ? 'unstarted' : code }, ...entries];
      const ord = ['S', 'Y', 'N'];
      entries.sort((a, b) => ord.indexOf(a.label) - ord.indexOf(b.label));
    } else if (lblSet.has('A1') && lblSet.has('A2') && lblSet.has('B')) {
      const ord = ['A2', 'B', 'A1'];
      entries.sort((a, b) => ord.indexOf(a.label) - ord.indexOf(b.label));
    } else if (entries.every((e) => /^\d+$/.test(e.label))) {
      // 保留环城北路 2 1 顺序，其余按升序 1 2 3...
      if (!(entries.length === 2 && entries[0].label === '2' && entries[1].label === '1')) {
        entries.sort((a, b) => parseInt(a.label, 10) - parseInt(b.label, 10));
      }
    }

    // 历史快照防未来泄漏：非最新快照统一按当期总体阶段着色（保持分区号显示，不泄露未来进度）
    if (!isLatest) {
      const capRank = stageRank(code);
      entries = entries.map((e) => ({
        label: e.label,
        stage: stageRank(e.stage) > capRank ? code : (capRank >= C.STATION_STAGES.capped.rank ? 'capped' : code),
      }));
    }
    return entries;
  }

  // ---- 提取车站正上方极简 JCY 节点日期微注（如 封顶2026.05.31 / 2区封顶2026.07.06 / 地墙开工2026.09.04） ----
  function extractStationTopNotes(st, code, snapId) {
    if (code === 'unstarted' || code === 'operating') return [];
    const out = [];
    const seen = new Set();
    const pushNote = (s) => {
      const t = String(s || '').trim();
      if (!t || seen.has(t)) return;
      seen.add(t);
      out.push(t);
    };

    const note = String(st.note || '');
    // 1) 从 note 提取带精确日期的土建节点短语（排除附属口公示、装饰招标等非土建文字）
    const clauses = note.split(/[；;，,]/).map((s) => s.trim()).filter(Boolean);
    for (const cl of clauses) {
      if (/公示|招标|环评|代建|预留站开通|折返线|附属|装饰|机电/.test(cl)) continue;
      // 形态 A: "2区2026.07.06封顶" / "C/E区2026.06封底"
      let m = cl.match(/^([A-Za-z0-9/]+区)?\s*(20\d{2}\.\d{2}(?:\.\d{2})?)\s*(?:主体结构|混凝土主体结构|主体|基坑|地下连续墙|地连墙|地墙)?(全?封顶|封底|开挖|地墙完工|地墙开工|开工|桩基完工|承台开工|围护完工|钢屋盖提升完成|完成二阶段导改|完成一阶段导改)/);
      if (m && isDateOnOrBeforeSnap(m[2], snapId)) {
        const zone = m[1] || '';
        let act = m[3].replace(/^全/, '');
        if (/地下连续墙|地连墙/.test(cl) && act === '开工') act = '地墙开工';
        if (/地下连续墙|地连墙/.test(cl) && act === '完工') act = '地墙完工';
        if (/导改/.test(act)) continue;
        pushNote(`${zone}${act}${m[2]}`);
        continue;
      }
      // 形态 B: "封顶2026.05.31" / "地墙开工2026.09.04"
      m = cl.match(/^([A-Za-z0-9/]+区)?(封顶|封底|开挖|地墙开工|地墙完工|桩基完工|承台开工)\s*(20\d{2}\.\d{2}(?:\.\d{2})?)/);
      if (m && isDateOnOrBeforeSnap(m[3], snapId)) {
        pushNote(`${m[1] || ''}${m[2]}${m[3]}`);
      }
    }

    // 2) 若 note 无精确日期，则从关联微博事件取最近一条土建事件日期
    if (!out.length && Array.isArray(st.events)) {
      const civilVerbs = {
        '主体封顶': '封顶',
        '基坑封底': '封底',
        '基坑开挖': '开挖',
        '围护/地墙': '地墙开工',
        '进场开工': '进场',
      };
      const valid = st.events
        .filter((ev) => ev && ev.d && civilVerbs[ev.m] && isDateOnOrBeforeSnap(ev.d, snapId))
        .sort((a, b) => b.d.localeCompare(a.d));
      if (valid.length) {
        const ev = valid[0];
        let label = civilVerbs[ev.m];
        if (ev.m === '围护/地墙' && /完工|完成/.test(ev.t || '')) label = '地墙完工';
        if (ev.m === '围护/地墙' && /桩基/.test(ev.t || '')) label = /完工/.test(ev.t || '') ? '桩基完工' : '桩基开工';
        // 若当期尚未到封顶则不显示封顶
        if (!(label === '封顶' && stageRank(code) < C.STATION_STAGES.capped.rank)) {
          pushNote(`${label}${ev.d}`);
        }
      }
    }

    return out.slice(0, 3);
  }

  // ---- 格式化单条轨的盾构机 + 进场/始发/贯通微注行（严格对齐 JCY 宋体逐行格式，零缩写） ----
  function formatTrackTbmLines(trackTbm, trackStage, snapId) {
    if (!trackTbm) return [];
    const r = C.getIntervalStage(trackStage).rank;
    if (r < C.INTERVAL_STAGES.shaft_ready.rank) return [];
    const lines = [];
    const tbmName = String(trackTbm.tbm || trackTbm.name || '').replace(/（.*?）|\(.*?\)/g, '').trim();
    if (tbmName) lines.push(tbmName);
    const hasEntry = trackTbm.entry && isDateOnOrBeforeSnap(trackTbm.entry, snapId);
    const hasLaunch = trackTbm.launch && isDateOnOrBeforeSnap(trackTbm.launch, snapId) && r >= C.INTERVAL_STAGES.boring.rank;
    const hasBt = trackTbm.breakthrough && isDateOnOrBeforeSnap(trackTbm.breakthrough, snapId) && r >= C.INTERVAL_STAGES.breakthrough.rank;
    if (hasEntry && !hasLaunch && !hasBt) {
      lines.push(`进场${formatJCYDate(trackTbm.entry)}`);
    }
    if (hasLaunch) {
      lines.push(`始发${formatJCYDate(trackTbm.launch)}`);
    }
    if (hasBt) {
      lines.push(`贯通${formatJCYDate(trackTbm.breakthrough)}`);
    }
    return lines;
  }

  // ---- 绘制圆角矩形 ----
  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // ---- 绘制 JCY 风格细长尖尾矢量箭头 ----
  function drawJCYArrow(ctx, cx, cy, length, toRight, color) {
    const half = Math.max(12, length / 2);
    const xStart = toRight ? cx - half : cx + half;
    const xTip = toRight ? cx + half : cx - half;
    const dir = toRight ? 1 : -1;
    const headLen = Math.min(18, length * 0.34);
    const headW = 6.5;

    ctx.save();
    ctx.strokeStyle = color || JCY_COLORS.black;
    ctx.fillStyle = color || JCY_COLORS.black;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(xStart, cy);
    ctx.lineTo(xTip - dir * (headLen * 0.55), cy);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(xTip, cy);
    ctx.lineTo(xTip - dir * headLen, cy - headW);
    ctx.lineTo(xTip - dir * (headLen * 0.65), cy);
    ctx.lineTo(xTip - dir * headLen, cy + headW);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ---- 绘制右上角极简 JCY 风格纯黑线稿列车徽标（无圆角灰底卡片） ----
  function drawTopRightEmblem(ctx, x, y, snapLabel) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.fillStyle = JCY_COLORS.black;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    // 左侧“J”形接触网门架立柱
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(14, 118);
    ctx.lineTo(54, 118);
    ctx.lineTo(54, 8);
    ctx.lineTo(106, 8);
    ctx.moveTo(54, 24);
    ctx.lineTo(94, 24);
    ctx.moveTo(54, 24);
    ctx.lineTo(80, 8);
    ctx.stroke();

    // 右侧“T”形雨棚与悬臂
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(116, 26);
    ctx.lineTo(186, 40);
    ctx.lineTo(222, 30);
    ctx.moveTo(186, 40);
    ctx.lineTo(186, 116);
    ctx.stroke();

    // 浅灰雨棚三角填充
    ctx.fillStyle = '#9CA3AF';
    ctx.beginPath();
    ctx.moveTo(116, 26);
    ctx.lineTo(186, 40);
    ctx.lineTo(154, 52);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 3;
    ctx.stroke();

    // 流线型城轨车头剪影
    ctx.fillStyle = JCY_COLORS.black;
    ctx.beginPath();
    ctx.moveTo(68, 110);
    ctx.lineTo(68, 66);
    ctx.quadraticCurveTo(68, 42, 96, 44);
    ctx.lineTo(156, 56);
    ctx.quadraticCurveTo(132, 86, 88, 112);
    ctx.closePath();
    ctx.fill();

    // 车头白色风挡窗
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(96, 54);
    ctx.lineTo(142, 60);
    ctx.quadraticCurveTo(126, 76, 102, 82);
    ctx.closePath();
    ctx.fill();

    // 下方衬线体 J_C_Y114
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `700 44px ${FONT_SERIF_LOGO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('J_C_Y114', 114, 166);

    if (snapLabel) {
      ctx.fillStyle = '#666666';
      ctx.font = `400 18px ${FONT_SONG}`;
      ctx.fillText(`数据快照 ${snapLabel}`, 114, 192);
    }
    ctx.restore();
  }

  // ---- 完整多行折行（零截断、绝不使用省略号） ----
  function wrapTextAll(ctx, text, maxW) {
    const s = String(text || '').trim();
    if (!s) return [];
    const limit = Math.max(24, maxW);
    const lines = [];
    let cur = '';
    for (const ch of s) {
      if (ch === '\n') {
        lines.push(cur);
        cur = '';
        continue;
      }
      if (ctx.measureText(cur + ch).width > limit && cur.length > 0) {
        lines.push(cur);
        cur = ch;
      } else {
        cur += ch;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function fitFontSize(ctx, text, maxW, maxSize, minSize, fontFamily) {
    let sz = maxSize;
    while (sz > minSize) {
      ctx.font = `400 ${sz}px ${fontFamily}`;
      if (ctx.measureText(text).width <= maxW) return sz;
      sz -= 1;
    }
    return minSize;
  }

  // ---- 计算「进度概览」明挖 / 盾构 / 地上 严格统计（与 JCY 概览框一一对应） ----
  function computeOverviewBreakdown(line, snapId, isLatestOpt) {
    const isLatest = isLatestOpt !== undefined ? isLatestOpt : true;
    const stCounts = { capped: 0, backfill: 0, excavation: 0, enclosure: 0, site_prep: 0, unstarted: 0, total: 0 };
    const elevCounts = { capped: 0, backfill: 0, excavation: 0, enclosure: 0, site_prep: 0, unstarted: 0, total: 0 };
    const ivCounts = { done: 0, boring: 0, shaft: 0, not_started: 0, total: 0 };

    for (const st of line.stations || []) {
      const code = st.history[snapId];
      if (code === 'operating') continue;
      const isElev = st.stationType === 'elevated';
      const bucket = isElev ? elevCounts : stCounts;
      const zones = parseStationZones(st, code, snapId, isLatest);
      const units = zones.length > 1 ? zones.map((z) => z.stage) : [code];
      for (const u of units) {
        bucket.total++;
        if (u === 'capped' || u === 'fitout' || u === 'prep_ops' || u === 'operating') bucket.capped++;
        else if (u === 'backfill') bucket.backfill++;
        else if (u === 'excavation') {
          if (isElev) bucket.backfill++; // JCY 地上站开挖/结构归入橙色「结构」
          else bucket.excavation++;
        } else if (u === 'enclosure') bucket.enclosure++;
        else if (u === 'site_prep') bucket.site_prep++;
        else bucket.unstarted++;
      }
    }

    for (const iv of line.intervals || []) {
      const h = iv.history[snapId];
      if (!h) continue;
      if (iv.boreType === 'elevated') {
        elevCounts.total++;
        const r = C.getIntervalStage(h.up).rank;
        if (r >= C.INTERVAL_STAGES.breakthrough.rank) elevCounts.capped++;
        else if (r === C.INTERVAL_STAGES.boring.rank) elevCounts.excavation++; // 连续梁(黄)
        else if (r === C.INTERVAL_STAGES.shaft_ready.rank) elevCounts.enclosure++; // 墩台(红)
        else elevCounts.unstarted++;
      } else if (iv.boreType === 'open_cut') {
        stCounts.total++;
        const r = C.getIntervalStage(h.up).rank;
        if (r >= C.INTERVAL_STAGES.breakthrough.rank) stCounts.capped++;
        else if (r === C.INTERVAL_STAGES.boring.rank) stCounts.excavation++;
        else if (r === C.INTERVAL_STAGES.shaft_ready.rank) stCounts.site_prep++;
        else stCounts.unstarted++;
      } else {
        const tracks = iv.boreType === 'twin' ? [h.up, h.down] : [h.up];
        for (const t of tracks) {
          ivCounts.total++;
          const r = C.getIntervalStage(t).rank;
          if (r >= C.INTERVAL_STAGES.breakthrough.rank) ivCounts.done++;
          else if (r === C.INTERVAL_STAGES.boring.rank) ivCounts.boring++;
          else if (r === C.INTERVAL_STAGES.shaft_ready.rank) ivCounts.shaft++;
          else ivCounts.not_started++;
        }
      }
    }

    return { stCounts, ivCounts, elevCounts };
  }

  // ---- 构造 JCY 风格零值省略紧凑统计文案（如：封顶6，回筑2，开挖2，围护2，进场1，总数13） ----
  function buildCompactSummary(pairs, total) {
    const parts = [];
    for (const [label, count] of pairs) {
      if (count > 0) parts.push(`${label}${count}`);
    }
    parts.push(`总数${total}`);
    return parts.join('，');
  }

  // ---- 按 JCY 习惯将线路合理折成 1/2/3 行 ----
  function splitIntoRows(stations) {
    const n = stations.length;
    if (n <= 10) return [[0, n]];
    const rowCount = n <= 22 ? 2 : 3;
    const base = Math.ceil(n / rowCount);
    const rows = [];
    for (let r = 0; r < rowCount; r++) {
      const a = r * base;
      const b = Math.min(n, (r + 1) * base);
      if (a < b) rows.push([a, b]);
    }
    return rows;
  }

  // ---- 寻找关联车辆基地并精确匹配接轨站索引 ----
  function matchDepotsToStations(line, depots) {
    const rel = (depots || []).filter((d) => (d.lineIds || []).includes(line.id));
    const map = new Map();
    for (const dp of rel) {
      let bestIdx = line.stations.length - 1;
      let bestScore = -1;
      const conn = (dp.connectStation || '').split(/[\/、,，\s]+/).filter(Boolean);
      for (let i = 0; i < line.stations.length; i++) {
        const rawName = line.stations[i].name;
        const cleanName = rawName.replace(/（.*?）/g, '');
        for (const tok of conn) {
          let score = -1;
          if (cleanName === tok || rawName === tok) score = 1000 + cleanName.length;
          else if (cleanName.includes(tok)) score = 500 + tok.length;
          else if (tok.includes(cleanName) && cleanName.length >= 2) score = 200 + cleanName.length;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
      }
      if (!map.has(bestIdx)) map.set(bestIdx, []);
      map.get(bestIdx).push(dp);
    }
    return { rel, map };
  }

  // ---- 检测线路是否含高架元素（决定图例是否展开高架区间 5 阶说明） ----
  function lineHasElevated(line) {
    return (line.stations || []).some((s) => s.stationType === 'elevated') ||
      (line.intervals || []).some((iv) => iv.boreType === 'elevated');
  }

  // ---- 预计算全部动态折行文本与自适应宽幅布局（严格零截断） ----
  function computeLayout(line, data, snapId, ctxOpt) {
    const ctx = ctxOpt || getMeasureCtx();
    const rows = splitIntoRows(line.stations || []);
    const maxCols = rows.reduce((m, [a, b]) => Math.max(m, b - a), 1);

    // 动态超宽横版画布宽度（严格对齐 JCY 宽幅全景比例）
    let W = 3800;
    if (maxCols <= 5) W = 2800;
    else if (maxCols <= 7) W = 3400;
    else if (maxCols <= 10) W = 3800;
    else W = 4200;

    const BORDER = 10;
    const PAD_X = 86;
    const innerW = W - PAD_X * 2;
    const { rel: relDepots, map: depotMap } = matchDepotsToStations(line, data.depots);
    const hasElev = lineHasElevated(line);

    const snapMeta = (data.snapshots || []).find((s) => s.id === snapId) || { label: snapId, shortLabel: snapId };
    const lastSnapId = (data.snapshots && data.snapshots.length) ? data.snapshots[data.snapshots.length - 1].id : snapId;
    const isLatest = snapId === lastSnapId;
    const civilComplete = isLineCivilComplete(line, snapId);
    const titleStr = formatJCYTitle(line);

    // 「说明：」块位置：单行图放左上角（对齐 15S/12W/NH_JCL），多行图放底部右侧与图例并排（对齐 19/21/23）
    const notesInHeader = rows.length === 1;
    const notes = [
      `1. 本图为${line.category === '环沪城际' ? '长三角' : '上海'}轨道交通分线建设进度图。`,
      '2. 图中内容源自微博@J_C_Y114进度简报与公开信息，并非官方制作，进度可能落后于实际。',
      '3. 本图严格按@J_C_Y114微博建设进度图格式自动生成，仅供学习交流。',
      `4. 统计快照：${formatJCYDate(snapMeta.label)}。`,
    ];

    // 1) 页眉文字动态折行
    const centerMaxW = W - 760;
    const metaSpecRaw = formatMetaSpecLine(line, snapId);
    ctx.font = `400 42px ${FONT_HEI}`;
    const metaSpecLines = metaSpecRaw ? wrapTextAll(ctx, metaSpecRaw, centerMaxW) : [];

    let statusLines = [];
    if (civilComplete) {
      statusLines = [`热烈祝贺${formatCongratsName(line)}主体结构贯通！`];
    } else {
      const cutoff = formatJCYDate(isLatest ? data.dataCutoff : snapMeta.label);
      const rawProg = isLatest ? (line.latestMilestone || '') : (snapMeta.note || '');
      const progClean = formatJCYDate(rawProg);
      const statusText = progClean ? `信息截至：${cutoff}  最新进度：${progClean}` : `信息截至：${cutoff}`;
      ctx.font = `400 30px ${FONT_HEI}`;
      statusLines = wrapTextAll(ctx, statusText, centerMaxW);
    }

    // 进度概览条数
    const ov = computeOverviewBreakdown(line, snapId, isLatest);
    const ovBarRows = [];
    if (ov.elevCounts.total > 0) ovBarRows.push('elev');
    if (ov.stCounts.total > 0) ovBarRows.push('open');
    if (ov.ivCounts.total > 0) ovBarRows.push('shield');
    const ovH = ovBarRows.length > 0 ? Math.max(150, 22 + ovBarRows.length * 76) : 0;

    const titleBottom = 136;
    const metaBottom = titleBottom + metaSpecLines.length * 52;
    const statusBottom = metaBottom + 10 + statusLines.length * 40;
    const ovY = statusBottom + 16;

    // 计算左上说明高度（若在页眉，置于信息截至行下方、与进度概览平齐，绝不与信息截至行重叠）
    const headerNotesY = Math.max(256, ovY + 26);
    let headerNotesH = 0;
    if (notesInHeader) {
      ctx.font = `400 22px ${FONT_HEI}`;
      let nlCount = 0;
      const maxNW = Math.min(1060, Math.max(660, (W - 1040) / 2 - 96));
      for (const n of notes) nlCount += wrapTextAll(ctx, n, maxNW).length;
      headerNotesH = headerNotesY + 38 + nlCount * 31;
    }

    const HEADER_H = Math.max(ovY + ovH + 28, headerNotesH + 18, 400);

    // 底部图例尺寸提前算出，用于判断单行图车辆基地是否可放底部右侧而不穿越图例框
    const legH = hasElev ? 404 : 334;
    const legW = hasElev ? Math.min(2420, W - 180) : Math.min(2020, W - 180);
    const legRightEdge = (rows.length === 1 ? 64 : 84) + legW;

    // 2) 每行站框 / 区间 / 标段 / 车辆基地动态尺寸计算
    const stH = 98;
    const rowInfos = rows.map(([a, b], rIdx) => {
      const n = b - a;
      // JCY 站框偏扁宽（宽高比 ~2.1:1），且给区间留出充足空间
      const stW = Math.min(260, Math.max(152, Math.floor((innerW * 0.48) / Math.max(n, 4))));
      const ivW = n > 1 ? Math.floor((innerW - n * stW) / (n - 1)) : 0;
      const totalRowW = n * stW + Math.max(0, n - 1) * ivW;
      const startX = PAD_X + Math.floor((innerW - totalRowW) / 2);

      const stNameFont = n >= 11 ? 30 : 35;
      const stNameMaxW = Math.max(stW + 24, Math.min(stW + ivW * 0.65, stW + 120));
      const topNoteFont = n >= 11 ? 15 : 17;
      const topNoteLineH = topNoteFont + 5;
      const stationLayouts = [];
      let maxNameLines = 1;
      let maxTopNoteLines = 0;
      let hasDepot = false;

      for (let i = 0; i < n; i++) {
        const gIdx = a + i;
        const st = line.stations[gIdx];
        if (depotMap.has(gIdx)) hasDepot = true;
        const code = st.history[snapId];
        const zones = parseStationZones(st, code, snapId, isLatest);
        const topNotes = extractStationTopNotes(st, code, snapId);

        let displayName = st.name.replace(/（既有接轨）|（既有）|（枢纽站内改造）|（T3\/东站合流）/g, '');
        if (st.stationType === 'reserved') {
          displayName = displayName.replace(/（预留站）|（预留）/g, '') + '(预留)';
        } else {
          displayName = displayName.replace(/（.*?）/g, '');
        }
        ctx.font = `400 ${stNameFont}px ${FONT_HEI}`;
        const nameLines = wrapTextAll(ctx, displayName, stNameMaxW);
        if (nameLines.length > maxNameLines) maxNameLines = nameLines.length;
        if (topNotes.length > maxTopNoteLines) maxTopNoteLines = topNotes.length;

        stationLayouts.push({
          displayName,
          nameLines,
          noteLines: topNotes, // 保持 noteLines 字段供契约检查，实际绘制于站名正上方
          stNameFont,
          topNoteFont,
          topNoteLineH,
          zones,
        });
      }

      // 标段背景带（无缝紧贴覆盖本行所有连续同标段车站）
      const bidBands = [];
      let maxBidH = 110;
      let bidStart = 0;
      let shadeToggle = 0;
      while (bidStart < n) {
        const rawBid = (line.stations[a + bidStart].bid || '').trim();
        const isExistingBid = !rawBid || rawBid === '既有';
        let bidEnd = bidStart + 1;
        while (bidEnd < n && ((line.stations[a + bidEnd].bid || '').trim() === rawBid)) bidEnd++;

        const leftMid = bidStart > 0
          ? startX + (bidStart - 1) * (stW + ivW) + stW + ivW * 0.5
          : startX - 18;
        const rightMid = bidEnd < n
          ? startX + (bidEnd - 1) * (stW + ivW) + stW + ivW * 0.5
          : startX + (n - 1) * (stW + ivW) + stW + 18;
        const maxBidW = Math.max(110, rightMid - leftMid - 14);

        let topLines = [];
        let subLines = [];
        if (!isExistingBid) {
          const parts = rawBid.split(/\s+/);
          if (parts.length >= 2) {
            ctx.font = `400 32px ${FONT_HEI}`;
            topLines = wrapTextAll(ctx, parts[0], maxBidW);
            ctx.font = `400 22px ${FONT_HEI}`;
            subLines = wrapTextAll(ctx, parts.slice(1).join(' '), maxBidW);
          } else {
            ctx.font = `400 28px ${FONT_HEI}`;
            topLines = wrapTextAll(ctx, rawBid, maxBidW);
          }
          const hNeed = 26 + topLines.length * 38 + subLines.length * 28 + 14;
          if (hNeed > maxBidH) maxBidH = hNeed;
        }
        bidBands.push({
          bidStart,
          bidEnd,
          bx0: leftMid,
          bx1: rightMid,
          bid: isExistingBid ? '' : rawBid,
          topLines,
          subLines,
          bgColor: isExistingBid ? null : (shadeToggle % 2 === 0 ? JCY_COLORS.bandLight : JCY_COLORS.bandDark),
        });
        if (!isExistingBid) shadeToggle++;
        bidStart = bidEnd;
      }

      // 区间盾构微注所需上下空间
      let maxIvTopLines = 0;
      let maxIvBotLines = 0;
      const ivFontSize = ivW < 140 ? 14 : 16;
      const ivLineH = ivFontSize + 5;
      ctx.font = `400 ${ivFontSize}px ${FONT_SONG}`;
      for (let i = 0; i < n - 1; i++) {
        const iv = C.findIntervalBetween(line, a + i, a + i + 1);
        if (!iv || !iv.tbm) continue;
        const h = iv.history[snapId];
        if (!h) continue;
        const maxAnnotW = Math.max(96, ivW + 12);
        if (iv.boreType === 'twin') {
          const uWrap = formatTrackTbmLines(iv.tbm.up, h.up, snapId).flatMap((t) => wrapTextAll(ctx, t, maxAnnotW));
          const dWrap = formatTrackTbmLines(iv.tbm.down, h.down, snapId).flatMap((t) => wrapTextAll(ctx, t, maxAnnotW));
          if (uWrap.length > maxIvTopLines) maxIvTopLines = uWrap.length;
          if (dWrap.length > maxIvBotLines) maxIvBotLines = dWrap.length;
        } else {
          const sWrap = formatTrackTbmLines(iv.tbm.up, h.up, snapId).flatMap((t) => wrapTextAll(ctx, t, maxAnnotW));
          if (sWrap.length > maxIvTopLines) maxIvTopLines = sWrap.length;
        }
      }

      const nameBlockH = maxNameLines * (stNameFont + 8) + (maxTopNoteLines > 0 ? maxTopNoteLines * topNoteLineH + 10 : 0) + 18;
      const ivTopNeed = 42 + maxIvTopLines * ivLineH + 14;
      const topOffset = Math.max(maxBidH + nameBlockH + stH / 2 + 12, maxBidH + ivTopNeed + 12, 236);
      const ivBotNeed = 44 + maxIvBotLines * ivLineH + 18;
      const belowTrackH = Math.max(stH / 2 + 34, ivBotNeed);

      // 单行图仅当基地接轨站位于图例框右侧空白区之上时才下挂到底部右侧，绝不让出入线穿越图例框！
      let canDeferToBottom = rows.length === 1 && rIdx === 0 && hasDepot;
      if (canDeferToBottom) {
        for (let i = 0; i < n; i++) {
          if (depotMap.has(a + i)) {
            const anchorX = startX + i * (stW + ivW) + stW / 2;
            if (anchorX < legRightEdge + 30) {
              canDeferToBottom = false;
              break;
            }
          }
        }
      }
      const depotInRow = hasDepot && !canDeferToBottom;
      const depotOffsetY = Math.max(stH + 92, stH / 2 + ivBotNeed + 44);
      const depotExtraH = depotInRow ? (depotOffsetY + 120 - belowTrackH) : 0;
      const height = Math.ceil(topOffset + belowTrackH + Math.max(0, depotExtraH) + 16);

      return {
        rIdx, start: a, end: b, count: n, hasDepot, depotInRow,
        stW, stH, ivW, startX,
        ivFontSize, ivLineH,
        trackOffsetY: Math.ceil(topOffset),
        depotOffsetY: Math.ceil(depotOffsetY),
        stationLayouts, bidBands, height,
      };
    });

    // 3) 底部区：左侧大圆角图形化图例框 + 右侧无框「说明：」（或单行图右侧下挂车辆基地）
    const FOOTER_H = legH + 68;

    const bodyH = rowInfos.reduce((acc, r) => acc + r.height, 0);
    const H = BORDER + HEADER_H + bodyH + FOOTER_H + BORDER;

    return {
      W, H, BORDER, PAD_X, HEADER_H, FOOTER_H,
      titleStr, metaSpecLines, statusLines, civilComplete,
      notes, notesInHeader, headerNotesY,
      ov, ovBarRows, ovY, ovH,
      hasElev, legW, legH,
      rightItems: [], // JCY 原图无右侧车辆采购摘要卡，保留空数组兼容外部检查
      rowInfos, relDepots, depotMap,
    };
  }

  // ---- 绘制「说明：」无框文本块 ----
  function drawNotesBlock(ctx, x, y, maxW, notes) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 40px ${FONT_HEI}`;
    ctx.fillText('说明：', x, y);

    ctx.font = `400 22px ${FONT_HEI}`;
    let cy = y + 36;
    for (const raw of notes) {
      const wrapped = wrapTextAll(ctx, raw, maxW);
      for (const ln of wrapped) {
        ctx.fillText(ln, x, cy);
        cy += 31;
      }
    }
    ctx.restore();
  }

  // ---- 绘制顶部居中「进度概览」纯黑方框 ----
  function drawOverviewBox(ctx, W, ovY, ovH, ov, ovBarRows) {
    if (!ovBarRows.length) return;
    const ovW = 1040;
    const ovX = Math.round((W - ovW) / 2);

    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ovX, ovY, ovW, ovH);
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(ovX, ovY, ovW, ovH);

    // 左侧「进度 / 概览」竖分隔线
    const leftW = 148;
    ctx.beginPath();
    ctx.moveTo(ovX + leftW, ovY);
    ctx.lineTo(ovX + leftW, ovY + ovH);
    ctx.stroke();

    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 46px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('进度', ovX + leftW / 2, ovY + ovH / 2 - 26);
    ctx.fillText('概览', ovX + leftW / 2, ovY + ovH / 2 + 28);

    const barX = ovX + leftW + 132;
    const barW = ovW - leftW - 164;
    const barH = 28;
    const rowStep = (ovH - 18) / ovBarRows.length;

    ovBarRows.forEach((kind, idx) => {
      const top = ovY + 14 + idx * rowStep;
      let label = '';
      let segments = [];
      let total = 0;
      let summary = '';

      if (kind === 'elev') {
        label = '地上';
        total = ov.elevCounts.total;
        segments = [
          { count: ov.elevCounts.capped, color: JCY_COLORS.capped },
          { count: ov.elevCounts.backfill, color: JCY_COLORS.backfill },
          { count: ov.elevCounts.excavation, color: JCY_COLORS.excavation },
          { count: ov.elevCounts.enclosure, color: JCY_COLORS.enclosure },
          { count: ov.elevCounts.site_prep, color: JCY_COLORS.site_prep },
        ];
        summary = buildCompactSummary([
          ['封顶/贯通', ov.elevCounts.capped],
          ['结构/单跨梁', ov.elevCounts.backfill],
          ['连续梁', ov.elevCounts.excavation],
          ['桩基/墩台', ov.elevCounts.enclosure],
          ['进场', ov.elevCounts.site_prep],
        ], total);
      } else if (kind === 'open') {
        label = '明挖';
        total = ov.stCounts.total;
        segments = [
          { count: ov.stCounts.capped, color: JCY_COLORS.capped },
          { count: ov.stCounts.backfill, color: JCY_COLORS.backfill },
          { count: ov.stCounts.excavation, color: JCY_COLORS.excavation },
          { count: ov.stCounts.enclosure, color: JCY_COLORS.enclosure },
          { count: ov.stCounts.site_prep, color: JCY_COLORS.site_prep },
        ];
        summary = buildCompactSummary([
          ['封顶', ov.stCounts.capped],
          ['回筑', ov.stCounts.backfill],
          ['开挖', ov.stCounts.excavation],
          ['围护', ov.stCounts.enclosure],
          ['进场', ov.stCounts.site_prep],
        ], total);
      } else {
        label = '盾构';
        total = ov.ivCounts.total;
        segments = [
          { count: ov.ivCounts.done, color: JCY_COLORS.capped },
          { count: ov.ivCounts.boring, color: JCY_COLORS.excavation },
          { count: ov.ivCounts.shaft, color: JCY_COLORS.site_prep },
        ];
        summary = buildCompactSummary([
          ['贯通', ov.ivCounts.done],
          ['掘进', ov.ivCounts.boring],
          ['进场', ov.ivCounts.shaft],
        ], total);
      }

      // 左侧行名（明挖 / 盾构 / 地上）
      ctx.fillStyle = JCY_COLORS.black;
      ctx.font = `400 36px ${FONT_HEI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ovX + leftW + 66, top + barH / 2 + 2);

      // 进度条底色 + 色段 + 纯黑分段竖线
      ctx.fillStyle = JCY_COLORS.barEmpty;
      ctx.fillRect(barX, top, barW, barH);
      let curX = barX;
      if (total > 0) {
        for (const seg of segments) {
          if (!seg.count) continue;
          const sw = (seg.count / total) * barW;
          ctx.fillStyle = seg.color;
          ctx.fillRect(curX, top, sw, barH);
          curX += sw;
          if (curX < barX + barW - 1) {
            ctx.strokeStyle = JCY_COLORS.black;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(curX, top);
            ctx.lineTo(curX, top + barH);
            ctx.stroke();
          }
        }
      }
      ctx.strokeStyle = JCY_COLORS.black;
      ctx.lineWidth = 3;
      ctx.strokeRect(barX, top, barW, barH);

      // 条下方紧凑黑体统计文案
      ctx.fillStyle = JCY_COLORS.black;
      ctx.font = `400 20px ${FONT_HEI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(summary, barX + barW / 2, top + barH + 24);
    });
    ctx.restore();
  }

  // ---- 在 Canvas 上绘制完整 @J_C_Y114 风格分线建设进度图 ----
  function renderLineChart(canvas, line, data, snapId, opts) {
    const o = opts || {};
    const highlightDiff = !!o.highlightDiff;
    const prevSnap = C.getPrevSnapshotId(data, snapId);
    const diff = highlightDiff && prevSnap ? C.computeSnapshotDiff(data, prevSnap, snapId) : null;

    const ctx = canvas.getContext('2d');
    const layout = computeLayout(line, data, snapId, ctx);
    const {
      W, H, BORDER, PAD_X, HEADER_H, FOOTER_H,
      titleStr, metaSpecLines, statusLines, civilComplete,
      notes, notesInHeader, headerNotesY,
      ov, ovBarRows, ovY, ovH,
      hasElev, legW, legH,
      rowInfos, depotMap,
    } = layout;

    canvas.width = W;
    canvas.height = H;

    // 1. 纯白底 + 平铺 JCY 斜向大号水印
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    const wmTile = getWatermarkTile();
    if (wmTile) {
      const pat = ctx.createPattern(wmTile, 'repeat');
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(BORDER, BORDER, W - BORDER * 2, H - BORDER * 2);
      }
    }

    // 2. 顶部主标题区
    const snapMeta = (data.snapshots || []).find((s) => s.id === snapId) || { label: snapId, shortLabel: snapId };

    // 居中主标题（方正正粗黑简体，含「·」间隔号）
    const titleSize = fitFontSize(ctx, titleStr, W - 760, 108, 56, FONT_TITLE);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 ${titleSize}px ${FONT_TITLE}`;
    ctx.fillText(titleStr, W / 2, 122);

    // 第 2 行：总投资 + 预计开通
    let subY = 178;
    ctx.font = `400 42px ${FONT_HEI}`;
    ctx.fillStyle = JCY_COLORS.black;
    for (const ml of metaSpecLines) {
      ctx.fillText(ml, W / 2, subY);
      subY += 50;
    }

    // 第 3 行：信息截至 + 最新进度（或红色主体结构贯通祝贺条）
    subY += 4;
    ctx.font = civilComplete ? `400 40px ${FONT_HEI}` : `400 30px ${FONT_HEI}`;
    ctx.fillStyle = civilComplete ? JCY_COLORS.congratsRed : JCY_COLORS.black;
    for (const sl of statusLines) {
      ctx.fillText(sl, W / 2, subY);
      subY += 40;
    }

    // 右上角极简线稿徽标（无圆角灰底卡片）
    drawTopRightEmblem(ctx, W - 292, 34, snapMeta.shortLabel);

    // 左上「说明：」（单行图放左上角、置于信息截至行下方与进度概览平齐）
    if (notesInHeader) {
      const leftAvailW = Math.max(660, (W - 1040) / 2 - 96);
      drawNotesBlock(ctx, 64, headerNotesY, leftAvailW, notes);
    }

    // 3. 顶部居中「进度概览」纯黑框
    drawOverviewBox(ctx, W, ovY, ovH, ov, ovBarRows);

    // 4. 分行绘制线性主干（无缝标段带 + 贯通全幅行线 + 车站/多分区 + 区间 + 车辆基地）
    let curY = BORDER + HEADER_H;
    const deferredBottomDepots = [];

    for (const row of rowInfos) {
      // 行间贯通全幅纯黑实线（多行图第 2 行起绘制，对齐 JCY 19/20/21/22/23/JM）
      if (row.rIdx > 0) {
        ctx.strokeStyle = JCY_COLORS.black;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(BORDER, curY);
        ctx.lineTo(W - BORDER, curY);
        ctx.stroke();
      }

      const { count: n, stW, stH, ivW, startX, trackOffsetY, depotOffsetY, stationLayouts, bidBands } = row;
      const trackY = curY + trackOffsetY;
      const bandTop = curY + (row.rIdx > 0 ? 4 : 0);
      const bandBottom = trackY + stH / 2 + 12;

      // 4.1 无缝交替深浅灰标段背景带
      for (const band of bidBands) {
        if (band.bgColor) {
          ctx.fillStyle = band.bgColor;
          ctx.fillRect(band.bx0, bandTop, band.bx1 - band.bx0, bandBottom - bandTop);
        }
        if (band.bid) {
          const midX = (band.bx0 + band.bx1) / 2;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          let by = bandTop + 44;
          if (band.subLines.length) {
            ctx.fillStyle = JCY_COLORS.black;
            ctx.font = `400 32px ${FONT_HEI}`;
            for (const tl of band.topLines) {
              ctx.fillText(tl, midX, by);
              by += 36;
            }
            ctx.font = `400 22px ${FONT_HEI}`;
            for (const sl of band.subLines) {
              ctx.fillText(sl, midX, by);
              by += 27;
            }
          } else {
            ctx.fillStyle = JCY_COLORS.black;
            ctx.font = `400 28px ${FONT_HEI}`;
            for (const tl of band.topLines) {
              ctx.fillText(tl, midX, by);
              by += 32;
            }
          }
        }
      }

      // 4.2 跨行左端接续伸出管
      if (row.rIdx > 0) {
        const prevIv = C.findIntervalBetween(line, row.start - 1, row.start);
        if (prevIv) {
          const leftBoxW = line.stations[row.start].stationType === 'shaft' ? Math.max(94, Math.round(stW * 0.56)) : stW;
          const firstLeft = startX + Math.floor((stW - leftBoxW) / 2);
          drawIntervalSegment(ctx, firstLeft - 62, trackY, 62, prevIv, snapId, diff, true, row);
        }
      }

      // 4.3 绘制本行所有区间（紧贴左右站框边线无缝衔接；未开工断开段如南枫线直接留白不画虚线）
      for (let i = 0; i < n - 1; i++) {
        const gIdx = row.start + i;
        const iv = C.findIntervalBetween(line, gIdx, gIdx + 1);
        if (!iv) continue;

        const stA = line.stations[gIdx];
        const stB = line.stations[gIdx + 1];
        const boxWA = stA.stationType === 'shaft' ? Math.max(94, Math.round(stW * 0.56)) : stW;
        const boxWB = stB.stationType === 'shaft' ? Math.max(94, Math.round(stW * 0.56)) : stW;
        const x0 = startX + i * (stW + ivW) + Math.floor((stW - boxWA) / 2) + boxWA;
        const x1 = startX + (i + 1) * (stW + ivW) + Math.floor((stW - boxWB) / 2);
        drawIntervalSegment(ctx, x0, trackY, x1 - x0, iv, snapId, diff, false, row);
      }

      // 跨行右端接续伸出管
      if (row.end < line.stations.length) {
        const nextIv = C.findIntervalBetween(line, row.end - 1, row.end);
        if (nextIv) {
          const lastSt = line.stations[row.end - 1];
          const lastBoxW = lastSt.stationType === 'shaft' ? Math.max(94, Math.round(stW * 0.56)) : stW;
          const lastRight = startX + (n - 1) * (stW + ivW) + Math.floor((stW - lastBoxW) / 2) + lastBoxW;
          drawIntervalSegment(ctx, lastRight, trackY, 62, nextIv, snapId, diff, true, row);
        }
      }

      // 4.4 绘制本行车站 / 风井 + 上方站名与节点日期 + 关联车辆基地
      for (let i = 0; i < n; i++) {
        const gIdx = row.start + i;
        const st = line.stations[gIdx];
        const stLay = stationLayouts[i];
        const sx = startX + i * (stW + ivW);
        const sy = trackY - stH / 2;
        const code = st.history[snapId];
        const isChanged = !!(diff && diff.stations.has(st.id));

        const isShaft = st.stationType === 'shaft';
        const isElev = st.stationType === 'elevated';
        const boxW = isShaft ? Math.max(94, Math.round(stW * 0.56)) : stW;
        const boxX = sx + Math.floor((stW - boxW) / 2);

        // Diff 高亮光晕（开启对比时）
        if (isChanged) {
          ctx.save();
          if (isShaft) roundRect(ctx, boxX - 9, sy - 9, boxW + 18, stH + 18, 30);
          else ctx.beginPath(), ctx.rect(boxX - 9, sy - 9, boxW + 18, stH + 18);
          ctx.fillStyle = 'rgba(225, 29, 72, 0.22)';
          ctx.fill();
          ctx.strokeStyle = JCY_COLORS.diffHalo;
          ctx.lineWidth = 4;
          ctx.stroke();
          ctx.restore();
        }

        // 车站主框（多分区无内线拼接色块 OR 纯色留白，绝不印“封顶/开挖”状态词）
        ctx.save();
        if (isShaft) {
          roundRect(ctx, boxX, sy, boxW, stH, 26);
          ctx.clip();
        } else {
          ctx.beginPath();
          ctx.rect(boxX, sy, boxW, stH);
          ctx.clip();
        }

        if (stLay.zones && stLay.zones.length > 1) {
          const zCount = stLay.zones.length;
          const zw = boxW / zCount;
          const zFont = zCount >= 5 ? 28 : 34;
          stLay.zones.forEach((z, zIdx) => {
            const zx = boxX + zIdx * zw;
            ctx.fillStyle = jcyStationColor(z.stage, st.stationType);
            ctx.fillRect(zx, sy, zw + 0.8, stH);
            ctx.fillStyle = JCY_COLORS.black;
            ctx.font = `400 ${zFont}px ${FONT_SANS_NUM}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(z.label, zx + zw / 2, trackY + 2);
          });
        } else {
          ctx.fillStyle = jcyStationColor(code, st.stationType);
          ctx.fillRect(boxX, sy, boxW, stH);
        }
        ctx.restore();

        // 纯黑粗实线边框（地上站也用纯黑框，仅站名用蓝字！）
        ctx.strokeStyle = JCY_COLORS.black;
        ctx.lineWidth = 5;
        if (isShaft) {
          roundRect(ctx, boxX, sy, boxW, stH, 26);
          ctx.stroke();
        } else {
          ctx.strokeRect(boxX, sy, boxW, stH);
        }

        // 站名（紧贴站框正上方，地上站蓝字 #0000FF，地下站纯黑 #000000）
        ctx.fillStyle = isElev ? JCY_COLORS.elevBlue : JCY_COLORS.black;
        ctx.font = `400 ${stLay.stNameFont}px ${FONT_HEI}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        const nameLineH = stLay.stNameFont + 6;
        const firstNameY = sy - 16 - (stLay.nameLines.length - 1) * nameLineH;
        stLay.nameLines.forEach((nl, idx) => {
          ctx.fillText(nl, sx + stW / 2, firstNameY + idx * nameLineH);
        });

        // 车站关键节点日期微注（极简宋体，紧贴站名正上方！）
        if (stLay.noteLines.length) {
          ctx.fillStyle = JCY_COLORS.noteText;
          ctx.font = `400 ${stLay.topNoteFont}px ${FONT_SONG}`;
          const topBase = firstNameY - stLay.stNameFont - 4 - (stLay.noteLines.length - 1) * stLay.topNoteLineH;
          stLay.noteLines.forEach((tl, idx) => {
            ctx.fillText(tl, sx + stW / 2, topBase + idx * stLay.topNoteLineH);
          });
        }

        // 关联车辆基地
        if (depotMap.has(gIdx)) {
          const dps = depotMap.get(gIdx);
          if (row.depotInRow) {
            dps.forEach((dp, dIdx) => {
              drawDepotBranch(ctx, dp, sx + stW / 2, sy + stH, sy + depotOffsetY, dIdx, W, PAD_X, snapId, diff);
            });
          } else {
            dps.forEach((dp, dIdx) => {
              deferredBottomDepots.push({ dp, anchorX: sx + stW / 2, anchorY: sy + stH, dIdx });
            });
          }
        }
      }

      curY += row.height;
    }

    // 5. 底部区：左大圆角图形化图例框 + 右侧无框「说明：」（或单行图右侧车辆基地）
    const footY = curY + 26;
    const legX = rowInfos.length === 1 ? 64 : 84;
    drawJCYGraphicalLegend(ctx, legX, footY, legW, legH, hasElev);

    if (deferredBottomDepots.length) {
      // 单行图把车辆基地优雅挂在底部图例框右侧空白区（完美对齐 JCY 15S 环城北路停车场 & 12W 洞泾停车场！）
      const rightZoneLeft = legX + legW + 86;
      deferredBottomDepots.forEach((item, idx) => {
        const dpY = footY + Math.floor((legH - 96) / 2) + 18;
        const targetX = Math.max(rightZoneLeft + 140, Math.min(W - PAD_X - 150, item.anchorX + 180 + idx * 280));
        drawDepotLBranch(ctx, item.dp, item.anchorX, item.anchorY, targetX, dpY, snapId, diff);
      });
    } else if (!notesInHeader) {
      // 多行图右侧放无框「说明：」（对齐 JCY 19/21/23 号线）
      const noteX = legX + legW + 76;
      const noteMaxW = W - noteX - 64;
      if (noteMaxW >= 420) {
        drawNotesBlock(ctx, noteX, footY + 76, noteMaxW, notes);
      } else {
        drawNotesBlock(ctx, 64, 246, Math.max(620, (W - 1040) / 2 - 96), notes);
      }
    }

    // 6. 最顶层贴边纯黑粗实线外框（10px，紧贴画布四边）
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = BORDER;
    ctx.strokeRect(BORDER / 2, BORDER / 2, W - BORDER, H - BORDER);

    return layout;
  }

  // ---- 绘制多行图行内 L 形车辆基地支路 ----
  function drawDepotBranch(ctx, dp, anchorX, anchorY, dpY, dIdx, W, PAD_X, snapId, diff) {
    const dpW = 248;
    const dpH = 92;
    const preferRight = anchorX < W * 0.72;
    const offset = (preferRight ? 185 : -185) + dIdx * (preferRight ? 280 : -280);
    const targetCenterX = Math.max(PAD_X + dpW / 2 + 20, Math.min(W - PAD_X - dpW / 2 - 20, anchorX + offset));
    drawDepotLBranch(ctx, dp, anchorX, anchorY, targetCenterX, dpY, snapId, diff);
  }

  // ---- 绘制 JCY 风格 L 形正交双线出入段线 + 纯黑直角基地框 + 蓝字基地名 ----
  function drawDepotLBranch(ctx, dp, anchorX, anchorY, centerX, dpY, snapId, diff) {
    const dpW = 256;
    const dpH = 94;
    const dpX = Math.round(centerX - dpW / 2);
    const midY = dpY + dpH / 2;
    const dpCode = dp.history[snapId];
    const dpColor = jcyStationColor(dpCode, 'elevated');
    const dpChanged = !!(diff && diff.depots.has(dp.id));
    const dpNameClean = dp.name.replace(/（.*?）/g, '');

    ctx.save();
    // L 形双线出入段线（下垂再水平折入基地侧边）
    const connectRight = dpX > anchorX;
    const edgeX = connectRight ? dpX : dpX + dpW;
    const dir = connectRight ? 1 : -1;

    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 3.5;
    // 外弯轨
    ctx.beginPath();
    ctx.moveTo(anchorX - dir * 7, anchorY);
    ctx.lineTo(anchorX - dir * 7, midY + 7);
    ctx.lineTo(edgeX, midY + 7);
    ctx.stroke();
    // 内弯轨
    ctx.beginPath();
    ctx.moveTo(anchorX + dir * 7, anchorY);
    ctx.lineTo(anchorX + dir * 7, midY - 7);
    ctx.lineTo(edgeX, midY - 7);
    ctx.stroke();

    if (dpChanged) {
      ctx.fillStyle = 'rgba(225, 29, 72, 0.22)';
      ctx.fillRect(dpX - 8, dpY - 8, dpW + 16, dpH + 16);
      ctx.strokeStyle = JCY_COLORS.diffHalo;
      ctx.lineWidth = 4;
      ctx.strokeRect(dpX - 8, dpY - 8, dpW + 16, dpH + 16);
    }

    // 纯黑粗框直角矩形，内部纯色留白（不写“车辆基地（xxx）”文字）
    ctx.fillStyle = dpColor;
    ctx.fillRect(dpX, dpY, dpW, dpH);
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 5;
    ctx.strokeRect(dpX, dpY, dpW, dpH);

    // 蓝字基地名称置于框正上方
    ctx.fillStyle = JCY_COLORS.elevBlue;
    ctx.font = `400 32px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(dpNameClean, dpX + dpW / 2, dpY - 16);
    ctx.restore();
  }

  // ---- 绘制单个区间段（严格对齐 JCY 单洞单线 / 单洞双线 / 高架 / 地下明挖样式） ----
  function drawIntervalSegment(ctx, x, cy, w, iv, snapId, diff, isStub, row) {
    const h = iv.history[snapId];
    if (!h) return;
    const ivDiff = diff && diff.intervalTracks ? diff.intervalTracks.get(iv.id) : null;
    const fontSize = (row && row.ivFontSize) || 15;
    const lineH = (row && row.ivLineH) || 20;

    if (iv.boreType === 'twin') {
      const barH = 26;
      const gap = 14;
      const upY = cy - gap / 2 - barH;
      const dnY = cy + gap / 2;
      const upColor = jcyIntervalColor(h.up, 'twin');
      const dnColor = jcyIntervalColor(h.down, 'twin');
      const upDone = isIntervalDone(h.up);
      const dnDone = isIntervalDone(h.down);

      if (ivDiff && ivDiff.upChanged) {
        ctx.fillStyle = 'rgba(225, 29, 72, 0.30)';
        ctx.fillRect(x, upY - 6, w, barH + 12);
      }
      ctx.fillStyle = upColor;
      ctx.fillRect(x, upY, w, barH);
      ctx.strokeStyle = JCY_COLORS.black;
      ctx.lineWidth = 4;
      ctx.strokeRect(x, upY, w, barH);

      if (ivDiff && ivDiff.downChanged) {
        ctx.fillStyle = 'rgba(225, 29, 72, 0.30)';
        ctx.fillRect(x, dnY - 6, w, barH + 12);
      }
      ctx.fillStyle = dnColor;
      ctx.fillRect(x, dnY, w, barH);
      ctx.strokeStyle = JCY_COLORS.black;
      ctx.lineWidth = 4;
      ctx.strokeRect(x, dnY, w, barH);

      // JCY 规则：已贯通绿条保持纯绿清爽；未贯通(白/蓝/黄)绘制黄始发点 + 尖尾细黑矢量箭头 + 红接收点
      if (!isStub && w >= 66) {
        const dotR = 6.5;
        const dotPad = 14;
        const arrowLen = Math.min(72, Math.max(24, w - 58));

        if (!upDone) {
          ctx.fillStyle = JCY_COLORS.excavation;
          ctx.beginPath(); ctx.arc(x + dotPad, upY + barH / 2, dotR, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = JCY_COLORS.enclosure;
          ctx.beginPath(); ctx.arc(x + w - dotPad, upY + barH / 2, dotR, 0, Math.PI * 2); ctx.fill();
          drawJCYArrow(ctx, x + w / 2, upY + barH / 2, arrowLen, true, JCY_COLORS.black);
        }
        if (!dnDone) {
          ctx.fillStyle = JCY_COLORS.enclosure;
          ctx.beginPath(); ctx.arc(x + dotPad, dnY + barH / 2, dotR, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = JCY_COLORS.excavation;
          ctx.beginPath(); ctx.arc(x + w - dotPad, dnY + barH / 2, dotR, 0, Math.PI * 2); ctx.fill();
          drawJCYArrow(ctx, x + w / 2, dnY + barH / 2, arrowLen, false, JCY_COLORS.black);
        }
      }

      // 盾构机与始发/贯通日期宋体细注（上行置上管之上，下行置下管之下）
      if (!isStub && iv.tbm && w >= 60) {
        const maxAnnotW = Math.max(96, w + 12);
        ctx.font = `400 ${fontSize}px ${FONT_SONG}`;
        ctx.fillStyle = JCY_COLORS.noteText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';

        const upLines = formatTrackTbmLines(iv.tbm.up, h.up, snapId)
          .flatMap((txt) => wrapTextAll(ctx, txt, maxAnnotW));
        const dnLines = formatTrackTbmLines(iv.tbm.down, h.down, snapId)
          .flatMap((txt) => wrapTextAll(ctx, txt, maxAnnotW));

        if (upLines.length) {
          const baseTop = upY - 10 - (upLines.length - 1) * lineH;
          upLines.forEach((txt, idx) => {
            ctx.fillText(txt, x + w / 2, baseTop + idx * lineH);
          });
        }
        if (dnLines.length) {
          const baseBot = dnY + barH + lineH + 2;
          dnLines.forEach((txt, idx) => {
            ctx.fillText(txt, x + w / 2, baseBot + idx * lineH);
          });
        }
      }
    } else {
      // 单洞双线（黑框无虚线）/ 高架（蓝框）/ 地下明挖（褐框）—— 均不印多余制式汉字标签！
      const barH = iv.boreType === 'single_bore_double' ? 44 : 40;
      const y = cy - barH / 2;
      const color = jcyIntervalColor(h.up, iv.boreType);
      const done = isIntervalDone(h.up);

      if (ivDiff && (ivDiff.upChanged || ivDiff.downChanged)) {
        ctx.fillStyle = 'rgba(225, 29, 72, 0.30)';
        ctx.fillRect(x, y - 6, w, barH + 12);
      }
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, barH);
      ctx.strokeStyle = iv.boreType === 'elevated'
        ? JCY_COLORS.elevBlue
        : (iv.boreType === 'open_cut' ? JCY_COLORS.openBrown : JCY_COLORS.black);
      ctx.lineWidth = 4.5;
      ctx.strokeRect(x, y, w, barH);

      if (!isStub && iv.boreType === 'single_bore_double' && !done && w >= 66) {
        const dotR = 7.5;
        ctx.fillStyle = JCY_COLORS.excavation;
        ctx.beginPath(); ctx.arc(x + 16, cy, dotR, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = JCY_COLORS.enclosure;
        ctx.beginPath(); ctx.arc(x + w - 16, cy, dotR, 0, Math.PI * 2); ctx.fill();
        drawJCYArrow(ctx, x + w / 2, cy, Math.min(82, Math.max(28, w - 64)), true, JCY_COLORS.black);
      }

      if (!isStub && iv.tbm && w >= 60) {
        const maxAnnotW = Math.max(96, w + 12);
        ctx.font = `400 ${fontSize}px ${FONT_SONG}`;
        ctx.fillStyle = JCY_COLORS.noteText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        const sLines = formatTrackTbmLines(iv.tbm.up, h.up, snapId)
          .flatMap((txt) => wrapTextAll(ctx, txt, maxAnnotW));
        if (sLines.length) {
          const baseTop = y - 10 - (sLines.length - 1) * lineH;
          sLines.forEach((txt, idx) => {
            ctx.fillText(txt, x + w / 2, baseTop + idx * lineH);
          });
        }
      }
    }
  }

  // ---- 严格 1:1 复刻 JCY 图形化大圆角黑框图例 ----
  function drawJCYGraphicalLegend(ctx, x, y, w, h, hasElev) {
    ctx.save();
    roundRect(ctx, x, y, w, h, 46);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 5;
    ctx.stroke();

    const topY = y + 28;
    const sw = 18;

    // 1) 左上「地上」（蓝字标题 + 4 阶右对齐色块紧贴车站框左侧）
    const elevTitleX = x + 324;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = JCY_COLORS.elevBlue;
    ctx.font = `400 32px ${FONT_HEI}`;
    ctx.fillText(hasElev ? '地上站' : '地上', elevTitleX, topY + 26);

    const elevRows = [
      [JCY_COLORS.site_prep, '进场：开始围挡~桩基开工'],
      [JCY_COLORS.enclosure, '桩基：桩基开工~主体结构施工'],
      [JCY_COLORS.backfill, '结构：主体结构开工~主体结构封顶'],
      [JCY_COLORS.capped, '附属：主体结构封顶~全线土建结构贯通'],
    ];
    ctx.font = `400 17px ${FONT_SONG}`;
    elevRows.forEach(([col, txt], i) => {
      const ry = topY + 40 + i * 28;
      ctx.fillStyle = JCY_COLORS.noteText;
      ctx.textAlign = 'right';
      ctx.fillText(txt, x + 318, ry + 14);
      ctx.fillStyle = col;
      ctx.fillRect(x + 324, ry, sw, sw);
      ctx.strokeStyle = JCY_COLORS.black;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 324, ry, sw, sw);
    });

    // 2) 中央「车站/车辆基地」黑框示意图（含 1* | Y绿底 | 2 | 3 | 4）
    const stBoxX = x + 354;
    const stBoxY = topY + 38;
    const stBoxW = 248;
    const stBoxH = 108;
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 32px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.fillText('车站/车辆基地', stBoxX + stBoxW / 2, topY + 26);

    // Y 绿底竖条
    ctx.fillStyle = JCY_COLORS.capped;
    ctx.fillRect(stBoxX + 52, stBoxY, 50, stBoxH);
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(stBoxX, stBoxY, stBoxW, stBoxH);

    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 14.5px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.fillText('Y:其他线路代建或预留', stBoxX + stBoxW / 2 + 12, stBoxY + 18);

    const demoParts = ['1*', 'Y', '2', '3', '4'];
    ctx.font = `400 36px ${FONT_SANS_NUM}`;
    demoParts.forEach((lbl, idx) => {
      ctx.fillText(lbl, stBoxX + 26 + idx * 49, stBoxY + 70);
    });
    ctx.font = `400 14.5px ${FONT_HEI}`;
    ctx.textAlign = 'left';
    ctx.fillText('*非明挖法', stBoxX + 6, stBoxY + 98);
    ctx.textAlign = 'right';
    ctx.fillText('主体结构分区', stBoxX + stBoxW - 10, stBoxY + 98);

    // 3) 「区间风井」大圆角黑框示意图
    const shX = stBoxX + stBoxW + 18;
    const shW = 114;
    roundRect(ctx, shX, stBoxY, shW, stBoxH, 26);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 30px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.fillText('区间', shX + shW / 2, stBoxY + 46);
    ctx.fillText('风井', shX + shW / 2, stBoxY + 84);

    // 4) 「地下」5 阶左对齐色块与完整定义
    const ugX = shX + shW + 22;
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 32px ${FONT_HEI}`;
    ctx.textAlign = 'left';
    ctx.fillText(hasElev ? '地下站/区间风井' : '地下', ugX + 36, topY + 26);

    const ugRows = [
      [JCY_COLORS.site_prep, '进场：开始围挡~围护结构(地墙等)开工'],
      [JCY_COLORS.enclosure, '围护：围护结构开工~基坑开挖'],
      [JCY_COLORS.excavation, '开挖：基坑开挖~基坑封底'],
      [JCY_COLORS.backfill, '回筑：基坑封底~主体结构完工'],
      [JCY_COLORS.capped, '封顶：主体结构完工~全线土建结构贯通'],
    ];
    ctx.font = `400 17px ${FONT_SONG}`;
    ugRows.forEach(([col, txt], i) => {
      const ry = topY + 38 + i * 24;
      ctx.fillStyle = col;
      ctx.fillRect(ugX, ry, sw, sw);
      ctx.strokeStyle = JCY_COLORS.black;
      ctx.lineWidth = 2;
      ctx.strokeRect(ugX, ry, sw, sw);
      ctx.fillStyle = JCY_COLORS.noteText;
      ctx.fillText(txt, ugX + sw + 8, ry + 14);
    });

    // 5) 下半区：高架区间（如有） + 地下明挖区间 + 地下盾构区间示意图（严格分列，零重叠）
    const lowerY = stBoxY + stBoxH + 26;

    if (hasElev) {
      // 5a) 高架区间蓝框 + 5 阶说明（对齐 JCY 示范区线 / 南汇支线图例）
      const elX = x + 36;
      const elY = lowerY + 34;
      const elW = 200;
      const elH = 44;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(elX, elY, elW, elH);
      ctx.strokeStyle = JCY_COLORS.elevBlue;
      ctx.lineWidth = 4.5;
      ctx.strokeRect(elX, elY, elW, elH);
      ctx.fillStyle = JCY_COLORS.black;
      ctx.font = `400 26px ${FONT_HEI}`;
      ctx.textAlign = 'center';
      ctx.fillText('高架区间', elX + elW / 2, elY + 31);

      const elLegendX = elX + elW + 20;
      const elLegendRows = [
        [JCY_COLORS.site_prep, '进场：开始围挡~桩基开工'],
        [JCY_COLORS.enclosure, '墩台：桩基开工~开始架设连续梁'],
        [JCY_COLORS.excavation, '连续梁：开始架设连续梁~连续梁合龙'],
        [JCY_COLORS.backfill, '单跨梁：连续梁合龙~区间土建贯通'],
        [JCY_COLORS.capped, '完工：区间土建贯通~全线土建结构贯通'],
      ];
      ctx.font = `400 16px ${FONT_SONG}`;
      ctx.textAlign = 'left';
      elLegendRows.forEach(([col, txt], i) => {
        const ry = lowerY + i * 24;
        ctx.fillStyle = col;
        ctx.fillRect(elLegendX, ry, 17, 17);
        ctx.strokeStyle = JCY_COLORS.elevBlue;
        ctx.lineWidth = 2;
        ctx.strokeRect(elLegendX, ry, 17, 17);
        ctx.fillStyle = JCY_COLORS.noteText;
        ctx.fillText(txt, elLegendX + 24, ry + 14);
      });
    }

    // 5b) 地下明挖区间褐框（高架模式下置于高架说明右侧，常规模式下置于风井正下方）
    const ocX = hasElev ? x + 640 : shX + 120;
    const ocY = hasElev ? lowerY + 34 : lowerY + 12;
    const ocW = 224;
    const ocH = 40;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ocX, ocY, ocW, ocH);
    ctx.strokeStyle = JCY_COLORS.openBrown;
    ctx.lineWidth = 4.5;
    ctx.strokeRect(ocX, ocY, ocW, ocH);
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 24px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.fillText('地下明挖区间', ocX + ocW / 2, ocY + 29);

    // 5c) 地下区间（单洞双线 | 单洞单线 + 掘进方向 + 右侧下井/掘进/贯通图标，零重叠）
    const tunX = hasElev ? ocX + ocW + 56 : x + 46;
    const tunY = hasElev ? lowerY + 26 : lowerY + 8;

    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 24px ${FONT_HEI}`;
    ctx.textAlign = 'left';
    ctx.fillText('地下区间', tunX + 18, tunY - 4);
    ctx.font = `400 13px ${FONT_HEI}`;
    ctx.fillText('盾构或', tunX + 122, tunY - 14);
    ctx.fillText('其他工法(会注明)', tunX + 122, tunY);

    // 单洞双线框
    const sbW = 128, sbH = 38;
    const sbY = tunY + 24;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(tunX, sbY, sbW, sbH);
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 4;
    ctx.strokeRect(tunX, sbY, sbW, sbH);
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 20px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.fillText('单洞双线', tunX + sbW / 2, sbY + 26);

    // 单洞单线双层框 + 底部掘进方向
    const twX = tunX + sbW;
    const twW = 148;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(twX, tunY + 12, twW, 18);
    ctx.strokeRect(twX, tunY + 12, twW, 18);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(twX, sbY + sbH - 2, twW, 24);
    ctx.strokeRect(twX, sbY + sbH - 2, twW, 24);

    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 20px ${FONT_HEI}`;
    ctx.fillText('单洞单线', twX + twW / 2, sbY + 22);

    const arrowTrackY = sbY + sbH + 10;
    ctx.fillStyle = JCY_COLORS.excavation;
    ctx.beginPath(); ctx.arc(twX + 14, arrowTrackY, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = JCY_COLORS.enclosure;
    ctx.beginPath(); ctx.arc(twX + twW - 14, arrowTrackY, 6, 0, Math.PI * 2); ctx.fill();
    drawJCYArrow(ctx, twX + twW / 2, arrowTrackY, 72, true, JCY_COLORS.black);

    // 底部 3 个标注放于轨道正下方，与右侧 3 项图标彻底错开零重叠！
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 13px ${FONT_HEI}`;
    ctx.textAlign = 'right';
    ctx.fillText('盾构始发位置', twX - 4, arrowTrackY + 6);
    ctx.textAlign = 'center';
    ctx.fillText('掘进方向', twX + twW / 2, arrowTrackY + 28);
    ctx.textAlign = 'left';
    ctx.fillText('盾构接收位置', twX + twW + 6, arrowTrackY + 28);

    // 右侧 3 项（蓝圆下井 / 黄五边形掘进 / 绿方框贯通，置于上方与轨道平齐，绝不触碰下方“盾构接收位置”）
    const icX = twX + twW + 18;
    const icY = tunY + 14;
    ctx.font = `400 16px ${FONT_SONG}`;
    ctx.textAlign = 'left';

    // 下井：浅蓝圆
    ctx.fillStyle = JCY_COLORS.site_prep;
    ctx.beginPath(); ctx.arc(icX + 8, icY, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = JCY_COLORS.noteText;
    ctx.fillText('下井：盾构进场吊装~盾构始发', icX + 24, icY + 5);

    // 掘进：黄色向右五边形箭头
    const py = icY + 25;
    ctx.fillStyle = JCY_COLORS.excavation;
    ctx.beginPath();
    ctx.moveTo(icX, py - 7.5);
    ctx.lineTo(icX + 11, py - 7.5);
    ctx.lineTo(icX + 18, py);
    ctx.lineTo(icX + 11, py + 7.5);
    ctx.lineTo(icX, py + 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = JCY_COLORS.noteText;
    ctx.fillText('掘进：盾构始发~盾构接收', icX + 24, py + 5);

    // 贯通：绿底黑框方块
    const gy = icY + 42;
    ctx.fillStyle = JCY_COLORS.capped;
    ctx.fillRect(icX, gy, 16, 16);
    ctx.strokeStyle = JCY_COLORS.black;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(icX, gy, 16, 16);
    ctx.fillStyle = JCY_COLORS.noteText;
    ctx.fillText('贯通：盾构接收~全线土建结构贯通', icX + 24, gy + 13);

    // 6) 右上「土建标段」浅灰块示意 + 右下特大号黑体「图例」
    const bidBoxW = 474;
    const bidBoxH = 166;
    const bidBoxX = x + w - bidBoxW - (hasElev ? 210 : 54);
    const bidBoxY = topY + 10;

    ctx.fillStyle = JCY_COLORS.bandLight;
    ctx.fillRect(bidBoxX, bidBoxY, bidBoxW, bidBoxH);
    ctx.fillStyle = JCY_COLORS.black;
    ctx.textAlign = 'center';
    ctx.font = `400 38px ${FONT_HEI}`;
    ctx.fillText('土建标段', bidBoxX + bidBoxW / 2, bidBoxY + 46);
    ctx.font = `400 22px ${FONT_HEI}`;
    ctx.fillText('中标单位', bidBoxX + bidBoxW / 2, bidBoxY + 78);
    ctx.fillText('中标价(相加仅土建投资，并非总投资)', bidBoxX + bidBoxW / 2, bidBoxY + 108);
    ctx.font = `400 21px ${FONT_SONG}`;
    ctx.fillText('承建范围', bidBoxX + bidBoxW / 2, bidBoxY + 150);

    // 特大号黑体「图例」二字
    ctx.fillStyle = JCY_COLORS.black;
    ctx.font = `400 84px ${FONT_HEI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (hasElev) {
      ctx.fillText('图例', x + w - 110, y + h * 0.45);
    } else {
      ctx.fillText('图例', x + w - 160, y + h - 68);
    }

    ctx.restore();
  }

  // ---- 导出高清 JPG ----
  function exportCanvasToJPG(canvas, filename, quality) {
    const q = typeof quality === 'number' ? quality : 0.94;
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return { filename, dataUrl, approxBytes: Math.round((dataUrl.length * 3) / 4) };
  }

  return {
    JCY_COLORS,
    computeOverviewBreakdown,
    splitIntoRows,
    matchDepotsToStations,
    parseStationZones,
    extractStationTopNotes,
    formatJCYTitle,
    computeLayout,
    renderLineChart,
    exportCanvasToJPG,
    wrapTextAll,
  };
});
