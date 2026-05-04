#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";

const [, , ...args] = process.argv;
const input = readArg(args, "--input") ?? args[0];
const output = readArg(args, "--output") ?? args[1];

if (!input || !output) {
  console.error("Usage: node scripts/normalize-replay-json.mjs --input parser-output.json --output replay.rltracker.json");
  process.exit(1);
}

const payload = JSON.parse(await readFile(input, "utf8"));
const normalized = normalize(payload, basename(input));
await writeFile(output, `${JSON.stringify(normalized.replay, null, 2)}\n`, "utf8");

console.log(`Wrote ${output}`);
normalized.warnings.forEach((warning) => console.warn(`Warning: ${warning}`));

function normalize(payload, fileName) {
  if (looksLikeReplayData(payload)) {
    return {
      replay: repairReplay(payload, fileName),
      warnings: [],
    };
  }

  const framesPayload = findArray(payload, [
    "frames",
    "replay.frames",
    "game.frames",
    "data.frames",
    "analysis.frames",
    "networkFrames",
  ]);

  if (!framesPayload) {
    throw new Error("Could not find a frames array in the parser output.");
  }

  const playersPayload = findArray(payload, [
    "players",
    "metadata.players",
    "gameMetadata.players",
    "game.players",
  ]) ?? [];
  const provisionalPlayers = normalizePlayers(playersPayload, []);
  const frames = framesPayload
    .map((frame, index) => normalizeFrame(asRecord(frame), index, provisionalPlayers))
    .filter(Boolean)
    .sort((a, b) => a.time - b.time);
  const players = normalizePlayers(playersPayload, frames);
  const touchesPayload = findArray(payload, [
    "touches",
    "events.touches",
    "ballTouches",
    "gameStats.hits",
    "stats.hits",
  ]) ?? [];
  const touches = normalizeTouches(touchesPayload, frames, players);
  const warnings = [];
  const finalTouches = touches.length > 0 ? touches : inferTouches(frames, players);

  if (touches.length === 0) {
    warnings.push("No touch list was found, so touches were inferred from ball velocity changes.");
  }

  return {
    warnings,
    replay: {
      matchId: readString(payload, ["matchId", "id", "gameId", "metadata.id"]) ?? fileName.replace(/\.[^.]+$/, ""),
      mapName: readString(payload, ["mapName", "map", "arena", "metadata.mapName", "gameMetadata.mapName"]) ?? "Unknown Arena",
      duration: readNumber(payload, ["duration", "length", "metadata.duration"]) ?? frames.at(-1)?.time ?? 0,
      field: {
        width: 8192,
        length: 10280,
        goalWidth: 1786,
        goalHeight: 642,
      },
      players,
      frames,
      touches: finalTouches,
    },
  };
}

function repairReplay(replay, fileName) {
  const frames = replay.frames
    .map((frame, index) => normalizeFrame(asRecord(frame), index, replay.players ?? []))
    .filter(Boolean)
    .sort((a, b) => a.time - b.time);
  const players = normalizePlayers(replay.players ?? [], frames);
  const touches = normalizeTouches(replay.touches ?? [], frames, players);

  return {
    matchId: replay.matchId ?? fileName.replace(/\.[^.]+$/, ""),
    mapName: replay.mapName ?? "Unknown Arena",
    duration: replay.duration ?? frames.at(-1)?.time ?? 0,
    field: {
      width: 8192,
      length: 10280,
      goalWidth: 1786,
      goalHeight: 642,
      ...replay.field,
    },
    players,
    frames,
    touches: touches.length > 0 ? touches : inferTouches(frames, players),
  };
}

function normalizePlayers(payload, frames) {
  const byId = new Map();
  if (Array.isArray(payload)) {
    payload.forEach((entry, index) => {
      const record = asRecord(entry);
      if (!record) return;
      const id = readString(record, ["id", "playerId", "player_id", "name", "onlineId"]) ?? `p${index + 1}`;
      byId.set(id, {
        id,
        name: readString(record, ["name", "playerName", "player_name", "id"]) ?? id,
        team: normalizeTeam(record.team ?? record.Team ?? record.teamNum ?? record.teamIndex, index),
        isSelf: Boolean(record.isSelf),
      });
    });
  }

  frames.forEach((frame) => {
    frame.players.forEach((player) => {
      if (!byId.has(player.id)) {
        byId.set(player.id, { id: player.id, name: player.name, team: player.team });
      }
    });
  });

  return Array.from(byId.values());
}

function normalizeFrame(record, index, players) {
  if (!record) return undefined;
  const objects = asRecord(record.objects);
  const ball = asRecord(record.ball) ?? asRecord(record.Ball) ?? asRecord(record.ballData) ?? asRecord(objects?.ball);
  const ballPosition = readVector(ball, ["position", "location", "pos", "loc"]);
  if (!ballPosition) return undefined;

  return {
    index: readNumber(record, ["index", "frame", "frameIndex", "number"]) ?? index,
    time: readNumber(record, ["time", "seconds", "timestamp"]) ?? index / 30,
    ball: {
      position: ballPosition,
      velocity: readVector(ball, ["velocity", "vel", "linearVelocity"]) ?? { x: 0, y: 0, z: 0 },
    },
    players: normalizePlayerSnapshots(record.players ?? record.cars ?? record.vehicles, players),
  };
}

function normalizePlayerSnapshots(payload, players) {
  const entries = Array.isArray(payload)
    ? payload
    : isRecord(payload)
      ? Object.entries(payload).map(([id, value]) => ({ id, ...(asRecord(value) ?? {}) }))
      : [];

  return entries.map((entry, index) => {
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
  }).filter(Boolean);
}

function normalizeTouches(payload, frames, players) {
  if (!Array.isArray(payload)) return [];
  return payload.map((entry, index) => {
    const record = asRecord(entry);
    if (!record) return undefined;
    const playerId = resolvePlayerId(record.playerId ?? record.player_id ?? record.player ?? record.playerName, players) ?? players[0]?.id;
    if (!playerId) return undefined;
    const time = readNumber(record, ["time", "seconds", "timestamp"]) ?? 0;
    const frameIndex = readNumber(record, ["frameIndex", "frame", "frame_number"]) ?? findNearestFrame(frames, time)?.index ?? 0;
    return {
      id: readString(record, ["id", "touchId"]) ?? `t${index + 1}`,
      playerId,
      time,
      frameIndex,
      tags: normalizeTags(record.tags ?? record.type ?? record.label),
      note: readString(record, ["note", "description", "summary"]),
    };
  }).filter(Boolean);
}

function inferTouches(frames, players) {
  const touches = [];
  let lastTouchTime = -Infinity;
  frames.forEach((frame, index) => {
    if (index === 0 || frame.players.length === 0 || frame.time - lastTouchTime < 0.6) return;
    const previous = frames[index - 1];
    const speedDelta = vectorMagnitude(frame.ball.velocity) - vectorMagnitude(previous.ball.velocity);
    const nearest = frame.players.map((player) => ({
      player,
      distance: vectorDistance(player.position, frame.ball.position),
    })).sort((a, b) => a.distance - b.distance)[0];
    if (!nearest || nearest.distance > 460 || Math.abs(speedDelta) < 320) return;
    lastTouchTime = frame.time;
    touches.push({
      id: `inferred-${touches.length + 1}`,
      playerId: nearest.player.id,
      time: frame.time,
      frameIndex: frame.index,
      tags: speedDelta > 700 ? ["shot"] : undefined,
      note: "Inferred from ball velocity change and nearest car.",
    });
  });
  if (touches.length === 0 && frames.length > 0 && players[0]) {
    const frame = frames[Math.floor(frames.length / 2)];
    touches.push({
      id: "inferred-1",
      playerId: players[0].id,
      time: frame.time,
      frameIndex: frame.index,
      note: "Fallback touch because no touch data was present.",
    });
  }
  return touches;
}

function normalizeTags(value) {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const tags = raw.map((entry) => String(entry).toLowerCase()).map((entry) => {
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
  }).filter(Boolean);
  return tags.length > 0 ? Array.from(new Set(tags)) : undefined;
}

function normalizeTeam(value, fallbackIndex) {
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    if (lower.includes("orange") || lower === "1") return "orange";
    if (lower.includes("blue") || lower === "0") return "blue";
  }
  if (typeof value === "number") return value === 1 ? "orange" : "blue";
  return fallbackIndex % 2 === 0 ? "blue" : "orange";
}

function readArg(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function looksLikeReplayData(payload) {
  return isRecord(payload) && Array.isArray(payload.frames) && Array.isArray(payload.players);
}

function resolvePlayerId(value, players) {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const key = String(value);
  return players.find((player) => player.id === key || player.name === key)?.id ?? key;
}

function readVector(record, keys) {
  if (!record) return undefined;
  for (const key of keys) {
    const nested = asRecord(record[key]);
    if (nested) {
      const vector = vectorFromRecord(nested);
      if (vector) return vector;
    }
  }
  return vectorFromRecord(record);
}

function vectorFromRecord(record) {
  const x = readNumber(record, ["x", "X", "0"]);
  const y = readNumber(record, ["y", "Y", "1"]);
  const z = readNumber(record, ["z", "Z", "2"]);
  return x === undefined || y === undefined || z === undefined ? undefined : { x, y, z };
}

function readString(record, paths) {
  for (const path of paths) {
    const value = readPath(record, path);
    if (typeof value === "string" || typeof value === "number") return String(value);
  }
  return undefined;
}

function readNumber(record, paths) {
  if (!record) return undefined;
  for (const path of paths) {
    const value = readPath(record, path);
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  }
  return undefined;
}

function readPath(record, path) {
  return path.split(".").reduce((current, key) => {
    if (!isRecord(current)) return undefined;
    return current[key];
  }, record);
}

function findArray(record, paths) {
  for (const path of paths) {
    const value = readPath(record, path);
    if (Array.isArray(value)) return value;
  }
  return undefined;
}

function findNearestFrame(frames, time) {
  return frames.reduce((nearest, frame) => {
    if (!nearest) return frame;
    return Math.abs(frame.time - time) < Math.abs(nearest.time - time) ? frame : nearest;
  }, undefined);
}

function vectorMagnitude(vector) {
  return Math.sqrt(vector.x * vector.x + vector.y * vector.y + vector.z * vector.z);
}

function vectorDistance(a, b) {
  return vectorMagnitude({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
}

function asRecord(value) {
  return isRecord(value) ? value : undefined;
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
