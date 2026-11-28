// Web-App-Installation (PWA) und Push-Benachrichtigungen
const Push = (() => {
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const canSW = 'serviceWorker' in navigator && window.isSecureContext && !Sync.isDesktop && /^https?:$/.test(location.protocol);
  const canPush = canSW && 'PushManager' in window && 'Notification' in window;

  let reg = null;
  let swError = '';
  const ready = canSW
    ? navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(r => (reg = r)).catch(e => { swError = e.message; console.warn('Service Worker:', e); return null; })
    : Promise.resolve(null);

  // Öffentlichen Schlüssel vorab laden: Safari verlangt, dass das Abo direkt
  // im Tippen angelegt wird – dann darf vorher nicht noch auf das Netz gewartet werden.
  let cachedKey = null;
  async function loadKey() {
    if (!canPush || !Sync.loggedIn) return null;
    try { cachedKey = (await Sync.api('/api/push/key')).publicKey; } catch { /* später erneut */ }
    return cachedKey;
  }
  ready.then(loadKey);

  const iosVersion = (() => { const m = ua.match(/OS (\d+)[._](\d+)/); return m && isIOS ? parseFloat(m[1] + '.' + m[2]) : null; })();

  // Base64url -> Uint8Array (für den öffentlichen VAPID-Schlüssel)
  function keyBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }

  async function currentSub() {
    const r = await ready;
    return r ? r.pushManager.getSubscription() : null;
  }

  // Lesbarer Gerätename für die Geräteübersicht
  function deviceName() {
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua) || isIOS) return 'iPad';
    if (/Android/.test(ua)) return 'Android';
    const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const os = /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    return os ? `${browser} auf ${os}` : browser;
  }

  // Dem Service Worker die Anmeldung geben, damit er abgelaufene Abos selbst erneuern kann
  async function shareAuth() {
    const r = await ready;
    const sw = r?.active || navigator.serviceWorker?.controller;
    if (sw) sw.postMessage({ type: 'auth', token: Sync.auth?.token || null, device: deviceName() });
  }

  async function subscribeFresh(r, publicKey) {
    return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }

  async function register(sub, oldEndpoint) {
    return Sync.api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), oldEndpoint, device: deviceName() } });
  }

  let lastRefresh = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastRefresh > 30 * 60000) { lastRefresh = Date.now(); api.refresh(); }
  });

  const api = {
    isIOS,
    isStandalone,
    canPush,

    // 'unsupported' | 'insecure' | 'needs-login' | 'needs-install' | 'denied' | 'on' | 'off'
    async state() {
      if (Sync.isDesktop) return 'unsupported';
      if (!window.isSecureContext) return 'insecure';
      if (isIOS && !isStandalone) return 'needs-install';
      if (!canPush) return 'unsupported';
      if (!Sync.loggedIn) return 'needs-login';
      if (Notification.permission === 'denied') return 'denied';
      if (Notification.permission !== 'granted') return 'off';
      return (await currentSub()) ? 'on' : 'off';
    },

    // Muss direkt aus einem Tippen/Klicken heraus aufgerufen werden (iOS-Vorgabe).
    // Darum wird – wenn möglich – das Abo sofort und ohne vorheriges Warten angelegt;
    // Safari zeigt dabei selbst die Erlaubnis-Abfrage.
    async enable() {
      if (!canPush) throw new Error('Dieses Gerät unterstützt keine Push-Benachrichtigungen.');
      let early = null;
      if (reg && cachedKey && Notification.permission !== 'denied') {
        early = reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cachedKey) });
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt.');
      }
      const r = await ready;
      if (!r) throw new Error('Service Worker konnte nicht gestartet werden.');
      if (early) {
        try { await early; } catch (e) {
          if (Notification.permission !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt.');
        }
      }
      const publicKey = cachedKey || await loadKey();
      if (!publicKey) throw new Error('Server nicht erreichbar.');
      let sub = await r.pushManager.getSubscription();
      if (sub) {
        // Abo eines anderen Servers/Schlüssels ersetzen
        const old = sub.options?.applicationServerKey;
        const same = old && btoa(String.fromCharCode(...new Uint8Array(old))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === publicKey;
        if (!same) { await sub.unsubscribe(); sub = null; }
      }
      if (!sub) sub = await subscribeFresh(r, publicKey);
      const res = await register(sub);
      if (res.renew) { const old = sub.endpoint; await sub.unsubscribe(); sub = await subscribeFresh(r, publicKey); await register(sub, old); }
      shareAuth();
    },

    async disable() {
      const sub = await currentSub();
      if (!sub) return;
      try { await Sync.api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); } catch { /* egal */ }
      await sub.unsubscribe();
    },

    async test() {
      return Sync.api('/api/push/test', { method: 'POST' });
    },

    // Selbstheilung beim Start und beim Zurückkehren in die App:
    // fehlendes oder abgelaufenes Abo wird automatisch neu angelegt und dem Server gemeldet.
    async refresh() {
      if (!canPush || !Sync.loggedIn || Notification.permission !== 'granted') return;
      try {
        const r = await ready;
        if (!r) return;
        shareAuth();
        const { publicKey } = await Sync.api('/api/push/key');
        let sub = await r.pushManager.getSubscription();
        if (!sub) { sub = await subscribeFresh(r, publicKey); await register(sub); return; }
        const res = await register(sub);
        if (res.renew) {
          const old = sub.endpoint;
          await sub.unsubscribe();
          sub = await subscribeFresh(r, publicKey);
          await register(sub, old);
        }
      } catch (e) { console.warn('Push-Abo:', e); }
    },

    // Schritt-für-Schritt-Prüfung aller Voraussetzungen
    async diagnose() {
      const checks = [];
      const add = (ok, label, hint) => checks.push({ ok, label, hint });
      add(window.isSecureContext, 'Sichere Verbindung (HTTPS)',
        window.isSecureContext ? location.origin : `Die App läuft über ${location.origin}. Push gibt es nur über HTTPS mit gültigem Zertifikat (z. B. https://aufgaben.deine-domain.de).`);
      if (isIOS) {
        add(iosVersion === null || iosVersion >= 16.4, `iOS-Version ${iosVersion ?? '?'}`, iosVersion !== null && iosVersion < 16.4 ? 'Push für Web-Apps gibt es erst ab iOS 16.4.' : '');
        add(isStandalone, 'Vom Home-Bildschirm gestartet', isStandalone ? '' : 'In Safari auf Teilen → „Zum Home-Bildschirm“ tippen und die App von dort öffnen.');
      }
      add(!!reg || !canSW, 'Service Worker aktiv', reg ? '' : (swError || (canSW ? 'Wird gestartet …' : 'Nicht verfügbar ohne HTTPS.')));
      add('PushManager' in window, 'Push vom Browser unterstützt', 'PushManager' in window ? '' : 'Dieser Browser bzw. Modus bietet keine Push-Funktion.');
      add(Sync.loggedIn, 'Mit Konto angemeldet', Sync.loggedIn ? '' : 'Ohne Konto kann der Server keine Erinnerungen schicken.');
      const perm = 'Notification' in window ? Notification.permission : 'nicht verfügbar';
      add(perm === 'granted', 'Benachrichtigungen erlaubt', perm === 'granted' ? '' : perm === 'denied'
        ? 'Blockiert. iPhone: Einstellungen → Mitteilungen → Aufgaben → Mitteilungen erlauben.' : 'Noch nicht erlaubt – unten auf „Einschalten“ tippen.');
      const sub = canPush ? await currentSub().catch(() => null) : null;
      add(!!sub, 'Push-Abo auf diesem Gerät', sub ? '' : 'Noch kein Abo vorhanden.');
      if (sub && Sync.loggedIn) {
        try {
          const { devices } = await this.devices();
          const me = devices.find(d => d.thisDevice);
          add(!!me, 'Beim Server angemeldet', me ? '' : 'Der Server kennt dieses Gerät nicht – unten auf „Einschalten“ tippen.');
          if (me) add(!me.lastError, 'Letzte Zustellung', me.lastError ? `Fehler: ${me.lastError}` : (me.lastOk ? new Date(me.lastOk).toLocaleString('de-DE') : 'Noch nichts gesendet – „Test senden“ antippen.'));
        } catch (e) { add(false, 'Beim Server angemeldet', e.message); }
      }
      return checks;
    },

    async devices() {
      const sub = await currentSub();
      return Sync.api('/api/push/devices' + (sub ? '?endpoint=' + encodeURIComponent(sub.endpoint) : ''));
    },

    async removeDevice(id) {
      return Sync.api('/api/push/devices/' + id, { method: 'DELETE' });
    },

    // Lokale Benachrichtigung (App geöffnet), über den Service Worker – klappt auch auf iOS
    async notify(title, body, tag) {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      try {
        const r = await ready;
        if (r) await r.showNotification(title, { body, tag, icon: '/icons/icon-192.png' });
        else new Notification(title, { body, tag });
      } catch { /* nicht unterstützt */ }
    },

    async beforeLogout() {
      try { await this.disable(); } catch { /* egal */ }
      try { const r = await ready; (r?.active)?.postMessage({ type: 'auth', token: null }); } catch { /* egal */ }
    },
  };
  return api;
})();
