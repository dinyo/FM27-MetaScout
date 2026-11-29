# tools/: calibration and analysis scripts

Standalone Node scripts (zero-dep) that read and analyse the most recently loaded dump from
`%LOCALAPPDATA%\FM27MetaScout\dump.json`. Purely for maintenance/recalibration;
not needed to run the app.

```bash
node tools/<script>.js
```

Each script **prints its result to stdout** (a calibration report or a JS snippet to paste).
They do not write or modify any file — copy the printed table into the source by hand.

- **ca-analysis.js**: CA → attribute total per bucket plus regression. Basis for the
  potential-projection calibration. Rerun after a major FM patch or a new DB.
- **pos-curve.js**: measured attribute profile per position group at CA anchors (80/110/140/170).
  Prints the `POS_ATTR_PROFILE` table used by the potential projection in `src/lib/models.ts`;
  paste it there.
- **value-calib.js**: compares the extracted market value (×1.16 £→€) against in-game
  transfer value bands; fill in a calibration set by hand. For checking the value
  estimation.
