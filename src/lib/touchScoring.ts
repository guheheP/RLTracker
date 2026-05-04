import type {
  Frame,
  PlayerSnapshot,
  ReplayData,
  Team,
  TouchContextTag,
  TouchEvaluation,
  TouchLabel,
  TouchMechanics,
  Vector3D,
} from "../types/replay";
import { clamp, distance, dot, magnitude, normalize, subtract } from "./vector";

const BALL_MAX_SPEED = 6000;
const CAR_REACH_RADIUS = 1900;

type ThreatState = {
  position: Vector3D;
  velocity: Vector3D;
};

const attackingGoalY = (team: Team, replay: ReplayData) => {
  return team === "blue" ? replay.field.length / 2 : -replay.field.length / 2;
};

const defendingGoalY = (team: Team, replay: ReplayData) => {
  return team === "blue" ? -replay.field.length / 2 : replay.field.length / 2;
};

const opponentTeam = (team: Team): Team => (team === "blue" ? "orange" : "blue");

const goalCenter = (team: Team, replay: ReplayData): Vector3D => ({
  x: 0,
  y: attackingGoalY(team, replay),
  z: replay.field.goalHeight * 0.48,
});

const goalAngleScore = (position: Vector3D, team: Team, replay: ReplayData) => {
  const y = attackingGoalY(team, replay);
  const leftPost = { x: -replay.field.goalWidth / 2, y, z: 0 };
  const rightPost = { x: replay.field.goalWidth / 2, y, z: 0 };
  const toLeft = normalize(subtract(leftPost, position));
  const toRight = normalize(subtract(rightPost, position));
  const angle = Math.acos(clamp(dot(toLeft, toRight), -1, 1));
  return clamp(angle / 0.75);
};

const signedAlignment = (a: Vector3D, b: Vector3D) => {
  if (magnitude(a) < 1 || magnitude(b) < 1) {
    return 0;
  }

  return dot(normalize(a), normalize(b));
};

const positiveAlignment = (a: Vector3D, b: Vector3D) => {
  return clamp((signedAlignment(a, b) + 1) / 2);
};

const carForward = (rotation: Vector3D): Vector3D => {
  const pitch = rotation.x;
  const yaw = rotation.y;
  return normalize({
    x: Math.sin(yaw) * Math.cos(pitch),
    y: Math.cos(yaw) * Math.cos(pitch),
    z: -Math.sin(pitch),
  });
};

export const estimateExpectedGoal = (
  state: ThreatState,
  team: Team,
  replay: ReplayData,
) => {
  const target = goalCenter(team, replay);
  const toGoal = normalize(subtract(target, state.position));
  const forwardSpeed = Math.max(0, dot(state.velocity, toGoal));
  const speedScore = clamp(forwardSpeed / BALL_MAX_SPEED);
  const distanceScore = clamp(
    1 - distance(state.position, target) / (replay.field.length * 0.95),
  );
  const angleScore = goalAngleScore(state.position, team, replay);
  const centerScore = clamp(1 - Math.abs(state.position.x) / (replay.field.width / 2));
  const heightScore = clamp(1 - Math.max(0, state.position.z - replay.field.goalHeight) / 1700);

  const raw =
    0.08 +
    speedScore * 0.34 +
    distanceScore * 0.25 +
    angleScore * 0.22 +
    centerScore * 0.08 +
    heightScore * 0.03;

  const isMovingAtGoal = forwardSpeed > 300;
  return clamp(isMovingAtGoal ? raw : raw * 0.42, 0.01, 0.92);
};

const estimatePassExpectation = (
  postFrame: Frame,
  playerId: string,
  team: Team,
  replay: ReplayData,
) => {
  const ball = postFrame.ball;
  const ballDirection = normalize(ball.velocity);
  const teammates = postFrame.players.filter(
    (player) => player.team === team && player.id !== playerId,
  );

  if (teammates.length === 0 || magnitude(ball.velocity) < 150) {
    return 0;
  }

  return teammates.reduce((best, teammate) => {
    const toMate = subtract(teammate.position, ball.position);
    const alignment = clamp(dot(ballDirection, normalize(toMate)));
    const interceptDistance = Math.abs(distance(ball.position, teammate.position) - 2300);
    const rangeScore = clamp(1 - interceptDistance / 4200);
    const laneAhead = dot(ball.velocity, toMate) > 0 ? 1 : 0;
    const boxThreat = clamp(
      (attackingGoalY(team, replay) * (team === "blue" ? 1 : -1) -
        teammate.position.y * (team === "blue" ? 1 : -1)) /
        replay.field.length,
      0.15,
      1,
    );

    return Math.max(best, alignment * 0.55 + rangeScore * 0.25 + boxThreat * 0.2 * laneAhead);
  }, 0);
};

const estimateClearValue = (preFrame: Frame, postFrame: Frame, team: Team, replay: ReplayData) => {
  const ownGoalY = defendingGoalY(team, replay);
  const ownGoal = { x: 0, y: ownGoalY, z: replay.field.goalHeight * 0.45 };
  const preThreat = estimateExpectedGoal(preFrame.ball, opponentTeam(team), replay);
  const postDistanceGain =
    distance(postFrame.ball.position, ownGoal) - distance(preFrame.ball.position, ownGoal);
  const movedAway = clamp(postDistanceGain / 3200);
  const towardMidfield =
    team === "blue"
      ? clamp((postFrame.ball.position.y - preFrame.ball.position.y) / 2400)
      : clamp((preFrame.ball.position.y - postFrame.ball.position.y) / 2400);

  return clamp(preThreat * 0.58 + movedAway * 0.28 + towardMidfield * 0.14);
};

const estimateTeamControl = (players: PlayerSnapshot[], ball: Vector3D, reach = CAR_REACH_RADIUS) => {
  return players.reduce((best, player) => {
    return Math.max(best, clamp(1 - distance(player.position, ball) / reach));
  }, 0);
};

const estimateDefensiveValue = (
  preFrame: Frame,
  postFrame: Frame,
  team: Team,
  replay: ReplayData,
  clearValue: number,
) => {
  const opponent = opponentTeam(team);
  const preThreat = estimateExpectedGoal(preFrame.ball, opponent, replay);
  const postThreat = estimateExpectedGoal(postFrame.ball, opponent, replay);
  const threatReduction = clamp((preThreat - postThreat) * 2.7);
  const ownGoal = { x: 0, y: defendingGoalY(team, replay), z: replay.field.goalHeight * 0.45 };
  const defensiveZone = clamp(1 - distance(preFrame.ball.position, ownGoal) / (replay.field.length * 0.48));

  return clamp(threatReduction * 0.58 + clearValue * 0.24 + defensiveZone * preThreat * 0.18);
};

const estimatePressureValue = (
  preFrame: Frame,
  postFrame: Frame,
  playerId: string,
  team: Team,
  replay: ReplayData,
) => {
  const player = postFrame.players.find((entry) => entry.id === playerId);
  const opponents = postFrame.players.filter((entry) => entry.team !== team);
  const teammates = postFrame.players.filter((entry) => entry.team === team && entry.id !== playerId);

  if (!player || opponents.length === 0) {
    return 0;
  }

  const playerControl = clamp(1 - distance(player.position, postFrame.ball.position) / 1850);
  const opponentControlBefore = estimateTeamControl(
    preFrame.players.filter((entry) => entry.team !== team),
    preFrame.ball.position,
  );
  const opponentControlAfter = estimateTeamControl(opponents, postFrame.ball.position);
  const teammateControlAfter = estimateTeamControl(teammates, postFrame.ball.position);
  const closestOpponent = opponents.reduce(
    (best, opponent) => Math.min(best, distance(opponent.position, postFrame.ball.position)),
    Infinity,
  );
  const contested = clamp(1 - closestOpponent / 2200) * playerControl;
  const denial = clamp(opponentControlBefore - opponentControlAfter + 0.18);
  const freeBallPrevented = clamp(opponentControlAfter - teammateControlAfter + 0.2) * contested;

  return clamp(denial * 0.45 + contested * 0.36 + freeBallPrevented * 0.19);
};

const estimateCounterRisk = (
  postFrame: Frame,
  playerId: string,
  team: Team,
  replay: ReplayData,
  turnoverRisk: number,
  mechanics: TouchMechanics,
) => {
  const opponents = postFrame.players.filter((player) => player.team !== team);
  const teammates = postFrame.players.filter((player) => player.team === team && player.id !== playerId);
  const opponentControl = estimateTeamControl(opponents, postFrame.ball.position, 2400);
  const teammateControl = estimateTeamControl(teammates, postFrame.ball.position, 2400);
  const toGoal = subtract(goalCenter(team, replay), postFrame.ball.position);
  const shotLike = clamp(signedAlignment(postFrame.ball.velocity, toGoal));
  const freeOpponent = clamp(opponentControl - teammateControl * 0.72);
  const central = clamp(1 - Math.abs(postFrame.ball.position.x) / (replay.field.width / 2));
  const slowEnoughToCollect = clamp(1 - Math.max(0, magnitude(postFrame.ball.velocity) - 4200) / 2400);

  return clamp(
    freeOpponent * 0.43 +
      turnoverRisk * 0.25 +
      shotLike * slowEnoughToCollect * 0.2 +
      central * freeOpponent * 0.08 +
      mechanics.recoveryRisk * 0.04,
  );
};

const estimateShotProfile = (
  postFrame: Frame,
  team: Team,
  replay: ReplayData,
  xgDelta: number,
  xgAfter: number,
  counterRisk: number,
  mechanics: TouchMechanics,
) => {
  const target = goalCenter(team, replay);
  const toGoal = normalize(subtract(target, postFrame.ball.position));
  const forwardSpeed = Math.max(0, dot(postFrame.ball.velocity, toGoal));
  const forwardSpeedScore = clamp((forwardSpeed - 850) / 3000);
  const angleScore = goalAngleScore(postFrame.ball.position, team, replay);
  const distanceScore = clamp(1 - distance(postFrame.ball.position, target) / (replay.field.length * 0.68));
  const heightScore = clamp(1 - Math.max(0, postFrame.ball.position.z - replay.field.goalHeight * 1.32) / 1550);
  const threatScore = clamp((xgAfter - 0.18) / 0.38 + Math.max(0, xgDelta) * 0.9);
  const likelihood = clamp(
    forwardSpeedScore * 0.34 +
      mechanics.shotDirectionAlignment * 0.28 +
      angleScore * 0.16 +
      distanceScore * 0.1 +
      heightScore * 0.05 +
      threatScore * 0.17 -
      counterRisk * 0.26,
  );

  return {
    likelihood,
    isShotLike:
      forwardSpeed > 1150 &&
      mechanics.shotDirectionAlignment > 0.72 &&
      angleScore > 0.2 &&
      heightScore > 0.18 &&
      likelihood > 0.54 &&
      counterRisk < 0.6,
  };
};

const estimateTurnoverRisk = (
  postFrame: Frame,
  playerId: string,
  team: Team,
  replay: ReplayData,
) => {
  const opponents = postFrame.players.filter((player) => player.team !== team);
  const teammates = postFrame.players.filter(
    (player) => player.team === team && player.id !== playerId,
  );
  const ball = postFrame.ball.position;
  const opponentControl = estimateTeamControl(opponents, ball);
  const teammateControl = estimateTeamControl(teammates, ball);
  const ownHalf =
    team === "blue"
      ? clamp((-postFrame.ball.position.y + replay.field.length * 0.12) / replay.field.length)
      : clamp((postFrame.ball.position.y + replay.field.length * 0.12) / replay.field.length);

  return clamp(opponentControl * 0.62 + ownHalf * 0.24 - teammateControl * 0.2);
};

const estimateWallProximity = (position: Vector3D, replay: ReplayData) => {
  const sideWallDistance = replay.field.width / 2 - Math.abs(position.x);
  const backWallDistance = replay.field.length / 2 - Math.abs(position.y);
  const nearestWallDistance = Math.max(0, Math.min(sideWallDistance, backWallDistance));
  return clamp(1 - nearestWallDistance / 1150);
};

const estimateMechanics = (
  preFrame: Frame,
  touchFrame: Frame,
  postFrame: Frame,
  player: PlayerSnapshot | undefined,
  team: Team,
  replay: ReplayData,
  turnoverRisk: number,
): TouchMechanics => {
  const fallbackPlayer = touchFrame.players.find((entry) => entry.team === team);
  const touchPlayer = player ?? fallbackPlayer;
  const rotation = touchPlayer?.rotation ?? { x: 0, y: 0, z: 0 };
  const velocity = touchPlayer?.velocity ?? { x: 0, y: 0, z: 0 };
  const position = touchPlayer?.position ?? touchFrame.ball.position;
  const forward = carForward(rotation);
  const toBall = subtract(touchFrame.ball.position, position);
  const toGoal = subtract(goalCenter(team, replay), postFrame.ball.position);
  const ballSpeedBefore = magnitude(preFrame.ball.velocity);
  const ballSpeedAfter = magnitude(postFrame.ball.velocity);
  const approachAlignment =
    magnitude(velocity) > 250 ? positiveAlignment(velocity, toBall) : positiveAlignment(forward, toBall);
  const noseAlignment = positiveAlignment(forward, toBall);
  const shotDirectionAlignment = clamp(signedAlignment(postFrame.ball.velocity, toGoal));
  const touchPower = clamp((ballSpeedAfter - ballSpeedBefore + 900) / 3900);
  const wallProximity = estimateWallProximity(touchFrame.ball.position, replay);
  const airborne = clamp((Math.max(touchFrame.ball.position.z, position.z) - 210) / 920);
  const bodyTilt = clamp((Math.abs(rotation.x) + Math.abs(rotation.z)) / (Math.PI * 0.7));
  const lowBoost = clamp((28 - (touchPlayer?.boost ?? 35)) / 28);
  const aerialControl = clamp(airborne * (noseAlignment * 0.56 + approachAlignment * 0.28 + touchPower * 0.16));
  const recoveryRisk = clamp(
    airborne * 0.33 +
      bodyTilt * 0.28 +
      lowBoost * 0.14 +
      wallProximity * 0.12 +
      turnoverRisk * 0.18 -
      aerialControl * 0.11,
  );

  return {
    ballHeight: touchFrame.ball.position.z,
    carHeight: position.z,
    carSpeed: magnitude(velocity),
    ballSpeedBefore,
    ballSpeedAfter,
    approachAlignment,
    noseAlignment,
    shotDirectionAlignment,
    touchPower,
    aerialControl,
    wallProximity,
    recoveryRisk,
    pitch: rotation.x,
    yaw: rotation.y,
    roll: rotation.z,
  };
};

const buildContextTags = (mechanics: TouchMechanics): TouchContextTag[] => {
  const tags: TouchContextTag[] = [];

  if (mechanics.ballHeight > 520 || mechanics.carHeight > 145) tags.push("aerial");
  else tags.push("ground");
  if (mechanics.wallProximity > 0.62) tags.push(mechanics.ballHeight > 420 ? "backboard" : "wall");
  if (mechanics.noseAlignment < 0.36) tags.push("backward");
  if (mechanics.ballSpeedAfter > 2750 || mechanics.carSpeed > 1700) tags.push("fast");
  if (mechanics.approachAlignment > 0.68 && mechanics.noseAlignment > 0.62) tags.push("controlled");
  if (mechanics.recoveryRisk > 0.58) tags.push("recovery-risk");

  return tags;
};

const classifyTouch = (
  tags: TouchLabel[] | undefined,
  xgDelta: number,
  xgAfter: number,
  passExpectation: number,
  clearValue: number,
  defensiveValue: number,
  pressureValue: number,
  turnoverRisk: number,
  counterRisk: number,
  mechanics: TouchMechanics,
  shotLike: boolean,
): TouchLabel => {
  if (tags?.includes("assist")) return "assist";
  if (tags?.includes("save")) return "save";
  if (tags?.includes("block")) return "block";
  if (tags?.includes("fifty")) return "fifty";
  if (tags?.includes("clear")) return "clear";
  if (tags?.includes("pass")) return "pass";
  if (tags?.includes("shot") && shotLike) return "shot";
  if (defensiveValue > 0.68 && clearValue > 0.5) return "save";
  if (defensiveValue > 0.5 && pressureValue > 0.34) return "block";
  if (pressureValue > 0.54 && Math.abs(xgDelta) < 0.08) return "fifty";
  if (shotLike && (xgAfter > 0.42 || xgDelta > 0.1 || mechanics.shotDirectionAlignment > 0.84)) return "shot";
  if (passExpectation > 0.58 && xgDelta > -0.04) return "pass";
  if (clearValue > 0.46 && xgDelta < 0.08) return "clear";
  if (pressureValue > 0.38 || (turnoverRisk > 0.58 && xgDelta < 0.02)) return "challenge";
  return xgDelta > 0.05 || (mechanics.approachAlignment > 0.72 && counterRisk < 0.46) ? "carry" : "neutral";
};

const labelText: Record<TouchLabel, string> = {
  assist: "アシスト",
  shot: "シュート",
  pass: "パス",
  clear: "クリア",
  save: "セーブ",
  block: "ブロック",
  fifty: "50/50",
  challenge: "チャレンジ",
  carry: "キャリー",
  neutral: "ニュートラル",
};

const contextText: Record<TouchContextTag, string> = {
  ground: "地上",
  aerial: "空中",
  wall: "壁際",
  backboard: "バックボード",
  backward: "逆向き",
  fast: "高速",
  controlled: "制御良好",
  "recovery-risk": "復帰リスク",
};

const buildSummary = (
  label: TouchLabel,
  xgDelta: number,
  passExpectation: number,
  clearValue: number,
  defensiveValue: number,
  pressureValue: number,
  turnoverRisk: number,
  counterRisk: number,
  mechanics: TouchMechanics,
  contextTags: TouchContextTag[],
) => {
  const xgPhrase =
    xgDelta >= 0.08
      ? "ゴール期待値を大きく押し上げた"
      : xgDelta >= 0.02
        ? "攻撃の期待値を少し高めた"
        : xgDelta <= -0.08
          ? "攻撃の期待値を落とした"
          : "期待値の変化は小さい";
  const passPhrase =
    passExpectation > 0.62
      ? "味方が次に触れる形をかなり作れている"
      : passExpectation > 0.42
        ? "味方への接続が見込める"
        : "パス接続は限定的";
  const mechanicsPhrase =
    mechanics.approachAlignment > 0.68 && mechanics.noseAlignment > 0.58
      ? "車体の向きと進入角は良好"
      : mechanics.noseAlignment < 0.36
        ? "逆向き気味の接触で精度にリスクがある"
        : "接触姿勢は中程度";
  const recoveryPhrase =
    mechanics.recoveryRisk > 0.58
      ? "次の復帰に負荷が残りやすい"
      : mechanics.recoveryRisk > 0.36
        ? "復帰リスクは中程度"
        : "復帰リスクは低い";
  const riskPhrase =
    turnoverRisk > 0.58
      ? "相手に回収されるリスクが高め"
      : turnoverRisk > 0.35
        ? "回収リスクは中程度"
        : "ロストリスクは低め";
  const clearPhrase = clearValue > 0.45 ? "守備圧を逃がす価値もある" : "守備的な価値は小さめ";
  const defensePhrase =
    defensiveValue > 0.58
      ? "相手の決定機をかなり削った"
      : defensiveValue > 0.34
        ? "守備貢献がある"
        : pressureValue > 0.42
          ? "プレスで相手の自由な回収を妨げた"
          : "直接的な守備貢献は限定的";
  const counterPhrase =
    counterRisk > 0.58
      ? "ただし相手にフリーで渡る危険が大きい"
      : counterRisk > 0.38
        ? "相手回収からの反撃リスクがある"
        : "被カウンターリスクは低め";
  const tags = contextTags.map((tag) => contextText[tag]).join(" / ");

  return `${labelText[label]} (${tags}): ${xgPhrase}。${passPhrase}。${mechanicsPhrase}。${clearPhrase}。${defensePhrase}。${riskPhrase}。${counterPhrase}。${recoveryPhrase}。`;
};

export const evaluateTouches = (replay: ReplayData): TouchEvaluation[] => {
  return replay.touches.map((touch) => {
    const playerInfo = replay.players.find((entry) => entry.id === touch.playerId);
    const frameIndex = replay.frames.findIndex((frame) => frame.index === touch.frameIndex);
    const safeFrameIndex = frameIndex >= 0 ? frameIndex : 0;
    const preFrame = replay.frames[Math.max(0, safeFrameIndex - 1)] ?? replay.frames[0];
    const touchFrame = replay.frames[safeFrameIndex] ?? preFrame;
    const postFrame = replay.frames[Math.min(replay.frames.length - 1, safeFrameIndex + 1)] ?? preFrame;
    const touchPlayer = touchFrame.players.find((entry) => entry.id === touch.playerId);
    const team = playerInfo?.team ?? touchPlayer?.team ?? "blue";

    const expectedGoalBefore = estimateExpectedGoal(preFrame.ball, team, replay);
    const expectedGoalAfter = estimateExpectedGoal(postFrame.ball, team, replay);
    const expectedGoalDelta = expectedGoalAfter - expectedGoalBefore;
    const passExpectation = estimatePassExpectation(postFrame, touch.playerId, team, replay);
    const clearValue = estimateClearValue(preFrame, postFrame, team, replay);
    const defensiveValue = estimateDefensiveValue(preFrame, postFrame, team, replay, clearValue);
    const pressureValue = estimatePressureValue(preFrame, postFrame, touch.playerId, team, replay);
    const turnoverRisk = estimateTurnoverRisk(postFrame, touch.playerId, team, replay);
    const mechanics = estimateMechanics(
      preFrame,
      touchFrame,
      postFrame,
      touchPlayer,
      team,
      replay,
      turnoverRisk,
    );
    const counterRisk = estimateCounterRisk(postFrame, touch.playerId, team, replay, turnoverRisk, mechanics);
    const shotProfile = estimateShotProfile(
      postFrame,
      team,
      replay,
      expectedGoalDelta,
      expectedGoalAfter,
      counterRisk,
      mechanics,
    );
    const contextTags = buildContextTags(mechanics);
    const label = classifyTouch(
      touch.tags,
      expectedGoalDelta,
      expectedGoalAfter,
      passExpectation,
      clearValue,
      defensiveValue,
      pressureValue,
      turnoverRisk,
      counterRisk,
      mechanics,
      shotProfile.isShotLike,
    );

    const contactQuality =
      mechanics.approachAlignment * 0.34 +
      mechanics.noseAlignment * 0.26 +
      mechanics.touchPower * 0.22 +
      mechanics.shotDirectionAlignment * 0.18;
    const decisiveBonus =
      Math.max(0, expectedGoalDelta - 0.14) * 1.15 +
      Math.max(0, defensiveValue - 0.58) * 0.42 +
      Math.max(0, passExpectation - 0.72) * Math.max(0, expectedGoalDelta) * 0.45;
    const labelBonus =
      (label === "assist" ? 0.24 : 0) +
      (label === "shot" ? Math.max(0.08, expectedGoalDelta * 0.2) : 0) +
      (label === "save" ? 0.18 : 0) +
      (label === "block" ? 0.12 : 0) +
      (label === "fifty" ? pressureValue * 0.08 : 0);
    const giveawayPenalty = counterRisk > 0.46 ? counterRisk * (0.2 + Math.max(0, mechanics.shotDirectionAlignment) * 0.16) : 0;
    const qualityScore = Math.round(
      clamp(
        0.34 +
          expectedGoalDelta * 1.36 +
          passExpectation * 0.14 +
          clearValue * 0.1 +
          defensiveValue * 0.23 +
          pressureValue * 0.13 +
          contactQuality * 0.12 +
          mechanics.aerialControl * 0.05 +
          decisiveBonus +
          labelBonus -
          turnoverRisk * 0.22 -
          counterRisk * 0.2 -
          giveawayPenalty -
          mechanics.recoveryRisk * 0.15,
      ) * 100,
    );

    return {
      touch,
      playerName: playerInfo?.name ?? touchPlayer?.name ?? "Unknown",
      team,
      label,
      qualityScore,
      expectedGoalBefore,
      expectedGoalAfter,
      expectedGoalDelta,
      passExpectation,
      clearValue,
      defensiveValue,
      pressureValue,
      turnoverRisk,
      counterRisk,
      mechanics,
      contextTags,
      summary: buildSummary(
        label,
        expectedGoalDelta,
        passExpectation,
        clearValue,
        defensiveValue,
        pressureValue,
        turnoverRisk,
        counterRisk,
        mechanics,
        contextTags,
      ),
    };
  });
};
