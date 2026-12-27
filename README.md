# Sela

**Sela** is a calm, contactless Electron desktop app for people with stuttering or speaking and interview anxiety. It uses the [Presage SmartSpectra SDK](https://presagetech.com/docs/smartspectra-sdk/index.md) (v3.5.0) to read **pulse**, **breathing**, and **talking** from your webcam—then gently adapts interview practice pacing. There are **no fluency scores**, no emotion guessing, and no medical claims.

Built for the **DEV.to Presage SmartSpectra SDK Challenge: Round Two** (category: **Best Accessibility or Wellbeing Use**).

## Requirements

- **Node.js** ≥ 20
- **Electron** ≥ 28 (pinned in `package.json`)
- A **SmartSpectra API key** for live camera mode ([register](https://physiology.presagetech.com/auth/register) — challenge promo **`PRESAGEDEV26`**)
- Webcam with even front lighting; one face in frame; chest visible for breathing

## Quick start

```bash
git clone https://origin.cursor.com/git/salaman1mgl/tmp-6af0029c0f1c62ab.git
cd tmp-6af0029c0f1c62ab   # rename after publish-repo
cp .env.example .env
# Edit .env and set SMARTSPECTRA_API_KEY=...

npm install
npm test
npm run typecheck
npm run build
npm start
```

**Simulated Signal Mode** (in-app toggle on the consent screen) is for UI/testing only when you have no camera or API key. Live `@smartspectra/node-sdk` streaming is the default path.

## Architecture

```
src/
  main/           Electron main: SmartSpectra IPC (official bindSmartSpectraIpc), dotenv, local JSON storage
  preload/        contextBridge: __smartspectraBridge + sela storage IPC (contextIsolation, no nodeIntegration)
  renderer/       Calm UI, session controller, design tokens in styles/tokens.css
  shared/         Pure signal filtering, baseline math, adaptive pacing (Vitest-covered)
```

Aligned with the [Presage Electron quickstart](https://github.com/Presage-Security/SmartSpectra/tree/main/nodejs/samples/electron-quickstart):

- Main process calls `bindSmartSpectraIpc(win)` from `@smartspectra/node-sdk/main`
- Renderer uses `SmartSpectraSDK` from `@smartspectra/node-sdk/renderer`
- Preload exposes the SDK `MessagePort` bridge plus Sela-specific storage APIs

**Requested metrics:** `CHEST_BREATHING`, `BREATHING_RATE`, `PULSE_RATE`, `TALKING` only. Telemetry **`enableTelemetry: false`**.

## Consent and data handling

| Topic | Sela behavior |
|--------|----------------|
| **Camera consent** | Explicit checkbox before any camera use; visible **Camera on** indicator in the global bar |
| **Raw video** | Never saved to disk |
| **SDK telemetry** | Disabled by default (`enableTelemetry: false`) |
| **Physiological values** | Used only on-device during your session to compare against **your** baseline and offer optional pacing cues |
| **Local storage** | Optional API key (if not in `.env`), baseline, and non-judgmental session summaries as JSON under the Electron `userData/sela-data/` folder |
| **Sharing** | Nothing is uploaded by Sela; SmartSpectra measurement still requires online authentication per Presage SDK |
| **Retention** | Data remains until you choose **Delete local data** in the header (opens a confirmation modal; permanent wipe only after **Yes, delete data**) or you uninstall |
| **Simulated mode** | Clearly labeled; generates synthetic signals only on this device |
| **Medical use** | Sela is **not** a medical device, therapist, or diagnosis tool |

API keys belong in `.env` (gitignored) or in local settings—**never** commit real keys.

## Scripts

| Command | Purpose |
|---------|---------|
| `npm start` | Build and launch Electron |
| `npm test` | Vitest unit tests |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Compile main, preload, renderer |

## Demo & submission docs

- [`docs/DEMO_VIDEO_SCRIPT.md`](docs/DEMO_VIDEO_SCRIPT.md) — shot list for the challenge video
- [`docs/DEVTO_SUBMISSION_DRAFT.md`](docs/DEVTO_SUBMISSION_DRAFT.md) — DEV.to post draft with `#presagechallenge`

## Third-party attribution

Sela’s warm palette adapts **[Flexoki](https://stephango.com/flexoki)** by Steph Ango (MIT License). The full license and copyright notice are in `src/renderer/styles/tokens.css` and `THIRD_PARTY_NOTICES.md`.

## License

MIT (application code). SmartSpectra SDK remains under Presage proprietary terms.