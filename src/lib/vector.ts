import type { Vector3D } from "../types/replay";

export const clamp = (value: number, min = 0, max = 1) => {
  return Math.min(max, Math.max(min, value));
};

export const add = (a: Vector3D, b: Vector3D): Vector3D => ({
  x: a.x + b.x,
  y: a.y + b.y,
  z: a.z + b.z,
});

export const subtract = (a: Vector3D, b: Vector3D): Vector3D => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
});

export const multiply = (a: Vector3D, scalar: number): Vector3D => ({
  x: a.x * scalar,
  y: a.y * scalar,
  z: a.z * scalar,
});

export const dot = (a: Vector3D, b: Vector3D) => {
  return a.x * b.x + a.y * b.y + a.z * b.z;
};

export const magnitude = (a: Vector3D) => {
  return Math.sqrt(dot(a, a));
};

export const distance = (a: Vector3D, b: Vector3D) => {
  return magnitude(subtract(a, b));
};

export const normalize = (a: Vector3D): Vector3D => {
  const length = magnitude(a);
  if (length === 0) {
    return { x: 0, y: 0, z: 0 };
  }

  return {
    x: a.x / length,
    y: a.y / length,
    z: a.z / length,
  };
};

export const lerp = (a: number, b: number, t: number) => {
  return a + (b - a) * t;
};

export const lerpVector = (a: Vector3D, b: Vector3D, t: number): Vector3D => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  z: lerp(a.z, b.z, t),
});
