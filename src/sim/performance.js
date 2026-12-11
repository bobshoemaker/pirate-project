/** Shared by simulation, prediction and UI. Damage never compounds below emergency capability. */
export const MIN_EFFICIENCY = 0.25;
const clamp = n => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
// Early losses are forgiving; the final quarter of health matters more.
export const conditionCurve = health => Math.pow(clamp(health), 0.75);
export function performance(sailHealth, crewHealth, cargoLoad = 0) {
  const sail = conditionCurve(sailHealth), crew = conditionCurve(crewHealth);
  const cargo = 1 - 0.15 * clamp(cargoLoad);
  return {
    speed: Math.max(MIN_EFFICIENCY, (0.25 + 0.75 * sail) * (0.8 + 0.2 * crew) * cargo),
    turn: 0.25 + 0.75 * sail,
    reload: 0.25 + 0.75 * crew,
    acceleration: 0.25 + 0.75 * (0.7 * sail + 0.3 * crew),
    cargo,
  };
}
/** Hull armor only. Penetration removes percentage points, never amplifies damage. */
export const effectiveReduction = (reduction, penetration = 0) => Math.max(0, Math.min(0.6, reduction || 0) - Math.max(0, penetration || 0));
