# Chapter One environment review

[WebGL capture sheet](Chapter-One-Environment.jpg) · [Per-view frame samples](Chapter-One-Environment.json)

Route captures were made with the Chapter One changes on base `ce3fe91`, before the separate procedural Traveler update in `702bc89`. The review branch includes both changes.

Chromium and ANGLE D3D11 on AMD Radeon RX 6650 XT, 1280 × 720. Draw calls and triangle counts are the measured renderer peaks with F3 enabled in gameplay. FPS ranges describe per-view window averages, not a refresh-rate cap.

| View | Peak draw calls | Peak triangles | Mean FPS by sample |
| --- | ---: | ---: | ---: |
| Quiet Road | 44 | 258,540 | 109.1 |
| Broken Arcades | 23 | 128,166 | 111.7 |
| Western Grove | 64 | 260,268 | 115.1–144.0 |
| Standing Stones stress view | 59 | 283,198 | 88.3–138.2 |
| Western rim | 51 | 310,952 | 132.0–142.9 |
| Wind Altar / nearby canopy | 49 | 294,558 | 101.7–140.6 |
| Opening replay | 26 | 125,479 | 142.2–144.2 |

The route includes eight 45° angles at each orbit station. A harness positioned the player and restored health for repeated captures. Encounter behavior and scene rendering remained active. The opening was invoked from Settings and played through all four shots. Browser and WebGL shader errors: 0. No external environment image or model was loaded.

The Western Grove stress view exceeded 60 draw calls. The western rim exceeded 310,000 triangles, and some short averages dipped below 115 FPS. The branch remains a review candidate.

The distant silhouette render batch uses hardware WebGL multi-draw when available. Other devices use the original per-object draws.
