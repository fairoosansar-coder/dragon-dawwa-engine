/** The glass body and its engraved brass instrument are painted once per size and colour. */
export const BAYAN_ORB_SIZE = 300;
const TAU = Math.PI * 2;
const ORBIT_TILT = -Math.PI / 6;
const GLASS_RADIUS = 91;

function glint(g: CanvasRenderingContext2D, x: number, y: number, radius: number, tint: string) {
  g.fillStyle = tint;
  g.beginPath();
  g.moveTo(x, y - radius);
  g.quadraticCurveTo(x + 0.3, y - 0.6, x + radius * 0.72, y);
  g.quadraticCurveTo(x + 0.2, y + 0.6, x, y + radius);
  g.quadraticCurveTo(x - 0.3, y + 0.6, x - radius * 0.72, y);
  g.quadraticCurveTo(x - 0.2, y - 0.6, x, y - radius);
  g.fill();
}

function orbitalArc(g: CanvasRenderingContext2D, start: number, end: number) {
  g.beginPath();
  g.ellipse(0, 3, 131, 40, ORBIT_TILT, start, end);
  g.stroke();
}

export function paintBayanGlass(g: CanvasRenderingContext2D, gold: boolean) {
  const light = gold ? '255, 213, 137' : '151, 249, 228';
  const silk = gold ? '255, 177, 74' : '61, 233, 206';
  const pale = gold ? '255, 240, 195' : '220, 255, 243';
  g.save();
  g.translate(BAYAN_ORB_SIZE / 2, BAYAN_ORB_SIZE / 2);
  const aura = g.createRadialGradient(0, 0, 65, 0, 0, 146);
  aura.addColorStop(0, 'rgba(' + silk + ',.15)');
  aura.addColorStop(0.56, 'rgba(' + silk + ',.075)');
  aura.addColorStop(1, 'rgba(' + silk + ',0)');
  g.fillStyle = aura;
  g.fillRect(-150, -150, 300, 300);

  // Fine divisions, four index points and an interrupted brass chapter ring.
  g.strokeStyle = 'rgba(219,190,135,.28)';
  g.lineWidth = 0.75;
  for (let i = 0; i < 72; i++) {
    const a = i * TAU / 72;
    const major = i % 6 === 0;
    const inner = major ? 105 : 108;
    g.beginPath();
    g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    g.lineTo(Math.cos(a) * 111, Math.sin(a) * 111);
    g.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    g.beginPath();
    g.arc(0, 0, 115, angle + 0.08, angle + 1.36);
    g.stroke();
    glint(g, Math.cos(angle) * 115, Math.sin(angle) * 115, 3.5, '#d5bf89');
  }
  for (const [x, y, r] of [[-96,-74,2.6],[-116,48,1.6],[90,-94,2],[-60,116,1.6],[117,48,3.1]]) {
    glint(g, x, y, r, 'rgba(251,231,190,.7)');
  }
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(224,192,131,.36)';
  orbitalArc(g, Math.PI, TAU);

  g.save();
  g.beginPath();
  g.arc(0, 0, GLASS_RADIUS, 0, TAU);
  g.clip();
  const body = g.createRadialGradient(-35, -44, 1, 6, 15, 110);
  body.addColorStop(0, gold ? '#c8a368' : '#83cdbf');
  body.addColorStop(0.29, gold ? '#8b592e' : '#217269');
  body.addColorStop(0.59, gold ? '#50301e' : '#104345');
  body.addColorStop(0.82, gold ? '#261d20' : '#0c2732');
  body.addColorStop(1, '#0a1d28');
  g.fillStyle = body;
  g.fillRect(-95, -95, 190, 190);

  // A cool bounce opposite the warm key light keeps the glass from flattening.
  const caustic = g.createRadialGradient(35, 56, 1, 35, 56, 94);
  caustic.addColorStop(0, gold ? 'rgba(248,164,62,.62)' : 'rgba(41,226,170,.61)');
  caustic.addColorStop(0.42, gold ? 'rgba(216,108,31,.28)' : 'rgba(14,176,171,.25)');
  caustic.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = caustic;
  g.fillRect(-95, -95, 190, 190);
  const skylight = g.createRadialGradient(64, -45, 0, 64, -45, 55);
  skylight.addColorStop(0, gold ? 'rgba(148,201,199,.26)' : 'rgba(149,194,255,.32)');
  skylight.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = skylight;
  g.fillRect(-95, -95, 190, 190);

  // Suspended curved filaments give the opaque centre a sense of depth.
  for (let i = 0; i < 23; i++) {
    const t = i / 22;
    const filament = g.createLinearGradient(-84, 32, 86, -31);
    filament.addColorStop(0, 'rgba(' + pale + ',0)');
    filament.addColorStop(0.24, 'rgba(' + silk + ',.65)');
    filament.addColorStop(0.53, 'rgba(' + pale + ',.07)');
    filament.addColorStop(0.82, 'rgba(' + silk + ',.73)');
    filament.addColorStop(1, 'rgba(' + pale + ',.06)');
    g.strokeStyle = filament;
    g.lineWidth = i % 6 === 0 ? 1.2 : 0.65;
    g.beginPath();
    g.moveTo(-103, 45 - 32 * t);
    g.bezierCurveTo(-52, 77 - 18 * t, -49 + t * 19, -61 + 78 * t, -4 + t * 10, -15 + 48 * t);
    g.bezierCurveTo(37 + 28 * t, 24 - 8 * t, 55 + 21 * t, -68 + 62 * t, 101, -48 + 25 * t);
    g.stroke();
  }
  for (let i = 0; i < 39; i++) {
    const a = i * 2.39996;
    const r = 15 + Math.sqrt(i / 39) * 62;
    g.beginPath();
    g.fillStyle = 'rgba(' + pale + ',' + (0.19 + (i % 4) * 0.11) + ')';
    g.arc(Math.cos(a) * r, Math.sin(a) * r, i % 5 === 0 ? 1 : 0.58, 0, TAU);
    g.fill();
  }

  // Polished upper and lower reflections follow the curvature of the glass.
  const reflection = g.createLinearGradient(-48, -83, -10, -43);
  reflection.addColorStop(0, 'rgba(' + pale + ',.85)');
  reflection.addColorStop(0.55, 'rgba(' + light + ',.23)');
  reflection.addColorStop(1, 'rgba(' + light + ',0)');
  g.fillStyle = reflection;
  g.beginPath();
  g.moveTo(-81,-27);
  g.bezierCurveTo(-71,-72, -25,-96, 12,-78);
  g.bezierCurveTo(-25,-78, -55,-57, -81,-27);
  g.fill();
  g.strokeStyle = 'rgba(' + pale + ',.78)';
  g.lineWidth = 1.25;
  g.beginPath();
  g.ellipse(-28, -36, 50, 38, -0.7, 3.69, 4.94);
  g.stroke();
  const rim = g.createRadialGradient(0, 0, 69, 0, 0, GLASS_RADIUS);
  rim.addColorStop(0, 'rgba(' + light + ',0)');
  rim.addColorStop(0.64, 'rgba(' + light + ',.08)');
  rim.addColorStop(0.88, 'rgba(' + light + ',.24)');
  rim.addColorStop(1, 'rgba(' + pale + ',.75)');
  g.fillStyle = rim;
  g.fillRect(-95, -95, 190, 190);
  g.strokeStyle = 'rgba(' + pale + ',.6)';
  g.lineWidth = 1.1;
  g.beginPath();
  g.arc(0, 0, 85.5, 0.48, 1.28);
  g.stroke();
  glint(g, -45, -61, 5.4, 'rgba(' + pale + ',.93)');
  g.restore();

  // The far side disappears behind the sphere; the near side reflects on it.
  const brass = g.createLinearGradient(-115, 55, 113, -42);
  brass.addColorStop(0, '#8b795a');
  brass.addColorStop(0.26, '#ceac73');
  brass.addColorStop(0.56, '#fff1bd');
  brass.addColorStop(0.82, '#b69d70');
  brass.addColorStop(1, '#6a795e');
  g.lineWidth = 1.5;
  g.strokeStyle = brass;
  orbitalArc(g, 0, Math.PI);
  g.restore();
}

/** Only the travelling lights and the measured spectrum change while playing. */
export function paintBayanResonance(
  g: CanvasRenderingContext2D, gold: boolean, elapsed: number, levels: Uint8Array, emphasis: number,
) {
  g.save();
  g.translate(BAYAN_ORB_SIZE / 2, BAYAN_ORB_SIZE / 2);
  // Refracted light travels through the lens independently of the audio meter.
  // The available speech spectrum raises its brightness at the crest of a phrase.
  const voice = (levels[4] + levels[8] + levels[16]) / (3 * 255);
  const drift = Math.sin(elapsed * 0.42);
  const crest = Math.sin(elapsed * 0.31 + 0.9);
  const tint = gold ? '255, 216, 148' : '163, 255, 224';
  g.save();
  g.beginPath();
  g.arc(0, 0, GLASS_RADIUS - 1, 0, TAU);
  g.clip();
  const sheen = g.createLinearGradient(-80, 12, 86, -28);
  sheen.addColorStop(0, 'rgba(' + tint + ',0)');
  sheen.addColorStop(0.28, 'rgba(' + tint + ',.43)');
  sheen.addColorStop(0.62, 'rgba(' + tint + ',.10)');
  sheen.addColorStop(0.82, 'rgba(' + tint + ',.48)');
  sheen.addColorStop(1, 'rgba(' + tint + ',0)');
  g.fillStyle = sheen;
  g.globalAlpha = Math.min(1, 0.70 + voice * emphasis * 0.30);
  g.beginPath();
  g.moveTo(-94, 22 + 8 * drift);
  g.bezierCurveTo(-52, 72, -40, -20 + crest * 20, 0, 4 + drift * 12);
  g.bezierCurveTo(48, 32 - crest * 12, 59, -43 - drift * 9, 96, -35);
  g.bezierCurveTo(58, -36, 44, 40 + drift * 6, -2, 10 + drift * 12);
  g.bezierCurveTo(-41, -13 + crest * 17, -57, 75, -94, 22 + 8 * drift);
  g.fill();
  g.restore();

  const a = 1.86 + elapsed * 0.20;
  const px = Math.cos(a) * 131;
  const py = Math.sin(a) * 40;
  const x = px * Math.cos(ORBIT_TILT) - py * Math.sin(ORBIT_TILT);
  const y = 3 + px * Math.sin(ORBIT_TILT) + py * Math.cos(ORBIT_TILT);
  // The moving point on the far half of the orbit passes behind the sphere.
  if (py >= 0 || Math.hypot(x,y) >= GLASS_RADIUS) {
    glint(g, x, y, 4.3, '#fff0b8');
  }

  g.lineCap = 'round';
  g.lineWidth = 1.35;
  g.strokeStyle = gold ? '#edc278' : '#a0e7d4';
  // Map 32 measured frequency bins around the lower shoulder of the globe.
  for (let i = 0; i < 32; i++) {
    const energy = (levels[2 + i] || 0) / 255;
    if (energy < 0.04) continue;
    const angle = Math.PI * (0.11 + i / 31 * 0.78);
    const r = 97 + energy * 8 * emphasis;
    g.globalAlpha = Math.min(0.92, 0.22 + energy * 0.74);
    g.beginPath();
    g.moveTo(Math.cos(angle) * 96, Math.sin(angle) * 96);
    g.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    g.stroke();
  }
  g.restore();
}
