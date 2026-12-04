// Kerr black hole helpers shared by the app and the verification scripts.
// Units: G = c = 1, lengths in units of the gravitational radius r_g = GM/c².

/** Innermost stable circular orbit of a Kerr black hole (Bardeen, Press & Teukolsky 1972). */
export function iscoRadius(a) {
  const c = Math.cbrt(Math.max(0, 1 - a * a));
  const z1 = 1 + c * (Math.cbrt(1 + a) + Math.cbrt(1 - a));
  const z2 = Math.sqrt(3 * a * a + z1 * z1);
  return 3 + z2 - Math.sign(a) * Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2)));
}

/** Outer event horizon radius r+ = 1 + sqrt(1 - a²). */
export function horizonRadius(a) {
  return 1 + Math.sqrt(Math.max(0, 1 - a * a));
}

/** Equatorial circular photon orbit radius (prograde for a > 0, retrograde for a < 0). */
export function photonOrbitRadius(a) {
  return 2 * (1 + Math.cos((2 / 3) * Math.acos(-a)));
}

/** Keplerian angular velocity of equatorial circular orbits, dφ/dt. */
export function keplerOmega(r, a) {
  return 1 / (Math.pow(r, 1.5) + a);
}

/** Time component of the 4-velocity of an equatorial circular orbit. */
export function orbitUt(r, a) {
  return (1 + a / Math.pow(r, 1.5)) / Math.sqrt(1 - 3 / r + (2 * a) / Math.pow(r, 1.5));
}
