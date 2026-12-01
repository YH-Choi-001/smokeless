import { useKeyboardDriver } from './input/useKeyboardDriver';
import './audio/refereeSounds';
import './replay/recorder';
import './storage/matchRecords';
import { FieldScene } from './scene/FieldScene';
import { ControlPanel } from './ui/ControlPanel';
import { HistoryPanel } from './ui/HistoryPanel';
import { ReplayBar } from './ui/ReplayBar';
import { Scoreboard } from './ui/Scoreboard';
import { CodePanel } from './ui/code/CodePanel';

export function App() {
  useKeyboardDriver();
  return (
    <div className="relative h-full w-full bg-neutral-900 text-neutral-100">
      <FieldScene />
      <ControlPanel />
      <Scoreboard />
      <CodePanel />
      <ReplayBar />
      <HistoryPanel />
    </div>
  );
}
