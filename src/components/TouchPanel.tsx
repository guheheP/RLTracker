import { useEffect, useRef } from "react";
import type { TouchContextTag, TouchEvaluation } from "../types/replay";

type TouchPanelProps = {
  evaluations: TouchEvaluation[];
  selectedTouch?: TouchEvaluation;
  onSelectTouch: (id: string) => void;
};

const labelText = {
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

const teamText = {
  blue: "BLUE",
  orange: "ORANGE",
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

const signed = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded > 0 ? `+${rounded.toFixed(2)}` : rounded.toFixed(2);
};

const pct = (value: number) => `${Math.round(value * 100)}%`;
const uu = (value: number) => `${Math.round(value)}uu`;

export default function TouchPanel({ evaluations, selectedTouch, onSelectTouch }: TouchPanelProps) {
  const activeRowRef = useRef<HTMLButtonElement | null>(null);
  const teamSummary = evaluations.reduce(
    (summary, evaluation) => {
      summary.totalScore += evaluation.qualityScore;
      summary.xgDelta += evaluation.expectedGoalDelta;
      summary.pass += evaluation.passExpectation;
      summary.defensive += evaluation.defensiveValue;
      summary.pressure += evaluation.pressureValue;
      summary.counter += evaluation.counterRisk;
      summary.recovery += evaluation.mechanics.recoveryRisk;
      return summary;
    },
    { totalScore: 0, xgDelta: 0, pass: 0, defensive: 0, pressure: 0, counter: 0, recovery: 0 },
  );

  const count = Math.max(1, evaluations.length);
  const averageScore = Math.round(teamSummary.totalScore / count);
  const averageRisk = (teamSummary.counter + teamSummary.recovery) / count / 2;
  const summaryScore = selectedTouch?.qualityScore ?? averageScore;
  const summaryValues = selectedTouch
    ? {
        xgDelta: selectedTouch.expectedGoalDelta,
        pass: selectedTouch.passExpectation,
        defensive: selectedTouch.defensiveValue,
        pressure: selectedTouch.pressureValue,
        risk: Math.max(selectedTouch.counterRisk, selectedTouch.turnoverRisk, selectedTouch.mechanics.recoveryRisk),
      }
    : {
        xgDelta: teamSummary.xgDelta,
        pass: teamSummary.pass / count,
        defensive: teamSummary.defensive / count,
        pressure: teamSummary.pressure / count,
        risk: averageRisk,
      };

  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedTouch?.touch.id]);

  return (
    <aside className="analysis-panel">
      <div className="panel-header">
        <div>
          <p className="kicker">Touch Analysis</p>
          <h1>RLTracker</h1>
        </div>
        <div className="score-ring" aria-label={`Current touch score ${summaryScore}`}>
          {summaryScore}
        </div>
      </div>

      <div className="summary-strip" aria-label="Current touch summary">
        <span>
          <small>xG</small>
          <b>{signed(summaryValues.xgDelta)}</b>
        </span>
        <span>
          <small>Pass</small>
          <b>{pct(summaryValues.pass)}</b>
        </span>
        <span>
          <small>Def</small>
          <b>{pct(summaryValues.defensive)}</b>
        </span>
        <span>
          <small>Press</small>
          <b>{pct(summaryValues.pressure)}</b>
        </span>
        <span>
          <small>Risk</small>
          <b>{pct(summaryValues.risk)}</b>
        </span>
      </div>

      {selectedTouch && (
        <section className={`selected-touch selected-touch--team-${selectedTouch.team}`}>
          <div className="touch-title">
            <span className={`team-pill team-pill--${selectedTouch.team}`}>{teamText[selectedTouch.team]}</span>
            <span className={`touch-chip touch-chip--${selectedTouch.label}`}>{labelText[selectedTouch.label]}</span>
            <strong>{selectedTouch.playerName}</strong>
            <b className="touch-title__score">{selectedTouch.qualityScore}</b>
          </div>
          <div className="context-tags">
            {selectedTouch.contextTags.map((tag) => (
              <span key={tag}>{contextText[tag]}</span>
            ))}
          </div>
          <p className="selected-touch__note">{compactTouchNote(selectedTouch)}</p>
          <div className="insight-grid">
            <div className="insight-card">
              <span>攻撃</span>
              <strong>xG {signed(selectedTouch.expectedGoalDelta)}</strong>
              <small>Pass {pct(selectedTouch.passExpectation)}</small>
            </div>
            <div className="insight-card">
              <span>守備</span>
              <strong>Def {pct(selectedTouch.defensiveValue)}</strong>
              <small>Press {pct(selectedTouch.pressureValue)}</small>
            </div>
            <div className="insight-card">
              <span>リスク</span>
              <strong>Counter {pct(selectedTouch.counterRisk)}</strong>
              <small>Loss {pct(selectedTouch.turnoverRisk)} / Rec {pct(selectedTouch.mechanics.recoveryRisk)}</small>
            </div>
            <div className="insight-card">
              <span>姿勢</span>
              <strong>向き {pct(selectedTouch.mechanics.noseAlignment)}</strong>
              <small>進入 {pct(selectedTouch.mechanics.approachAlignment)} / 高度 {uu(selectedTouch.mechanics.ballHeight)}</small>
            </div>
          </div>
        </section>
      )}

      <div className="touch-list" aria-label="Touch list">
        {evaluations.map((evaluation) => (
          <button
            key={evaluation.touch.id}
            ref={selectedTouch?.touch.id === evaluation.touch.id ? activeRowRef : undefined}
            className={`touch-row touch-row--${evaluation.team}${selectedTouch?.touch.id === evaluation.touch.id ? " is-active" : ""}`}
            type="button"
            onClick={() => onSelectTouch(evaluation.touch.id)}
          >
            <span className={`touch-dot touch-dot--${evaluation.label}`} />
            <span>
              <strong>{evaluation.playerName}</strong>
              <small>
                {labelText[evaluation.label]} · {evaluation.contextTags.map((tag) => contextText[tag]).join(" / ")} ·{" "}
                {evaluation.touch.time.toFixed(1)}s
              </small>
            </span>
            <b>{evaluation.qualityScore}</b>
          </button>
        ))}
      </div>
    </aside>
  );
}

const compactTouchNote = (evaluation: TouchEvaluation) => {
  const effect =
    evaluation.expectedGoalDelta >= 0.08
      ? "攻撃の期待値を大きく前進。"
      : evaluation.defensiveValue >= 0.42
        ? "相手の脅威を抑えた守備寄りのプレー。"
        : evaluation.passExpectation >= 0.55
          ? "味方に接続しやすい形を作ったプレー。"
          : "局面への影響は限定的。";
  const risk =
    evaluation.counterRisk >= 0.55
      ? "相手回収からの反撃リスクは高め。"
      : evaluation.turnoverRisk >= 0.5
        ? "ロスト時の回収争いに注意。"
        : "大きな反撃リスクは抑えられている。";

  return `${effect}${risk}`;
};
