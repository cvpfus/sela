# Sela — Demo video script (Presage Challenge)

**Length target:** 3–5 minutes  
**Show:** Live signals, warm-up, adaptive UI, manual fallback, Stop camera + Delete local data

---

## 1. Intro (15s)

- **Shot:** Sela consent screen, calm UI.
- **Say:** “This is Sela—calm interview practice for speaking anxiety. No scores, no diagnosis—just your pace.”

## 2. Consent & privacy (25s)

- **Shot:** Scroll privacy bullets; point to telemetry-off and local-only storage.
- **Show:** API key from `.env` or paste field; mention `PRESAGEDEV26` at physiology.presagetech.com.
- **Say:** “You opt in before the camera runs. Raw video is never saved.”

## 3. Live camera + validation hints (40s)

- **Shot:** Enable live mode (Simulated **off**); global bar **Camera on**.
- **Action:** Start baseline or practice; show validation hints (framing, lighting, one face).
- **Say:** “SmartSpectra checks readiness—here’s honest guidance while things warm up.”

## 4. Warm-up states (30s)

- **Shot:** Baseline screen progress bar and messages for ~12s pulse and ~30s breathing warm-up.
- **Say:** “Sela discards unstable readings and tells you how long signals need.”

## 5. Personal baseline (30s)

- **Shot:** Sit still ~50s; Save baseline enabled; save.
- **Say:** “Your baseline is yours—stored locally for comparison, not judgment.”

## 6. Interview practice + TALKING (45s)

- **Shot:** Practice view; read a question; speak answer.
- **Show:** “You’re speaking—breathing pace pauses” message while `TALKING` is true.
- **Say:** “When you talk, breathing measurement pauses—that’s expected in SmartSpectra.”

## 7. Adaptive pause (40s)

- **Shot:** After quiet pause, optionally lean in / mild stress cue—or use **Take a pause** manually.
- **Show:** Soft “Safe to take a pause” banner (no red alarms), breathing orb, **Take a break**.
- **Say:** “If load rises above your baseline—or you choose pause—Sela slows down. You stay in control.”

## 8. Manual fallback (25s)

- **Shot:** Change pace to Unhurried; **More thinking time**; stop camera.
- **Say:** “Every adaptation has manual controls. Pace works even without camera.”

## 9. Stop camera & delete data (25s)

- **Shot:** Global **Stop camera** → indicator off. **Delete local data** → confirmation modal (focus on **Cancel**) → **Yes, delete data** → back to setup.
- **Say:** “Stop camera is one click. Delete local data always asks you to confirm before anything is erased.”

## 10. Wrap-up (15s)

- **Shot:** Session summary screen.
- **Say:** “Sela—contactless, respectful practice for interview and speaking anxiety. Repo link in the post.”

---

**B-roll tips:** Picture-in-picture of webcam preview; optional DevTools console with `SMARTSPECTRA_DIAGNOSTICS=1` for judges who want signal proof (not required in voiceover).