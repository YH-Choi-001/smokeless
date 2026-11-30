/**
 * The simulator's C++ runtime (clean-room Arduino core subset + Jason API) as source strings,
 * for the in-browser compiler. `?raw` imports are resolved by Vite and Vitest.
 */
import arduinoH from './include/Arduino.h?raw';
import jasonH from './include/Jason.h?raw';
import robotHostH from './include/robot_host.h?raw';
import arduinoCpp from './src/arduino.cpp?raw';
import jasonCpp from './src/jason.cpp?raw';
import mainCpp from './src/main.cpp?raw';

/** Bump when the runtime ABI or behaviour changes (part of the compile-cache key). */
export const FIRMWARE_VERSION = '0.1.0';

export const FIRMWARE_HEADERS: Record<string, string> = {
  'Arduino.h': arduinoH,
  'Jason.h': jasonH,
  'robot_host.h': robotHostH,
};

export const FIRMWARE_SOURCES: Record<string, string> = {
  'arduino.cpp': arduinoCpp,
  'jason.cpp': jasonCpp,
  'main.cpp': mainCpp,
};
