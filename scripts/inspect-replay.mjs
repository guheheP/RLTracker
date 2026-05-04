#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import init, * as subtrActor from "rl-replay-subtr-actor";

async function main() {
  const args = process.argv.slice(2);
  const input = readArg(args, "--input") ?? args[0];
  const output = readArg(args, "--output");

  if (!input) {
    console.error("Usage: node scripts/inspect-replay.mjs --input match.replay [--output report.json]");
    process.exit(1);
  }

  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const replayPath = resolve(input);
  const replayBytes = new Uint8Array(await readFile(replayPath));
  const wasmPath = resolve(root, "node_modules/rl-replay-subtr-actor/rl_replay_subtr_actor_bg.wasm");
  const header = readReplayHeader(replayBytes);
  await init({ module_or_path: await readFile(wasmPath) });

  const report = {
    file: replayPath,
    sizeBytes: replayBytes.byteLength,
    header,
    parser: await inspectWithSubtrActor(replayBytes),
  };

  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (output) {
    await writeFile(resolve(output), json, "utf8");
    console.log(`Wrote ${resolve(output)}`);
  } else {
    console.log(json);
  }
}

async function inspectWithSubtrActor(bytes) {
  const attempts = {};
  const run = (name, fn) => {
    try {
      const value = fn();
      attempts[name] = {
        ok: true,
        value: sanitize(value),
      };
    } catch (error) {
      attempts[name] = {
        ok: false,
        error: String(error?.stack ?? error),
      };
    }
  };

  run("validate_replay", () => subtrActor.validate_replay(bytes));
  run("get_replay_info", () => subtrActor.get_replay_info(bytes));
  run("get_replay_frames_data", () => subtrActor.get_replay_frames_data(bytes));
  run("get_ndarray_with_info", () =>
    subtrActor.get_ndarray_with_info(bytes, ["BallRigidBody"], ["PlayerRigidBody", "PlayerBoost"], 10),
  );

  return attempts;
}

function readReplayHeader(bytes) {
  const reader = new BinaryReader(bytes);
  const headerSize = reader.i32();
  const crc = reader.u32();
  const engineVersion = reader.i32();
  const licenseeVersion = reader.i32();
  const netVersion = reader.i32();
  const replayClass = reader.fString();
  const properties = {};

  while (reader.pos < Math.min(headerSize + 4, bytes.byteLength)) {
    const name = reader.fString();
    if (!name || name === "None") break;
    const type = reader.fString();
    const size = reader.i32();
    reader.i32();
    const dataStart = reader.pos;
    properties[name] = readSimpleProperty(reader, type, size);
    reader.pos = dataStart + size;
  }

  return {
    headerSize,
    crc: `0x${crc.toString(16)}`,
    engineVersion,
    licenseeVersion,
    netVersion,
    replayClass,
    properties,
  };
}

function readSimpleProperty(reader, type, size) {
  if (type === "IntProperty") return reader.i32();
  if (type === "FloatProperty") return Number(reader.f32().toFixed(3));
  if (type === "QWordProperty") return String(reader.u64());
  if (type === "StrProperty" || type === "NameProperty") return reader.fString();
  if (type === "BoolProperty") return Boolean(reader.u8());
  return `<${type} ${size} bytes>`;
}

function sanitize(value) {
  return JSON.parse(
    JSON.stringify(value, (_, entry) => (typeof entry === "bigint" ? entry.toString() : entry)),
  );
}

function readArg(values, name) {
  const index = values.indexOf(name);
  return index >= 0 ? values[index + 1] : undefined;
}

class BinaryReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = 0;
  }

  u8() {
    const value = this.view.getUint8(this.pos);
    this.pos += 1;
    return value;
  }

  i32() {
    const value = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return value;
  }

  u32() {
    const value = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return value;
  }

  u64() {
    const value = this.view.getBigUint64(this.pos, true);
    this.pos += 8;
    return value;
  }

  f32() {
    const value = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return value;
  }

  fString() {
    const length = this.i32();
    if (length === 0) return "";
    if (Math.abs(length) > 100000) {
      throw new Error(`Unreasonable string length ${length} at ${this.pos - 4}`);
    }

    if (length < 0) {
      const byteLength = -length * 2;
      const raw = this.bytes.slice(this.pos, this.pos + byteLength);
      this.pos += byteLength;
      return new TextDecoder("utf-16le").decode(raw).replace(/\0+$/, "");
    }

    const raw = this.bytes.slice(this.pos, this.pos + length);
    this.pos += length;
    return new TextDecoder("utf-8").decode(raw).replace(/\0+$/, "");
  }
}

await main();
