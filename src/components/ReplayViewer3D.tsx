import { Html, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import type { Frame, ReplayData, TouchEvaluation, Vector3D } from "../types/replay";
import { lerpVector, magnitude, subtract } from "../lib/vector";

const SCALE = 0.01;
const ARENA_WALL_HEIGHT = 2044;
const ARENA_CORNER_RADIUS = 1150;

const PHASE_TOUCHING = "\u30bf\u30c3\u30c1\u4e2d";
const PHASE_RECENT = "\u76f4\u8fd1";
const PHASE_NEXT = "\u6b21";

type ReplayViewer3DProps = {
  replay: ReplayData;
  currentTime: number;
  selectedTouch?: TouchEvaluation;
  evaluations: TouchEvaluation[];
  onSelectTouch: (id: string) => void;
};

const toScene = (vector: Vector3D): [number, number, number] => [
  vector.x * SCALE,
  vector.z * SCALE,
  vector.y * SCALE,
];

const teamColor = {
  blue: "#38bdf8",
  orange: "#fb923c",
};

const labelText = {
  assist: "\u30a2\u30b7\u30b9\u30c8",
  shot: "\u30b7\u30e5\u30fc\u30c8",
  pass: "\u30d1\u30b9",
  clear: "\u30af\u30ea\u30a2",
  save: "\u30bb\u30fc\u30d6",
  block: "\u30d6\u30ed\u30c3\u30af",
  fifty: "50/50",
  challenge: "\u30c1\u30e3\u30ec\u30f3\u30b8",
  carry: "\u30ad\u30e3\u30ea\u30fc",
  neutral: "\u30cb\u30e5\u30fc\u30c8\u30e9\u30eb",
};

const teamText = {
  blue: "BLUE",
  orange: "ORANGE",
};

const findPlaybackEvaluation = (evaluations: TouchEvaluation[], currentTime: number) => {
  if (evaluations.length === 0) return undefined;

  const sorted = [...evaluations].sort((a, b) => a.touch.time - b.touch.time);
  const next = sorted.find((evaluation) => evaluation.touch.time >= currentTime);
  const previous = [...sorted].reverse().find((evaluation) => evaluation.touch.time <= currentTime);
  const nearest =
    previous && next
      ? currentTime - previous.touch.time <= next.touch.time - currentTime
        ? previous
        : next
      : previous ?? next;

  if (!nearest) return undefined;

  const offset = currentTime - nearest.touch.time;
  const phase = Math.abs(offset) < 0.35 ? PHASE_TOUCHING : offset > 0 ? PHASE_RECENT : PHASE_NEXT;
  return { evaluation: nearest, offset, phase };
};

const findCurrentFrame = (frames: Frame[], currentTime: number) => {
  if (currentTime <= frames[0].time) {
    return frames[0];
  }

  if (currentTime >= frames[frames.length - 1].time) {
    return frames[frames.length - 1];
  }

  const nextIndex = findNextFrameIndex(frames, currentTime);
  const next = frames[nextIndex];
  const previous = frames[nextIndex - 1] ?? next;
  const frameDelta = Math.max(0.001, next.time - previous.time);
  const t = (currentTime - previous.time) / frameDelta;

  return {
    ...next,
    time: currentTime,
    ball: {
      position: interpolatePosition(
        previous.ball.position,
        previous.ball.velocity,
        next.ball.position,
        next.ball.velocity,
        t,
        frameDelta,
      ),
      velocity: lerpVector(previous.ball.velocity, next.ball.velocity, t),
    },
    players: next.players.map((player) => {
      const previousPlayer = previous.players.find((entry) => entry.id === player.id) ?? player;
      return {
        ...player,
        position: interpolatePosition(
          previousPlayer.position,
          previousPlayer.velocity,
          player.position,
          player.velocity,
          t,
          frameDelta,
        ),
        velocity: lerpVector(previousPlayer.velocity, player.velocity, t),
        rotation: lerpRotation(previousPlayer.rotation, player.rotation, t),
      };
    }),
  };
};

const findNextFrameIndex = (frames: Frame[], currentTime: number) => {
  let low = 0;
  let high = frames.length - 1;

  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (frames[mid].time < currentTime) low = mid + 1;
    else high = mid;
  }

  return low;
};

const interpolatePosition = (
  previousPosition: Vector3D,
  previousVelocity: Vector3D,
  nextPosition: Vector3D,
  nextVelocity: Vector3D,
  t: number,
  dt: number,
) => {
  const displacement = magnitude(subtract(nextPosition, previousPosition));
  if (dt > 0.12 || displacement > 1600) {
    return lerpVector(previousPosition, nextPosition, t);
  }

  const smooth = hermiteVector(previousPosition, previousVelocity, nextPosition, nextVelocity, t, dt);
  const linear = lerpVector(previousPosition, nextPosition, t);
  const maxOvershoot = Math.max(80, displacement * 0.35);

  if (magnitude(subtract(smooth, linear)) > maxOvershoot) {
    return linear;
  }

  return smooth;
};

const hermiteVector = (
  p0: Vector3D,
  v0: Vector3D,
  p1: Vector3D,
  v1: Vector3D,
  t: number,
  dt: number,
): Vector3D => {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  return {
    x: h00 * p0.x + h10 * dt * v0.x + h01 * p1.x + h11 * dt * v1.x,
    y: h00 * p0.y + h10 * dt * v0.y + h01 * p1.y + h11 * dt * v1.y,
    z: h00 * p0.z + h10 * dt * v0.z + h01 * p1.z + h11 * dt * v1.z,
  };
};

const lerpRotation = (previous: Vector3D, next: Vector3D, t: number): Vector3D => ({
  x: lerpAngle(previous.x, next.x, t),
  y: lerpAngle(previous.y, next.y, t),
  z: lerpAngle(previous.z, next.z, t),
});

const lerpAngle = (a: number, b: number, t: number) => {
  const delta = normalizeAngle(b - a);
  return normalizeAngle(a + delta * t);
};

const normalizeAngle = (value: number) => {
  let angle = value;
  while (angle <= -Math.PI) angle += Math.PI * 2;
  while (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
};

function Field({ replay }: { replay: ReplayData }) {
  const width = replay.field.width * SCALE;
  const length = replay.field.length * SCALE;
  const goalWidth = replay.field.goalWidth * SCALE;
  const goalHeight = replay.field.goalHeight * SCALE;

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[width, length]} />
        <meshStandardMaterial color="#20342f" roughness={0.9} />
      </mesh>
      <lineSegments position={[0, 0.03, 0]}>
        <edgesGeometry args={[new THREE.BoxGeometry(width, 0.08, length)]} />
        <lineBasicMaterial color="#d8f3dc" transparent opacity={0.45} />
      </lineSegments>
      <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[9.8, 10.1, 80]} />
        <meshBasicMaterial color="#d8f3dc" transparent opacity={0.32} />
      </mesh>
      <mesh position={[0, 0.07, 0]}>
        <boxGeometry args={[width, 0.04, 0.18]} />
        <meshBasicMaterial color="#d8f3dc" transparent opacity={0.35} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[0, goalHeight / 2, side * length / 2]}>
          <mesh>
            <boxGeometry args={[goalWidth, goalHeight, 0.36]} />
            <meshStandardMaterial color={side > 0 ? "#7c2d12" : "#0f766e"} transparent opacity={0.28} />
          </mesh>
          <mesh position={[0, -goalHeight / 2 - 0.03, side * -0.8]}>
            <boxGeometry args={[goalWidth, 0.08, 1.6]} />
            <meshBasicMaterial color={side > 0 ? "#fb923c" : "#38bdf8"} transparent opacity={0.55} />
          </mesh>
        </group>
      ))}
      <ArenaShell replay={replay} />
    </group>
  );
}

function ArenaShell({ replay }: { replay: ReplayData }) {
  const width = replay.field.width * SCALE;
  const length = replay.field.length * SCALE;
  const wallHeight = ARENA_WALL_HEIGHT * SCALE;
  const radius = ARENA_CORNER_RADIUS * SCALE;
  const glassMaterial = {
    color: "#7dd3fc",
    transparent: true,
    opacity: 0.12,
    roughness: 0.28,
    metalness: 0.06,
    side: THREE.DoubleSide,
    depthWrite: false,
  };
  const cornerCenters = [
    { x: 1, z: 1, thetaStart: 0 },
    { x: -1, z: 1, thetaStart: -Math.PI / 2 },
    { x: -1, z: -1, thetaStart: Math.PI },
    { x: 1, z: -1, thetaStart: Math.PI / 2 },
  ];

  return (
    <group>
      {[-1, 1].map((side) => (
        <mesh key={`side-wall-${side}`} position={[side * width / 2, wallHeight / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[length - radius * 2, wallHeight, 12, 4]} />
          <meshStandardMaterial {...glassMaterial} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={`back-wall-${side}`} position={[0, wallHeight / 2, side * length / 2]}>
          <planeGeometry args={[width - radius * 2, wallHeight, 12, 4]} />
          <meshStandardMaterial {...glassMaterial} />
        </mesh>
      ))}
      {cornerCenters.map((corner) => (
        <mesh
          key={`corner-${corner.x}-${corner.z}`}
          position={[corner.x * (width / 2 - radius), wallHeight / 2, corner.z * (length / 2 - radius)]}
        >
          <cylinderGeometry args={[radius, radius, wallHeight, 32, 4, true, corner.thetaStart, Math.PI / 2]} />
          <meshStandardMaterial {...glassMaterial} opacity={0.16} />
        </mesh>
      ))}
      <mesh position={[0, wallHeight, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width - radius * 0.7, length - radius * 0.7, 16, 20]} />
        <meshStandardMaterial color="#93c5fd" transparent opacity={0.08} roughness={0.3} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <lineSegments position={[0, wallHeight + 0.02, 0]}>
        <edgesGeometry args={[new THREE.BoxGeometry(width - radius * 0.7, 0.04, length - radius * 0.7)]} />
        <lineBasicMaterial color="#7dd3fc" transparent opacity={0.24} />
      </lineSegments>
    </group>
  );
}

function Car({ frame, playerId }: { frame: Frame; playerId: string }) {
  const player = frame.players.find((entry) => entry.id === playerId);
  if (!player) {
    return null;
  }

  return (
    <group position={toScene(player.position)} rotation={[player.rotation.x, player.rotation.y, player.rotation.z]}>
      <mesh castShadow>
        <boxGeometry args={[1.65, 0.65, 2.55]} />
        <meshStandardMaterial color={teamColor[player.team]} roughness={0.46} metalness={0.18} />
      </mesh>
      <mesh position={[0, 0.46, -0.18]} castShadow>
        <boxGeometry args={[1.1, 0.45, 1.15]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.25} transparent opacity={0.36} />
      </mesh>
      <mesh position={[0, 0.12, 1.65]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.22, 0.58, 18]} />
        <meshStandardMaterial color="#f8fafc" emissive="#f8fafc" emissiveIntensity={0.18} />
      </mesh>
      <Html distanceFactor={42} position={[0, 1.6, 0]} center className="player-tag">
        {player.name}
      </Html>
    </group>
  );
}

function GroundShadow({
  position,
  color,
  radiusX,
  radiusZ,
  opacity,
}: {
  position: Vector3D;
  color: string;
  radiusX: number;
  radiusZ: number;
  opacity: number;
}) {
  const [x, height, z] = toScene(position);
  const heightFactor = THREE.MathUtils.clamp(height / 20, 0, 1);
  const shadowOpacity = Math.max(opacity * 0.28, opacity * (1 - heightFactor * 0.72));
  const spread = 1 + heightFactor * 1.25;
  const tint = new THREE.Color(color).lerp(new THREE.Color("#020617"), 0.54).getStyle();
  const coreTint = new THREE.Color(color).lerp(new THREE.Color("#020617"), 0.34).getStyle();

  return (
    <group position={[x, 0.045, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
      <mesh scale={[radiusX * spread * 1.35, radiusZ * spread * 1.35, 1]}>
        <circleGeometry args={[1, 36]} />
        <meshBasicMaterial color={tint} transparent opacity={shadowOpacity * 0.36} depthWrite={false} />
      </mesh>
      <mesh scale={[radiusX * spread * 0.86, radiusZ * spread * 0.86, 1]} position={[0, 0, 0.002]}>
        <circleGeometry args={[1, 36]} />
        <meshBasicMaterial color={coreTint} transparent opacity={shadowOpacity} depthWrite={false} />
      </mesh>
    </group>
  );
}

function TouchMarker({
  replay,
  evaluation,
  onSelectTouch,
}: {
  replay: ReplayData;
  evaluation: TouchEvaluation;
  onSelectTouch: (id: string) => void;
}) {
  const frame = replay.frames.find((entry) => entry.index === evaluation.touch.frameIndex);
  if (!frame) {
    return null;
  }

  const [x, y, z] = toScene(frame.ball.position);
  const markerColor = teamColor[evaluation.team];

  return (
    <group position={[x, y, z]}>
      {y > 0.5 && (
        <mesh position={[0, -y / 2, 0]}>
          <cylinderGeometry args={[0.025, 0.025, y, 8]} />
          <meshBasicMaterial color={markerColor} transparent opacity={0.52} />
        </mesh>
      )}
      <mesh onClick={() => onSelectTouch(evaluation.touch.id)} scale={1.35}>
        <sphereGeometry args={[0.72, 24, 24]} />
        <meshStandardMaterial color={markerColor} emissive={markerColor} emissiveIntensity={0.45} />
      </mesh>
    </group>
  );
}

function PlaybackCallout({ evaluations, currentTime }: { evaluations: TouchEvaluation[]; currentTime: number }) {
  const play = findPlaybackEvaluation(evaluations, currentTime);

  if (!play) {
    return null;
  }

  const { evaluation, phase, offset } = play;
  const offsetText =
    phase === PHASE_TOUCHING
      ? `${evaluation.touch.time.toFixed(1)}s`
      : `${phase} ${Math.abs(offset).toFixed(1)}s`;

  return (
    <div className={`play-callout play-callout--${evaluation.label} play-callout--team-${evaluation.team}`}>
      <div className="play-callout__main">
        <span className={`team-pill team-pill--${evaluation.team}`}>{teamText[evaluation.team]}</span>
        <span className={`touch-chip touch-chip--${evaluation.label}`}>{labelText[evaluation.label]}</span>
        <strong>{evaluation.playerName}</strong>
        <small>{offsetText}</small>
      </div>
      <div className="play-callout__metrics">
        <span>Score <b>{evaluation.qualityScore}</b></span>
        <span>xG <b>{formatSigned(evaluation.expectedGoalDelta)}</b></span>
        <span>Def <b>{formatPercent(evaluation.defensiveValue)}</b></span>
      </div>
    </div>
  );
}

const formatSigned = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded > 0 ? `+${rounded.toFixed(2)}` : rounded.toFixed(2);
};

const formatPercent = (value: number) => `${Math.round(value * 100)}%`;

export default function ReplayViewer3D({
  replay,
  currentTime,
  selectedTouch,
  evaluations,
  onSelectTouch,
}: ReplayViewer3DProps) {
  const frame = useMemo(() => findCurrentFrame(replay.frames, currentTime), [currentTime, replay.frames]);

  return (
    <div className="viewer-shell">
      <PlaybackCallout evaluations={evaluations} currentTime={currentTime} />
      <Canvas
        shadows
        camera={{ position: [0, 72, -92], fov: 48, near: 0.1, far: 500 }}
        gl={{ antialias: true, alpha: false, preserveDrawingBuffer: true }}
      >
        <color attach="background" args={["#101820"]} />
        <fog attach="fog" args={["#101820", 130, 235]} />
        <ambientLight intensity={0.64} />
        <directionalLight castShadow position={[22, 42, -18]} intensity={1.7} shadow-mapSize={[2048, 2048]} />
        <Field replay={replay} />
        <GroundShadow position={frame.ball.position} color="#f8fafc" radiusX={1.08} radiusZ={1.08} opacity={0.42} />
        <mesh position={toScene(frame.ball.position)} castShadow>
          <sphereGeometry args={[0.92, 32, 32]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.32} metalness={0.08} />
        </mesh>
        {frame.players.map((player) => (
          <GroundShadow
            key={`shadow-${player.id}`}
            position={player.position}
            color={teamColor[player.team]}
            radiusX={1.2}
            radiusZ={1.85}
            opacity={0.32}
          />
        ))}
        {replay.players.map((player) => (
          <Car key={player.id} frame={frame} playerId={player.id} />
        ))}
        {selectedTouch && (
          <TouchMarker
            replay={replay}
            evaluation={selectedTouch}
            onSelectTouch={onSelectTouch}
          />
        )}
        <OrbitControls enablePan enableZoom maxPolarAngle={Math.PI / 2.08} target={[0, 0, 0]} />
      </Canvas>
    </div>
  );
}
