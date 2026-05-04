#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";

const args = process.argv.slice(2);
const input = readArg(args, "--input") ?? args[0];
const output = readArg(args, "--output") ?? args[1];
const rrrocketExe =
  readArg(args, "--rrrocket") ??
  process.env.RRROCKET_EXE ??
  join(
    process.cwd(),
    "tools",
    "rrrocket",
    "rrrocket-0.11.1-x86_64-pc-windows-msvc",
    "rrrocket.exe",
  );
const frameStep = Math.max(1, Math.floor(Number(readArg(args, "--frame-step") ?? "1")));

if (!input || !output) {
  console.error(
    "Usage: node scripts/convert-rrrocket-replay.mjs --input match.replay|rrrocket.json --output match.rltracker.json [--frame-step 1]",
  );
  process.exit(1);
}

const rrrocketPayload = await loadRrrocketPayload(input, rrrocketExe);
const normalized = convertRrrocket(rrrocketPayload, basename(input), frameStep);

await mkdir(dirname(resolve(output)), { recursive: true });
await writeFile(output, `${JSON.stringify(normalized.replay, null, 2)}\n`, "utf8");

console.log(`Wrote ${output}`);
console.log(
  `Frames: ${normalized.replay.frames.length}, players: ${normalized.replay.players.length}, touches: ${normalized.replay.touches.length}`,
);
normalized.warnings.forEach((warning) => console.warn(`Warning: ${warning}`));

async function loadRrrocketPayload(path, exePath) {
  if (extname(path).toLowerCase() !== ".replay") {
    return JSON.parse(await readFile(path, "utf8"));
  }

  const stdout = [];
  const stderr = [];
  const exitCode = await new Promise((resolveExit, reject) => {
    const child = spawn(exePath, ["--network-parse", path], {
      cwd: process.cwd(),
      windowsHide: true,
    });

    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", resolveExit);
  });

  if (exitCode !== 0) {
    throw new Error(
      `rrrocket failed with exit code ${exitCode}: ${Buffer.concat(stderr).toString("utf8").trim()}`,
    );
  }

  return JSON.parse(Buffer.concat(stdout).toString("utf8"));
}

function convertRrrocket(payload, sourceName, frameStepValue) {
  const objects = payload.objects ?? [];
  const names = payload.names ?? [];
  const netFrames = payload.network_frames?.frames ?? [];

  if (!Array.isArray(netFrames) || netFrames.length === 0) {
    throw new Error("rrrocket payload does not contain network_frames.frames.");
  }

  const properties = payload.properties ?? {};
  const firstTime = numberOr(netFrames[0]?.time, 0);
  const activeActors = new Map();
  const priStates = new Map();
  const playersById = new Map();
  const playersByName = new Map();
  const playerStats = Array.isArray(properties.PlayerStats) ? properties.PlayerStats : [];
  const primaryPlayerName = typeof properties.PlayerName === "string" ? properties.PlayerName : undefined;

  playerStats.forEach((entry, index) => {
    const id = playerIdFromPlayerStat(entry) ?? `player-${index + 1}`;
    const player = {
      id,
      name: String(entry?.Name ?? id),
      team: normalizeTeam(entry?.Team, index),
      isSelf: primaryPlayerName ? entry?.Name === primaryPlayerName : index === 0,
    };
    playersById.set(id, player);
    playersByName.set(player.name, player);
  });

  const highlightsByFrame = groupHighlights(properties.HighLights);
  const highlightTouches = [];
  const replayFrames = [];
  const warnings = [];

  for (let frameIndex = 0; frameIndex < netFrames.length; frameIndex += 1) {
    const frame = netFrames[frameIndex];

    for (const actorId of frame.deleted_actors ?? []) {
      activeActors.delete(actorId);
    }

    for (const newActor of frame.new_actors ?? []) {
      const name = names[newActor.name_id] ?? `actor-${newActor.actor_id}`;
      const objectName = objects[newActor.object_id] ?? "";
      const kind = classifyActor(name, objectName);
      const actor = {
        id: newActor.actor_id,
        name,
        objectName,
        kind,
        rb: rigidBodyFromInitialTrajectory(newActor.initial_trajectory),
        priActor: undefined,
        team: teamFromActorObject(objectName),
        boost: 0,
        hidden: false,
        vehicleActor: undefined,
      };
      activeActors.set(newActor.actor_id, actor);

      if (kind === "pri" && !priStates.has(newActor.actor_id)) {
        priStates.set(newActor.actor_id, {});
      }
    }

    for (const update of frame.updated_actors ?? []) {
      const actor = activeActors.get(update.actor_id);
      const attrName = objects[update.object_id] ?? "";
      const attribute = update.attribute ?? {};

      if (attrName === "TAGame.RBActor_TA:ReplicatedRBState" && actor) {
        const rb = rigidBodyFromAttribute(attribute);
        if (rb) actor.rb = rb;
      } else if (attrName === "Engine.Pawn:PlayerReplicationInfo" && actor) {
        actor.priActor = activeActorId(attribute);
      } else if (attrName === "TAGame.Car_TA:TeamPaint" && actor) {
        actor.team = normalizeTeamNumber(attribute.TeamPaint?.team);
      } else if (attrName === "TAGame.CarComponent_TA:Vehicle" && actor) {
        actor.vehicleActor = activeActorId(attribute);
      } else if (attrName === "TAGame.CarComponent_Boost_TA:ReplicatedBoost" && actor) {
        const vehicle = activeActors.get(actor.vehicleActor);
        if (vehicle) {
          vehicle.boost = numberOr(attribute.ReplicatedBoost?.boost_amount, vehicle.boost ?? 0);
        }
      } else if (attrName === "Engine.Actor:bHidden" && actor) {
        actor.hidden = Boolean(attribute.Boolean);
      } else if (attrName === "Engine.PlayerReplicationInfo:PlayerName") {
        const pri = ensurePriState(priStates, update.actor_id);
        pri.name = typeof attribute.String === "string" ? attribute.String : pri.name;
      } else if (attrName === "Engine.PlayerReplicationInfo:Team") {
        const pri = ensurePriState(priStates, update.actor_id);
        pri.team = teamFromTeamActor(activeActors.get(activeActorId(attribute)));
      } else if (attrName === "Engine.PlayerReplicationInfo:UniqueId") {
        const pri = ensurePriState(priStates, update.actor_id);
        pri.uniqueId = uniqueIdKey(attribute.UniqueId) ?? pri.uniqueId;
      } else if (attrName === "Engine.PlayerReplicationInfo:PlayerID") {
        const pri = ensurePriState(priStates, update.actor_id);
        pri.playerNumber = numberOr(attribute.Int, pri.playerNumber);
      }
    }

    for (const touch of buildHighlightTouchesForFrame({
      frameIndex,
      frame,
      highlights: highlightsByFrame.get(frameIndex) ?? [],
      activeActors,
      priStates,
      playersById,
      playersByName,
      firstTime,
    })) {
      highlightTouches.push(touch);
    }

    if (frameIndex % frameStepValue !== 0 && !highlightsByFrame.has(frameIndex) && frameIndex !== netFrames.length - 1) {
      continue;
    }

    const snapshot = buildFrameSnapshot({
      frameIndex,
      frame,
      activeActors,
      priStates,
      playersById,
      playersByName,
      firstTime,
    });

    if (snapshot) {
      replayFrames.push(snapshot);
    }
  }

  if (replayFrames.length === 0) {
    throw new Error("No readable ball frames were produced from rrrocket network data.");
  }

  const inferredTouches = inferTouches(replayFrames, Array.from(playersById.values()));
  const touches = mergeTouches(inferredTouches, highlightTouches);
  if (highlightTouches.length === 0) {
    warnings.push("rrrocket HighLights were not found, so touches were inferred from ball velocity changes.");
  }

  for (const frame of replayFrames) {
    for (const player of frame.players) {
      if (!playersById.has(player.id)) {
        playersById.set(player.id, {
          id: player.id,
          name: player.name,
          team: player.team,
        });
      }
    }
  }

  return {
    warnings,
    replay: {
      matchId: String(properties.Id ?? properties.MatchGUID ?? sourceName.replace(/\.[^.]+$/, "")),
      mapName: String(properties.MapName ?? "Unknown Arena"),
      duration: replayFrames[replayFrames.length - 1].time,
      field: {
        width: 8192,
        length: 10280,
        goalWidth: 1786,
        goalHeight: 642,
      },
      players: Array.from(playersById.values()),
      frames: replayFrames,
      touches,
    },
  };
}

function buildFrameSnapshot({
  frameIndex,
  frame,
  activeActors,
  priStates,
  playersById,
  playersByName,
  firstTime,
}) {
  const ballActor = bestActiveActor(activeActors, "ball");
  const ball = ballActor?.rb;
  if (!ball?.position) return undefined;

  const playersBySnapshotId = new Map();
  for (const actor of activeActors.values()) {
    if (actor.kind !== "car" || actor.hidden || !actor.rb?.position) continue;
    const player = resolvePlayerForCar(actor, priStates, playersById, playersByName);
    const id = player?.id ?? `car-${actor.name}`;
    const snapshot = {
      id,
      name: player?.name ?? actor.name,
      team: player?.team ?? actor.team ?? "blue",
      position: actor.rb.position,
      velocity: actor.rb.velocity ?? { x: 0, y: 0, z: 0 },
      rotation: actor.rb.rotation ?? { x: 0, y: 0, z: 0 },
      boost: actor.boost ?? 0,
    };
    playersBySnapshotId.set(id, snapshot);
  }

  return {
    index: frameIndex,
    time: Math.max(0, numberOr(frame.time, firstTime) - firstTime),
    ball: {
      position: ball.position,
      velocity: ball.velocity ?? { x: 0, y: 0, z: 0 },
    },
    players: Array.from(playersBySnapshotId.values()).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function buildHighlightTouchesForFrame({
  frameIndex,
  frame,
  highlights,
  activeActors,
  priStates,
  playersById,
  playersByName,
  firstTime,
}) {
  return highlights
    .map((highlight, index) => {
      const car = Array.from(activeActors.values()).find(
        (actor) => actor.kind === "car" && actor.name === highlight.CarName,
      );
      const player = car ? resolvePlayerForCar(car, priStates, playersById, playersByName) : undefined;
      if (!player) return undefined;

      const isGoal = highlight.GoalActorName && highlight.GoalActorName !== "None";
      return {
        id: `highlight-${frameIndex}-${index + 1}`,
        playerId: player.id,
        time: Math.max(0, numberOr(frame.time, firstTime) - firstTime),
        frameIndex,
        tags: isGoal ? ["shot"] : undefined,
        note: isGoal
          ? `rrrocket highlight: ${highlight.CarName} scored or forced a goal event.`
          : `rrrocket highlight: ${highlight.CarName} touched ${highlight.BallName}.`,
      };
    })
    .filter(Boolean);
}

function bestActiveActor(activeActors, kind) {
  return Array.from(activeActors.values())
    .filter((actor) => actor.kind === kind && !actor.hidden && actor.rb?.position)
    .sort((a, b) => b.id - a.id)[0];
}

function resolvePlayerForCar(actor, priStates, playersById, playersByName) {
  const pri = priStates.get(actor.priActor);
  if (!pri) return undefined;

  if (pri.uniqueId && playersById.has(pri.uniqueId)) {
    return playersById.get(pri.uniqueId);
  }

  if (pri.name && playersByName.has(pri.name)) {
    return playersByName.get(pri.name);
  }

  if (pri.name) {
    const id = pri.uniqueId ?? `player-${pri.playerNumber ?? pri.name}`;
    const player = {
      id,
      name: pri.name,
      team: pri.team ?? actor.team ?? "blue",
    };
    playersById.set(id, player);
    playersByName.set(player.name, player);
    return player;
  }

  return undefined;
}

function rigidBodyFromAttribute(attribute) {
  const rb = attribute.RigidBody;
  if (!rb?.location) return undefined;

  return {
    position: vector(rb.location),
    velocity: vector(rb.linear_velocity),
    angularVelocity: vector(rb.angular_velocity),
    rotation: rotationFromQuaternion(rb.rotation),
  };
}

function rigidBodyFromInitialTrajectory(trajectory) {
  if (!trajectory?.location) return undefined;
  return {
    position: vector(trajectory.location),
    velocity: { x: 0, y: 0, z: 0 },
    rotation: rotationFromRotator(trajectory.rotation),
  };
}

function rotationFromQuaternion(rotation) {
  if (!rotation || !Number.isFinite(rotation.x) || !Number.isFinite(rotation.y) || !Number.isFinite(rotation.z) || !Number.isFinite(rotation.w)) {
    return { x: 0, y: 0, z: 0 };
  }

  const { x, y, z, w } = rotation;
  const sinRoll = 2 * (w * x + y * z);
  const cosRoll = 1 - 2 * (x * x + y * y);
  const roll = Math.atan2(sinRoll, cosRoll);
  const sinPitch = 2 * (w * y - z * x);
  const pitch = Math.abs(sinPitch) >= 1 ? Math.sign(sinPitch) * Math.PI / 2 : Math.asin(sinPitch);
  const sinYaw = 2 * (w * z + x * y);
  const cosYaw = 1 - 2 * (y * y + z * z);
  const yawAroundZ = Math.atan2(sinYaw, cosYaw);

  return {
    x: pitch,
    y: normalizeAngle(Math.PI / 2 - yawAroundZ),
    z: roll,
  };
}

function rotationFromRotator(rotation) {
  if (!rotation) return { x: 0, y: 0, z: 0 };
  const toRadians = (value) => (Number.isFinite(value) ? value * Math.PI / 32768 : 0);
  return {
    x: toRadians(rotation.pitch),
    y: toRadians(rotation.yaw),
    z: toRadians(rotation.roll),
  };
}

function inferTouches(frames, players) {
  const touches = [];
  let lastTouchTime = -Infinity;

  for (let index = 1; index < frames.length; index += 1) {
    const previous = frames[index - 1];
    const frame = frames[index];
    if (frame.time - lastTouchTime < 0.45 || frame.players.length === 0) continue;

    const speedDelta = magnitude(frame.ball.velocity) - magnitude(previous.ball.velocity);
    const directionDelta = magnitude({
      x: frame.ball.velocity.x - previous.ball.velocity.x,
      y: frame.ball.velocity.y - previous.ball.velocity.y,
      z: frame.ball.velocity.z - previous.ball.velocity.z,
    });
    const nearest = frame.players
      .map((player) => ({
        player,
        distance: distance(player.position, frame.ball.position),
      }))
      .sort((a, b) => a.distance - b.distance)[0];

    if (!nearest || nearest.distance > 420 || directionDelta < 420) continue;

    lastTouchTime = frame.time;
    touches.push({
      id: `inferred-${touches.length + 1}`,
      playerId: nearest.player.id,
      time: frame.time,
      frameIndex: frame.index,
      tags: speedDelta > 900 ? ["shot"] : undefined,
      note: "rrrocket trajectory inference: nearest car plus ball velocity change.",
    });
  }

  if (touches.length === 0 && frames.length > 0 && players[0]) {
    const frame = frames[Math.floor(frames.length / 2)];
    touches.push({
      id: "inferred-1",
      playerId: players[0].id,
      time: frame.time,
      frameIndex: frame.index,
      note: "Fallback touch because no touch candidate was found.",
    });
  }

  return touches;
}

function mergeTouches(inferredTouches, highlightTouches) {
  const merged = [...highlightTouches];
  for (const touch of inferredTouches) {
    const duplicate = merged.some(
      (candidate) =>
        candidate.playerId === touch.playerId &&
        Math.abs(candidate.time - touch.time) < 0.35,
    );
    if (!duplicate) merged.push(touch);
  }

  return merged.sort((a, b) => a.time - b.time).map((touch, index) => ({
    ...touch,
    id: touch.id.startsWith("highlight-") ? touch.id : `touch-${index + 1}`,
  }));
}

function groupHighlights(highlights) {
  const grouped = new Map();
  if (!Array.isArray(highlights)) return grouped;

  for (const highlight of highlights) {
    const frame = Number(highlight?.frame);
    if (!Number.isInteger(frame)) continue;
    if (!grouped.has(frame)) grouped.set(frame, []);
    grouped.get(frame).push(highlight);
  }

  return grouped;
}

function playerIdFromPlayerStat(entry) {
  const fields = entry?.PlayerID?.fields;
  const epic = fields?.EpicAccountId;
  if (typeof epic === "string" && epic) return `epic:${epic}`;
  const uid = fields?.Uid ?? entry?.OnlineID;
  const platform = entry?.Platform?.value;
  if (typeof uid === "string" && uid !== "0" && uid !== "") {
    return platform === "OnlinePlatform_Steam" ? `steam:${uid}` : `id:${uid}`;
  }
  return typeof entry?.Name === "string" ? `name:${entry.Name}` : undefined;
}

function uniqueIdKey(uniqueId) {
  const remote = uniqueId?.remote_id;
  if (remote?.Epic) return `epic:${remote.Epic}`;
  if (remote?.Steam) return `steam:${remote.Steam}`;
  if (remote?.PsyNet) return `psynet:${remote.PsyNet}`;
  return undefined;
}

function classifyActor(name, objectName) {
  if (/^Ball_TA_/i.test(name) || /Archetypes\.Ball|TAGame\.Ball_TA$/i.test(objectName)) return "ball";
  if (/^Car_TA_/i.test(name) || /^TAGame\.Car_TA$|Archetypes\.Car\.Car_Default/i.test(objectName)) return "car";
  if (/^PRI_TA_/i.test(name) || /Default__PRI_TA|PlayerReplicationInfo$/i.test(objectName)) return "pri";
  if (/Team\d$/i.test(objectName) || /^Team_/i.test(name)) return "team";
  return "other";
}

function teamFromActorObject(objectName) {
  if (/Team0$/i.test(objectName)) return "blue";
  if (/Team1$/i.test(objectName)) return "orange";
  return undefined;
}

function teamFromTeamActor(actor) {
  if (!actor) return undefined;
  return actor.team ?? teamFromActorObject(actor.objectName);
}

function normalizeTeam(value, fallbackIndex) {
  const team = normalizeTeamNumber(value);
  if (team) return team;
  return fallbackIndex % 2 === 0 ? "blue" : "orange";
}

function normalizeTeamNumber(value) {
  if (value === 0 || value === "0") return "blue";
  if (value === 1 || value === "1") return "orange";
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    if (lower.includes("blue")) return "blue";
    if (lower.includes("orange")) return "orange";
  }
  return undefined;
}

function activeActorId(attribute) {
  const activeActor = attribute?.ActiveActor;
  return activeActor?.active ? activeActor.actor : undefined;
}

function ensurePriState(priStates, actorId) {
  if (!priStates.has(actorId)) priStates.set(actorId, {});
  return priStates.get(actorId);
}

function vector(value) {
  if (!value) return undefined;
  return {
    x: numberOr(value.x, 0),
    y: numberOr(value.y, 0),
    z: numberOr(value.z, 0),
  };
}

function magnitude(value) {
  return Math.sqrt(value.x * value.x + value.y * value.y + value.z * value.z);
}

function distance(a, b) {
  return magnitude({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
}

function numberOr(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeAngle(value) {
  let angle = value;
  while (angle <= -Math.PI) angle += Math.PI * 2;
  while (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}

function readArg(values, name) {
  const index = values.indexOf(name);
  return index >= 0 ? values[index + 1] : undefined;
}
