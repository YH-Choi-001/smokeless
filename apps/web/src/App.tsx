import { useKeyboardDriver } from './input/useKeyboardDriver';
import { FieldScene } from './scene/FieldScene';
import { ControlPanel } from './ui/ControlPanel';

export function App() {
  useKeyboardDriver();
  return (
    <div className="relative h-full w-full bg-neutral-900 text-neutral-100">
      <FieldScene />
      <ControlPanel />
    </div>
  );
}
