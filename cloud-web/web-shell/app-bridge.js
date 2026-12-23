/* Cloud-web bridge: replaces Electron preload `window.app` with generic HTTP IPC. */
(function () {
  'use strict';

  function rpc(ipcName, args) {
    return fetch('/api/ipc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: ipcName, args: args || [] }),
    }).then(r => r.json().catch(() => ({ ok: false, ignored: true, name: ipcName })));
  }

  function namespace(prefix) {
    const target = {};
    return new Proxy(target, {
      get(obj, prop) {
        if (prop in obj) return obj[prop];
        if (typeof prop !== 'string') return undefined;
        const ipc = prefix ? prefix + ':' + prop : prop;
        return (...args) => rpc(ipc, args);
      },
      set(obj, prop, value) { obj[prop] = value; return true; },
    });
  }

  const app = namespace('');
  Object.assign(app, {
    paths: { dataDir: '', reviewDir: '', bootCfg: '', memRoot: '', skillDir: '', projectRoots: [] },
    caps: { webaiGuestFreeNav: false, sceneTabOrder: true, cloudWeb: true },
    getHarnessUrl: () => rpc('harness:url', []).then(r => r.url || '/dsh/'),
    isHarnessReady: () => rpc('harness:ready', []).then(r => !!r.ready),
    getVersion: () => rpc('app:version', []),
    bootState: () => rpc('boot:state', []),
    bootRetry: () => rpc('boot:retry', []),
    listScenarios: () => rpc('scenarios:list', []).then(r => (Array.isArray(r) ? r : r.scenes || [])),
    getScenario: (id) => rpc('scenario:get', [id]),
    getSceneOrder: () => rpc('scenes:order:get', []),
    setSceneOrder: (ids) => rpc('scenes:order:set', [ids]),
    memorySync: (force) => rpc('memory:sync', [!!force]),
  });

  // Nested namespaces mirror preload.js. Unknown methods fall through to /api/ipc safely.
  const prefixes = [
    'balance', 'topbar', 'plan', 'skins', 'neuron', 'settings', 'site', 'file', 'sys',
    'net', 'skills', 'plugins', 'models', 'review', 'rag', 'capture', 'win', 'app',
    'code', 'stock', 'blender', 'appwin', 'remoteAccess', 'theme', 'browserSidebar',
    'about', 'help', 'forum', 'share', 'tasks', 'editor',
  ];
  for (const p of prefixes) app[p] = namespace(p);

  // Deeper nested namespaces used by the desktop renderer.
  app.oa = Object.assign(namespace('oa'), {
    sync: namespace('oa:sync'), perms: namespace('oa:ai'), web: namespace('oa:web'),
    action: namespace('oa:action'), shell: namespace('oa:shell'), agent: namespace('oa:agent'),
    config: namespace('oa:config'), ssh: namespace('oa:ssh'), code: namespace('oa:code'),
    chat: namespace('oa:chat'), mem: namespace('oa:mem'), backups: namespace('oa:backups'),
  });
  app.stock = Object.assign(namespace('stock'), {
    mem: namespace('stock:mem'), chat: namespace('stock:chat'), watch: namespace('stock:watch'),
    pos: namespace('stock:pos'), trade: namespace('stock:trade'), fee: namespace('stock:fee'),
    acct: namespace('stock:acct'), quote: namespace('stock:quote'), kline: namespace('stock:kline'),
    script: namespace('stock:script'), market: namespace('stock:market'), sector: namespace('stock:sector'),
  });

  window.app = app;

  // Browser has no <webview>; shim to <iframe> for the local trial.
  const origCreate = document.createElement.bind(document);
  document.createElement = function (tag, options) {
    if (String(tag).toLowerCase() !== 'webview') return origCreate(tag, options);
    const frame = origCreate('iframe', options);
    frame.setAttribute('allow', 'fullscreen; autoplay; clipboard-write');
    frame.style.border = '0';
    frame.getWebContentsId = () => -1;
    frame.executeJavaScript = (code) => {
      try {
        const w = frame.contentWindow;
        return Promise.resolve(w ? w.eval(String(code)) : '');
      } catch (e) { return Promise.resolve(''); }
    };
    frame.setAudioMuted = () => {};
    frame.reload = () => { try { frame.src = frame.src; } catch (e) {} };
    const origSet = frame.setAttribute.bind(frame);
    frame.setAttribute = function (k, v) {
      if (k === 'partition' || k === 'webpreferences' || k === 'allowpopups') return;
      return origSet(k, v);
    };
    return frame;
  };
})();
