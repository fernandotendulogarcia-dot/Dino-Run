/* ============================================================
   DINO RUN — Jogo inspirado no Chrome Dino
   JavaScript puro, sem bibliotecas externas.
   ============================================================ */

/* ---------- Referências de elementos do DOM ---------- */
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const startScreen = document.getElementById('start-screen');
const gameoverScreen = document.getElementById('gameover-screen');
const startBtn = document.getElementById('start-btn');
const restartBtn = document.getElementById('restart-btn');

const scoreEl = document.getElementById('score');
const hiScoreEl = document.getElementById('hi-score');
const speedDisplayEl = document.getElementById('speed-display');
const timeDisplayEl = document.getElementById('time-display');
const finalScoreText = document.getElementById('final-score-text');
const finalTimeText = document.getElementById('final-time-text');
const newRecordText = document.getElementById('new-record-text');
const audioToggleBtn = document.getElementById('audio-toggle');
const gameContainer = document.getElementById('game-container');

/* ============================================================
   ÁUDIO (gerado via Web Audio API — sem arquivos externos)
   ============================================================ */
const AudioEngine = (() => {
  let ctxAudio = null;
  let enabled = localStorage.getItem('dino_audio_enabled') !== 'false';

  function getCtx() {
    // O AudioContext só pode ser criado após interação do usuário.
    if (!ctxAudio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctxAudio = new AC();
    }
    return ctxAudio;
  }

  function beep({ freqStart, freqEnd, duration, type = 'square', volume = 0.15 }) {
    if (!enabled) return;
    try {
      const ac = getCtx();
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, ac.currentTime);
      if (freqEnd !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 1), ac.currentTime + duration);
      }
      gain.gain.setValueAtTime(volume, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
      osc.connect(gain).connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + duration);
    } catch (e) {
      /* Silenciosamente ignora falhas de áudio (ex: navegador bloqueando) */
    }
  }

  return {
    jump() {
      beep({ freqStart: 300, freqEnd: 600, duration: 0.12, type: 'square', volume: 0.12 });
    },
    score() {
      beep({ freqStart: 700, freqEnd: 1000, duration: 0.09, type: 'sine', volume: 0.1 });
    },
    hit() {
      beep({ freqStart: 160, freqEnd: 40, duration: 0.35, type: 'sawtooth', volume: 0.18 });
    },
    isEnabled() {
      return enabled;
    },
    toggle() {
      enabled = !enabled;
      localStorage.setItem('dino_audio_enabled', enabled);
      return enabled;
    }
  };
})();

function updateAudioButton() {
  audioToggleBtn.textContent = AudioEngine.isEnabled() ? '🔊' : '🔇';
}
updateAudioButton();

audioToggleBtn.addEventListener('click', () => {
  AudioEngine.toggle();
  updateAudioButton();
});

/* ============================================================
   CONFIGURAÇÃO / DIMENSIONAMENTO RESPONSIVO
   ============================================================ */
const REF_HEIGHT = 300; // altura de referência do design original
let W = 0, H = 0;        // dimensões lógicas do canvas (em pixels CSS)
let scale = 1;           // fator de escala em relação à referência
let groundY = 0;          // posição Y do chão

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;

  W = rect.width;
  H = rect.height;

  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  scale = Math.min(Math.max(H / REF_HEIGHT, 0.55), 1.3);
  groundY = H - 28 * scale;

  // Recalcula a posição vertical do dino ao redimensionar
  if (dino) {
    dino.updateScale();
  }
}

window.addEventListener('resize', resizeCanvas);
window.addEventListener('orientationchange', resizeCanvas);

/* ============================================================
   ESTADO GLOBAL DO JOGO
   ============================================================ */
const GameState = { READY: 'ready', PLAYING: 'playing', GAMEOVER: 'gameover' };
let state = GameState.READY;

const BASE_SPEED = 300;     // pixels lógicos por segundo (escala de referência)
const MAX_SPEED = 780;
let speed = BASE_SPEED;
let score = 0;
let elapsedTime = 0;
let highScore = parseInt(localStorage.getItem('dino_high_score') || '0', 10);

let lastScoreSoundStep = 0;
let nightFactor = 0; // 0 = dia, 1 = noite

hiScoreEl.textContent = 'HI ' + String(highScore).padStart(4, '0');

/* ============================================================
   UTILITÁRIOS
   ============================================================ */
function lerp(a, b, t) { return a + (b - a) * t; }

function lerpColor(c1, c2, t) {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t))
  ];
}

function rgbToStr(rgb) { return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; }

function randRange(min, max) { return Math.random() * (max - min) + min; }

/* ============================================================
   PALETA DE CORES (dia / noite)
   ============================================================ */
const PALETTE = {
  skyDay: [247, 247, 247],
  skyNight: [40, 42, 54],
  groundDay: [83, 83, 83],
  groundNight: [200, 200, 210],
  entityDay: [83, 83, 83],
  entityNight: [230, 230, 235],
  cloudDay: [200, 200, 200],
  cloudNight: [90, 92, 105]
};

/* ============================================================
   DINOSSAURO (personagem principal)
   ============================================================ */
class Dino {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.isJumping = false;
    this.isDucking = false;
    this.duckHeld = false;
    this.legFrame = 0;
    this.legTimer = 0;
    this.squash = 1; // efeito visual de "esticar" ao pular

    this.gravity = 2100;   // px/s^2 (na escala de referência)
    this.jumpVelocity = -780; // px/s

    this.updateScale();
  }

  updateScale() {
    this.standWidth = 44 * scale;
    this.standHeight = 47 * scale;
    this.duckWidth = 62 * scale;
    this.duckHeight = 28 * scale;
    this.x = 46 * scale;

    // Garante que o dino nunca "afunde" no chão ao redimensionar
    if (!this.isJumping) {
      this.y = groundY - (this.isDucking ? this.duckHeight : this.standHeight);
    }
  }

  get width() { return this.isDucking ? this.duckWidth : this.standWidth; }
  get height() { return this.isDucking ? this.duckHeight : this.standHeight; }

  jump() {
    if (this.isJumping) return;
    this.isJumping = true;
    this.vy = this.jumpVelocity * scale;
    this.squash = 1.15;
    AudioEngine.jump();
  }

  setDuck(active) {
    this.duckHeld = active;
    if (!this.isJumping) {
      this.isDucking = active;
    }
  }

  update(dt) {
    // Física do pulo (suave, baseada em gravidade contínua)
    if (this.isJumping) {
      this.isDucking = false; // não é possível agachar visualmente enquanto sobe
      this.vy += this.gravity * scale * dt;
      this.y += this.vy * dt;

      // Descida rápida ao segurar "agachar" durante o pulo (fast-fall)
      if (this.duckHeld && this.vy > 0) {
        this.y += 900 * scale * dt;
      }

      const floorY = groundY - this.standHeight;
      if (this.y >= floorY) {
        this.y = floorY; // nunca atravessa o chão
        this.vy = 0;
        this.isJumping = false;
        this.isDucking = this.duckHeld;
      }
    } else {
      this.isDucking = this.duckHeld;
      this.y = groundY - this.height;
    }

    // Suaviza o efeito de "squash" do salto
    this.squash = lerp(this.squash, 1, Math.min(1, dt * 8));

    // Animação de corrida (alterna pernas) — só quando no chão
    if (!this.isJumping) {
      this.legTimer += dt;
      const stepTime = Math.max(0.07, 0.16 - (speed - BASE_SPEED) / 6000);
      if (this.legTimer >= stepTime) {
        this.legTimer = 0;
        this.legFrame = 1 - this.legFrame;
      }
    }
  }

  getHitbox() {
    // Hitbox levemente reduzida para uma colisão mais justa (sem bugs visuais)
    const pad = this.width * 0.16;
    const padY = this.height * 0.12;
    return {
      x: this.x + pad,
      y: this.y + padY,
      w: this.width - pad * 2,
      h: this.height - padY * 2
    };
  }

  draw(ctx, color) {
    const x = this.x;
    const y = this.y;
    const w = this.width;
    const h = this.height;
    const eyeColor = rgbToStr(nightFactor > 0.5 ? [40, 42, 54] : [247, 247, 247]);

    ctx.save();
    // leve efeito de "esticar" no salto (squash & stretch)
    const cx = x + w / 2;
    const cy = y + h;
    ctx.translate(cx, cy);
    ctx.scale(1, this.squash);
    ctx.translate(-cx, -cy);

    ctx.fillStyle = color;

    if (this.isDucking) {
      this.drawDucking(ctx, x, y, w, h, color, eyeColor);
    } else {
      this.drawStanding(ctx, x, y, w, h, color, eyeColor);
    }

    ctx.restore();
  }

  // Corpo em pé — silhueta inspirada em um T-Rex (cabeça grande, cauda grossa,
  // dorso curvado e pernas robustas) desenhada com curvas suaves.
  drawStanding(ctx, x, y, w, h, color, eyeColor) {
    ctx.fillStyle = color;

    // ---- Cauda grossa, curvando para cima na ponta ----
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.62);
    ctx.quadraticCurveTo(x - w * 0.06, y + h * 0.42, x + w * 0.05, y + h * 0.30);
    ctx.lineTo(x + w * 0.22, y + h * 0.40);
    ctx.quadraticCurveTo(x + w * 0.1, y + h * 0.55, x + w * 0.14, y + h * 0.72);
    ctx.closePath();
    ctx.fill();

    // ---- Pernas (desenhadas antes do corpo para ficarem por baixo) ----
    const legTopY = y + h * 0.66;
    const legW = w * 0.17;
    const backFar = this.legFrame === 0;
    // perna de trás
    ctx.beginPath();
    ctx.moveTo(x + w * 0.24, legTopY);
    ctx.quadraticCurveTo(x + w * 0.20, y + h * 0.9, x + (backFar ? w * 0.12 : w * 0.30), y + h);
    ctx.lineTo(x + (backFar ? w * 0.30 : w * 0.44), y + h);
    ctx.quadraticCurveTo(x + w * 0.40, y + h * 0.9, x + w * 0.40, legTopY);
    ctx.closePath();
    ctx.fill();
    // perna da frente
    ctx.beginPath();
    ctx.moveTo(x + w * 0.52, legTopY);
    ctx.quadraticCurveTo(x + w * 0.50, y + h * 0.9, x + (backFar ? w * 0.62 : w * 0.44), y + h);
    ctx.lineTo(x + (backFar ? w * 0.78 : w * 0.60), y + h);
    ctx.quadraticCurveTo(x + w * 0.68, y + h * 0.9, x + w * 0.66, legTopY);
    ctx.closePath();
    ctx.fill();

    // ---- Corpo / torso (curva do dorso até o peito) ----
    ctx.beginPath();
    ctx.moveTo(x + w * 0.08, y + h * 0.70);
    ctx.quadraticCurveTo(x + w * 0.02, y + h * 0.40, x + w * 0.20, y + h * 0.22);
    ctx.quadraticCurveTo(x + w * 0.40, y + h * 0.06, x + w * 0.62, y + h * 0.10);
    ctx.quadraticCurveTo(x + w * 0.55, y + h * 0.22, x + w * 0.62, y + h * 0.30);
    ctx.quadraticCurveTo(x + w * 0.50, y + h * 0.34, x + w * 0.46, y + h * 0.50);
    ctx.quadraticCurveTo(x + w * 0.44, y + h * 0.66, x + w * 0.50, y + h * 0.74);
    ctx.lineTo(x + w * 0.16, y + h * 0.74);
    ctx.closePath();
    ctx.fill();

    // ---- Cabeça (focinho alongado, mais reconhecível) ----
    ctx.beginPath();
    ctx.moveTo(x + w * 0.55, y + h * 0.10);
    ctx.quadraticCurveTo(x + w * 0.62, y - h * 0.02, x + w * 0.80, y + h * 0.02);
    ctx.quadraticCurveTo(x + w * 1.00, y + h * 0.06, x + w * 1.00, y + h * 0.20);
    ctx.quadraticCurveTo(x + w * 0.98, y + h * 0.28, x + w * 0.86, y + h * 0.30);
    ctx.lineTo(x + w * 0.86, y + h * 0.24); // reentrância da boca aberta
    ctx.lineTo(x + w * 0.70, y + h * 0.26);
    ctx.quadraticCurveTo(x + w * 0.58, y + h * 0.24, x + w * 0.55, y + h * 0.10);
    ctx.closePath();
    ctx.fill();

    // dentinho na mandíbula (detalhe)
    ctx.fillStyle = eyeColor;
    ctx.fillRect(x + w * 0.78, y + h * 0.24, w * 0.04, h * 0.05);
    ctx.fillStyle = color;

    // ---- Bracinho pequeno (característica marcante do T-Rex) ----
    ctx.fillRect(x + w * 0.44, y + h * 0.42, w * 0.14, h * 0.06);

    // ---- Cristas dorsais pequenas (silhueta mais "dinossauro") ----
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const bx = x + w * (0.24 + i * 0.09);
      const by = y + h * (0.24 - i * 0.02);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + w * 0.03, by - h * 0.08);
      ctx.lineTo(bx + w * 0.06, by);
    }
    ctx.fill();

    // ---- Olho ----
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.ellipse(x + w * 0.72, y + h * 0.14, w * 0.035, h * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgbToStr(nightFactor > 0.5 ? [230, 230, 235] : [83, 83, 83]);
    ctx.beginPath();
    ctx.ellipse(x + w * 0.735, y + h * 0.14, w * 0.015, h * 0.02, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Corpo agachado — mais comprido e baixo, cabeça esticada para frente.
  drawDucking(ctx, x, y, w, h, color, eyeColor) {
    ctx.fillStyle = color;

    // pernas curtas alternando (corrida agachada)
    const legOffset = this.legFrame === 0 ? 0 : w * 0.12;
    ctx.fillRect(x + w * 0.12 + legOffset, y + h * 0.85, w * 0.1, h * 0.35);
    ctx.fillRect(x + w * 0.5 - legOffset, y + h * 0.85, w * 0.1, h * 0.35);

    // cauda esticada para trás, baixa
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.55);
    ctx.quadraticCurveTo(x + w * 0.05, y + h * 0.30, x + w * 0.18, y + h * 0.35);
    ctx.lineTo(x + w * 0.2, y + h * 0.55);
    ctx.closePath();
    ctx.fill();

    // corpo comprido e baixo
    ctx.beginPath();
    ctx.moveTo(x + w * 0.08, y + h * 0.85);
    ctx.quadraticCurveTo(x, y + h * 0.35, x + w * 0.22, y + h * 0.25);
    ctx.lineTo(x + w * 0.82, y + h * 0.32);
    ctx.quadraticCurveTo(x + w * 0.9, y + h * 0.5, x + w * 0.86, y + h * 0.85);
    ctx.closePath();
    ctx.fill();

    // cabeça esticada para frente (focinho na horizontal)
    ctx.beginPath();
    ctx.moveTo(x + w * 0.72, y + h * 0.22);
    ctx.quadraticCurveTo(x + w * 0.85, y + h * 0.14, x + w, y + h * 0.20);
    ctx.quadraticCurveTo(x + w * 1.02, y + h * 0.30, x + w * 0.9, y + h * 0.34);
    ctx.lineTo(x + w * 0.72, y + h * 0.32);
    ctx.closePath();
    ctx.fill();

    // olho
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.ellipse(x + w * 0.88, y + h * 0.23, w * 0.025, h * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ============================================================
   OBSTÁCULOS — CACTOS
   ============================================================ */
class Cactus {
  constructor(x, sizeType) {
    // sizeType: 'small' (barril, sem braços), 'large' (um braço),
    // 'triple' (saguaro grande com dois braços)
    this.sizeType = sizeType;
    const specs = {
      small:  { w: 26, h: 42, arms: 0 },
      large:  { w: 34, h: 68, arms: 1 },
      triple: { w: 58, h: 82, arms: 2 }
    };
    const spec = specs[sizeType];
    this.width = spec.w * scale;
    this.height = spec.h * scale;
    this.arms = spec.arms;
    this.x = x;
    this.y = groundY - this.height;
    this.type = 'cactus';
  }

  update(dt) {
    this.x -= speed * dt;
  }

  getHitbox() {
    // Hitbox concentrada no tronco central (braços têm folga extra para colisão justa)
    const pad = this.width * (this.arms > 0 ? 0.3 : 0.16);
    return { x: this.x + pad, y: this.y, w: this.width - pad * 2, h: this.height };
  }

  // Desenha um retângulo com cantos arredondados (compatível com todos navegadores)
  static roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // Desenha um braço curvo de saguaro: sobe diagonalmente do tronco e depois
  // dobra para cima, formando o "gancho" clássico do cacto.
  static drawArm(ctx, baseX, baseY, armW, outDir, upLen, outLen, color) {
    ctx.save();
    ctx.translate(baseX, baseY);
    // segmento diagonal saindo do tronco
    ctx.save();
    ctx.rotate(outDir * -0.9);
    Cactus.roundRect(ctx, -armW / 2, -outLen, armW, outLen * 1.15, armW * 0.45);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();

    // ponto onde o segmento vertical começa (topo do diagonal)
    const elbowX = Math.sin(outDir * 0.9) * outLen * 0.92;
    const elbowY = -Math.cos(outDir * 0.9) * outLen * 0.92;

    // segmento vertical (a parte do braço que sobe reto, como um saguaro real)
    Cactus.roundRect(ctx, elbowX - armW / 2, elbowY - upLen, armW, upLen * 1.1, armW * 0.45);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  draw(ctx, color) {
    const x = this.x, y = this.y, w = this.width, h = this.height;
    const trunkW = w * (this.arms === 2 ? 0.42 : this.arms === 1 ? 0.5 : 0.62);
    const trunkX = x + (w - trunkW) / 2;

    ctx.fillStyle = color;

    // ---- Tronco principal (base arredondada no topo, como um cacto real) ----
    Cactus.roundRect(ctx, trunkX, y, trunkW, h, trunkW * 0.42);
    ctx.fill();

    // ---- Braços curvos ----
    if (this.arms >= 1) {
      const armW = trunkW * 0.62;
      Cactus.drawArm(ctx, trunkX + trunkW * 0.98, y + h * 0.42, armW, 1, h * 0.32, h * 0.22, color);
    }
    if (this.arms >= 2) {
      const armW = trunkW * 0.62;
      Cactus.drawArm(ctx, trunkX + trunkW * 0.02, y + h * 0.55, armW, -1, h * 0.28, h * 0.2, color);
    }

    // ---- Textura: sulcos verticais (nervuras) típicos de cacto ----
    // Usa a cor de fundo para "recortar" linhas finas, simulando as costelas do cacto.
    const bg = rgbToStr(lerpColor(PALETTE.skyDay, PALETTE.skyNight, nightFactor));
    ctx.strokeStyle = bg;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, trunkW * 0.09);
    const ribCount = 3;
    for (let i = 1; i <= ribCount; i++) {
      const rx = trunkX + (trunkW * i) / (ribCount + 1);
      ctx.beginPath();
      ctx.moveTo(rx, y + trunkW * 0.4);
      ctx.lineTo(rx, y + h - trunkW * 0.3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // ---- Pequenos espinhos ao longo do tronco ----
    ctx.fillStyle = color;
    const spineCount = Math.floor(h / (10 * scale));
    for (let i = 0; i < spineCount; i++) {
      const sy = y + trunkW * 0.5 + i * (h - trunkW) / spineCount;
      ctx.fillRect(trunkX - trunkW * 0.08, sy, trunkW * 0.1, 1.6 * scale);
      ctx.fillRect(trunkX + trunkW * 0.98, sy + 5 * scale, trunkW * 0.1, 1.6 * scale);
    }
  }
}

/* ============================================================
   OBSTÁCULOS — PÁSSAROS
   ============================================================ */
class Bird {
  constructor(x) {
    // Todos os pássaros voam na altura da cabeça do dino em pé:
    // o jogador só consegue passar por baixo agachando.
    this.width = 46 * scale;
    this.height = 28 * scale;
    this.x = x;
    this.wingFrame = 0;
    this.wingTimer = 0;
    this.type = 'bird';

    const dinoDuckTop = groundY - 28 * scale; // topo do dino agachado

    // Fica abaixo da cabeça do dino em pé (para forçar a ação), mas com
    // folga garantida acima do topo do dino agachado, para que agachar
    // sempre funcione de forma justa.
    this.y = dinoDuckTop - this.height - 6 * scale;
  }

  update(dt) {
    this.x -= speed * dt;
    this.wingTimer += dt;
    if (this.wingTimer > 0.15) {
      this.wingTimer = 0;
      this.wingFrame = 1 - this.wingFrame;
    }
  }

  getHitbox() {
    const pad = this.width * 0.18;
    const padY = this.height * 0.22;
    return { x: this.x + pad, y: this.y + padY, w: this.width - pad * 2, h: this.height - padY * 2 };
  }

  draw(ctx, color) {
    ctx.fillStyle = color;
    const x = this.x, y = this.y, w = this.width, h = this.height;
    // corpo
    ctx.fillRect(x + w * 0.25, y + h * 0.3, w * 0.5, h * 0.35);
    // cabeça / bico
    ctx.fillRect(x + w * 0.68, y + h * 0.25, w * 0.18, h * 0.18);
    ctx.fillRect(x + w * 0.85, y + h * 0.3, w * 0.12, h * 0.08);
    // asas (batendo)
    if (this.wingFrame === 0) {
      ctx.fillRect(x + w * 0.05, y, w * 0.35, h * 0.28);
      ctx.fillRect(x + w * 0.05, y + h * 0.55, w * 0.35, h * 0.28);
    } else {
      ctx.fillRect(x + w * 0.1, y + h * 0.2, w * 0.35, h * 0.5);
    }
  }
}

/* ============================================================
   NUVENS (paralaxe lento, decorativo)
   ============================================================ */
class Cloud {
  constructor(x) {
    this.x = x;
    this.y = randRange(20, 90) * scale;
    this.width = randRange(46, 80) * scale;
    this.speedFactor = randRange(0.15, 0.3); // muito mais lento que o jogo
  }
  update(dt) {
    this.x -= speed * this.speedFactor * dt;
  }
  draw(ctx, color) {
    ctx.fillStyle = color;
    const x = this.x, y = this.y, w = this.width, h = w * 0.4;
    ctx.beginPath();
    ctx.ellipse(x + w * 0.25, y + h * 0.5, w * 0.25, h * 0.5, 0, 0, Math.PI * 2);
    ctx.ellipse(x + w * 0.55, y + h * 0.35, w * 0.3, h * 0.6, 0, 0, Math.PI * 2);
    ctx.ellipse(x + w * 0.8, y + h * 0.5, w * 0.2, h * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ============================================================
   CHÃO (linha animada com textura de pontos/traços)
   ============================================================ */
let groundOffset = 0;
function updateGround(dt) {
  groundOffset -= speed * dt;
  const tileSize = 80 * scale;
  if (groundOffset <= -tileSize) groundOffset += tileSize;
}

function drawGround(ctx, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(W, groundY);
  ctx.stroke();

  // textura pontilhada em movimento para dar sensação de deslocamento
  ctx.fillStyle = color;
  const tileSize = 80 * scale;
  for (let x = groundOffset; x < W; x += tileSize) {
    ctx.fillRect(x + 10 * scale, groundY + 4 * scale, 14 * scale, 2.5 * scale);
    ctx.fillRect(x + 40 * scale, groundY + 8 * scale, 8 * scale, 2 * scale);
  }
}

/* ============================================================
   INSTÂNCIAS GLOBAIS
   ============================================================ */
let dino = null;
let obstacles = [];
let clouds = [];
let nextObstacleDistance = 0;
let distanceSinceLastObstacle = 0;
let cloudSpawnTimer = 0;

/* ============================================================
   GERAÇÃO DE OBSTÁCULOS (aleatória, mas justa)
   ============================================================ */
function pickNextObstacleGap() {
  // O intervalo mínimo cresce um pouco em telas menores/velocidades maiores
  // garantindo que o jogador sempre tenha tempo de reagir.
  const speedFactor = speed / BASE_SPEED;
  const minGap = 260 * scale * Math.min(1.35, 0.9 + speedFactor * 0.18);
  const maxGap = minGap * 1.9;
  return randRange(minGap, maxGap);
}

function spawnObstacle() {
  const roll = Math.random();
  let obstacle;

  // Pássaros só passam a existir depois que o jogador atinge 1000 pontos,
  // e a chance cresce gradualmente a partir daí.
  const birdChance = score < 1000 ? 0 : Math.min(0.4, 0.15 + (score - 1000) / 4000);

  if (roll < birdChance) {
    obstacle = new Bird(W + 20);
  } else {
    const typeRoll = Math.random();
    let sizeType;
    if (typeRoll < 0.45) sizeType = 'small';
    else if (typeRoll < 0.8) sizeType = 'large';
    else sizeType = 'triple';
    obstacle = new Cactus(W + 20, sizeType);
  }

  obstacles.push(obstacle);
}

/* ============================================================
   COLISÃO (AABB — Axis-Aligned Bounding Box)
   ============================================================ */
function rectsOverlap(a, b) {
  return a.x < b.x + b.w &&
         a.x + a.w > b.x &&
         a.y < b.y + b.h &&
         a.y + a.h > b.y;
}

function checkCollisions() {
  const dinoBox = dino.getHitbox();
  for (const obs of obstacles) {
    if (rectsOverlap(dinoBox, obs.getHitbox())) {
      return true;
    }
  }
  return false;
}

/* ============================================================
   ENTRADA DO USUÁRIO (teclado + toque)
   ============================================================ */
const JUMP_KEYS = new Set(['Space', 'ArrowUp', 'KeyW']);
const DUCK_KEYS = new Set(['ArrowDown', 'KeyS']);

window.addEventListener('keydown', (e) => {
  if (JUMP_KEYS.has(e.code)) {
    e.preventDefault();
    if (state === GameState.PLAYING) dino.jump();
    else if (state === GameState.READY) startGame();
    else if (state === GameState.GAMEOVER) restartGame();
  } else if (DUCK_KEYS.has(e.code)) {
    e.preventDefault();
    if (state === GameState.PLAYING) dino.setDuck(true);
  }
});

window.addEventListener('keyup', (e) => {
  if (DUCK_KEYS.has(e.code)) {
    e.preventDefault();
    if (state === GameState.PLAYING) dino.setDuck(false);
  }
});

// Suporte a toque (celular): parte superior = pular, parte inferior = agachar
canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  if (state === GameState.READY) { startGame(); return; }
  if (state === GameState.GAMEOVER) { restartGame(); return; }
  if (state !== GameState.PLAYING) return;

  const touchY = e.touches[0].clientY - canvas.getBoundingClientRect().top;
  if (touchY > H * 0.6) {
    dino.setDuck(true);
  } else {
    dino.jump();
  }
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
  e.preventDefault();
  if (state === GameState.PLAYING) dino.setDuck(false);
}, { passive: false });

startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', restartGame);

/* ============================================================
   CENÁRIO — apenas dia (ciclo dia/noite removido a pedido do usuário)
   ============================================================ */
function updateDayNightCycle() {
  nightFactor = 0; // sempre dia
}

function getCurrentColors() {
  return {
    sky: PALETTE.skyDay,
    ground: PALETTE.groundDay,
    entity: PALETTE.entityDay,
    cloud: PALETTE.cloudDay
  };
}

/* ============================================================
   LOOP PRINCIPAL DO JOGO
   ============================================================ */
let lastTimestamp = 0;

function gameLoop(timestamp) {
  requestAnimationFrame(gameLoop);

  let dt = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;
  if (!dt || dt > 0.05) dt = 0.016; // evita saltos grandes (aba em segundo plano)

  update(dt);
  render();
}

function update(dt) {
  updateDayNightCycle();

  // Nuvens continuam se movendo mesmo nas telas de início/fim (ambientação)
  cloudSpawnTimer += dt;
  if (cloudSpawnTimer > randRange(2, 4.5)) {
    cloudSpawnTimer = 0;
    if (clouds.length < 5) clouds.push(new Cloud(W + 40));
  }
  clouds.forEach(c => c.update(dt));
  clouds = clouds.filter(c => c.x + c.width > -10);

  if (state !== GameState.PLAYING) return;

  // Velocidade aumenta gradualmente com a pontuação
  speed = Math.min(MAX_SPEED, BASE_SPEED + score * 0.18);

  elapsedTime += dt;
  dino.update(dt);
  updateGround(dt);

  // Geração de obstáculos
  distanceSinceLastObstacle += speed * dt;
  if (distanceSinceLastObstacle >= nextObstacleDistance) {
    distanceSinceLastObstacle = 0;
    nextObstacleDistance = pickNextObstacleGap();
    spawnObstacle();
  }

  obstacles.forEach(o => o.update(dt));
  obstacles = obstacles.filter(o => o.x + o.width > -10);

  // Pontuação aumenta enquanto o jogador sobrevive
  score += speed * dt * 0.05;

  const scoreStep = Math.floor(score / 100);
  if (scoreStep > lastScoreSoundStep) {
    lastScoreSoundStep = scoreStep;
    AudioEngine.score();
  }

  // Atualiza HUD
  scoreEl.textContent = String(Math.floor(score)).padStart(4, '0');
  speedDisplayEl.textContent = 'Velocidade: ' + (speed / BASE_SPEED).toFixed(1) + 'x';
  timeDisplayEl.textContent = 'Tempo: ' + elapsedTime.toFixed(1) + 's';

  // Verifica colisão
  if (checkCollisions()) {
    endGame();
  }
}

function render() {
  const { sky, ground, entity, cloud } = getCurrentColors();

  // Fundo
  ctx.fillStyle = rgbToStr(sky);
  ctx.fillRect(0, 0, W, H);
  gameContainer.style.backgroundColor = rgbToStr(sky);

  // Nuvens (fundo, atrás de tudo)
  clouds.forEach(c => c.draw(ctx, rgbToStr(cloud)));

  // Chão
  drawGround(ctx, rgbToStr(ground));

  // Obstáculos
  obstacles.forEach(o => o.draw(ctx, rgbToStr(entity)));

  // Dino
  if (dino) dino.draw(ctx, rgbToStr(entity));
}

/* ============================================================
   CONTROLE DE ESTADOS DO JOGO
   ============================================================ */
function resetGame() {
  dino = new Dino();
  obstacles = [];
  speed = BASE_SPEED;
  score = 0;
  elapsedTime = 0;
  lastScoreSoundStep = 0;
  distanceSinceLastObstacle = 0;
  nextObstacleDistance = pickNextObstacleGap();
  nightFactor = 0;
}

function startGame() {
  resizeCanvas();
  resetGame();
  state = GameState.PLAYING;
  startScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
}

function endGame() {
  state = GameState.GAMEOVER;
  AudioEngine.hit();

  const finalScore = Math.floor(score);
  let isNewRecord = false;

  if (finalScore > highScore) {
    highScore = finalScore;
    localStorage.setItem('dino_high_score', String(highScore));
    isNewRecord = true;
  }

  hiScoreEl.textContent = 'HI ' + String(highScore).padStart(4, '0');
  finalScoreText.textContent = 'Pontuação: ' + finalScore;
  finalTimeText.textContent = 'Tempo sobrevivido: ' + elapsedTime.toFixed(1) + 's';
  newRecordText.classList.toggle('hidden', !isNewRecord);

  gameoverScreen.classList.remove('hidden');
}

function restartGame() {
  resetGame();
  state = GameState.PLAYING;
  gameoverScreen.classList.add('hidden');
}

/* ============================================================
   INICIALIZAÇÃO
   ============================================================ */
resizeCanvas();
dino = new Dino();
requestAnimationFrame((ts) => {
  lastTimestamp = ts;
  gameLoop(ts);
});
