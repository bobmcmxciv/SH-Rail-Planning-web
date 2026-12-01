/* Self-hosted Shanghai + YRD PMTiles OSM vector basemap & WGS-84/CGCS2000 Tianditu helper.
 * Zero external font/CDN dependencies; MapLibre GL only (no Leaflet / no flag icons).
 */
(function (G) {
  'use strict';

  const LOCAL_CJK_FONT = "'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'Hiragino Sans GB', sans-serif";
  let protocolRegistered = false;
  let cachedTdtKey = '';
  let configPromise = null;

  function registerProtocol() {
    if (protocolRegistered) return true;
    if (!G.maplibregl || !G.pmtiles || !G.pmtiles.Protocol) return false;
    try {
      const protocol = new G.pmtiles.Protocol();
      G.maplibregl.addProtocol('pmtiles', protocol.tile);
      protocolRegistered = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  function baseDirHref() {
    try {
      return new URL('.', G.location.href).href;
    } catch (e) {
      return './';
    }
  }

  function glyphsUrl() {
    return baseDirHref() + 'assets/fonts/glyphs/{fontstack}/{range}.pbf';
  }

  function pmtilesUrl() {
    return 'pmtiles://' + baseDirHref() + 'basemap/shanghai.pmtiles';
  }

  function readQueryKey() {
    try {
      const p = new URLSearchParams(G.location.search);
      const k = (p.get('tdt_tk') || p.get('tianditu_tk') || '').trim();
      if (k) {
        try { G.localStorage.setItem('shmetro_tdt_tk', k); } catch (e) { /* ignore */ }
      }
      return k;
    } catch (e) {
      return '';
    }
  }

  function loadSiteConfig() {
    if (configPromise) return configPromise;
    const fromQuery = readQueryKey();
    if (fromQuery) cachedTdtKey = fromQuery;
    else if (typeof G.SHMETRO_TDT_TK === 'string' && G.SHMETRO_TDT_TK.trim()) {
      cachedTdtKey = G.SHMETRO_TDT_TK.trim();
    } else {
      try {
        const saved = (G.localStorage.getItem('shmetro_tdt_tk') || '').trim();
        if (saved) cachedTdtKey = saved;
      } catch (e) { /* ignore */ }
    }
    configPromise = fetch('net/site_config.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg && typeof cfg.tiandituKey === 'string' && cfg.tiandituKey.trim() && !cachedTdtKey) {
          cachedTdtKey = cfg.tiandituKey.trim();
        }
        return cfg || {};
      })
      .catch(() => ({}));
    return configPromise;
  }

  function getTiandituKey(promptIfMissing) {
    if (cachedTdtKey) return cachedTdtKey;
    try {
      const saved = (G.localStorage.getItem('shmetro_tdt_tk') || '').trim();
      if (saved) {
        cachedTdtKey = saved;
        return cachedTdtKey;
      }
    } catch (e) { /* ignore */ }
    if (promptIfMissing && typeof G.prompt === 'function') {
      const entered = G.prompt(
        '请输入国家天地图 Web 端 API Key（CGCS2000/WGS-84 球面墨卡托投影；个人配额 10,000 次/日，仅缓存在本机浏览器）：',
        ''
      );
      if (entered && entered.trim()) {
        cachedTdtKey = entered.trim();
        try { G.localStorage.setItem('shmetro_tdt_tk', cachedTdtKey); } catch (e) { /* ignore */ }
        return cachedTdtKey;
      }
    }
    return '';
  }

  async function resolveTiandituKey(promptIfMissing) {
    let tk = getTiandituKey(false);
    if (tk) return tk;
    await loadSiteConfig();
    return getTiandituKey(promptIfMissing);
  }

  function setTiandituKey(key) {
    cachedTdtKey = (key || '').trim();
    try {
      if (cachedTdtKey) G.localStorage.setItem('shmetro_tdt_tk', cachedTdtKey);
      else G.localStorage.removeItem('shmetro_tdt_tk');
    } catch (e) { /* ignore */ }
  }

  function tdtTiles(layer, matrixSet, tk) {
    const out = [];
    for (let i = 0; i < 8; i++) {
      out.push(
        'https://t' + i + '.tianditu.gov.cn/' + layer + '_' + matrixSet +
        '/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=' + layer +
        '&STYLE=default&TILEMATRIXSET=' + matrixSet +
        '&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=' + encodeURIComponent(tk)
      );
    }
    return out;
  }

  function ensureTiandituLayers(map, beforeId, prefix, tk) {
    const p = prefix || 'bm-tdt';
    if (!map || !tk) return null;
    const defs = [
      { id: p + '-vec', layer: 'vec' },
      { id: p + '-cva', layer: 'cva' },
      { id: p + '-img', layer: 'img' },
      { id: p + '-cia', layer: 'cia' },
    ];
    for (const d of defs) {
      if (!map.getSource(d.id)) {
        map.addSource(d.id, {
          type: 'raster',
          tileSize: 256,
          maxzoom: 18,
          tiles: tdtTiles(d.layer, 'w', tk),
        });
      }
      if (!map.getLayer(d.id)) {
        map.addLayer({
          id: d.id,
          type: 'raster',
          source: d.id,
          layout: { visibility: 'none' },
          paint: { 'raster-opacity': 1 },
        }, beforeId);
      }
    }
    return {
      vec: [p + '-vec', p + '-cva'],
      img: [p + '-img', p + '-cia'],
    };
  }

  const NAME_ZH = ['coalesce', ['get', 'name:zh-Hans'], ['get', 'name:zh'], ['get', 'name']];

  function ensurePmtilesLayers(map, beforeId, prefix) {
    const p = prefix || 'pm';
    const srcId = p + '-src';
    const baseIds = [];
    const labelIds = [];
    if (!map) return { baseIds, labelIds };
    registerProtocol();
    if (!map.getSource(srcId)) {
      map.addSource(srcId, {
        type: 'vector',
        url: pmtilesUrl(),
        maxzoom: 14,
      });
    }

    const baseLayers = [
      {
        id: p + '-earth',
        type: 'fill',
        source: srcId,
        'source-layer': 'earth',
        paint: { 'fill-color': '#f4f5f2' },
      },
      {
        id: p + '-landuse-urban',
        type: 'fill',
        source: srcId,
        'source-layer': 'landuse',
        minzoom: 9,
        filter: ['in', ['get', 'kind'], ['literal', ['industrial', 'commercial', 'retail', 'hospital', 'university', 'school', 'aerodrome']]],
        paint: { 'fill-color': '#eceee9', 'fill-opacity': 0.55 },
      },
      {
        id: p + '-landuse-park',
        type: 'fill',
        source: srcId,
        'source-layer': 'landuse',
        minzoom: 8,
        filter: ['in', ['get', 'kind'], ['literal', ['park', 'forest', 'wood', 'grass', 'meadow', 'nature_reserve', 'garden', 'wetland', 'farmland', 'golf_course', 'recreation_ground']]],
        paint: { 'fill-color': '#e2eee0', 'fill-opacity': 0.78 },
      },
      {
        id: p + '-water',
        type: 'fill',
        source: srcId,
        'source-layer': 'water',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#cde2f5' },
      },
      {
        id: p + '-waterway',
        type: 'line',
        source: srcId,
        'source-layer': 'water',
        minzoom: 9,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#cde2f5',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.7, 13, 2.2, 16, 4.5],
        },
      },
      {
        id: p + '-buildings',
        type: 'fill',
        source: srcId,
        'source-layer': 'buildings',
        minzoom: 13.2,
        paint: {
          'fill-color': '#e6e8e3',
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.2, 0.0, 14.5, 0.58],
        },
      },
      {
        id: p + '-boundaries',
        type: 'line',
        source: srcId,
        'source-layer': 'boundaries',
        minzoom: 7,
        filter: ['in', ['get', 'kind'], ['literal', ['region', 'county']]],
        paint: {
          'line-color': '#cbd5e1',
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 12, 1.1],
          'line-dasharray': [3, 2],
        },
      },
      // Roads strictly exclude rail/subway/ferry/aerialway so zero outdated OSM metro lines appear
      {
        id: p + '-road-minor',
        type: 'line',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 12.2,
        filter: ['in', ['get', 'kind'], ['literal', ['minor_road', 'other']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12.2, 0.6, 15, 3.2, 17, 6.5],
        },
      },
      {
        id: p + '-road-medium-casing',
        type: 'line',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 10.5,
        filter: ['==', ['get', 'kind'], 'medium_road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#d7dde6',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10.5, 1.2, 14, 4.2, 17, 9.0],
        },
      },
      {
        id: p + '-road-medium',
        type: 'line',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 10.5,
        filter: ['==', ['get', 'kind'], 'medium_road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10.5, 0.7, 14, 3.0, 17, 7.2],
        },
      },
      {
        id: p + '-road-major-casing',
        type: 'line',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 8.5,
        filter: ['==', ['get', 'kind'], 'major_road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#d0d7e2',
          'line-width': ['interpolate', ['linear'], ['zoom'], 8.5, 1.2, 12, 3.2, 15, 7.0, 17, 12.0],
        },
      },
      {
        id: p + '-road-major',
        type: 'line',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 8.5,
        filter: ['==', ['get', 'kind'], 'major_road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#fefdf8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 8.5, 0.7, 12, 2.2, 15, 5.4, 17, 9.8],
        },
      },
      {
        id: p + '-road-highway-casing',
        type: 'line',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 7.5,
        filter: ['==', ['get', 'kind'], 'highway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#dec185',
          'line-width': ['interpolate', ['linear'], ['zoom'], 7.5, 1.5, 11, 3.4, 14, 6.8, 17, 13.0],
        },
      },
      {
        id: p + '-road-highway',
        type: 'line',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 7.5,
        filter: ['==', ['get', 'kind'], 'highway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#f7e4b6',
          'line-width': ['interpolate', ['linear'], ['zoom'], 7.5, 0.9, 11, 2.2, 14, 5.0, 17, 10.2],
        },
      },
    ];

    const symLayers = [
      {
        id: p + '-lbl-water',
        type: 'symbol',
        source: srcId,
        'source-layer': 'water',
        minzoom: 9.5,
        filter: ['has', 'name'],
        layout: {
          'text-field': NAME_ZH,
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 10, 13, 12],
          'text-letter-spacing': 0.12,
        },
        paint: {
          'text-color': '#5c84a8',
          'text-halo-color': 'rgba(255,255,255,0.85)',
          'text-halo-width': 1.2,
        },
      },
      {
        id: p + '-lbl-roads',
        type: 'symbol',
        source: srcId,
        'source-layer': 'roads',
        minzoom: 12.3,
        filter: ['all',
          ['in', ['get', 'kind'], ['literal', ['highway', 'major_road', 'medium_road', 'minor_road']]],
          ['has', 'name'],
        ],
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 320,
          'text-field': NAME_ZH,
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 12.3, 9.5, 15, 11.5],
          'text-max-angle': 30,
        },
        paint: {
          'text-color': '#64748b',
          'text-halo-color': 'rgba(255,255,255,0.92)',
          'text-halo-width': 1.4,
        },
      },
      {
        id: p + '-lbl-places',
        type: 'symbol',
        source: srcId,
        'source-layer': 'places',
        minzoom: 8.5,
        filter: ['in', ['get', 'kind'], ['literal', ['locality', 'macrohood', 'neighbourhood']]],
        layout: {
          'text-field': NAME_ZH,
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 8.5, 10.5, 12, 12.5, 15, 13],
          'text-padding': 8,
        },
        paint: {
          'text-color': '#475569',
          'text-halo-color': 'rgba(255,255,255,0.9)',
          'text-halo-width': 1.6,
        },
      },
    ];

    for (const def of baseLayers) {
      def.layout = Object.assign({ visibility: 'none' }, def.layout || {});
      if (!map.getLayer(def.id)) map.addLayer(def, beforeId);
      baseIds.push(def.id);
    }
    for (const def of symLayers) {
      def.layout = Object.assign({ visibility: 'none' }, def.layout || {});
      if (!map.getLayer(def.id)) map.addLayer(def, beforeId);
      labelIds.push(def.id);
    }
    return { baseIds, labelIds };
  }

  // Read query/global/localStorage Tianditu key synchronously without issuing a 404 network request on boot.
  // net/site_config.json is only fetched lazily if/when the user activates a Tianditu basemap.
  (function initLocalKey() {
    const fromQuery = readQueryKey();
    if (fromQuery) cachedTdtKey = fromQuery;
    else if (typeof G.SHMETRO_TDT_TK === 'string' && G.SHMETRO_TDT_TK.trim()) {
      cachedTdtKey = G.SHMETRO_TDT_TK.trim();
    } else {
      try {
        const saved = (G.localStorage.getItem('shmetro_tdt_tk') || '').trim();
        if (saved) cachedTdtKey = saved;
      } catch (e) { /* ignore */ }
    }
  })();

  function mountIcpFooter() {
    if (typeof document === 'undefined') return;
    fetch('net/site_meta.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((meta) => {
        const num = (meta && typeof meta.icpNumber === 'string') ? meta.icpNumber.trim() : '';
        if (!num) return;
        const url = (meta && typeof meta.icpUrl === 'string' && meta.icpUrl.trim()) || 'https://beian.miit.gov.cn/';
        let el = document.getElementById('icpFooter');
        if (!el) {
          el = document.createElement('div');
          el.id = 'icpFooter';
          el.style.cssText = 'position:fixed;right:12px;bottom:8px;z-index:25;font-size:11px;line-height:1.2;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,0.82);backdrop-filter:blur(8px);border:1px solid rgba(15,23,42,0.08);pointer-events:auto;';
          document.body.appendChild(el);
        }
        el.hidden = false;
        el.textContent = '';
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = num;
        a.style.cssText = 'color:#64748b;text-decoration:none;';
        el.appendChild(a);
      })
      .catch(() => {});
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountIcpFooter);
    else mountIcpFooter();
  }

  G.SHMETRO_BASEMAP = {
    LOCAL_CJK_FONT,
    registerProtocol,
    glyphsUrl,
    pmtilesUrl,
    loadSiteConfig,
    getTiandituKey,
    resolveTiandituKey,
    setTiandituKey,
    ensureTiandituLayers,
    ensurePmtilesLayers,
  };
})(window);
