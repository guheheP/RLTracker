import { Pause, Play, Repeat, SkipBack, SkipForward } from "lucide-react";
import type { TouchEvaluation } from "../types/replay";

const teamColor = {
  blue: "#38bdf8",
  orange: "#fb923c",
};

export type PlaybackRate = 0.25 | 0.5 | 1 | 2;

const playbackRates: PlaybackRate[] = [0.25, 0.5, 1, 2];

type TimelineProps = {
  duration: number;
  currentTime: number;
  playing: boolean;
  evaluations: TouchEvaluation[];
  selectedTouchId?: string;
  playbackRate: PlaybackRate;
  loopTouch: boolean;
  loopRange?: {
    start: number;
    end: number;
  };
  onTimeChange: (time: number) => void;
  onTogglePlay: () => void;
  onPlaybackRateChange: (rate: PlaybackRate) => void;
  onToggleLoop: () => void;
  onPreviousTouch: () => void;
  onNextTouch: () => void;
  onSelectTouch: (id: string) => void;
};

export default function Timeline({
  duration,
  currentTime,
  playing,
  evaluations,
  selectedTouchId,
  playbackRate,
  loopTouch,
  loopRange,
  onTimeChange,
  onTogglePlay,
  onPlaybackRateChange,
  onToggleLoop,
  onPreviousTouch,
  onNextTouch,
  onSelectTouch,
}: TimelineProps) {
  const loopLeft = loopRange ? `${(loopRange.start / duration) * 100}%` : undefined;
  const loopWidth = loopRange ? `${((loopRange.end - loopRange.start) / duration) * 100}%` : undefined;
  const sceneMarkers = evaluations.filter(isGoalOrSaveScene);

  return (
    <section className="timeline" aria-label="Replay timeline">
      <div className="timeline__transport">
        <button className="icon-button icon-button--compact" type="button" onClick={onPreviousTouch} aria-label="Previous touch">
          <SkipBack size={17} />
        </button>
        <button className="icon-button icon-button--primary" type="button" onClick={onTogglePlay} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button className="icon-button icon-button--compact" type="button" onClick={onNextTouch} aria-label="Next touch">
          <SkipForward size={17} />
        </button>
        <button
          className={loopTouch ? "icon-button icon-button--compact is-active" : "icon-button icon-button--compact"}
          type="button"
          onClick={onToggleLoop}
          aria-label="Loop selected touch"
          aria-pressed={loopTouch}
        >
          <Repeat size={17} />
        </button>
      </div>

      <div className="timeline__main">
        <div className="timeline__rail">
          {loopRange && <span className="timeline__loop-range" style={{ left: loopLeft, width: loopWidth }} />}
          <input
            type="range"
            min={0}
            max={duration}
            step={0.05}
            value={currentTime}
            onChange={(event) => onTimeChange(Number(event.target.value))}
            aria-label="Current replay time"
          />
          <div className="timeline__markers">
            {sceneMarkers.map((evaluation) => (
              <button
                key={evaluation.touch.id}
                type="button"
                className={evaluation.touch.id === selectedTouchId ? "timeline__marker is-active" : "timeline__marker"}
                style={{ left: `${(evaluation.touch.time / duration) * 100}%`, background: teamColor[evaluation.team] }}
                onClick={() => onSelectTouch(evaluation.touch.id)}
                aria-label={`${evaluation.playerName} ${evaluation.label}`}
              />
            ))}
          </div>
        </div>

        <div className="timeline__meta">
          <div className="speed-control" aria-label="Playback speed">
            {playbackRates.map((rate) => (
              <button
                key={rate}
                type="button"
                className={rate === playbackRate ? "is-active" : undefined}
                onClick={() => onPlaybackRateChange(rate)}
              >
                {rate}x
              </button>
            ))}
          </div>
          {loopTouch && loopRange && (
            <span className="timeline__loop-label">
              {loopRange.start.toFixed(1)}s - {loopRange.end.toFixed(1)}s
            </span>
          )}
        </div>
      </div>
      <output className="timeline__time">{currentTime.toFixed(1)}s</output>
    </section>
  );
}

const isGoalOrSaveScene = (evaluation: TouchEvaluation) => {
  const note = evaluation.touch.note?.toLowerCase() ?? "";
  const tags = evaluation.touch.tags ?? [];
  const goalScene = note.includes("goal") || note.includes("scored");
  const saveScene = evaluation.label === "save" || tags.includes("save");

  return goalScene || saveScene;
};
