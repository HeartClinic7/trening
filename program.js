// Standardprogrammet, hentet fra «Treningsprogram – appgrunnlag» (Hevy, 22.12.2026).
// Manglende verdier er null. targetOrigin 'suggested' = forslag, ikke verdi fra Hevy.
const ex = (id, sourceName, o) => ({
  id, sourceName, displayName: sourceName, trackingType: 'reps', sets: 1,
  repMin: null, repMax: null, durationSeconds: null, restSeconds: null,
  sideMode: null, equipment: null, instructions: null, targetOrigin: 'hevy', ...o
});
const reps = (min, max = min) => ({ repMin: min, repMax: max });
const time = s => ({ trackingType: 'duration', durationSeconds: s });
const suggested = { targetOrigin: 'suggested' };
const band = { equipment: 'band' };
// Per side eller totalt er ikke avklart for disse; brukeren velger i appen
const unclear = { sideMode: 'unclear' };
const perSide = { sideMode: 'per_side' };

const squat = o => ex('squat', 'Squat (Bodyweight)', { ...reps(15), ...o });
const pushup = o => ex('push-up', 'Push Up', { ...reps(8, 15), ...o });
const row = o => ex('row-band', 'Bent Over Row (Band)', { ...reps(12, 15), ...band, ...o });
const climber = o => ex('mountain-climber', 'Mountain Climber', { ...reps(20), ...unclear, ...o });
const plank = o => ex('plank', 'Plank', { ...time(30), ...suggested, ...o });
const curl = o => ex('hammer-curl', 'Hammer Curl (Band)', { ...reps(10, 15), ...band, ...o });
const triceps = o => ex('tricep-extension', 'Tricep Extension (Band)', { ...reps(10, 15), ...band, ...o });

const circuit = (id, rounds, list) => ({ id, type: 'circuit', rounds, exercises: list.map(e => ({ ...e, sets: rounds })) });
const sequential = (id, exercises) => ({ id, type: 'sequential', rounds: 1, exercises });

const ROUTINES = [
  { id: 'a', name: 'Økt A', subtitle: 'Helkropp', optional: false, estimatedMinutes: 18, blocks: [
    circuit('a1', 2, [
      squat({ restSeconds: 20 }), pushup({ restSeconds: 20 }), row({ restSeconds: 20 }), climber({ restSeconds: 20 }),
      ex('glute-bridge', 'Glute Bridge', { ...reps(15), restSeconds: 20 }), plank({ restSeconds: 20 }),
      curl(), triceps({ restSeconds: 60 })
    ])
  ] },
  { id: 'b', name: 'Økt B', subtitle: 'Styrke og stabilitet', optional: false, estimatedMinutes: 22, blocks: [
    circuit('b1', 3, [
      ex('lunge', 'Lunge', { ...reps(6), ...unclear, restSeconds: 20 }),
      ex('dead-bug', 'Dead Bug', { ...reps(10), ...unclear, restSeconds: 20 }),
      ex('face-pull', 'Face Pull', { ...reps(12, 15), ...band, restSeconds: 20 }),
      pushup({ restSeconds: 20 }),
      ex('side-plank', 'Side Plank', { ...time(30), ...perSide, restSeconds: 20 }),
      ex('pause-squat', 'Pause Squat', { ...reps(10), restSeconds: 60, instructions: '2 sekunder pause i bunn' })
    ])
  ] },
  { id: 'c', name: 'Økt C', subtitle: 'Helkropp og kondisjon', optional: false, estimatedMinutes: 25, blocks: [
    circuit('c1', 3, [
      ex('jump-rope', 'Jump Rope', { ...time(45), ...suggested, restSeconds: 20 }),
      squat({ restSeconds: 20 }), climber({ restSeconds: 20 }), row({ restSeconds: 20 }), pushup({ restSeconds: 20 }),
      plank({ restSeconds: 60 })
    ]),
    sequential('c2', [curl({ sets: 2, restSeconds: 30 }), triceps({ sets: 2, restSeconds: 30 })])
  ] },
  { id: 'm', name: 'Mobilitet', subtitle: 'Valgfri lett økt', optional: true, estimatedMinutes: 23, blocks: [
    sequential('m1', [
      ex('kneeling-pulldown', 'Kneeling Pulldown (Band)', { ...reps(10, 15), ...band, sets: 3, restSeconds: 45 }),
      ex('lateral-raise', 'Lateral Raise (Band)', { ...reps(10, 15), ...band, sets: 3, restSeconds: 45 }),
      ex('straight-arm-pulldown', 'Straight Arm Pulldown (Band)', { ...reps(10, 12), ...band, sets: 3, restSeconds: 45 })
    ]),
    sequential('m2', [
      ex('cat-cow', 'Cat-Cow', { ...reps(10), ...suggested, instructions: 'Rolige repetisjoner' }),
      ex('thoracic-rotations', 'Thoracic Rotations', { ...reps(8), ...perSide, ...suggested, sets: 2 }),
      ex('hip-flexor', 'Hip Flexor Stretch', { ...time(30), ...perSide, ...suggested, sets: 2 }),
      ex('deep-squat', 'Deep Squat Hold', { ...time(30), ...suggested }),
      ex('wall-slides', 'Wall Slides', { ...reps(10), ...suggested, instructions: 'Rolige repetisjoner' }),
      ex('childs-pose', 'Child’s Pose – Side Reach', { ...time(30), ...perSide, ...suggested, sets: 2 })
    ])
  ] }
];

// Sirkel: én av hver øvelse per runde. Separat: alle sett av en øvelse før neste.
function buildSteps(routine) {
  const steps = [];
  for (const b of routine.blocks) {
    if (b.type === 'circuit') {
      for (let r = 0; r < b.rounds; r++)
        b.exercises.forEach((e, i) => steps.push({ e, blockId: b.id, roundIndex: r, rounds: b.rounds, setIndex: r, pos: i, count: b.exercises.length, circuit: true }));
    } else {
      b.exercises.forEach((e, i) => {
        for (let s = 0; s < e.sets; s++) steps.push({ e, blockId: b.id, roundIndex: 0, rounds: 1, setIndex: s, pos: i, count: b.exercises.length, circuit: false });
      });
    }
  }
  return steps;
}

if (typeof module !== 'undefined') module.exports = { ROUTINES, buildSteps };
