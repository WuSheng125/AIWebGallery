(function (global) {
  'use strict';

  const Gargantua = (global.Gargantua = global.Gargantua || {});

  /**
   * Compute exact Kerr event horizon radius r_+ in units where r_s = 2M.
   * r_+ = M + sqrt(M^2 - a^2) = 0.5 * r_s * (1 + sqrt(1 - a_*^2))
   */
  function computeHorizonRadius(rs, spin) {
    const aStar = Math.max(-0.998, Math.min(0.998, spin));
    return 0.5 * rs * (1.0 + Math.sqrt(Math.max(0.0, 1.0 - aStar * aStar)));
  }

  /**
   * Compute exact prograde Kerr ISCO radius (Bardeen, Press, Teukolsky 1972)
   * in units where r_s = 2M.
   * At spin = 0 (Schwarzschild): r_ISCO = 6M = 3.0 * r_s
   * At spin = 0.998 (Extreme Kerr): r_ISCO ~ 1.24M = 0.62 * r_s
   */
  function computeIscoRadius(rs, spin) {
    const a = Math.max(-0.998, Math.min(0.998, spin));
    const oneMinusA2 = Math.max(1e-6, 1.0 - a * a);
    const z1 = 1.0 + Math.cbrt(oneMinusA2) * (Math.cbrt(1.0 + a) + Math.cbrt(1.0 - a));
    const z2 = Math.sqrt(3.0 * a * a + z1 * z1);
    const sign = a >= 0 ? 1.0 : -1.0;
    const iscoInM = 3.0 + z2 - sign * Math.sqrt(Math.max(0.0, (3.0 - z1) * (3.0 + z1 + 2.0 * z2)));
    return 0.5 * rs * iscoInM;
  }

  /**
   * Compute static observer gravitational time dilation factor dt_infinity / dtau_local.
   */
  function computeTimeDilation(distance, rs, spin) {
    const a = 0.5 * rs * Math.max(-0.998, Math.min(0.998, spin));
    const gtt = 1.0 - rs / Math.max(distance, rs * 1.001) + (a * a) / Math.max(distance * distance, 0.01);
    if (gtt <= 0.002) return 99.9;
    return 1.0 / Math.sqrt(gtt);
  }

  const QUALITY_PRESETS = {
    low: {
      maxSteps: 105,
      stepScale: 0.145,
      diskSubsteps: 1,
      dprCap: 1.0,
      bloomLevels: 4,
    },
    medium: {
      maxSteps: 155,
      stepScale: 0.105,
      diskSubsteps: 2,
      dprCap: 1.25,
      bloomLevels: 5,
    },
    high: {
      maxSteps: 205,
      stepScale: 0.082,
      diskSubsteps: 2,
      dprCap: 1.5,
      bloomLevels: 5,
    },
    ultra: {
      maxSteps: 290,
      stepScale: 0.058,
      diskSubsteps: 3,
      dprCap: 2.0,
      bloomLevels: 6,
    },
  };

  const BLACKHOLE_PRESETS = {
    gargantua: {
      mass: 1.0,
      spin: 0.72,
      lensing: 1.0,
      doppler: 0.42,
      temperature: 4250,
      diskOuter: 10.8,
      diskThickness: 0.22,
      diskDensity: 1.32,
      turbulence: 0.92,
      speed: 1.0,
      starBrightness: 0.90,
      nebulaStrength: 0.55,
      showGrid: false,
      bloom: 0.50,
      anamorphic: 0.30,
      exposure: 1.02,
      rollDeg: -10,
      autoOrbit: true,
    },
    kerrExtreme: {
      mass: 1.0,
      spin: 0.98,
      lensing: 1.05,
      doppler: 0.92,
      temperature: 5600,
      diskOuter: 11.4,
      diskThickness: 0.20,
      diskDensity: 1.42,
      turbulence: 1.02,
      speed: 1.45,
      starBrightness: 0.85,
      nebulaStrength: 0.52,
      showGrid: false,
      bloom: 0.56,
      anamorphic: 0.42,
      exposure: 0.98,
      rollDeg: -8,
      autoOrbit: true,
    },
    schwarzschild: {
      mass: 1.0,
      spin: 0.0,
      lensing: 1.0,
      doppler: 0.16,
      temperature: 3900,
      diskOuter: 11.8,
      diskThickness: 0.22,
      diskDensity: 1.32,
      turbulence: 0.88,
      speed: 0.85,
      starBrightness: 0.95,
      nebulaStrength: 0.58,
      showGrid: false,
      bloom: 0.48,
      anamorphic: 0.22,
      exposure: 1.02,
      rollDeg: 0,
      autoOrbit: true,
    },
    quasar: {
      mass: 1.15,
      spin: 0.88,
      lensing: 1.1,
      doppler: 0.68,
      temperature: 13200,
      diskOuter: 12.8,
      diskThickness: 0.30,
      diskDensity: 1.55,
      turbulence: 1.08,
      speed: 1.55,
      starBrightness: 0.80,
      nebulaStrength: 0.72,
      showGrid: false,
      bloom: 0.66,
      anamorphic: 0.50,
      exposure: 0.94,
      rollDeg: -13,
      autoOrbit: true,
    },
  };

  // Camera presets: yaw (rad), pitch (rad, elevation from equator), distance (in units), rollDeg (deg)
  const CAMERA_PRESETS = {
    hero: {
      yaw: 0.35,
      pitch: 0.11, // ~6.3 deg above equator: iconic Interstellar framing
      distance: 16.2,
      rollDeg: -10,
    },
    equator: {
      yaw: 0.0,
      pitch: 0.015, // razor edge-on equatorial view
      distance: 15.2,
      rollDeg: 0,
    },
    polar: {
      yaw: 0.2,
      pitch: 1.36, // ~78 deg top-down polar view
      distance: 18.5,
      rollDeg: 0,
    },
    grazing: {
      yaw: -0.55,
      pitch: 0.075,
      distance: 8.0, // dramatic close pass near Gargantua
      rollDeg: -16,
    },
  };

  Gargantua.Physics = {
    computeHorizonRadius,
    computeIscoRadius,
    computeTimeDilation,
  };

  Gargantua.QUALITY_PRESETS = QUALITY_PRESETS;
  Gargantua.BLACKHOLE_PRESETS = BLACKHOLE_PRESETS;
  Gargantua.CAMERA_PRESETS = CAMERA_PRESETS;

  Gargantua.createDefaultState = function () {
    return Object.assign({}, BLACKHOLE_PRESETS.gargantua, {
      preset: 'gargantua',
      quality: 'high',
      resScale: 1.0,
      paused: false,
    });
  };
})(window);
