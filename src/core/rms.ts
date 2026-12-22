/**
 * @module core/rms
 * Pure 50 Hz AC RMS current calculation for an ACS712-20A behind a resistive
 * voltage divider into the ESP32 12-bit ADC. Matches the non-Wokwi path in
 * `firmware/sketch.ino`. Note: this AC RMS path has never run on real hardware.
 */

/** Hardware calibration constants for ACS712-20A + 10 kΩ / 20 kΩ divider + ESP32 ADC. */
export interface RmsCalibration {
  readonly adcMax: number;
  readonly adcVref: number;
  readonly dividerRatio: number;
  readonly sensitivityVoltsPerAmp: number;
}

/** Default calibration matching `docs/HARDWARE.md` and `firmware/sketch.ino`. */
export const ACS712_20A_CALIBRATION: RmsCalibration = {
  adcMax: 4095,
  adcVref: 3.3,
  dividerRatio: 20 / (10 + 20),
  sensitivityVoltsPerAmp: 0.1,
};

/**
 * Computes AC RMS current in milliamps from raw 12-bit ADC samples taken over
 * whole 50 Hz mains cycles. Removes the DC midpoint offset automatically.
 */
export function computeAcRmsMilliamps(
  adcSamples: readonly number[],
  cal: RmsCalibration = ACS712_20A_CALIBRATION,
): number {
  if (adcSamples.length === 0) return 0;
  const volts = adcSamples.map((raw) => (raw / cal.adcMax) * cal.adcVref);
  const mean = volts.reduce((sum, v) => sum + v, 0) / volts.length;
  const sumSq = volts.reduce((sum, v) => sum + (v - mean) ** 2, 0);
  const pinVrms = Math.sqrt(sumSq / volts.length);
  const sensorVrms = pinVrms / cal.dividerRatio;
  return Math.round((sensorVrms / cal.sensitivityVoltsPerAmp) * 1000);
}
