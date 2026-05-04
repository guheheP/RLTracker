# Replay Ingestion

RLTracker reads a normalized replay JSON format in the browser. The app can also accept a simpler parser JSON when it contains frame snapshots with ball and car state.

## Preferred Normalized Shape

```json
{
  "matchId": "example",
  "mapName": "DFH Stadium",
  "duration": 300,
  "field": {
    "width": 8192,
    "length": 10280,
    "goalWidth": 1786,
    "goalHeight": 642
  },
  "players": [
    { "id": "p1", "name": "You", "team": "blue", "isSelf": true }
  ],
  "frames": [
    {
      "index": 0,
      "time": 0,
      "ball": {
        "position": { "x": 0, "y": 0, "z": 93 },
        "velocity": { "x": 0, "y": 0, "z": 0 }
      },
      "players": [
        {
          "id": "p1",
          "name": "You",
          "team": "blue",
          "position": { "x": 0, "y": -2000, "z": 17 },
          "velocity": { "x": 0, "y": 0, "z": 0 },
          "rotation": { "x": 0, "y": 0, "z": 0 },
          "boost": 33
        }
      ]
    }
  ],
  "touches": [
    {
      "id": "t1",
      "playerId": "p1",
      "time": 1.2,
      "frameIndex": 36,
      "tags": ["pass"],
      "note": "Optional coaching note"
    }
  ]
}
```

Coordinates follow Rocket League units. `x` is side-to-side, `y` is goal-to-goal, and `z` is height. Rotation is stored as pitch/yaw/roll radians.

## Parser Pipeline

For `.replay` files, use an external parser first, then normalize its output:

```powershell
carball -i match.replay --json analysis.json --gzip frames.gzip
node scripts/normalize-replay-json.mjs --input analysis.json --output match.rltracker.json
```

Carball can decompile and analyze `.replay` files from the command line and save JSON output. Boxcars is a Rust parser that can parse replay network data and serialize replay structures to JSON; it is a good lower-level path when you want a faster or custom pipeline.

## rrrocket Pipeline

This repository also includes a converter for `rrrocket` network output. It can run `rrrocket.exe` directly against a `.replay` file when the executable is present under `tools/rrrocket/`:

```powershell
node scripts/convert-rrrocket-replay.mjs --input C:\path\to\match.replay --output artifacts\match.rltracker.json
```

If you already exported rrrocket JSON, pass that JSON file instead:

```powershell
node scripts/convert-rrrocket-replay.mjs --input artifacts\match.rrrocket.json --output artifacts\match.rltracker.json
```

The converter reconstructs frame snapshots from `ReplicatedRBState`, including ball height, car height, velocity, boost, and car pitch/yaw/roll converted from rrrocket quaternions. It maps cars to players through `PlayerReplicationInfo`, creates exact marker events from rrrocket `HighLights`, and adds provisional touch events from ball velocity changes for fuller coaching review.

During local development, the Vite dev server exposes `/api/convert-replay`. The in-browser upload button accepts `.replay`, `.json`, and `.rltracker.json`; `.replay` files are sent to that local endpoint, converted with `rrrocket`, and then loaded into the viewer. Static production builds still need a pre-converted `.rltracker.json` unless a packaged desktop/backend runtime is added.

## Generic JSON Support

The importer looks for common fields:

- `frames`, `replay.frames`, `game.frames`, `data.frames`, `analysis.frames`, `networkFrames`
- `players`, `metadata.players`, `gameMetadata.players`, `game.players`
- `touches`, `events.touches`, `ballTouches`, `gameStats.hits`, `stats.hits`

If touch events are missing, RLTracker infers provisional touches from ball velocity changes and nearest-car distance. Those inferred touches are useful for UI testing, but real coaching metrics should use parser-provided touch events whenever possible.
