import { ActuatorKind, SensorKind } from '@rcj/protocol';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const header = readFileSync(
  fileURLToPath(new URL('../../../firmware/include/robot_host.h', import.meta.url)),
  'utf8',
);

function enumValues(prefix: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of header.matchAll(new RegExp(`${prefix}([A-Z_]+) = (\\d+)`, 'g'))) {
    out[m[1]!] = Number(m[2]);
  }
  return out;
}

describe('robot ABI', () => {
  it('firmware/include/robot_host.h matches @rcj/protocol', () => {
    expect(enumValues('RCJ_SENSOR_')).toEqual(SensorKind);
    expect(enumValues('RCJ_ACTUATOR_')).toEqual(ActuatorKind);
  });
});
