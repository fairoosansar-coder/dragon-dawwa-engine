import type { BayanVoiceMotion } from './bayanVoiceMotion.ts';

export const BAYAN_ORB_SIZE = 300;
const TAU = 2 * Math.PI;
const RADIUS = 99;
const POINTS = 96;
const angles = Array.from({ length: POINTS }, (_, i) => {
  const theta = i * TAU / POINTS;
  return { theta, x: Math.cos(theta), y: Math.sin(theta) };
});

const compassPoints = angles.filter((_, i) => i % 12 === 0);

/** Fixed lights are reused across frames; the moving liquid is drawn under them. */
export function createBayanOrbInks(g: CanvasRenderingContext2D, gold: boolean) {
  const body = g.createLinearGradient(-69, -96, 53, 107);
  const colors = gold
    ? ['#fff5cf', '#eec477', '#9e733f', '#493d39', '#2a383b', '#ab8052']
    : ['#e1fff3', '#8cdac3', '#358c82', '#164954', '#102e44', '#36848b'];
  [0, .17, .35, .56, .78, 1].forEach((stop, i) => body.addColorStop(stop, colors[i]));

  const keylight = g.createRadialGradient(-43, -64, 1, -43, -64, 77);
  keylight.addColorStop(0, gold ? 'rgba(255,252,222,.87)' : 'rgba(237,255,243,.87)');
  keylight.addColorStop(.26, gold ? 'rgba(255,227,156,.55)' : 'rgba(184,249,221,.52)');
  keylight.addColorStop(1, 'rgba(245,255,241,0)');

  const bounce = g.createRadialGradient(27, 68, 3, 29, 76, 75);
  bounce.addColorStop(0, gold ? 'rgba(255,193,99,.78)' : 'rgba(55,218,187,.74)');
  bounce.addColorStop(.36, gold ? 'rgba(220,144,69,.48)' : 'rgba(42,174,178,.45)');
  bounce.addColorStop(1, 'rgba(31,105,123,0)');

  const glimmer = g.createRadialGradient(52, -14, 2, 54, -16, 64);
  glimmer.addColorStop(0, gold ? 'rgba(232,183,226,.32)' : 'rgba(167,190,252,.49)');
  glimmer.addColorStop(1, 'rgba(137,166,220,0)');

  const glow = g.createRadialGradient(0, 0, 75, 0, 0, 149);
  glow.addColorStop(0, gold ? 'rgba(248,183,92,.24)' : 'rgba(104,234,202,.25)');
  glow.addColorStop(.68, gold ? 'rgba(219,165,100,.08)' : 'rgba(61,207,194,.07)');
  glow.addColorStop(1, 'rgba(92,190,158,0)');

  const silk = g.createLinearGradient(-101, 18, 98, -12);
  const sheen = gold
    ? ['#8e754b', '#f4d694', '#fff6d8', '#d09d62', '#785947']
    : ['#237c78', '#85dccb', '#ebffec', '#70c3c9', '#52749d'];
  [0, .25, .52, .75, 1].forEach((stop, i) => silk.addColorStop(stop, sheen[i]));

  const rim = g.createLinearGradient(-72, -87, 68, 92);
  rim.addColorStop(0, gold ? '#fff3c9' : '#e2fbed');
  rim.addColorStop(.32, 'rgba(217,242,226,.18)');
  rim.addColorStop(.59, 'rgba(228,241,218,.06)');
  rim.addColorStop(.85, gold ? 'rgba(250,198,125,.66)' : 'rgba(133,211,219,.66)');
  rim.addColorStop(1, 'rgba(215,240,216,.16)');

  return { body, keylight, bounce, glimmer, glow, silk, rim, tint: gold ? '#ffde9a' : '#8bcfc0' };
}

type Inks = ReturnType<typeof createBayanOrbInks>;

/** Packs silk threads into a single flowing fold. Its crest lifts with the voice. */
function drawFold(
  g: CanvasRenderingContext2D, ink: Inks, voice: BayanVoiceMotion, phase: number, rear: boolean,
) {
  const breath = voice.level;
  const flow = Math.sin(phase + (rear ? 2.1 : 0));
  const curl = Math.cos(phase * .71 + (rear ? .4 : 2.4));
  const height = 14 + breath * 37 + voice.mid * 12;
  const lift = 12 + height * flow;
  const bend = 18 + (10 + 22 * breath) * curl;
  g.save();
  g.translate(0, rear ? -35 + 7 * flow : 22 - 7 * curl);
  g.rotate(rear ? .48 + breath * .12 : -.35 + breath * .10);
  g.fillStyle = ink.silk;
  g.strokeStyle = ink.silk;

  // The two sides of the fold turn around the same waist, so specular edges
  // travel with the surface rather than sliding across a static illustration.
  function thread(t: number, reverse: boolean) {
    const start = 18 - t * 43;
    const p1 = 47 - t * (70 + voice.low * 24);
    const p2 = -28 + t * 40 - lift;
    const waist = 4 + (t - .5) * 13 - lift * .45;
    const p3 = 30 - t * 37 + bend;
    const p4 = -56 + t * (68 + voice.high * 17);
    const end = -19 + t * 27;
    if (reverse) {
      g.lineTo(124, end);
      g.bezierCurveTo(63, p4, 29, p3, 1, waist);
      g.bezierCurveTo(-31, p2, -68, p1, -124, start);
    } else {
      g.moveTo(-124, start);
      g.bezierCurveTo(-68, p1, -31, p2, 1, waist);
      g.bezierCurveTo(29, p3, 63, p4, 124, end);
    }
  }

  g.globalAlpha = rear ? .24 : .48;
  g.beginPath();
  thread(0, false);
  thread(1, true);
  g.closePath();
  g.fill();

  const count = rear ? 9 : 16;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    g.globalAlpha = (rear ? .23 : .66) * (.22 + .78 * t * t);
    g.lineWidth = i === count - 1 ? 1.65 : .55;
    g.beginPath();
    thread(t, false);
    g.stroke();
  }
  g.restore();
}

export function paintBayanOrb(
  g: CanvasRenderingContext2D, ink: Inks, voice: BayanVoiceMotion, phase: number,
) {
  const { level, low, mid, high, attack } = voice;
  const contour = new Path2D();
  // Low frequencies inflate the membrane, syllables roll the folds, and
  // consonants briefly scallop the edge. Silence is perfectly circular.
  for (let i = 0; i < POINTS; i++) {
    const { theta, x, y } = angles[i];
    const radius = RADIUS + 11 * level
      + (13 * level + 5 * low) * Math.sin(2 * theta + phase)
      + (8 * mid + 4 * level) * Math.sin(3 * theta - phase * .81 + .4)
      + (5 * attack + 3 * high) * Math.cos(5 * theta + phase * .72);
    if (i === 0) contour.moveTo(x * radius, y * radius);
    else contour.lineTo(x * radius, y * radius);
  }
  contour.closePath();

  g.fillStyle = ink.glow;
  g.fillRect(-150, -150, 300, 300);

  // Engraved registration points sit outside the moving body.
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(231,213,166,.45)';
  g.beginPath();
  for (const { x, y } of compassPoints) {
    g.moveTo(x * 140, y * 140);
    g.lineTo(x * 144, y * 144);
  }
  g.stroke();

  g.save();
  g.scale(1.09, 1.09);
  g.globalAlpha = .16 + level * .34;
  g.strokeStyle = ink.tint;
  g.lineWidth = 1;
  g.stroke(contour);
  g.restore();

  g.fillStyle = ink.body;
  g.fill(contour);
  g.save();
  g.clip(contour);
  g.fillStyle = ink.keylight;
  g.fillRect(-150, -150, 300, 300);
  g.fillStyle = ink.bounce;
  g.fillRect(-150, -150, 300, 300);
  drawFold(g, ink, voice, phase, true);
  g.fillStyle = ink.glimmer;
  g.fillRect(-150, -150, 300, 300);
  drawFold(g, ink, voice, phase, false);
  // Light reflected inside the lower wall follows the same contour.
  g.save();
  g.scale(.93, .93);
  g.lineWidth = 6;
  g.strokeStyle = ink.rim;
  g.globalAlpha = .17;
  g.stroke(contour);
  g.restore();
  // A small reflected crescent gives the membrane a pearlescent surface.
  g.strokeStyle = ink.rim;
  g.lineWidth = 2.4;
  g.globalAlpha = .67;
  g.beginPath();
  g.moveTo(-89, -27 + low * 5);
  g.bezierCurveTo(-83, -66, -52, -88 - level * 8, -20, -86 - mid * 3);
  g.stroke();
  g.restore();
  g.strokeStyle = ink.rim;
  g.lineWidth = 1.65;
  g.stroke(contour);
}
