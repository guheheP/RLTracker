export type Team = "blue" | "orange";

export type Vector3D = {
  x: number;
  y: number;
  z: number;
};

export type PlayerSnapshot = {
  id: string;
  name: string;
  team: Team;
  position: Vector3D;
  velocity: Vector3D;
  rotation: Vector3D;
  boost: number;
};

export type Frame = {
  index: number;
  time: number;
  ball: {
    position: Vector3D;
    velocity: Vector3D;
  };
  players: PlayerSnapshot[];
};

export type TouchLabel =
  | "assist"
  | "shot"
  | "pass"
  | "clear"
  | "save"
  | "block"
  | "fifty"
  | "challenge"
  | "carry"
  | "neutral";

export type TouchContextTag =
  | "ground"
  | "aerial"
  | "wall"
  | "backboard"
  | "backward"
  | "fast"
  | "controlled"
  | "recovery-risk";

export type TouchEvent = {
  id: string;
  playerId: string;
  time: number;
  frameIndex: number;
  tags?: TouchLabel[];
  note?: string;
};

export type ReplayData = {
  matchId: string;
  mapName: string;
  duration: number;
  field: {
    width: number;
    length: number;
    goalWidth: number;
    goalHeight: number;
  };
  players: Array<{
    id: string;
    name: string;
    team: Team;
    isSelf?: boolean;
  }>;
  frames: Frame[];
  touches: TouchEvent[];
};

export type TouchMechanics = {
  ballHeight: number;
  carHeight: number;
  carSpeed: number;
  ballSpeedBefore: number;
  ballSpeedAfter: number;
  approachAlignment: number;
  noseAlignment: number;
  shotDirectionAlignment: number;
  touchPower: number;
  aerialControl: number;
  wallProximity: number;
  recoveryRisk: number;
  pitch: number;
  yaw: number;
  roll: number;
};

export type TouchEvaluation = {
  touch: TouchEvent;
  playerName: string;
  team: Team;
  label: TouchLabel;
  qualityScore: number;
  expectedGoalBefore: number;
  expectedGoalAfter: number;
  expectedGoalDelta: number;
  passExpectation: number;
  clearValue: number;
  defensiveValue: number;
  pressureValue: number;
  turnoverRisk: number;
  counterRisk: number;
  mechanics: TouchMechanics;
  contextTags: TouchContextTag[];
  summary: string;
};
