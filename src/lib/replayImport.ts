import type {
  Frame,
  PlayerSnapshot,
  ReplayData,
  Team,
  TouchEvent,
  TouchLabel,
  Vector3D,
} from "../types/replay";

type ImportSourceKind = "rltracker" | "generic-json";

export type ReplayImportResult = {
  replay: ReplayData;
  sourceKind: ImportSourceKind;
  warnings: string[];
};

type LooseRecord = Record<string, unknown>;
type ReplayPlayer = ReplayData["players"][number];

const DEFAULT_FIELD = {
  width: 8192,
  length: 10280,
  goalWidth: 1786,
  goalHeight: 642,
};

export const parseReplayText = (text: string, fileName = "replay.json"): ReplayImportResult => {
  const parsed = JSON.parse(text) as unknown;
  return normalizeReplayPayload(parsed, fileName);
};

export const normalizeReplayPayload = (payload: unknown, fileName = "replay.json"): ReplayImportResult => {
  if (!isRecord(payload)) {
    throw new Error("JSON root must be an object.");
  }

  if (looksLikeReplayData(payload)) {
    return {
      replay: repairReplayData(payload as ReplayData, fileName),
      sourceKind: "rltracker",
      warnings: [],
    };
  }

  return normalizeGenericJson(payload, fileName);
};

const repairReplayData = (replay: ReplayData, fileName: string): ReplayData => {
  const frames = replay.frames
    .map((frame, index) => normalizeFrame(frame as unknown as LooseRecord, index, replay.players))
    .filter((frame): frame is Frame => Boolean(frame))
    .sort((a, b) => a.time - b.time);

  if (frames.length === 0) {
    throw new Error("ReplayData has no readable frames.");
  }

  const duration = replay.duration || frames[frames.length - 1].time;
  const players = normalizePlayers(replay.players, frames);
  const touches = normalizeTouches(replay.touches, frames, players);

  return {
    matchId: replay.matchId || fileName.replace(/\.[^.]+$/, ""),
    mapName: replay.mapName || "Unknown Arena",
    duration,
    field: { ...DEFAULT_FIELD, ...replay.field },
    players,
    frames,
    touches: touches.length > 0 ? touches : inferTouches(frames, players),
  };
};

const normalizeGenericJson = (payload: LooseRecord, fileName: string): ReplayImportResult => {
  const warnings: string[] = [];
  const framePayload = findArray(payload, [
    "frames",
    "replay.frames",
    "game.frames",
    "data.frames",
    "analysis.frames",
    "networkFrames",
  ]);

  if (!framePayload) {
    throw new Error("Could not find a frames array. Export or convert parser output into frame snapshots first.");
  }

  const playerPayload =
    findArray(payload, ["players", "metadata.players", "gameMetadata.players", "game.players"]) ?? [];
  const rawPlayers = normalizePlayers(playerPayload, []);
  const frames = framePayload
    .map((frame, index) => normalizeFrame(asRecord(frame), index, rawPlayers))
    .filter((frame): frame is Frame => Boolean(frame))
    .sort((a, b) => a.time - b.time);

  if (frames.length === 0) {
    throw new Error("Frames were found, but none contained a readable ball position.");
  }

  const players = normalizePlayers(playerPayload, frames);
  const rawTouches =
    findArray(payload, ["touches", "events.touches", "ballTouches", "gameStats.hits", "stats.hits"]) ?? [];
  const normalizedTouches = normalizeTouches(rawTouches, frames, players);
  const touches = normalizedTouches.length > 0 ? normalizedTouches : inferTouches(frames, players);

  if (normalizedTouches.length === 0) {
    warnings.push("タッチ一覧が見つからなかったため、ボール速度変化と最寄りプレイヤーから仮タッチを推定しました。");
  }

  if (players.length === 0) {
    warnings.push("プレイヤー一覧が見つからなかったため、フレーム内の車両スナップショットから推定しました。");
  }

  return {
    sourceKind: "generic-json",
    warnings,
    replay: {
      matchId: readString(payload, ["matchId", "id", "gameId", "metadata.id"]) ?? fileName.replace(/\.[^.]+$/, ""),
      mapName:
        readString(payload, ["mapName", "map", "arena", "metadata.mapName", "gameMetadata.mapName"]) ??
        "Unknown Arena",
      duration: readNumber(payload, ["duration", "length", "metadata.duration"]) ?? frames[frames.length - 1].time,
      field: DEFAULT_FIELD,
      players,
      frames,
      touches,
    },
  };
};

const normalizePlayers = (payload: unknown, frames: Frame[]): ReplayData["players"] => {
  const explicitPlayers: ReplayPlayer[] = Array.isArray(payload)
    ? payload
        .map((entry, index) => {
          const record = asRecord(entry);
          if (!record) return undefined;
          const id = readString(record, ["id", "playerId", "player_id", "name", "onlineId"]) ?? `p${index + 1}`;
          return {
            id,
            name: readString(record, ["name", "playerName", "player_name", "id"]) ?? id,
            team: normalizeTeam(record.team ?? record.Team ?? record.teamNum ?? record.teamIndex, index),
            isSelf: Boolean(record.isSelf),
          };
        })
        .filter(isDefined)
    : [];

  const byId = new Map(explicitPlayers.map((player) => [player.id, player]));
  frames.forEach((frame) => {
    frame.players.forEach((player) => {
      if (!byId.has(player.id)) {
        byId.set(player.id, {
          id: player.id,
          name: player.name,
          team: player.team,
        });
      }
    });
  });

  return Array.from(byId.values());
};

const normalizeFrame = (
  record: LooseRecord | undefined,
  index: number,
  players: ReplayData["players"],
): Frame | undefined => {
  if (!record) return undefined;

  const ballRecord =
    asRecord(record.ball) ??
    asRecord(record.Ball) ??
    asRecord(record.ballData) ??
    asRecord(record.objects)?.ball as LooseRecord | undefined;
  const ballPosition = readVector(ballRecord, ["position", "location", "pos", "loc"]);

  if (!ballPosition) {
    return undefined;
  }

  const playerFrames = normalizePlayerSnapshots(record.players ?? record.cars ?? record.vehicles, players);
  return {
    index: readNumber(record, ["index", "frame", "frameIndex", "number"]) ?? index,
    time: readNumber(record, ["time", "seconds", "timestamp"]) ?? index / 30,
    ball: {
      position: ballPosition,
      velocity: readVector(ballRecord, ["velocity", "vel", "linearVelocity"]) ?? { x: 0, y: 0, z: 0 },
    },
    players: playerFrames,
  };
};

const normalizePlayerSnapshots = (
  payload: unknown,
  players: ReplayData["players"],
): PlayerSnapshot[] => {
  const entries = Array.isArray(payload)
    ? payload
    : isRecord(payload)
      ? Object.entries(payload).map(([id, value]) => ({ id, ...(asRecord(value) ?? {}) }))
      : [];

  return entries
    .map((entry, index) => {
      const record = asRecord(entry);
      if (!record) return undefined;
      const id = readString(record, ["id", "playerId", "player_id", "name"]) ?? `p${index + 1}`;
      const player = players.find((candidate) => candidate.id === id || candidate.name === id);
      const position = readVector(record, ["position", "location", "pos", "loc"]);
      if (!position) return undefined;

      return {
        id: player?.id ?? id,
        name: player?.name ?? readString(record, ["name", "playerName", "player_name"]) ?? id,
        team: player?.team ?? normalizeTeam(record.team ?? record.Team ?? record.teamNum ?? record.teamIndex, index),
        position,
        velocity: readVector(record, ["velocity", "vel", "linearVelocity"]) ?? { x: 0, y: 0, z: 0 },
        rotation: readVector(record, ["rotation", "rot", "orientation", "angularRotation"]) ?? { x: 0, y: 0, z: 0 },
        boost: readNumber(record, ["boost", "boostAmount", "boost_amount"]) ?? 0,
      };
    })
    .filter((entry): entry is PlayerSnapshot => Boolean(entry));
};

const normalizeTouches = (
  payload: unknown,
  frames: Frame[],
  players: ReplayData["players"],
): TouchEvent[] => {
  if (!Array.isArray(payload)) return [];

  return payload
    .map<TouchEvent | undefined>((entry, index) => {
      const record = asRecord(entry);
      if (!record) return undefined;
      const playerId =
        resolvePlayerId(record.playerId ?? record.player_id ?? record.player ?? record.playerName, players) ??
        players[0]?.id;
      if (!playerId) return undefined;

      const time = readNumber(record, ["time", "seconds", "timestamp"]) ?? 0;
      const frameIndex =
        readNumber(record, ["frameIndex", "frame", "frame_number"]) ??
        findNearestFrame(frames, time)?.index ??
        0;

      return {
        id: readString(record, ["id", "touchId"]) ?? `t${index + 1}`,
        playerId,
        time,
        frameIndex,
        tags: normalizeTags(record.tags ?? record.type ?? record.label),
        note: readString(record, ["note", "description", "summary"]),
      };
    })
    .filter(isDefined);
};

const inferTouches = (frames: Frame[], players: ReplayData["players"]): TouchEvent[] => {
  const touches: TouchEvent[] = [];
  let lastTouchTime = -Infinity;

  frames.forEach((frame, index) => {
    if (index === 0 || frame.players.length === 0 || frame.time - lastTouchTime < 0.6) return;

    const previous = frames[index - 1];
    const speedDelta = vectorMagnitude(frame.ball.velocity) - vectorMagnitude(previous.ball.velocity);
    const nearest = frame.players
      .map((player) => ({
        player,
        distance: vectorDistance(player.position, frame.ball.position),
      }))
      .sort((a, b) => a.distance - b.distance)[0];

    if (!nearest || nearest.distance > 460 || Math.abs(speedDelta) < 320) {
      return;
    }

    lastTouchTime = frame.time;
    touches.push({
      id: `inferred-${touches.length + 1}`,
      playerId: nearest.player.id,
      time: frame.time,
      frameIndex: frame.index,
      tags: speedDelta > 700 ? ["shot"] : undefined,
      note: "速度変化とボール近接から推定したタッチ。",
    });
  });

  if (touches.length === 0 && frames.length > 0 && players[0]) {
    const middleFrame = frames[Math.floor(frames.length / 2)];
    touches.push({
      id: "inferred-1",
      playerId: players[0].id,
      time: middleFrame.time,
      frameIndex: middleFrame.index,
      note: "タッチ情報が無いため、解析開始用に仮タッチを配置しました。",
    });
  }

  return touches;
};

const normalizeTags = (value: unknown): TouchLabel[] | undefined => {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const tags = raw
    .map((entry) => String(entry).toLowerCase())
    .map((entry): TouchLabel | undefined => {
      if (entry.includes("assist")) return "assist";
      if (entry.includes("save")) return "save";
      if (entry.includes("block")) return "block";
      if (entry.includes("50") || entry.includes("fifty")) return "fifty";
      if (entry.includes("shot") || entry.includes("goal")) return "shot";
      if (entry.includes("pass")) return "pass";
      if (entry.includes("clear")) return "clear";
      if (entry.includes("challenge")) return "challenge";
      if (entry.includes("carry") || entry.includes("dribble")) return "carry";
      return undefined;
    })
    .filter((entry): entry is TouchLabel => Boolean(entry));

  return tags.length > 0 ? Array.from(new Set(tags)) : undefined;
};

const normalizeTeam = (value: unknown, fallbackIndex: number): Team => {
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    if (lower.includes("orange") || lower === "1") return "orange";
    if (lower.includes("blue") || lower === "0") return "blue";
  }

  if (typeof value === "number") {
    return value === 1 ? "orange" : "blue";
  }

  return fallbackIndex % 2 === 0 ? "blue" : "orange";
};

const resolvePlayerId = (value: unknown, players: ReplayData["players"]) => {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const key = String(value);
  return players.find((player) => player.id === key || player.name === key)?.id ?? key;
};

const looksLikeReplayData = (payload: LooseRecord) => {
  return Array.isArray(payload.frames) && Array.isArray(payload.touches) && Array.isArray(payload.players);
};

const readVector = (record: LooseRecord | undefined, keys: string[]): Vector3D | undefined => {
  if (!record) return undefined;

  for (const key of keys) {
    const nested = asRecord(record[key]);
    if (nested) {
      const vector = vectorFromRecord(nested);
      if (vector) return vector;
    }
  }

  return vectorFromRecord(record);
};

const vectorFromRecord = (record: LooseRecord): Vector3D | undefined => {
  const x = readNumber(record, ["x", "X", "0"]);
  const y = readNumber(record, ["y", "Y", "1"]);
  const z = readNumber(record, ["z", "Z", "2"]);

  if (x === undefined || y === undefined || z === undefined) {
    return undefined;
  }

  return { x, y, z };
};

const readString = (record: LooseRecord, paths: string[]) => {
  for (const path of paths) {
    const value = readPath(record, path);
    if (typeof value === "string" || typeof value === "number") {
      return String(value);
    }
  }

  return undefined;
};

const readNumber = (record: LooseRecord | undefined, paths: string[]) => {
  if (!record) return undefined;

  for (const path of paths) {
    const value = readPath(record, path);
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }

  return undefined;
};

const readPath = (record: LooseRecord, path: string) => {
  return path.split(".").reduce<unknown>((current, key) => {
    if (!isRecord(current)) return undefined;
    return current[key];
  }, record);
};

const findArray = (record: LooseRecord, paths: string[]) => {
  for (const path of paths) {
    const value = readPath(record, path);
    if (Array.isArray(value)) return value;
  }

  return undefined;
};

const findNearestFrame = (frames: Frame[], time: number) => {
  return frames.reduce<Frame | undefined>((nearest, frame) => {
    if (!nearest) return frame;
    return Math.abs(frame.time - time) < Math.abs(nearest.time - time) ? frame : nearest;
  }, undefined);
};

const vectorMagnitude = (vector: Vector3D) => {
  return Math.sqrt(vector.x * vector.x + vector.y * vector.y + vector.z * vector.z);
};

const vectorDistance = (a: Vector3D, b: Vector3D) => {
  return vectorMagnitude({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
};

const asRecord = (value: unknown): LooseRecord | undefined => {
  return isRecord(value) ? value : undefined;
};

const isRecord = (value: unknown): value is LooseRecord => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const isDefined = <T>(value: T | undefined): value is T => {
  return value !== undefined;
};
