"use client";

import { useEffect } from "react";

/** Registriert den Service Worker und fängt automatische Updates ab. */
export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    // Im Dev-Modus keinen Service Worker: Dort haben /_next/static-Dateien
    // keine Inhalts-Hashes, der Cache würde veralteten Code ausliefern.
    // Reste früherer Dev-Registrierungen werden entfernt.
    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((r) => r.unregister()))
        .catch(() => {});
      return;
    }

    let intervalId: ReturnType<typeof setInterval> | undefined;
    const onLoad = () => {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          // Prüfe alle 60 Sekunden auf Updates
          intervalId = setInterval(() => {
            reg.update().catch(() => {});
          }, 60000);
        })
        .catch(() => {});
    };

    // Falls "load" schon vorbei ist (Effekt läuft nach dem Laden), sofort registrieren.
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad);

    // Nur bei einem echten UPDATE neu laden: Beim allerersten Besuch gibt es
    // noch keinen Controller — dann übernimmt der frische Service Worker per
    // clients.claim() die Seite, und ein Reload würde Erstbesucher mitten im
    // Tippen/Scrollen/Zoomen zurücksetzen.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    const onControllerChange = () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    return () => {
      window.removeEventListener("load", onLoad);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      if (intervalId) clearInterval(intervalId);
    };
  }, []);
  return null;
}
