import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const DEFAULT_REPLAY_PATH =
  process.env.RLTRACKER_DEFAULT_REPLAY ?? "C:\\Users\\fundb\\Downloads\\041186b5-c004-45fc-8653-d675fc599520.replay";
const DEFAULT_REPLAY_CACHE_PATH = join(process.cwd(), "artifacts", "default-replay.rltracker.json");

const replayConversionPlugin = (): Plugin => ({
  name: "rltracker-replay-conversion",
  configureServer(server) {
    server.middlewares.use("/api/default-replay", async (request, response) => {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }

      try {
        const { replay, cached } = await readDefaultReplay();
        sendJson(response, 200, {
          cached,
          replay,
          sourceName: basename(DEFAULT_REPLAY_PATH),
        });
      } catch (error) {
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : "Default replay loading failed.",
        });
      }
    });

    server.middlewares.use("/api/convert-replay", async (request, response) => {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }

      let workDir: string | undefined;

      try {
        const fileName = sanitizeFileName(new URL(request.url ?? "", "http://localhost").searchParams.get("filename"));
        const body = await readRequestBody(request);
        if (body.byteLength === 0) {
          sendJson(response, 400, { error: "Replay upload was empty." });
          return;
        }

        workDir = await mkdtemp(join(tmpdir(), "rltracker-"));
        const replayPath = join(workDir, fileName.endsWith(".replay") ? fileName : `${fileName}.replay`);
        const outputPath = join(workDir, `${fileName}.rltracker.json`);
        await writeFile(replayPath, body);
        await runConverter(replayPath, outputPath);
        const replay = JSON.parse(await readFile(outputPath, "utf8")) as unknown;

        sendJson(response, 200, { replay });
      } catch (error) {
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : "Replay conversion failed.",
        });
      } finally {
        if (workDir) {
          await rm(workDir, { force: true, recursive: true });
        }
      }
    });
  },
});

const readDefaultReplay = async () => {
  const sourceStat = await stat(DEFAULT_REPLAY_PATH);
  const cacheStat = await stat(DEFAULT_REPLAY_CACHE_PATH).catch(() => undefined);
  const cached = Boolean(cacheStat && cacheStat.mtimeMs >= sourceStat.mtimeMs);

  if (!cached) {
    await mkdir(dirname(DEFAULT_REPLAY_CACHE_PATH), { recursive: true });
    await runConverter(DEFAULT_REPLAY_PATH, DEFAULT_REPLAY_CACHE_PATH);
  }

  return {
    cached,
    replay: JSON.parse(await readFile(DEFAULT_REPLAY_CACHE_PATH, "utf8")) as unknown,
  };
};

const runConverter = async (inputPath: string, outputPath: string) => {
  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["scripts/convert-rrrocket-replay.mjs", "--input", inputPath, "--output", outputPath],
      {
        cwd: process.cwd(),
        windowsHide: true,
      },
    );
    const stderr: Buffer[] = [];

    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", resolve);
  });

  if (exitCode !== 0) {
    throw new Error(`rrrocket conversion failed with exit code ${exitCode}.`);
  }
};

const readRequestBody = (request: IncomingMessage) => {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
};

const sendJson = (response: ServerResponse, statusCode: number, payload: unknown) => {
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(payload));
};

const sanitizeFileName = (value: string | null) => {
  return (value || "upload.replay").replace(/[^a-zA-Z0-9._-]/g, "_");
};

export default defineConfig({
  base: process.env.GITHUB_PAGES === "true" ? "./" : "/",
  plugins: [react(), replayConversionPlugin()],
  server: {
    port: 5173,
  },
});
