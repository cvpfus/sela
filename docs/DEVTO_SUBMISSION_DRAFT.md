# Sela: Calm interview practice that listens to your body—not your fluency

<!-- DEV.to challenge template — fill Cover Image URL when publishing -->

**Challenge:** [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09)  
**Tags:** `#presagechallenge` `devchallenge` `electron` `accessibility` `wellbeing`

## What I Built

**Sela** is a desktop app (Electron + TypeScript + `@smartspectra/node-sdk` v3.5.0) that helps people with **stuttering or interview/speaking anxiety** practice questions at a pace that respects their nervous system.

It reads **pulse rate**, **breathing rate**, **chest breathing waveform**, and **talking** from a webcam—then:

- Captures a **personal baseline** while you sit quietly
- During practice, **pauses breathing evaluation while you speak** (SmartSpectra invalidates breathing during speech)
- Compares stable quiet-window readings to **your** baseline—not a global “stress score”
- Offers a gentle **“Safe to take a pause”** cue, slower pacing, optional breathing rhythm, and **Take a break**

**Strictly out of scope:** fluency scores, emotion classification, therapy/diagnosis language, or covert monitoring.

**Prize category:** Best Accessibility or Wellbeing Use

## Demo

- **Video:** [Link to your YouTube/Loom demo]
- **Repository:** [github.com/cvpfus/sela](https://github.com/cvpfus/sela)

## Who it’s for

People who:

- Feel time pressure in interviews or speaking situations
- Want practice without wearables or skin contact
- Need **manual control** when signals are weak—or when they simply want to go slower

## The need

Interview practice tools often imply performance grading or fluency metrics. For many speakers—especially those who stutter or live with anxiety—that can **increase** pressure. Contactless vitals can support pacing **if** the product is consent-led, discards bad signal honestly, and never claims to read minds or diagnose.

## How it’s usable and respectful

- **Consent-first** camera screen with plain-language privacy promises
- Always-visible **Camera on** + one-click **Stop camera**
- **Warm-up honesty** (~12s pulse, ~30s breathing) and stable-only filtering
- Live **validationStatus** hints (lighting, framing, motion, FPS)
- **Manual pace** (Unhurried / Steady / Standard) works with or without camera
- **Simulated Signal Mode** only as an explicit testing fallback
- **No expression-based emotion guessing** in the product logic or UI

## Consent and Data Handling

| Topic | Sela |
|--------|------|
| Camera consent | Required checkbox before use; indicator while active |
| Raw video storage | Never saved |
| SDK telemetry | `enableTelemetry: false` by default |
| Session data | Local JSON summaries only (questions answered, pauses—not recordings) |
| API keys | `.env` or local settings; never committed |
| Deletion | One-click **Delete local data** wipes `userData/sela-data/` |
| Sharing | No automatic upload from Sela; Presage SDK auth is online per their docs |
| Medical claims | None—general wellness / practice pacing only |

Promo for builders: **`PRESAGEDEV26`** at [physiology.presagetech.com/auth/register](https://physiology.presagetech.com/auth/register).

## Tech stack

- Node 20+, Electron 43, TypeScript
- Pattern from [Presage Electron quickstart](https://github.com/Presage-Security/SmartSpectra/tree/main/nodejs/samples/electron-quickstart)
- Vitest for signal filtering, baseline, adaptive pacing, and deletion tests
- Design tokens in `src/renderer/styles/tokens.css` for a future design-system drop-in

## What’s next

- Designer polish via tokens
- More question sets and locales
- User testing with people who stutter (feedback loop for thresholds)

---

*Built for the Presage challenge. SmartSpectra SDK © Presage Technologies.*