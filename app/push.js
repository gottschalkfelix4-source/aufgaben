// Web-App-Installation (PWA) und Push-Benachrichtigungen
const Push = (() => {
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const canSW = 'serviceWorker' in navigator && window.isSecureContext && !Sync.isDesktop && /^https?:$/.test(location.protocol);
  const canPush = canSW && 'PushManager' in window && 'Notification' in window;

  let reg = null;
  const ready = canSW
    ? navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(r => (reg = r)).catch(e => { console.warn('Service Worker:', e); return null; })
    : Promise.resolve(null);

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

  return {
    isIOS,
    isStandalone,
    canPush,

    // 'unsupported' | 'needs-login' | 'needs-install' | 'denied' | 'on' | 'off'
    async state() {
      if (Sync.isDesktop) return 'unsupported';
      if (isIOS && !isStandalone) return 'needs-install';
      if (!canPush) return 'unsupported';
      if (!Sync.loggedIn) return 'needs-login';
      if (Notification.permission === 'denied') return 'denied';
      if (Notification.permission !== 'granted') return 'off';
      return (await currentSub()) ? 'on' : 'off';
    },

    // Muss direkt aus einem Tippen/Klicken heraus aufgerufen werden (iOS-Vorgabe)
    async enable() {
      if (!canPush) throw new Error('Dieses Gerät unterstützt keine Push-Benachrichtigungen.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt.');
      const r = await ready;
      if (!r) throw new Error('Service Worker konnte nicht gestartet werden.');
      const { publicKey } = await Sync.api('/api/push/key');
      let sub = await r.pushManager.getSubscription();
      if (sub) {
        // Abo eines anderen Servers/Schlüssels ersetzen
        const old = sub.options?.applicationServerKey;
        const same = old && btoa(String.fromCharCode(...new Uint8Array(old))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === publicKey;
        if (!same) { await sub.unsubscribe(); sub = null; }
      }
      if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      await Sync.api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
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

    // Bestehendes Abo nach dem Start erneut melden (z. B. nach neuer Anmeldung)
    async refresh() {
      if (!canPush || !Sync.loggedIn || Notification.permission !== 'granted') return;
      const sub = await currentSub();
      if (sub) Sync.api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } }).catch(() => {});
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
    },
  };
})();
