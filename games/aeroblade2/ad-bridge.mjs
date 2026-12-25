/**
 * AeroBlade 2: Sky-Citadel — Optional Web-Portal Ad-SDK Bridge
 * Exposes window.AeroAdBridge for portal SDKs (CrazyGames, Poki, itch.io) with
 * graceful zero-error offline fallback.
 */

export function createAdBridge(externalSdk = null) {
  let midrollsShown = 0;
  let trialsGranted = 0;
  let activeTrial = null;

  const bridge = {
    version: "2.0.0",
    provider: externalSdk ? "portal-sdk" : "offline-fallback",

    getStatus() {
      return {
        provider: bridge.provider,
        midrollsShown,
        trialsGranted,
        activeTrial: activeTrial ? { ...activeTrial } : null
      };
    },

    async showMidroll(context = "between-stage") {
      try {
        if (externalSdk && typeof externalSdk.requestMidroll === "function") {
          const res = await externalSdk.requestMidroll({ context });
          midrollsShown++;
          return { ok: true, shown: true, mode: "portal-sdk", context, detail: res || null };
        }
      } catch (err) {
        return { ok: true, shown: false, mode: "offline-fallback-after-error", context, error: String(err?.message || err) };
      }
      midrollsShown++;
      return { ok: true, shown: false, mode: "offline-fallback", context };
    },

    async showRewardedTrial(skinItem) {
      const skinId = typeof skinItem === "string" ? skinItem : skinItem?.id;
      const category = typeof skinItem === "object" ? skinItem?.category : "weaponSkin";
      if (!skinId) {
        return { ok: false, rewarded: false, mode: "invalid-skin" };
      }
      try {
        if (externalSdk && typeof externalSdk.requestRewarded === "function") {
          const res = await externalSdk.requestRewarded({ rewardType: "cosmetic-1-match-trial", skinId });
          const granted = res?.rewarded !== false;
          if (granted) {
            trialsGranted++;
            activeTrial = { skinId, category, matchesRemaining: 1 };
          }
          return { ok: true, rewarded: granted, mode: "portal-sdk", skinId, matchesRemaining: granted ? 1 : 0 };
        }
      } catch (err) {
        trialsGranted++;
        activeTrial = { skinId, category, matchesRemaining: 1 };
        return { ok: true, rewarded: true, mode: "offline-fallback-after-error", skinId, matchesRemaining: 1, error: String(err?.message || err) };
      }
      trialsGranted++;
      activeTrial = { skinId, category, matchesRemaining: 1 };
      return { ok: true, rewarded: true, mode: "offline-fallback", skinId, matchesRemaining: 1 };
    },

    consumeMatchTrial() {
      if (!activeTrial) return null;
      activeTrial.matchesRemaining = Math.max(0, activeTrial.matchesRemaining - 1);
      if (activeTrial.matchesRemaining <= 0) {
        const expired = activeTrial;
        activeTrial = null;
        return expired;
      }
      return null;
    },

    getActiveTrial() {
      return activeTrial ? { ...activeTrial } : null;
    }
  };

  return bridge;
}

export function installWindowAdBridge(win = typeof window !== "undefined" ? window : null) {
  if (!win) return createAdBridge(null);
  if (win.AeroAdBridge && typeof win.AeroAdBridge.showMidroll === "function" && typeof win.AeroAdBridge.showRewardedTrial === "function") {
    return win.AeroAdBridge;
  }
  const externalSdk = win.CrazyGames?.SDK?.ad || win.PokiSDK || null;
  const bridge = createAdBridge(externalSdk);
  win.AeroAdBridge = bridge;
  return bridge;
}
