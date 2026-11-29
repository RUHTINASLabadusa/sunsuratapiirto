/** Pisteen suunta keskipisteestä asteina näytön koordinaateissa (myötäpäivään kasvava). */
export function angleFrom(cx: number, cy: number, x: number, y: number): number {
  return (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
}

/** Alt+raahauksen uusi kierto: alkukierto + kuinka paljon osoitin on kiertynyt keskipisteen ympäri. */
export function dragRotation(startRotation: number, startAngle: number, currentAngle: number): number {
  return startRotation + (currentAngle - startAngle);
}

/** Alt+rullan yksi pykälä kääntää 5°; rulla alas = myötäpäivään. */
export const WHEEL_ROTATE_STEP = 5;
export function wheelRotation(deltaY: number): number {
  if (deltaY === 0) return 0;
  return deltaY > 0 ? WHEEL_ROTATE_STEP : -WHEEL_ROTATE_STEP;
}
