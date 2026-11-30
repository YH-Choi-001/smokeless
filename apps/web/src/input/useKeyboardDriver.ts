import { IDLE_COMMAND, ROBOT_SLOTS, type RobotCommand } from '@rcj/protocol';
import { jasonRectCtrl } from '@rcj/sim-core';
import { useEffect } from 'react';
import { programRuntime } from '../programs/programRuntime';
import { simClient } from '../sim/simClient';
import { useAppStore } from '../state/store';

const SEND_INTERVAL_MS = 20;

/**
 * Keyboard test driver for the selected robot until sketches can run (phase 3).
 * W/A/S/D move relative to the robot, Q/E turn, Space kicks, F toggles the dribbler.
 * 1–4 select robot R1–R4 in any mode (the driven robot, sensor overlay, "Robot" camera).
 * Motor speeds come from the same Jason `rect_ctrl` maths students will call.
 */
export function useKeyboardDriver(): void {
  useEffect(() => {
    const held = new Set<string>();
    let dribbler = false;
    let last = '';
    let lastSlot = -1;

    const isTyping = (e: KeyboardEvent) =>
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement;

    const onDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      // 1–4: select a robot (leave Ctrl/Cmd/Alt + digit to the browser).
      const digit = Number(e.key);
      if (
        Number.isInteger(digit) &&
        digit >= 1 &&
        digit <= ROBOT_SLOTS &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        useAppStore.getState().selectSlot(digit - 1);
        e.preventDefault();
        return;
      }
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
      // A newly selected robot gets the held keys' command even if it is unchanged.
      if (selectedSlot !== lastSlot) {
        lastSlot = selectedSlot;
        last = '';
      }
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
