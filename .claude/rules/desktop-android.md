---
paths:
  - "apps/desktop/**"
  - ".github/workflows/android.yml"
  - ".github/workflows/ci-desktop.yml"
  - ".github/workflows/pubblica-*.yml"
---

# Desktop (Tauri) e Android

_Regole caricate solo quando lavori su questi file; le regole generali sono in CLAUDE.md._

- Desktop: Tauri 2 in apps/desktop, che incapsula la build web (Windows). Un solo installer per tutti i clienti: il server si sceglie al primo avvio. Installer generati da ci-desktop.yml (PR) e, dopo un Deploy riuscito, da pubblica-desktop.yml, che li carica nel bucket S3 dei rilasci (ADR 0024): gli utenti li scaricano dalla pagina /app-desktop del server, con URL firmati da `GET /api/releases/windows` (modulo `rilasci/`).
- Android: stesso progetto Tauri (src-tauri/gen/android, versionato perché contiene la firma), APK firmato prodotto da android.yml (ADR 0011). Niente Capacitor. Le differenze di piattaforma stanno in tauri.android.conf.json e in CSS (env(safe-area-inset-*)), mai in una build Angular separata. Dopo un Deploy riuscito, pubblica-apk.yml (avviato dal job `pubblica-app` di deploy.yml per lo stesso commit) carica l'APK nel bucket S3 dei rilasci (ADR 0024, secret `S3_RELEASES_*` nell'environment `production`): non sta nell'immagine web, la pagina /app-desktop lo scarica con un URL firmato da `GET /api/releases/android`. L'APK è facoltativo, così una build Android fallita non toglie il download di Windows.
