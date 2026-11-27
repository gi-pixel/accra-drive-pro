// All tunable constants live here.

export const CONFIG = {
  // --- City ---
  city: {
    gridSize: 12,          // blocks per side
    blockSize: 40,         // meters
    roadWidth: 12,         // meters
    sidewalkWidth: 2,      // raised sidewalk strip inside each block edge
    seed: 1337,
    buildingMinHeight: 8,
    buildingMaxHeight: 80,
    parkChance: 0.15,      // fraction of blocks that are parks
    propLampCount: 60,     // lamps scattered
    propConeCount: 40,     // dynamic cones scattered
    boundaryMargin: 20,    // extra invisible wall margin beyond city edge
  },

  // --- Vehicle tuning (Rapier raycast vehicle) ---
  car: {
    chassisHalfExtents: { x: 0.9, y: 0.4, z: 2.0 }, // width/height/length halves
    chassisMass: 800,
    // Low center of mass: we offset the collider mass center down a bit.
    centerOfMassY: -0.2,

    wheelRadius: 0.4,
    wheelHalfWidth: 0.25,
    wheelBase: 1.4,     // half distance between front & rear axles (z)
    trackWidth: 0.85,   // half distance between left & right wheels (x)
    wheelFrictionSlip: 4.0,
    wheelSuspensionStiffness: 30,
    wheelSuspensionCompression: 1.2,
    wheelSuspensionRelaxation: 1.6,
    wheelMaxSuspensionTravel: 0.3,
    wheelMaxSuspensionForce: 20000,
    wheelDamping: 0.9,

    engineForce: 3800,        // strong acceleration
    reverseEngineForce: 2200,
    brakeForce: 60,
    handbrakeBrakeForce: 12,  // rear brake reduced => drift
    handbrakeGripFactor: 0.35,
    maxSpeed: 40,             // m/s (~144 km/h)
    maxReverseSpeed: 12,

    // Speed-sensitive steering: full steer at low speed, reduced at high speed.
    steerLowSpeed: 0.55,      // rad
    steerHighSpeed: 0.18,     // rad
    steerSpeedFalloff: 22,    // m/s at which steering is ~halfway reduced

    // Auto-reverse: when brake held and car nearly stopped, switch to reverse.
    autoReverseThreshold: 1.5, // m/s

    // Reset
    flipResetSeconds: 2.0,

    spawn: { x: 0, y: 1.0, z: 0 },
  },

  // --- Camera ---
  camera: {
    fovBase: 60,
    fovMax: 75,
    chaseDistance: 7.5,
    chaseHeight: 3.0,
    chaseLookAhead: 4.0,
    lerpFactor: 6.0,        // per second
    hoodOffset: { x: 0, y: 0.9, z: 0.2 }, // local offset from chassis
  },

  // --- World / rendering ---
  world: {
    skyColor: 0x87b8e0,
    fogColor: 0x9fc2dd,
    fogNear: 60,
    fogFar: 260,
    groundColor: 0x2a2a2e,
    sidewalkColor: 0x55555c,
    laneMarkingColor: 0xd8d8d8,
    sunIntensity: 2.2,
    hemiIntensity: 0.8,
    shadowMapSize: 2048,
    fixedStep: 1 / 60,
  },

  // --- HUD ---
  hud: {
    hintFadeSeconds: 8,
  },
// Add these top-level keys to the existing CONFIG object.

features: {
  dayNight: true,
  weather: false,
  traffic: false,
  pedestrians: false,
  police: false,
  collectibles: false,
  missions: false,
  nitro: true,
},

worldV2: {
  size: 1600,           // metres; 1.6 km x 1.6 km per spec
  chunkSize: 128,       // metres
  viewChunks: 3,        // visible radius in chunks
  colliderChunks: 2,    // streamed collider radius
},

dayNight: {
  dayLengthSeconds: 300,
  startHour: 9,
},

// (features, worldV2, dayNight are read by the modules above.)

} as const;

export type Config = typeof CONFIG;

