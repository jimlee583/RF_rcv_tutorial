# RF Receiver Lab

An interactive educational tool for exploring RF receiver architecture
(gain distribution, noise figure, IIP3/OIP3, SFDR, mixer conversion,
two-tone intermodulation, and the hand-off from the analog chain into
an ADC and digital processor).

- **Backend:** Python 3.12 (managed with uv), FastAPI, NumPy/SciPy, Pydantic
- **Frontend:** React + TypeScript + Vite + Plotly.js
- **Tests:** pytest (backend), `tsc --noEmit` + Vite build (frontend)

See [docs/overview](#features) below for the feature set, and the
"Engineering notes" section for the modeling assumptions and limitations.

## Quick start

Full setup instructions for macOS and Windows will be added at the end of
Phase 4. For now:

```bash
# Backend (requires uv: https://docs.astral.sh/uv/)
cd backend
uv sync                         # installs Python 3.12 and project deps into .venv
uv run uvicorn app.main:app --reload --port 8000
uv run pytest

# Frontend (new terminal)
cd frontend
npm install
npm run dev                     # http://localhost:5173
```

## Features

- Editable receiver signal chain (antenna, filter, LNA, mixer, IF filter,
  IF amp, output) with cumulative gain / NF / IIP3 after each stage.
- Cascaded Friis noise figure, cascaded IIP3/OIP3, thermal noise floor,
  and third-order SFDR.
- Interactive RF and IF spectrum analyzer with two-tone IM3, LO
  harmonics, and illustrative mixer spurs.
- IP3/SFDR visualization with fundamental (1 dB/dB) and IM3 (3 dB/dB)
  curves, noise floor, and SFDR annotation.
- Jammer tab: noise and CW jammers vs the preselect, effective in-channel
  floor, CW IM3 landing in the channel, and the AGC-pad trade (NF up,
  IIP3 up, in-channel C/I unchanged).
- ADC tab: Nyquist zones and folding, full-scale loading, quantization
  noise over `fs/2` with the oversampling-gain term `10 log10((fs/2)/B)`,
  aperture-jitter SNR `-20 log10(2 pi f_IF t_j)` referenced to the analog
  IF, SNR vs tone-power curve for analog / quantization / jitter / sum,
  and a warning when an IF filter passband straddles a multiple of `fs/2`.
- Processor tab: complex NCO to baseband, brick-wall channel filter of
  width `B`, decimation to `fs_bb > B`, the two processing gains
  (`10 log10(W_IF/B)` for analog, `10 log10((fs/2)/B)` for quantization
  and jitter), and a configurable blocker whose fate depends on whether
  it sits inside or outside the digital channel.
- Learning panel with explanations of all key concepts.
- Save / load / export receiver configurations as JSON and CSV.

## Engineering notes

This tool uses standard small-signal cascade models. Important
limitations:

- IP3 is an extrapolated small-signal metric; it is not a saturation
  power. Results above roughly IP1dB are not physical.
- Cascaded P1dB is reported as an estimate (first-compressing stage),
  not a sum of individual P1dB values.
- Mixer spurs and LO harmonic suppression values are illustrative unless
  the user provides a measured spur table.
- Frequency responses are flat within each component's declared band.
- The ADC is not a Friis stage. Its quantization and jitter noises do not
  add to cumulative NF; they are reported on the ADC tab alongside the
  analog floor at the ADC input.
- Quantization noise is modeled as uniform white over `[0, fs/2]`;
  aperture jitter is modeled as white proportional to signal power and
  uses the analog IF (not the alias); ADC SFDR is a user-entered dBc;
  clipping is a boolean. The digital channel filter is brick-wall with a
  user-entered stopband rejection. No I/Q imbalance, DC offset, CIC
  droop, or bit growth is modeled.

See the "Learn" tab in the app for full discussion.
