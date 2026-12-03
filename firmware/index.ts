/**
 * The simulator's C++ runtime (clean-room Arduino core subset + Jason API) as source strings,
 * for the in-browser compiler. `?raw` imports are resolved by Vite and Vitest.
 */
import arduinoH from './include/Arduino.h?raw';
import bufferedWhiteLineScannerH from './include/BufferedWhiteLineScanner.h?raw';
import jasonH from './include/Jason.h?raw';
import robotHostH from './include/robot_host.h?raw';
import vector2dH from './include/Vector2d.h?raw';
import whiteLineScannerH from './include/WhiteLineScanner.h?raw';
import arduinoCpp from './src/arduino.cpp?raw';
import bufferedWhiteLineScannerCpp from './src/BufferedWhiteLineScanner.cpp?raw';
import jasonCpp from './src/jason.cpp?raw';
import mainCpp from './src/main.cpp?raw';
import vector2dCpp from './src/Vector2d.cpp?raw';
import whiteLineScannerCpp from './src/WhiteLineScanner.cpp?raw';

/** Bump when the runtime ABI or behaviour changes (part of the compile-cache key). */
export const FIRMWARE_VERSION = '0.2.0';

export const FIRMWARE_HEADERS: Record<string, string> = {
  'Arduino.h': arduinoH,
  'Jason.h': jasonH,
  'robot_host.h': robotHostH,
  'Vector2d.h': vector2dH,
  'WhiteLineScanner.h': whiteLineScannerH,
  'BufferedWhiteLineScanner.h': bufferedWhiteLineScannerH,
};

export const FIRMWARE_SOURCES: Record<string, string> = {
  'arduino.cpp': arduinoCpp,
  'jason.cpp': jasonCpp,
  'main.cpp': mainCpp,
};

/**
 * Utility classes a sketch may `#include` (Vector2d.h, WhiteLineScanner.h, …). Linked like an
 * Arduino library archive: an object is only pulled in when the sketch uses it, so a sketch
 * that defines its own class of the same name keeps its own code.
 */
export const FIRMWARE_LIBRARY_SOURCES: Record<string, string> = {
  'Vector2d.cpp': vector2dCpp,
  'WhiteLineScanner.cpp': whiteLineScannerCpp,
  'BufferedWhiteLineScanner.cpp': bufferedWhiteLineScannerCpp,
};
