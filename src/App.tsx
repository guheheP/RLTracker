import { AlertCircle, CheckCircle2, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import ReplayViewer3D from "./components/ReplayViewer3D";
import Timeline, { type PlaybackRate } from "./components/Timeline";
import TouchPanel from "./components/TouchPanel";
import { sampleReplay } from "./data/sampleReplay";
import { normalizeReplayPayload, parseReplayText } from "./lib/replayImport";
import { evaluateTouches } from "./lib/touchScoring";
import type { ReplayData } from "./types/replay";

type ReplayConversionResponse = {
  replay?: unknown;
  error?: string;
};

type DefaultReplayResponse = ReplayConversionResponse & {
  sourceName?: string;
};

const TOUCH_LOOP_BEFORE_SECONDS = 3;
const TOUCH_LOOP_AFTER_SECONDS = 2;

export default function App() {
  const [replay, setReplay] = useState<ReplayData>(sampleReplay);
  const evaluations = useMemo(() => evaluateTouches(replay), [replay]);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const [loopTouchId, setLoopTouchId] = useState<string | undefined>();
  const [importMessage, setImportMessage] = useState("デフォルトリプレイを読み込み中...");
  const [importError, setImportError] = useState<string | undefined>();
  const selectedTouch = useMemo(() => findSyncedEvaluation(evaluations, currentTime), [currentTime, evaluations]);
  const loopTouch = useMemo(
    () => evaluations.find((evaluation) => evaluation.touch.id === loopTouchId),
    [evaluations, loopTouchId],
  );
  const loopRange = useMemo(
    () => (loopTouch ? touchLoopRange(loopTouch.touch.time, replay.duration) : undefined),
    [loopTouch, replay.duration],
  );

  useEffect(() => {
    let cancelled = false;

    const loadDefaultReplay = async () => {
      try {
        const payload = await fetchDefaultReplay();
        const result = normalizeReplayPayload(payload.replay, payload.sourceName);
        if (cancelled) return;

        setReplay(result.replay);
        setCurrentTime(0);
        setPlaying(false);
        setLoopTouchId(undefined);
        setImportError(undefined);
        setImportMessage(`${payload.sourceName ?? "デフォルトリプレイ"} をデフォルトで読み込みました`);
      } catch (error) {
        if (cancelled) return;

        const message = error instanceof Error ? error.message : "デフォルトリプレイを読み込めませんでした";
        setImportError(message);
        setImportMessage("サンプルリプレイを表示中");
      }
    };

    void loadDefaultReplay();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!playing) {
      return;
    }

    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const delta = ((now - last) / 1000) * playbackRate;
      last = now;
      setCurrentTime((time) => {
        if (loopTouchId && loopRange) {
          const loopDuration = Math.max(0.05, loopRange.end - loopRange.start);
          const baseTime = time < loopRange.start || time > loopRange.end ? loopRange.start : time;
          const nextLoopTime = baseTime + delta;
          return nextLoopTime > loopRange.end
            ? loopRange.start + ((nextLoopTime - loopRange.start) % loopDuration)
            : nextLoopTime;
        }

        const next = time + delta;
        return next > replay.duration ? 0 : next;
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [loopRange, loopTouchId, playbackRate, playing, replay.duration]);

  const selectTouch = (id: string) => {
    const evaluation = evaluations.find((entry) => entry.touch.id === id);
    if (evaluation) {
      setCurrentTime(evaluation.touch.time);
      if (loopTouchId) {
        setLoopTouchId(evaluation.touch.id);
      }
    }
  };

  const jumpTouch = (direction: -1 | 1) => {
    if (evaluations.length === 0) return;

    const sorted = [...evaluations].sort((a, b) => a.touch.time - b.touch.time);
    const margin = 0.05;
    const target =
      direction > 0
        ? sorted.find((evaluation) => evaluation.touch.time > currentTime + margin) ?? sorted[0]
        : [...sorted].reverse().find((evaluation) => evaluation.touch.time < currentTime - margin) ?? sorted[sorted.length - 1];

    setCurrentTime(target.touch.time);
    if (loopTouchId) {
      setLoopTouchId(target.touch.id);
    }
  };

  const toggleTouchLoop = () => {
    if (!selectedTouch) return;

    if (loopTouchId) {
      setLoopTouchId(undefined);
    } else {
      setLoopTouchId(selectedTouch.touch.id);
      setCurrentTime(touchLoopRange(selectedTouch.touch.time, replay.duration).start);
    }
  };

  const loadReplayFile = async (file: File) => {
    try {
      const nativeReplay = file.name.toLowerCase().endsWith(".replay");
      if (nativeReplay) {
        setImportError(undefined);
        setImportMessage(`${file.name} をrrrocketで変換中...`);
      }

      const result = nativeReplay ? await convertReplayFile(file) : parseReplayText(await file.text(), file.name);
      setReplay(result.replay);
      setCurrentTime(0);
      setPlaying(false);
      setLoopTouchId(undefined);
      setImportError(undefined);
      setImportMessage(
        nativeReplay
          ? `${file.name} をrrrocketで変換して読み込みました`
          : result.sourceKind === "rltracker"
            ? `${file.name} を読み込みました`
            : `${file.name} をRLTracker形式に変換して読み込みました`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "読み込みに失敗しました";
      setImportError(message);
      setImportMessage("リプレイを読み込めませんでした");
    }
  };

  return (
    <main className="app-shell">
      <div className="workspace">
        <div className="topbar">
          <div className="replay-heading">
            <p>{replay.mapName}</p>
            <strong>{replay.matchId}</strong>
            <span className={importError ? "import-status is-error" : "import-status"}>
              {importError ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
              {importMessage}
            </span>
          </div>
          <div className="topbar-actions">
            <label className="upload-button">
              <Upload size={17} />
              <span>Replay / JSON</span>
              <input
                type="file"
                accept="application/json,.json,.rltracker.json,.replay"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    void loadReplayFile(file);
                  }
                }}
              />
            </label>
          </div>
        </div>
        {importError && (
          <div className="import-banner is-error">
            <span>{importError}</span>
          </div>
        )}

        <ReplayViewer3D
          replay={replay}
          currentTime={currentTime}
          selectedTouch={selectedTouch}
          evaluations={evaluations}
          onSelectTouch={selectTouch}
        />
        <Timeline
          duration={replay.duration}
          currentTime={currentTime}
          playing={playing}
          evaluations={evaluations}
          selectedTouchId={selectedTouch?.touch.id}
          playbackRate={playbackRate}
          loopTouch={Boolean(loopTouchId)}
          loopRange={loopRange}
          onTimeChange={setCurrentTime}
          onTogglePlay={() => setPlaying((value) => !value)}
          onPlaybackRateChange={setPlaybackRate}
          onToggleLoop={toggleTouchLoop}
          onPreviousTouch={() => jumpTouch(-1)}
          onNextTouch={() => jumpTouch(1)}
          onSelectTouch={selectTouch}
        />
      </div>
      <TouchPanel evaluations={evaluations} selectedTouch={selectedTouch} onSelectTouch={selectTouch} />
    </main>
  );
}

const convertReplayFile = async (file: File) => {
  const response = await fetch(`/api/convert-replay?filename=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
    },
    body: file,
  });
  const payload = (await response.json()) as ReplayConversionResponse;

  if (!response.ok) {
    throw new Error(payload.error ?? "Replay conversion failed.");
  }

  if (!payload.replay) {
    throw new Error("Replay conversion returned no replay data.");
  }

  const result = normalizeReplayPayload(payload.replay, `${file.name}.rltracker.json`);
  return result;
};

const fetchDefaultReplay = async () => {
  const apiPayload = await fetchDefaultReplayApi().catch(() => undefined);
  if (apiPayload) {
    return apiPayload;
  }

  const staticResponse = await fetch(`${import.meta.env.BASE_URL}default-replay.rltracker.json`);
  if (!staticResponse.ok) {
    throw new Error("Static default replay loading failed.");
  }

  const replay = (await staticResponse.json()) as unknown;

  return {
    replay,
    sourceName: "default-replay.rltracker.json",
  };
};

const fetchDefaultReplayApi = async () => {
  const response = await fetch("/api/default-replay");
  const payload = (await response.json()) as DefaultReplayResponse;

  if (!response.ok) {
    throw new Error(payload.error ?? "Default replay loading failed.");
  }

  if (!payload.replay) {
    throw new Error("Default replay endpoint returned no replay data.");
  }

  return {
    replay: payload.replay,
    sourceName: payload.sourceName ?? "default-replay.rltracker.json",
  };
};

const touchLoopRange = (touchTime: number, duration: number) => ({
  start: Math.max(0, touchTime - TOUCH_LOOP_BEFORE_SECONDS),
  end: Math.min(duration, touchTime + TOUCH_LOOP_AFTER_SECONDS),
});

const findSyncedEvaluation = (evaluations: ReturnType<typeof evaluateTouches>, currentTime: number) => {
  if (evaluations.length === 0) {
    return undefined;
  }

  return evaluations.reduce((nearest, evaluation) => {
    return Math.abs(evaluation.touch.time - currentTime) < Math.abs(nearest.touch.time - currentTime)
      ? evaluation
      : nearest;
  }, evaluations[0]);
};
