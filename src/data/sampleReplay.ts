import type { ReplayData, Vector3D } from "../types/replay";

const blueA = {
  id: "p1",
  name: "You",
  team: "blue" as const,
  isSelf: true,
};

const blueB = {
  id: "p2",
  name: "Mika",
  team: "blue" as const,
};

const orangeA = {
  id: "p3",
  name: "Rex",
  team: "orange" as const,
};

const orangeB = {
  id: "p4",
  name: "Vale",
  team: "orange" as const,
};

const pos = (x: number, y: number, z: number): Vector3D => ({ x, y, z });

export const sampleReplay: ReplayData = {
  matchId: "sample-neo-tokyo-01",
  mapName: "DFH Stadium",
  duration: 10,
  field: {
    width: 8192,
    length: 10280,
    goalWidth: 1786,
    goalHeight: 642,
  },
  players: [blueA, blueB, orangeA, orangeB],
  frames: [
    {
      index: 0,
      time: 0,
      ball: { position: pos(-2300, -2600, 110), velocity: pos(240, 840, 80) },
      players: [
        { ...blueA, position: pos(-2700, -3100, 17), velocity: pos(900, 1200, 0), rotation: pos(0, 0.4, 0), boost: 44 },
        { ...blueB, position: pos(900, -800, 17), velocity: pos(400, 900, 0), rotation: pos(0, 0.2, 0), boost: 68 },
        { ...orangeA, position: pos(-1000, 900, 17), velocity: pos(-500, -700, 0), rotation: pos(0, -2.6, 0), boost: 55 },
        { ...orangeB, position: pos(2400, 1900, 17), velocity: pos(-300, -500, 0), rotation: pos(0, -2.9, 0), boost: 72 },
      ],
    },
    {
      index: 1,
      time: 1,
      ball: { position: pos(-1800, -1800, 140), velocity: pos(520, 970, 120) },
      players: [
        { ...blueA, position: pos(-2050, -2200, 17), velocity: pos(1200, 1400, 0), rotation: pos(0, 0.55, 0), boost: 35 },
        { ...blueB, position: pos(580, -150, 17), velocity: pos(450, 1100, 0), rotation: pos(0, 0.2, 0), boost: 63 },
        { ...orangeA, position: pos(-650, 720, 17), velocity: pos(-450, -920, 0), rotation: pos(0, -2.7, 0), boost: 48 },
        { ...orangeB, position: pos(2250, 1500, 17), velocity: pos(-350, -650, 0), rotation: pos(0, -2.8, 0), boost: 64 },
      ],
    },
    {
      index: 2,
      time: 2,
      ball: { position: pos(-620, -980, 520), velocity: pos(1550, 1960, 300) },
      players: [
        { ...blueA, position: pos(-720, -1120, 148), velocity: pos(900, 800, 120), rotation: pos(-0.22, 0.85, 0.16), boost: 22 },
        { ...blueB, position: pos(950, 750, 17), velocity: pos(700, 1180, 0), rotation: pos(0, 0.3, 0), boost: 58 },
        { ...orangeA, position: pos(-340, 500, 17), velocity: pos(-450, -950, 0), rotation: pos(0, -2.9, 0), boost: 39 },
        { ...orangeB, position: pos(1880, 980, 17), velocity: pos(-600, -830, 0), rotation: pos(0, -2.5, 0), boost: 51 },
      ],
    },
    {
      index: 3,
      time: 3,
      ball: { position: pos(420, 570, 340), velocity: pos(1220, 1860, 210) },
      players: [
        { ...blueA, position: pos(-300, -300, 17), velocity: pos(550, 700, 0), rotation: pos(0, 0.7, 0), boost: 18 },
        { ...blueB, position: pos(1260, 1760, 17), velocity: pos(900, 1120, 0), rotation: pos(0, 0.35, 0), boost: 47 },
        { ...orangeA, position: pos(120, 780, 17), velocity: pos(-300, -920, 0), rotation: pos(0, -3.05, 0), boost: 31 },
        { ...orangeB, position: pos(1540, 850, 17), velocity: pos(-450, -700, 0), rotation: pos(0, -2.35, 0), boost: 43 },
      ],
    },
    {
      index: 4,
      time: 4,
      ball: { position: pos(1120, 2240, 270), velocity: pos(750, 1460, 80) },
      players: [
        { ...blueA, position: pos(120, 250, 17), velocity: pos(500, 730, 0), rotation: pos(0, 0.5, 0), boost: 13 },
        { ...blueB, position: pos(1340, 2140, 17), velocity: pos(980, 900, 0), rotation: pos(0, 0.06, 0), boost: 31 },
        { ...orangeA, position: pos(360, 1350, 17), velocity: pos(200, -750, 0), rotation: pos(0, -2.9, 0), boost: 24 },
        { ...orangeB, position: pos(1320, 3200, 17), velocity: pos(-180, -900, 0), rotation: pos(0, -3.0, 0), boost: 36 },
      ],
    },
    {
      index: 5,
      time: 5,
      ball: { position: pos(420, 3830, 390), velocity: pos(-560, 3560, 150) },
      players: [
        { ...blueA, position: pos(430, 1030, 17), velocity: pos(430, 780, 0), rotation: pos(0, 0.2, 0), boost: 9 },
        { ...blueB, position: pos(680, 3600, 210), velocity: pos(-420, 920, 220), rotation: pos(-0.34, 0.0, -0.22), boost: 17 },
        { ...orangeA, position: pos(120, 2500, 17), velocity: pos(280, -950, 0), rotation: pos(0, -2.7, 0), boost: 18 },
        { ...orangeB, position: pos(1020, 4200, 17), velocity: pos(-230, -980, 0), rotation: pos(0, -3.08, 0), boost: 21 },
      ],
    },
    {
      index: 6,
      time: 6,
      ball: { position: pos(-80, 4960, 180), velocity: pos(-260, 860, -50) },
      players: [
        { ...blueA, position: pos(780, 1840, 17), velocity: pos(500, 700, 0), rotation: pos(0, 0.1, 0), boost: 5 },
        { ...blueB, position: pos(260, 4700, 17), velocity: pos(-300, 800, 0), rotation: pos(0, 0.0, 0), boost: 8 },
        { ...orangeA, position: pos(-250, 3560, 17), velocity: pos(200, -1020, 0), rotation: pos(0, -2.9, 0), boost: 12 },
        { ...orangeB, position: pos(720, 4760, 17), velocity: pos(-340, -900, 0), rotation: pos(0, -3.0, 0), boost: 15 },
      ],
    },
    {
      index: 7,
      time: 7,
      ball: { position: pos(3650, -3950, 160), velocity: pos(-800, -1220, 80) },
      players: [
        { ...blueA, position: pos(3480, -3380, 70), velocity: pos(800, -900, 60), rotation: pos(0.1, -1.7, 0.42), boost: 31 },
        { ...blueB, position: pos(-750, -1800, 17), velocity: pos(-300, -600, 0), rotation: pos(0, -1.2, 0), boost: 40 },
        { ...orangeA, position: pos(2200, -3380, 17), velocity: pos(-800, -1050, 0), rotation: pos(0, -1.9, 0), boost: 47 },
        { ...orangeB, position: pos(1000, -1800, 17), velocity: pos(-350, -730, 0), rotation: pos(0, -2.1, 0), boost: 52 },
      ],
    },
    {
      index: 8,
      time: 8,
      ball: { position: pos(3520, -2760, 250), velocity: pos(-1380, 2360, 320) },
      players: [
        { ...blueA, position: pos(3430, -2920, 160), velocity: pos(-900, 1180, 120), rotation: pos(0.18, 2.4, 0.64), boost: 20 },
        { ...blueB, position: pos(-920, -1200, 17), velocity: pos(-250, -420, 0), rotation: pos(0, -1.1, 0), boost: 34 },
        { ...orangeA, position: pos(1740, -3020, 17), velocity: pos(-760, -880, 0), rotation: pos(0, -1.8, 0), boost: 35 },
        { ...orangeB, position: pos(650, -1200, 17), velocity: pos(-300, -700, 0), rotation: pos(0, -2.2, 0), boost: 42 },
      ],
    },
    {
      index: 9,
      time: 9,
      ball: { position: pos(2300, -520, 390), velocity: pos(-1050, 1840, 140) },
      players: [
        { ...blueA, position: pos(2780, -1850, 42), velocity: pos(-720, 980, 0), rotation: pos(0.08, 2.4, 0.28), boost: 12 },
        { ...blueB, position: pos(-1200, -520, 17), velocity: pos(-450, 500, 0), rotation: pos(0, 1.6, 0), boost: 29 },
        { ...orangeA, position: pos(900, -2350, 17), velocity: pos(-680, -620, 0), rotation: pos(0, -1.9, 0), boost: 26 },
        { ...orangeB, position: pos(220, -360, 17), velocity: pos(-500, -450, 0), rotation: pos(0, -2.7, 0), boost: 30 },
      ],
    },
    {
      index: 10,
      time: 10,
      ball: { position: pos(-1420, 980, 330), velocity: pos(-780, 1320, -90) },
      players: [
        { ...blueA, position: pos(-210, -880, 17), velocity: pos(-620, 820, 0), rotation: pos(0, 2.3, 0), boost: 7 },
        { ...blueB, position: pos(-1460, 340, 17), velocity: pos(-530, 820, 0), rotation: pos(0, 1.8, 0), boost: 21 },
        { ...orangeA, position: pos(420, -1260, 17), velocity: pos(-540, -560, 0), rotation: pos(0, -1.8, 0), boost: 19 },
        { ...orangeB, position: pos(-320, 450, 17), velocity: pos(-640, -260, 0), rotation: pos(0, -2.7, 0), boost: 24 },
      ],
    },
  ],
  touches: [
    {
      id: "t1",
      playerId: "p1",
      time: 2,
      frameIndex: 2,
      tags: ["pass"],
      note: "左サイドから中央の味方へ浮かせた接続。",
    },
    {
      id: "t2",
      playerId: "p2",
      time: 5,
      frameIndex: 5,
      tags: ["shot", "assist"],
      note: "パスを受けて相手ゴール右下へ強いシュート。",
    },
    {
      id: "t3",
      playerId: "p1",
      time: 8,
      frameIndex: 8,
      tags: ["clear"],
      note: "自陣右奥から中央へ逃がすクリア。",
    },
  ],
};
