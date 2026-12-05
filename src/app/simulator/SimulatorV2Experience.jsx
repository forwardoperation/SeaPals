"use client";

import { useCallback, useEffect, useState } from "react";
import Simulator from "./Simulator";
import SimulatorV2LessonPanel from "./SimulatorV2LessonPanel";
import * as lessonCurriculum from "./simulatorV2Lessons.mjs";

const {
  SIMULATOR_V2_LESSONS,
  SIMULATOR_V2_LESSON_PROGRESS_KEY,
  createSimulatorV2LessonRuntime,
  getSimulatorV2Lesson,
  parseSimulatorV2LessonProgress,
  recordSimulatorV2LessonCompletion,
} = lessonCurriculum;
const SIMULATOR_V2_LESSON_MODULES = lessonCurriculum.SIMULATOR_V2_LESSON_MODULES ?? [];

export default function SimulatorV2Experience({ initialDeckId, initialOpponentDeckId, directMatch = false, initialTutorial = false, initialLessonId = null, onExitTutorial = null, appRuntime = null }) {
  const entryLesson = getSimulatorV2Lesson(initialLessonId);
  const [lessonId, setLessonId] = useState(entryLesson?.id ?? null);
  const [attempt, setAttempt] = useState(0);
  const [panel, setPanel] = useState(entryLesson ? "intro" : initialTutorial ? "chooser" : null);
  const [completedLessonIds, setCompletedLessonIds] = useState([]);
  const [returnDeckId, setReturnDeckId] = useState(initialDeckId);
  const lesson = getSimulatorV2Lesson(lessonId);

  useEffect(() => {
    try {
      const saved = parseSimulatorV2LessonProgress((appRuntime?.storage ?? window.localStorage).getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY));
      setCompletedLessonIds(saved.completedLessonIds);
    } catch { /* Lessons also work when browser storage is unavailable. */ }
  }, [appRuntime?.storage]);

  const selectLesson = useCallback((id) => {
    if (!getSimulatorV2Lesson(id)) return;
    setLessonId(id);
    setAttempt((current) => current + 1);
    setPanel("intro");
  }, []);

  const completeLesson = useCallback(() => {
    if (!lessonId) return;
    let progress = { version: 4, completedLessonIds };
    try {
      const storage = appRuntime?.storage ?? window.localStorage;
      const saved = storage.getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY);
      if (saved) progress = parseSimulatorV2LessonProgress(saved);
      progress = recordSimulatorV2LessonCompletion(progress, lessonId);
      storage.setItem(SIMULATOR_V2_LESSON_PROGRESS_KEY, JSON.stringify(progress));
    } catch {
      progress = recordSimulatorV2LessonCompletion(progress, lessonId);
    }
    setCompletedLessonIds(progress.completedLessonIds);
    appRuntime?.onLessonComplete?.(lessonId);
  }, [lessonId, appRuntime, completedLessonIds]);

  const beginLesson = useCallback(() => {
    setAttempt((current) => current + 1);
    setPanel(null);
  }, []);

  function returnToSimulator() {
    setLessonId(null);
    setPanel(null);
  }

  const returnToLessons = entryLesson && onExitTutorial ? onExitTutorial : () => setPanel("chooser");
  const finishCourse = entryLesson && onExitTutorial ? onExitTutorial : returnToSimulator;
  const nextLesson = lesson ? SIMULATOR_V2_LESSONS[SIMULATOR_V2_LESSONS.findIndex((entry) => entry.id === lesson.id) + 1] : null;
  const earnedPack = lesson && appRuntime?.hasLessonPack?.(lesson.id);
  const continueCourse = earnedPack
    ? () => appRuntime.onOpenLessonPack(lesson.id)
    : nextLesson
    ? () => (appRuntime?.onSelectLesson ?? selectLesson)(nextLesson.id)
    : finishCourse;
  const continueLabel = earnedPack ? "Open earned pack" : nextLesson ? "Next lesson" : entryLesson ? "Back to lessons" : "Return to simulator";
  const runtime = lesson ? {
    ...createSimulatorV2LessonRuntime(lesson.id, { completedLessonIds }),
    lessonStarted: panel === null,
    onComplete: completeLesson,
    onReplay: () => selectLesson(lesson.id),
    onContinue: continueCourse,
    continueLabel,
  } : null;

  return (
    <>
      <div inert={panel ? true : undefined} aria-hidden={panel ? true : undefined}>
        <Simulator
          key={lesson ? `${lesson.id}:${attempt}` : `match:${returnDeckId ?? "default"}`}
          initialDeckId={returnDeckId}
          initialOpponentDeckId={initialOpponentDeckId}
          directMatch={directMatch && !initialTutorial && !lesson}
          appRuntime={appRuntime}
          accessibilitySettings={appRuntime?.accessibilitySettings ?? null}
          previewExperience
          onStartTutorial={(deckId) => { setReturnDeckId(deckId); setPanel("chooser"); }}
          storyMode={lesson ? {
            playerDeckId: "coral-garden",
            opponentDeckId: "coral-garden",
            opponentName: "Mr. Easterling",
            victoryTarget: lesson.victoryTarget,
            difficulty: "easy",
            returnLabel: "Lessons",
            onExit: returnToLessons,
            tutorial: runtime,
          } : null}
        />
      </div>
      {panel ? (
        <SimulatorV2LessonPanel
          standalone={Boolean(appRuntime)}
          textSpeed={appRuntime?.accessibilitySettings?.textSpeed ?? "normal"}
          reducedMotion={appRuntime?.accessibilitySettings?.reducedMotion === true}
          mode={panel}
          lessons={SIMULATOR_V2_LESSONS}
          lessonModules={SIMULATOR_V2_LESSON_MODULES}
          activeLesson={lesson}
          feedback={lesson?.completion}
          progress={{ completedLessonIds }}
          onSelect={selectLesson}
          onExit={panel === "intro" ? returnToLessons : onExitTutorial ?? returnToSimulator}
          onReplay={lesson ? () => selectLesson(lesson.id) : null}
          onNext={panel === "intro" ? beginLesson : continueCourse}
          nextLabel={panel === "intro" ? "Start lesson" : continueLabel}
        />
      ) : null}
    </>
  );
}
