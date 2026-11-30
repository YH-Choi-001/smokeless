import { IDLE_COMMAND, type RobotCommand } from '@rcj/protocol';
import { jasonRectCtrl } from '@rcj/sim-core';
import { useEffect } from 'react';
import { programRuntime } from '../programs/programRuntime';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';

const SEND_INTERVAL_MS = 20;

/**
 * Keyboard test driver for the selected robot until sketches can run (phase 3).
 * W/A/S/D move relative to the robot, Q/E turn, Space kicks, F toggles the dribbler.
 * Motor speeds come from the same Jason `rect_ctrl` maths students will call.
 */
export function useKeyboardDriver(): void {
  useEffect(() => {
    const held = new Set<string>();
    let dribbler = false;
    let last = '';

    const isTyping = (e: KeyboardEvent) =>
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement;

    const onDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const k = e.key.toLowerCase();
      if (k === 'f' && !e.repeat) dribbler = !dribbler;
      if (['w', 'a', 's', 'd', 'q', 'e', ' ', 'f'].includes(k)) {
        held.add(k);
        e.preventDefault();
      }
    };
    const onUp = (e: KeyboardEvent) => held.delete(e.key.toLowerCase());
    const onBlur = () => held.clear();

    const timer = setInterval(() => {
      const { selectedSlot, deployed, driveSpeed, mode } = useAppStore.getState();
      // Competition robots are autonomous (R2018 §3.3, 2026 §3.2.1: no remote control).
      if (mode === 'competition') return;
      // A running sketch owns its robot; the keyboard only drives robots without one.
      if (!deployed[selectedSlot] || programRuntime.isRunning(selectedSlot)) return;
      const axis = (pos: string, neg: string) => (held.has(pos) ? 1 : 0) - (held.has(neg) ? 1 : 0);
      const x = axis('d', 'a') * driveSpeed;
      const y = axis('w', 's') * driveSpeed;
      const rot = axis('e', 'q') * Math.round(driveSpeed * 0.3);
      const command: RobotCommand = {
        ...IDLE_COMMAND,
        motors: jasonRectCtrl(x, y, rot),
        kicker: held.has(' '),
        dribbler: dribbler ? 255 : 0,
      };
      const key = JSON.stringify(command);
      if (key !== last) {
        last = key;
        simClient.send({ type: 'setRobotCommand', slot: selectedSlot, command });
      }
    }, SEND_INTERVAL_MS);

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
}
