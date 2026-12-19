import type { DemoDefinition } from './registry';
import shipConcept from '../battleship/crown-of-ash.webp';

export function renderPreviewArtwork(demo: DemoDefinition): string {
  if (demo.previewVariant === 'particles') {
    return `
      <div class="card-preview preview-particles" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="p-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.55" />
              <stop offset="55%" stop-color="#1d4ed8" stop-opacity="0.18" />
              <stop offset="100%" stop-color="#04060d" stop-opacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="180" cy="76" rx="135" ry="64" fill="url(#p-glow)" />
          <path d="M24 108 C 86 24, 152 134, 212 52 S 300 32, 338 88" stroke="#5eead4" stroke-opacity="0.55" stroke-width="1.4" stroke-dasharray="2 5" />
          <path d="M36 52 C 110 124, 178 18, 250 96 S 314 114, 342 48" stroke="#38bdf8" stroke-opacity="0.48" stroke-width="1.2" stroke-dasharray="1 4" />
          <path d="M62 126 C 122 52, 218 118, 294 34" stroke="#fbbf24" stroke-opacity="0.45" stroke-width="1.2" stroke-dasharray="2 6" />
          <g fill="#a5f3fc">
            <circle cx="96" cy="64" r="2.2" opacity="0.9" />
            <circle cx="142" cy="88" r="1.8" opacity="0.85" />
            <circle cx="186" cy="54" r="2.6" opacity="0.95" />
            <circle cx="222" cy="78" r="2.0" opacity="0.8" />
            <circle cx="264" cy="48" r="2.3" opacity="0.9" />
            <circle cx="122" cy="42" r="1.4" opacity="0.65" />
            <circle cx="246" cy="102" r="1.6" opacity="0.7" />
          </g>
        </svg>
        <span class="preview-stat">300K ~ 1M · 120 FPS</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'rubik') {
    return `
      <div class="card-preview preview-rubik" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="r-glow" cx="50%" cy="52%" r="48%">
              <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.28" />
              <stop offset="60%" stop-color="#38bdf8" stop-opacity="0.14" />
              <stop offset="100%" stop-color="#04060d" stop-opacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="180" cy="80" rx="125" ry="62" fill="url(#r-glow)" />
          <g transform="translate(180 76)">
            <!-- Top face (white/sky) -->
            <polygon points="0,-48 44,-24 0,0 -44,-24" fill="#0f172a" stroke="#64748b" stroke-width="1.2" />
            <polygon points="0,-44 13,-37 0,-30 -13,-37" fill="#f8fafc" />
            <polygon points="15,-36 28,-29 15,-22 2,-29" fill="#f8fafc" />
            <polygon points="-15,-36 -2,-29 -15,-22 -28,-29" fill="#facc15" />
            <polygon points="0,-28 13,-21 0,-14 -13,-21" fill="#f8fafc" />
            <polygon points="29,-28 41,-22 29,-16 17,-22" fill="#38bdf8" />
            <polygon points="-29,-28 -17,-22 -29,-16 -41,-22" fill="#f8fafc" />
            <polygon points="15,-20 28,-13 15,-6 2,-13" fill="#f8fafc" />
            <polygon points="-15,-20 -2,-13 -15,-6 -28,-13" fill="#22c55e" />
            <polygon points="0,-12 13,-5 0,2 -13,-5" fill="#f8fafc" />
            <!-- Left face (green/blue) -->
            <polygon points="-44,-24 0,0 0,48 -44,24" fill="#0f172a" stroke="#475569" stroke-width="1.2" />
            <polygon points="-40,-19 -28,-12 -28,0 -40,-7" fill="#22c55e" />
            <polygon points="-25,-11 -13,-4 -13,8 -25,1" fill="#22c55e" />
            <polygon points="-11,-3 -2,2 -2,14 -11,9" fill="#3b82f6" />
            <polygon points="-40,-4 -28,3 -28,15 -40,8" fill="#22c55e" />
            <polygon points="-25,4 -13,11 -13,23 -25,16" fill="#22c55e" />
            <polygon points="-11,12 -2,17 -2,29 -11,24" fill="#22c55e" />
            <polygon points="-40,11 -28,18 -28,28 -40,21" fill="#f97316" />
            <polygon points="-25,19 -13,26 -13,36 -25,29" fill="#22c55e" />
            <polygon points="-11,27 -2,32 -2,43 -11,38" fill="#22c55e" />
            <!-- Right face (red/amber) -->
            <polygon points="0,0 44,-24 44,24 0,48" fill="#0f172a" stroke="#475569" stroke-width="1.2" />
            <polygon points="3,2 13,-3 13,9 3,14" fill="#ef4444" />
            <polygon points="15,-4 26,-10 26,2 15,8" fill="#ef4444" />
            <polygon points="28,-11 40,-18 40,-6 28,1" fill="#facc15" />
            <polygon points="3,17 13,12 13,24 3,29" fill="#ef4444" />
            <polygon points="15,11 26,5 26,17 15,23" fill="#ef4444" />
            <polygon points="28,4 40,-3 40,9 28,16" fill="#ef4444" />
            <polygon points="3,32 13,27 13,38 3,43" fill="#ef4444" />
            <polygon points="15,26 26,20 26,31 15,37" fill="#f97316" />
            <polygon points="28,19 40,12 40,23 28,30" fill="#ef4444" />
          </g>
        </svg>
        <span class="preview-stat">2×2 ~ 8×8 · Auto Solve</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'boids') {
    return `
      <div class="card-preview preview-boids" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="b-glow" cx="52%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#a78bfa" stop-opacity="0.38" />
              <stop offset="60%" stop-color="#06b6d4" stop-opacity="0.16" />
              <stop offset="100%" stop-color="#04060d" stop-opacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="184" cy="76" rx="135" ry="62" fill="url(#b-glow)" />
          <path d="M28 112 Q 130 22, 232 68 T 340 42" stroke="#818cf8" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="3 6" />
          <g fill="#c4b5fd">
            <polygon points="108,74 92,68 96,74 92,80" fill="#38bdf8" />
            <polygon points="148,58 130,52 135,58 130,64" fill="#5eead4" />
            <polygon points="186,66 166,58 172,66 166,74" fill="#fde68a" />
            <polygon points="218,54 200,48 205,54 200,60" fill="#a78bfa" />
            <polygon points="256,64 238,58 243,64 238,70" fill="#38bdf8" />
            <polygon points="170,92 154,87 158,92 154,97" fill="#5eead4" opacity="0.85" />
            <polygon points="236,88 220,83 224,88 220,93" fill="#c4b5fd" opacity="0.8" />
            <polygon points="292,50 276,45 280,50 276,55" fill="#fde68a" opacity="0.9" />
          </g>
        </svg>
        <span class="preview-stat">12K~32K · O(N) Grid</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'raymarching') {
    return `
      <div class="card-preview preview-raymarch" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="rm-orb" cx="38%" cy="35%" r="60%">
              <stop offset="0%" stop-color="#fef08a" stop-opacity="0.95" />
              <stop offset="35%" stop-color="#f472b6" stop-opacity="0.85" />
              <stop offset="72%" stop-color="#38bdf8" stop-opacity="0.65" />
              <stop offset="100%" stop-color="#1e1b4b" stop-opacity="0.9" />
            </radialGradient>
            <radialGradient id="rm-halo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#f472b6" stop-opacity="0.34" />
              <stop offset="100%" stop-color="#04060d" stop-opacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="180" cy="76" rx="125" ry="62" fill="url(#rm-halo)" />
          <ellipse cx="180" cy="122" rx="92" ry="14" stroke="#38bdf8" stroke-opacity="0.32" stroke-width="1" />
          <circle cx="158" cy="76" r="32" fill="url(#rm-orb)" />
          <circle cx="204" cy="72" r="24" fill="url(#rm-orb)" opacity="0.92" />
          <ellipse cx="180" cy="74" rx="54" ry="18" stroke="#fde68a" stroke-opacity="0.6" stroke-width="2" transform="rotate(-18 180 74)" />
        </svg>
        <span class="preview-stat">Zero Mesh · 96 Steps</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'fluid') {
    return `
      <div class="card-preview preview-fluid" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="fl-wave" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#0284c7" stop-opacity="0.8" />
              <stop offset="55%" stop-color="#22d3ee" stop-opacity="0.72" />
              <stop offset="100%" stop-color="#e0f2fe" stop-opacity="0.85" />
            </linearGradient>
          </defs>
          <rect x="64" y="26" width="232" height="100" rx="8" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1.2" />
          <path d="M65 86 C 110 42, 165 112, 224 62 C 254 38, 276 58, 295 72 L 295 125 L 65 125 Z" fill="url(#fl-wave)" opacity="0.72" />
          <g fill="#e0f2fe">
            <circle cx="118" cy="56" r="3.2" opacity="0.9" />
            <circle cx="142" cy="64" r="2.2" opacity="0.75" />
            <circle cx="218" cy="52" r="3.6" opacity="0.95" />
            <circle cx="242" cy="46" r="2.6" opacity="0.85" />
            <circle cx="264" cy="58" r="2.0" opacity="0.8" />
          </g>
        </svg>
        <span class="preview-stat">12K~24K · 3D SPH</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'cloth') {
    return `
      <div class="card-preview preview-cloth" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="cl-silk" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.82" />
              <stop offset="55%" stop-color="#a855f7" stop-opacity="0.78" />
              <stop offset="100%" stop-color="#ec4899" stop-opacity="0.82" />
            </linearGradient>
          </defs>
          <circle cx="195" cy="84" r="30" fill="#1e293b" stroke="#94a3b8" stroke-opacity="0.45" stroke-width="1.2" />
          <path d="M96 26 C 145 36, 215 36, 264 26 C 254 68, 272 104, 248 128 C 208 112, 162 134, 112 122 C 92 92, 108 62, 96 26 Z" fill="url(#cl-silk)" opacity="0.78" stroke="#fbbf24" stroke-opacity="0.55" stroke-width="1.2" />
          <path d="M114 48 Q 180 68, 250 50" stroke="#e0f2fe" stroke-opacity="0.35" stroke-width="1" />
          <path d="M108 76 Q 186 98, 254 78" stroke="#e0f2fe" stroke-opacity="0.3" stroke-width="1" />
          <path d="M112 102 Q 182 118, 248 104" stroke="#e0f2fe" stroke-opacity="0.25" stroke-width="1" />
        </svg>
        <span class="preview-stat">1,296 Verts · 36 PBD</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'materials') {
    return `
      <div class="card-preview preview-materials" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="m1" cx="35%" cy="32%" r="65%"><stop offset="0%" stop-color="#e2e8f0" /><stop offset="100%" stop-color="#334155" /></radialGradient>
            <radialGradient id="m2" cx="35%" cy="32%" r="65%"><stop offset="0%" stop-color="#fef08a" /><stop offset="50%" stop-color="#ec4899" /><stop offset="100%" stop-color="#0284c7" /></radialGradient>
            <radialGradient id="m3" cx="35%" cy="32%" r="65%"><stop offset="0%" stop-color="#a7f3d0" /><stop offset="60%" stop-color="#10b981" /><stop offset="100%" stop-color="#064e3b" /></radialGradient>
            <radialGradient id="m4" cx="35%" cy="32%" r="65%"><stop offset="0%" stop-color="#fde047" /><stop offset="45%" stop-color="#ea580c" /><stop offset="100%" stop-color="#1e293b" /></radialGradient>
          </defs>
          <circle cx="96" cy="76" r="26" fill="url(#m1)" />
          <circle cx="152" cy="76" r="26" fill="url(#m2)" />
          <circle cx="208" cy="76" r="26" fill="url(#m3)" />
          <circle cx="264" cy="76" r="26" fill="url(#m4)" />
        </svg>
        <span class="preview-stat">6 TSL PBR · 0 Maps</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'culling') {
    return `
      <div class="card-preview preview-culling" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <polygon points="70,118 294,24 316,124" fill="#38bdf8" fill-opacity="0.12" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.3" stroke-dasharray="4 4" />
          <circle cx="70" cy="118" r="4" fill="#fde047" />
          <g fill="#1e293b" opacity="0.55">
            <rect x="44" y="42" width="6" height="14" rx="1" />
            <rect x="92" y="34" width="6" height="18" rx="1" />
            <rect x="148" y="28" width="6" height="16" rx="1" />
            <rect x="118" y="114" width="6" height="14" rx="1" />
          </g>
          <g>
            <rect x="156" y="78" width="7" height="22" rx="1" fill="#38bdf8" />
            <rect x="184" y="64" width="8" height="30" rx="1" fill="#5eead4" />
            <rect x="216" y="54" width="8" height="34" rx="1" fill="#fde68a" />
            <rect x="244" y="68" width="8" height="28" rx="1" fill="#38bdf8" />
            <rect x="272" y="48" width="9" height="40" rx="1" fill="#5eead4" />
            <rect x="228" y="92" width="7" height="20" rx="1" fill="#38bdf8" />
          </g>
        </svg>
        <span class="preview-stat">65K~100K · Indirect</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'clouds') {
    return `
      <div class="card-preview preview-clouds" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="sky-bg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0c3b82" stop-opacity="0.85" />
              <stop offset="68%" stop-color="#fb923c" stop-opacity="0.6" />
              <stop offset="100%" stop-color="#0f172a" stop-opacity="0.95" />
            </linearGradient>
            <radialGradient id="sun-orb" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#fff7ed" />
              <stop offset="45%" stop-color="#fb923c" stop-opacity="0.7" />
              <stop offset="100%" stop-color="#fb923c" stop-opacity="0" />
            </radialGradient>
          </defs>
          <rect width="360" height="150" fill="url(#sky-bg)" />
          <circle cx="242" cy="76" r="46" fill="url(#sun-orb)" />
          <circle cx="242" cy="76" r="10" fill="#fffbeb" />
          <g fill="#f8fafc" fill-opacity="0.82">
            <ellipse cx="122" cy="64" rx="46" ry="18" />
            <ellipse cx="152" cy="56" rx="34" ry="20" />
            <ellipse cx="98" cy="68" rx="32" ry="14" />
            <ellipse cx="268" cy="54" rx="42" ry="15" fill="#fde68a" fill-opacity="0.7" />
          </g>
          <rect y="112" width="360" height="38" fill="#061224" fill-opacity="0.75" />
        </svg>
        <span class="preview-stat">96³ Vol · 68×5</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'reaction') {
    return `
      <div class="card-preview preview-reaction" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g stroke="#2dd4bf" stroke-width="5" stroke-linecap="round" opacity="0.82">
            <path d="M84 42 C 110 28, 128 66, 152 48 C 176 30, 198 64, 224 46 C 248 30, 266 56, 282 44" />
            <path d="M74 78 C 102 62, 118 98, 148 82 C 178 64, 194 102, 226 84 C 254 68, 272 96, 292 80" stroke="#5eead4" />
            <path d="M90 112 C 118 96, 142 126, 174 110 C 204 94, 228 124, 264 108" stroke="#0ea5e9" />
          </g>
          <g fill="#5eead4" opacity="0.9">
            <circle cx="134" cy="64" r="4" />
            <circle cx="204" cy="64" r="4.5" />
            <circle cx="174" cy="92" r="3.5" />
          </g>
        </svg>
        <span class="preview-stat">512² PDE · Brush</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'pathtracer') {
    return `
      <div class="card-preview preview-pathtracer" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <polygon points="86,18 124,38 124,116 86,134" fill="#b91c1c" opacity="0.72" />
          <polygon points="274,18 236,38 236,116 274,134" fill="#0f766e" opacity="0.72" />
          <rect x="124" y="38" width="112" height="78" fill="#1e293b" />
          <polygon points="86,134 124,116 236,116 274,134" fill="#334155" />
          <rect x="156" y="22" width="48" height="8" rx="2" fill="#fef3c7" />
          <circle cx="152" cy="96" r="22" fill="#f59e0b" />
          <circle cx="206" cy="100" r="18" fill="#e0f2fe" fill-opacity="0.55" stroke="#7dd3fc" stroke-width="1.5" />
          <circle cx="144" cy="56" r="6" fill="#38bdf8" />
        </svg>
        <span class="preview-stat">NEE · 1280×800 HD</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'ink') {
    return `
      <div class="card-preview preview-ink" aria-hidden="true">
        <svg viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect width="360" height="150" fill="#e8e0cf" />
          <circle cx="256" cy="42" r="16" fill="#c83e2b" opacity="0.86" />
          <path d="M0 105 Q 60 52, 118 82 T 242 64 T 360 94 L 360 150 L 0 150 Z" fill="#9aa7ad" opacity="0.65" />
          <path d="M-10 122 Q 48 44, 102 96 T 206 72 T 318 96 L 360 112 L 360 150 L -10 150 Z" fill="#43535c" opacity="0.78" />
          <path d="M-10 138 Q 42 74, 88 118 L 136 150 L -10 150 Z" fill="#161c22" opacity="0.92" />
          <path d="M250 150 Q 305 78, 368 120 L 368 150 Z" fill="#1c252c" opacity="0.88" />
          <rect y="114" width="360" height="36" fill="#d9d2c1" opacity="0.72" />
          <path d="M138 128 Q 166 134, 196 127 Q 168 139, 138 128 Z" fill="#12171c" />
          <circle cx="192" cy="122" r="2.6" fill="#f59e0b" />
          <path d="M150 48 Q 156 44, 162 48 M172 54 Q 177 51, 182 54 M160 60 Q 165 57, 170 60" stroke="#1e293b" stroke-width="1.3" stroke-linecap="round" />
        </svg>
        <span class="preview-stat">Ink Wash · Reflections</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'ocean') {
    return `
      <div class="card-preview preview-ocean" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="sea-sky" x2="0" y2="1">
              <stop stop-color="#313052"/><stop offset="1" stop-color="#ffa06e"/>
            </linearGradient>
            <radialGradient id="sea-sun"><stop stop-color="#fff9aa"/><stop offset="1" stop-color="#ff7143" stop-opacity="0"/></radialGradient>
            <linearGradient id="sea-water" x2="0" y2="1">
              <stop stop-color="#77708b"/><stop offset=".5" stop-color="#0d687a"/><stop offset="1" stop-color="#05263e"/>
            </linearGradient>
          </defs>
          <path fill="url(#sea-sky)" d="M0 0h360v70H0z"/>
          <circle cx="237" cy="47" r="60" fill="url(#sea-sun)"/><circle cx="237" cy="47" r="10" fill="#fff8c9"/>
          <path fill="#504063" opacity=".7" d="M0 37l28 8 20 9 24-4 29 10 30-6 20 4 40 12H0zm270 33 45-9 23-11 22 2v18z"/>
          <path fill="url(#sea-water)" d="M0 70h360v80H0z"/>
          <path fill="#22283e" d="M41 73l34-9 11-7 29 5 27 11zm47-42 7-7 8 7v2H88z"/>
          <path fill="#fedfb9" d="M89 61l3-22h7l3 22zM91 34h9v4h-9z"/>
          <path fill="#c44133" d="M90 51l1-6h9l1 6z"/>
          <g stroke="#ffd196" stroke-linecap="round" stroke-width="1.8">
            <path d="M222 73h28m-24 4h32m-44 4h26m-6 5h20m-35 7h25m-14 4h37m-57 5h13"/>
          </g>
          <path d="M-4 100q44-15 86-1t87 4 87 1 108-6v59H-4" fill="#053551"/>
          <path d="M-4 100q44-15 86-1t87 4 87 1 108-6" stroke="#58cace" stroke-width="2"/>
          <path d="M-4 133q54-31 117-11t93 5 88-5 70-1v34H-4" fill="#0c515d" stroke="#47adb3"/>
          <path d="M-4 146q81-13 117-10t97 7 94-4 60 1v16H-4" fill="#03233b"/>
        </svg>
        <span class="preview-stat">3 × 256² · FFT Ocean</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'battleship') {
    return `
      <div class="card-preview" aria-hidden="true">
        <img src="${shipConcept}" alt="" loading="lazy" decoding="async" />
        <span class="preview-stat">Crown of Ash · 6 Views</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'planet') {
    return `
      <div class="card-preview preview-planet" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="planet-halo">
              <stop offset=".8" stop-color="#76ddfc"/><stop offset="1" stop-color="#3977fc" stop-opacity="0"/>
            </radialGradient>
            <radialGradient id="planet-light" cx=".73" cy=".26" r=".69">
              <stop stop-color="#ccecf7" stop-opacity=".32"/><stop offset=".62" stop-color="#052451" stop-opacity=".05"/>
              <stop offset=".92" stop-color="#03091b" stop-opacity=".96"/><stop offset="1" stop-color="#05091c"/>
            </radialGradient>
            <clipPath id="planet-disk"><circle cx="170" cy="97" r="77"/></clipPath>
          </defs>
          <path fill="#060c20" d="M0 0h360v150H0z"/>
          <path stroke="#accef6" stroke-width="1.6" stroke-linecap="round"
            d="M21 26h.1m29 37h.1m227 36h.1M94 34h.1m158-14h.1M46 94h.1m277-63h.1M139 10h.1m115 48h.1m-175 59h.1"/>
          <circle cx="170" cy="97" r="94" fill="url(#planet-halo)"/>
          <circle cx="170" cy="97" r="77" fill="#106ab4"/>
          <g clip-path="url(#planet-disk)">
            <path fill="#85a678" d="M95 39l53-12 41 9-2 11-16 9 11 8-16 13-17 4-10 13-8-8-8 14-9-14 2-17-21-7z
              M183 89l13-6 7-13 15 2 9-19 24 15-3 67-28 17-8-27 3-14-13-11-14 2z"/>
            <path fill="#dcbe88" d="M214 82l10-4 13-15 12 23-13 10-17 9-10-8-19-4zM127 53l29-16 12 8 9-2-2 5-22 7-16 17z"/>
            <path stroke="#eafaff" stroke-width="3" opacity=".7" d="M100 61q57-49 105-20t50-2M109 111q29 17 56-5t70-3
              M131 72q17-14 35-8t25 1q11-13 22-3t-9 6q-3-8 5-5M160 139q26-23 51-13t34 1"/>
            <circle cx="170" cy="97" r="77" fill="url(#planet-light)"/>
          </g>
          <path d="M133 30a77 77 0 0 1 111 46" stroke="#c2f8ff" stroke-width="2"/>
          <circle cx="293" cy="42" r="8" fill="#8994a3"/><circle cx="293" cy="42" r="8" fill="url(#planet-light)"/>
        </svg>
        <span class="preview-stat">Cube Sphere · CDLOD</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'collision-box') {
    const colors = ['#40dac9', '#ef6354', '#ffab31', '#489ff7', '#b4ccec', '#374d70'];
    const blocks = [
      [120, 86, 0, -4], [144, 79, 4, 15], [169, 75, 3, -9], [196, 80, 1, 3], [221, 76, 2, 12], [243, 87, 5, -19],
      [160, 46, 1, -18], [188, 32, 0, 24], [214, 57, 4, -5], [122, 50, 3, -22], [234, 34, 2, 19],
      [124, 103, 2, 8], [148, 96, 5, -13], [177, 94, 0, 17], [207, 99, 3, -7], [234, 102, 0, 11],
      [145, 114, 3, -8], [171, 116, 4, 4], [198, 117, 2, 7], [219, 112, 1, -14],
    ];
    return `
      <div class="card-preview preview-collision" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="box-room"><stop stop-color="#204656"/><stop offset="1" stop-color="#060d20"/></radialGradient>
            <g id="box-block">
              <path d="M-12-6 0-12 12-6V7L0 13-12 7Z" fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
              <path d="M-12-6 0-12 12-6 0 0Z" fill="#fff" opacity=".45"/>
              <path d="M0 0 12-6V7L0 13Z" fill="#000" opacity=".24"/>
              <path d="M-10-5-1 0V9" stroke="#fff" stroke-linecap="round" stroke-width="1.6" opacity=".66"/>
            </g>
          </defs>
          <path fill="url(#box-room)" d="M0 0h360v150H0z"/>
          <path d="M100 110 180 84 260 110 180 140Z" fill="#143a4c" stroke="#77e3ef"/>
          <path d="M100 110V22L180 5 260 22V110M180 5V84" stroke="#83dce4" opacity=".41"/>
          ${blocks.map(([x, y, shade, angle]) =>
            `<use href="#box-block" color="${colors[shade]}" transform="translate(${x} ${y}) rotate(${angle})"/>`,
          ).join('')}
          <path d="M100 22 180 42 260 22M180 42V140" stroke="#baedee" opacity=".38"/>
        </svg>
        <span class="preview-stat">512 Bodies · XPBD</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'radiance-cascades') {
    return `
      <div class="card-preview preview-radiance-cascades" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="rc-sun"><stop stop-color="#ffc070"/><stop offset=".48" stop-color="#b44925"/><stop offset="1" stop-color="#111326"/></radialGradient>
          </defs>
          <rect width="360" height="150" fill="#0a1222"/>
          <ellipse cx="180" cy="66" rx="142" ry="92" fill="url(#rc-sun)"/>
          <circle cx="180" cy="61" r="42" stroke="#111628" stroke-width="10" stroke-dasharray="14 2"/>
          <circle cx="180" cy="61" r="21" fill="#ffdc83" stroke="#ff9048" stroke-width="4"/>
          <path d="M0 88h44V48h14v40h24V26h15v64h17v16h32v11h16V96h36v21h16v-11h32V90h17V26h15v62h24V48h14v40h44v62H0" fill="#080e1d"/>
          <path d="M77 25h25m156 0h25M50 80h30m205 0h29M111 109h35v15h68v-15h35" stroke="#42e3ff" stroke-width="3"/>
        </svg>
        <span class="preview-stat">5 Cascades · JFA</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'wind-tunnel') {
    return `
      <div class="card-preview preview-wind-tunnel" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect width="360" height="150" fill="#071323"/>
          ${['#7356fb','#237dff','#2ceaf6','#6effbf','#ffce51','#ff5927','#fe3885'].map((color, i) =>
            `<path d="M0 ${32+14*i} H70 C124 ${32+14*i} 91 ${8+17*i} 152 ${8+17*i} S201 ${119-i*13} 234 ${38+i*12} S310 ${5+i*24} 366 ${39+i*10}" stroke="${color}" stroke-width="7" opacity=".8"/>`).join('')}
          <circle cx="131" cy="74" r="28" fill="#1a3046" stroke="#98bacc" stroke-width="2"/>
          <circle cx="131" cy="74" r="4" fill="#132a39" stroke="#58eff6"/>
        </svg>
        <span class="preview-stat">MAC Grid · Navier–Stokes</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'walker') {
    return `
      <div class="card-preview preview-walker" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs><linearGradient id="walker-sky" x2="0" y2="1"><stop stop-color="#425876"/><stop offset="1" stop-color="#ffd490"/></linearGradient></defs>
          <rect width="360" height="150" fill="url(#walker-sky)"/>
          <circle cx="253" cy="47" r="24" fill="#ffedce"/>
          <path d="M0 90 91 58 185 94 300 66 360 87V150H0Z" fill="#cd8159"/>
          <path d="M0 98Q84 85 172 106T360 93V150H0Z" fill="#7b4332"/>
          <ellipse cx="175" cy="106" rx="92" ry="12" fill="#451e23" opacity=".5"/>
          <path d="M149 58 144 25" stroke="#303c53" stroke-width="3"/>
          <circle cx="144" cy="24" r="3" fill="#ffc470"/>
          <rect x="142" y="40" width="27" height="12" rx="4" fill="#223045"/>
          <g stroke="#202939" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M148 70 102 49 76 101M146 71 120 66 105 120M185 66 210 66 229 116M196 64 246 67 268 100M166 71 150 82 147 111M176 73 189 84 192 119"/></g>
          <rect x="130" y="46" width="82" height="34" rx="10" fill="#f1e4d2"/>
          <rect x="170" y="51" width="49" height="30" rx="7" fill="#f87827"/>
          <rect x="175" y="57" width="39" height="16" rx="5" fill="#182236"/>
          <path d="M181 65h8m9 0h9" stroke="#78fffd" stroke-width="5"/>
          <path d="M102 49 86 79m34-13-7 28m97-28 10 27m26-26 13 20M150 81 148 99M189 84 191 103" stroke="#ff9b35" stroke-width="11"/>
          <path d="M138 57h22M138 63h17M138 69h15" stroke="#9a8772" stroke-width="2"/>
          <g stroke="#2d3441" stroke-width="3" fill="#ffc266">
            <circle cx="102" cy="49" r="5"/><circle cx="120" cy="66" r="5"/>
            <circle cx="150" cy="81" r="5"/><circle cx="189" cy="84" r="5"/>
            <circle cx="210" cy="66" r="5"/><circle cx="246" cy="67" r="5"/>
          </g>
        </svg>
        <span class="preview-stat">6 Legs · Analytical IK</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'voxel-sculpt') {
    return `
      <div class="card-preview preview-voxel-sculpt" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="clay-room"><stop stop-color="#21595b"/><stop offset="1" stop-color="#081523"/></radialGradient>
            <linearGradient id="clay-glaze" x2=".65" y2="1"><stop stop-color="#defbd7"/><stop offset=".3" stop-color="#6cd8ae"/><stop offset=".77" stop-color="#289f8d"/><stop offset="1" stop-color="#105865"/></linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#clay-room)"/>
          <g stroke="#86f4e0" opacity=".4"><ellipse cx="172" cy="128" rx="105" ry="14"/><ellipse cx="172" cy="128" rx="93" ry="11"/></g>
          <g transform="translate(172 71) rotate(-13)" stroke-linecap="round">
            ${[0,120,240].map(v=>`<g transform="rotate(${v})"><path d="M-24 18C-34 -105 54 -50 5 -15L-28 9" stroke="#092f39" stroke-width="25"/><path d="M-24 18C-34 -105 54 -50 5 -15L-28 9" stroke="url(#clay-glaze)" stroke-width="20"/><path d="M-30 -2Q-30 -55 -6 -54" stroke="#c8ffe9" stroke-width="2" opacity=".68"/></g>`).join('')}
          </g>
          <g stroke="#b1fff2" transform="translate(221 76)"><circle r="17"/><circle r="13" stroke-dasharray="2 3"/><path d="M-25 0h11M14 0h11M0 -25v11M0 14v11"/></g>
        </svg>
        <span class="preview-stat">80³ · Marching Cubes</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'clustered-lights') {
    return `
      <div class="card-preview preview-clustered-lights" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="nave-air" x2="0" y2="1"><stop stop-color="#071321"/><stop offset=".63" stop-color="#414456"/><stop offset="1" stop-color="#10121e"/></linearGradient>
            <radialGradient id="nave-light"><stop stop-color="#fffaca"/><stop offset=".12" stop-color="#ffc575"/><stop offset="1" stop-color="#fb8438" stop-opacity="0"/></radialGradient>
          </defs>
          <rect width="360" height="150" fill="url(#nave-air)"/>
          <path d="M0 103H360V150H0Z" fill="#12192a"/>
          ${[38,64,106,159].map((r,i)=>`<g transform="translate(180 ${104+i*9})">
            <path d="M-${r} 0V-54A${r} ${r} 0 0 1 ${r} -54V0" stroke="#081426" stroke-width="${r*.25}"/>
            <path d="M-${r*.91} 0V-54A${r*.91} ${r*.91} 0 0 1 ${r*.91} -54V0" stroke="#d9985c" stroke-width="1.6"/>
            ${[-1,1].map(s=>`<g transform="translate(${r*s*.91} 0)"><path d="M-12 -53H12M-12 -6H12" stroke="#916854" stroke-width="4"/><circle cy="-31" r="${13+i*3}" fill="url(#nave-light)"/><circle cy="-31" r="2" fill="#fff3ce"/><ellipse cy="8" rx="2" ry="9" fill="#ffa757" opacity=".6"/></g>`).join('')}
          </g>`).join('')}
          <g stroke="#f6c173"><circle cx="180" cy="76" r="21"/><circle cx="180" cy="76" r="17"/><ellipse cx="180" cy="76" rx="8" ry="23" transform="rotate(38 180 76)"/><path d="M169 102L87 150M191 102L273 150"/></g>
          <circle cx="180" cy="76" r="36" fill="url(#nave-light)"/><circle cx="180" cy="76" r="6" fill="#ffffda"/>
        </svg>
        <span class="preview-stat">1,024 Lights · 4,800 Clusters</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'black-hole') {
    return `
      <div class="card-preview preview-black-hole" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="bh-sky"><stop stop-color="#844623"/><stop offset=".53" stop-color="#221621"/><stop offset="1" stop-color="#070d19"/></radialGradient>
            <radialGradient id="bh-ring-glow"><stop offset=".58" stop-color="#ff9a4e" stop-opacity="0"/><stop offset=".76" stop-color="#ff9a4e" stop-opacity=".55"/><stop offset="1" stop-color="#ff7a2e" stop-opacity="0"/></radialGradient>
            <linearGradient id="bh-gas" x2="1" y2="0"><stop stop-color="#df5320" stop-opacity=".1"/><stop offset=".28" stop-color="#ffaf55"/><stop offset=".48" stop-color="#fff0b9"/><stop offset=".7" stop-color="#ff8d31"/><stop offset="1" stop-color="#a82917" stop-opacity=".1"/></linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#bh-sky)"/>
          ${Array.from({length:70},(_,i)=>`<circle fill="#ddeaff" cx="${(i*139)%357}" cy="${(i*i*61+17*i)%149}" r="${i%5?.45:1}" opacity=".58"/>`).join('')}
          <g transform="rotate(-8 180 76)">
            <circle cx="180" cy="76" r="64" fill="url(#bh-ring-glow)"/>
            <path d="M-4 80Q75 61 106 58C140 53 139 18 180 18S222 53 254 58Q322 62 364 80" stroke="url(#bh-gas)" stroke-width="18" opacity=".28"/>
            ${[0,4,8,13].map((d,i)=>`<path d="M-4 80 Q69 ${60+d} 104 ${56+d} C133 ${51+d} 140 ${17+d} 180 ${17+d} S221 ${51+d} 256 ${56+d} Q298 ${60+d} 364 80" stroke="url(#bh-gas)" stroke-width="${i+1}" />`).join('')}
            <circle cx="180" cy="76" r="38" fill="#03040a" stroke="#fbc97d" stroke-width="1.7"/>
            <ellipse cx="180" cy="81" rx="174" ry="15" fill="url(#bh-gas)" opacity=".28"/>
            <path d="M0 78Q141 105 360 78" stroke="url(#bh-gas)" stroke-width="9"/>
            <path d="M0 77Q165 99 360 77" stroke="url(#bh-gas)" stroke-width="2"/>
          </g>
        </svg>
        <span class="preview-stat">Schwarzschild · RK4</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'gaussian-splats') {
    return `
      <div class="card-preview preview-gaussian-splats" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="gs-room"><stop stop-color="#2c2148"/><stop offset="1" stop-color="#090b19"/></radialGradient>
            <radialGradient id="gs-core"><stop stop-color="#b8f3ff"/><stop offset=".45" stop-color="#60a5fa" stop-opacity=".65"/><stop offset="1" stop-color="#7c3aed" stop-opacity="0"/></radialGradient>
          </defs>
          <rect width="360" height="150" fill="url(#gs-room)"/>
          <ellipse cx="180" cy="130" rx="88" ry="12" fill="#1b1c30" stroke="#c89e57" stroke-width="1.4" opacity=".85"/>
          <circle cx="180" cy="72" r="44" fill="url(#gs-core)"/>
          <g stroke="#e5b869" stroke-linecap="round">
            <ellipse cx="180" cy="72" rx="68" ry="26" transform="rotate(-18 180 72)" stroke-width="5.5" opacity=".85"/>
            <ellipse cx="180" cy="72" rx="58" ry="22" transform="rotate(26 180 72)" stroke-width="4.5" opacity=".82"/>
            <ellipse cx="180" cy="72" rx="46" ry="44" transform="rotate(-12 180 72)" stroke-width="3.6" opacity=".72"/>
          </g>
          ${Array.from({ length: 18 }, (_, i) => {
            const a = (i / 18) * Math.PI * 2;
            const cx = (180 + Math.cos(a) * (36 + (i % 3) * 14)).toFixed(1);
            const cy = (72 + Math.sin(a) * (18 + (i % 2) * 14)).toFixed(1);
            const rot = ((a * 180) / Math.PI + 90).toFixed(0);
            const col = i % 3 === 0 ? '#93e5ff' : i % 3 === 1 ? '#ffd88a' : '#d8b4fe';
            return `<ellipse cx="${cx}" cy="${cy}" rx="8.5" ry="2.6" transform="rotate(${rot} ${cx} ${cy})" fill="${col}" opacity=".62"/>`;
          }).join('')}
        </svg>
        <span class="preview-stat">32K Splats · 3DGS</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'shallow-water') {
    return `
      <div class="card-preview preview-shallow-water" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="sw-sea" x2="1" y2="1"><stop stop-color="#07223e"/><stop offset=".55" stop-color="#0b4d68"/><stop offset="1" stop-color="#08324c"/></linearGradient>
            <radialGradient id="sw-shoal"><stop stop-color="#4de2cf" stop-opacity=".75"/><stop offset=".55" stop-color="#148c94" stop-opacity=".42"/><stop offset="1" stop-color="#0a405c" stop-opacity="0"/></radialGradient>
          </defs>
          <rect width="360" height="150" fill="url(#sw-sea)"/>
          <circle cx="164" cy="76" r="56" fill="url(#sw-shoal)"/>
          <g stroke="#8cf5ef" stroke-width="1.8" opacity=".68">
            <path d="M24 0Q32 75 24 150M52 0Q62 75 52 150M80 0Q96 75 80 150"/>
            <path d="M110 0C124 44 138 56 138 76S124 108 110 150"/>
            <path d="M144 0C160 44 176 58 176 76S160 108 144 150"/>
            <path d="M180 0C202 38 220 58 214 76S198 112 180 150"/>
            <path d="M224 0C248 44 264 60 256 76S242 108 224 150" opacity=".52"/>
            <path d="M268 0C288 46 300 62 294 76S282 106 268 150" opacity=".38"/>
          </g>
          <circle cx="242" cy="40" r="24" fill="#c7b88d" stroke="#8ff7ef" stroke-width="2.2"/>
          <circle cx="242" cy="40" r="17" fill="#46724c"/>
          <circle cx="240" cy="38" r="8" fill="#51525c"/>
          <circle cx="262" cy="112" r="20" fill="#c7b88d" stroke="#8ff7ef" stroke-width="2"/>
          <circle cx="262" cy="112" r="13" fill="#3f6945"/>
          <circle cx="96" cy="112" r="12" fill="#c7b88d" stroke="#8ff7ef" stroke-width="1.6"/>
          <circle cx="96" cy="112" r="7" fill="#4a7450"/>
        </svg>
        <span class="preview-stat">384 Grid · Shallow Water</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'aurora') {
    return `
      <div class="card-preview preview-aurora" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="au-sky" x2="0" y2="1"><stop stop-color="#050b1b"/><stop offset=".65" stop-color="#0b2234"/><stop offset="1" stop-color="#07131f"/></linearGradient>
            <linearGradient id="au-curtain" x2="0" y2="1"><stop stop-color="#d946ef" stop-opacity="0"/><stop offset=".28" stop-color="#f43f5e" stop-opacity=".45"/><stop offset=".65" stop-color="#34f5b2" stop-opacity=".75"/><stop offset="1" stop-color="#a855f7" stop-opacity="0"/></linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#au-sky)"/>
          ${Array.from({ length: 48 }, (_, i) => `<circle fill="#e2f2ff" cx="${(i * 113 + 19) % 356}" cy="${(i * 47 + 7) % 92}" r="${i % 4 ? 0.6 : 1.15}" opacity=".65"/>`).join('')}
          <path d="M-10 82 Q75 26 146 62 T370 38 L370 104 Q240 116 146 96 T-10 106 Z" fill="url(#au-curtain)" opacity=".8"/>
          <path d="M18 76 Q110 18 194 56 T355 24" stroke="#6ee7b7" stroke-width="14" stroke-linecap="round" opacity=".2"/>
          <path d="M18 76 Q110 18 194 56 T355 24" stroke="#6ee7b7" stroke-width="4" stroke-linecap="round" opacity=".78"/>
          <path d="M40 86 Q135 44 218 74 T360 54" stroke="#c084fc" stroke-width="3" opacity=".72"/>
          <path d="M0 106 L52 84 L96 98 L142 78 L184 102 L236 82 L292 96 L360 76 L360 112 L0 112 Z" fill="#091522"/>
          <rect y="112" width="360" height="38" fill="#071929"/>
          <path d="M35 124 Q140 116 230 132 T345 122" stroke="#34f5b2" stroke-width="10" stroke-linecap="round" opacity=".22"/>
          <path d="M80 136 Q180 128 290 138" stroke="#a855f7" stroke-width="5" stroke-linecap="round" opacity=".25"/>
        </svg>
        <span class="preview-stat">Volumetric · Airglow</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'meshlets') {
    return `
      <div class="card-preview preview-meshlets" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="ml-bg" x2="1" y2="1"><stop stop-color="#0a1020"/><stop offset="1" stop-color="#141e33"/></linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#ml-bg)"/>
          <g stroke="#2a3a57" stroke-width="1" opacity=".55">
            <path d="M0 112H360M0 130H360M40 150L130 96M120 150L168 96M240 150L192 96M320 150L230 96"/>
          </g>
          <polygon points="102,42 150,24 186,48 142,68" fill="#46e39f" opacity=".82"/>
          <polygon points="150,24 202,28 228,58 186,48" fill="#f5b84c" opacity=".84"/>
          <polygon points="102,42 142,68 122,102 88,82" fill="#50b8f2" opacity=".78"/>
          <polygon points="142,68 186,48 206,96 156,110" fill="#a78bfa" opacity=".82"/>
          <polygon points="186,48 228,58 250,92 206,96" fill="#fb7185" opacity=".82"/>
          <polygon points="228,58 268,66 276,98 250,92" fill="#fb923c" opacity=".76"/>
          <polygon points="122,102 156,110 140,126 98,118" fill="#34d399" opacity=".75"/>
          <polygon points="156,110 206,96 226,120 168,128" fill="#fbbf24" opacity=".78"/>
          <path d="M62 20L180 72L298 20M62 20L46 118L180 72L314 118L298 20" stroke="#ffd27d" stroke-width="1.3" stroke-dasharray="4 3" opacity=".72"/>
        </svg>
        <span class="preview-stat">Meshlets · GPU LOD</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'mpm') {
    return `
      <div class="card-preview preview-mpm" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="mpm-bg" x2="0" y2="1"><stop stop-color="#0a1628"/><stop offset="1" stop-color="#11263c"/></linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#mpm-bg)"/>
          <rect x="64" y="24" width="232" height="104" rx="4" stroke="#62b9f0" stroke-opacity=".42" stroke-width="1.4"/>
          <path d="M64 128L124 98H236L296 128" stroke="#62b9f0" stroke-opacity=".28"/>
          ${Array.from({ length: 42 }, (_, i) => {
            const x = (94 + ((i * 37) % 168) + Math.sin(i * 1.7) * 10).toFixed(1);
            const y = (118 - Math.pow((i % 14) / 14, 1.35) * 62 - (i > 24 ? 14 : 0)).toFixed(1);
            const col = i < 16 ? '#e2f1ff' : i < 30 ? '#7cdfff' : '#f4c675';
            const r = i % 3 === 0 ? 4.4 : 3.4;
            return `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" opacity=".86"/>`;
          }).join('')}
          <circle cx="222" cy="70" r="18" fill="#cbd5e1" opacity=".88"/>
          <circle cx="216" cy="64" r="5" fill="#ffffff" opacity=".65"/>
        </svg>
        <span class="preview-stat">16K · MLS-MPM</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'spectral-caustics') {
    return `
      <div class="card-preview preview-spectral" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="sp-bg" x2="1" y2="1"><stop stop-color="#070a14"/><stop offset="1" stop-color="#111528"/></linearGradient>
            <linearGradient id="sp-fan" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#ff4d6d"/>
              <stop offset="22%" stop-color="#ffad42"/>
              <stop offset="44%" stop-color="#f9f871"/>
              <stop offset="65%" stop-color="#4ef2b8"/>
              <stop offset="84%" stop-color="#38bdf8"/>
              <stop offset="100%" stop-color="#a855f7"/>
            </linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#sp-bg)"/>
          <line x1="0" y1="84" x2="144" y2="72" stroke="#f8fafc" stroke-width="5.5" opacity=".85"/>
          <line x1="0" y1="84" x2="144" y2="72" stroke="#ffffff" stroke-width="2"/>
          <polygon points="184,54 360,30 360,126 196,86" fill="url(#sp-fan)" opacity=".55"/>
          <polygon points="144,72 184,54 196,86" fill="#ffffff" opacity=".28"/>
          <polygon points="168,28 118,118 220,118" fill="#dbeafe" fill-opacity=".14" stroke="#e2e8f0" stroke-width="1.8"/>
          <path d="M168 28L192 118" stroke="#93c5fd" stroke-opacity=".35" stroke-width="1"/>
        </svg>
        <span class="preview-stat">380–700nm · Caustics</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'erosion') {
    return `
      <div class="card-preview preview-erosion" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="er-sky" x2="0" y2="1">
              <stop stop-color="#0b1a29"/>
              <stop offset=".6" stop-color="#193a47"/>
              <stop offset="1" stop-color="#0a161c"/>
            </linearGradient>
            <linearGradient id="er-ridge" x1="0" y1="0" x2="0" y2="1">
              <stop stop-color="#d8ece8"/>
              <stop offset=".32" stop-color="#698b7f"/>
              <stop offset=".7" stop-color="#3f5d52"/>
              <stop offset="1" stop-color="#1d2c2d"/>
            </linearGradient>
            <linearGradient id="er-river" x1="0" y1="0" x2="1" y2="1">
              <stop stop-color="#99f6e4"/>
              <stop offset=".55" stop-color="#5bd6a8"/>
              <stop offset="1" stop-color="#0ea5e9"/>
            </linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#er-sky)"/>
          <path d="M0 98 L48 64 L92 78 L148 34 L204 72 L254 42 L310 74 L360 58 L360 132 L0 132 Z" fill="#172c35" opacity=".72"/>
          <path d="M-8 118 L52 74 L106 86 L168 28 L224 76 L278 48 L368 104 L368 140 L-8 140 Z" fill="url(#er-ridge)"/>
          <path d="M168 28 L152 52 L170 46 L186 58 Z" fill="#eef9f7" opacity=".88"/>
          <path d="M278 48 L266 64 L281 60 L293 69 Z" fill="#dff4f0" opacity=".74"/>
          <path d="M168 38 C 160 58, 138 72, 148 92 C 156 108, 126 118, 92 134" stroke="url(#er-river)" stroke-width="3.6" stroke-linecap="round"/>
          <path d="M276 58 C 254 76, 224 84, 212 102 C 200 118, 166 122, 138 134" stroke="url(#er-river)" stroke-width="2.6" stroke-linecap="round" opacity=".88"/>
          <path d="M108 88 C 122 96, 136 100, 146 106" stroke="#7cecd3" stroke-width="1.6" stroke-linecap="round" opacity=".78"/>
          <path d="M52 128 Q 140 116, 220 124 T 360 118" stroke="#5bd6a8" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="3 4"/>
          <path d="M0 130 L360 130 L360 150 L0 150 Z" fill="#111d24"/>
          <path d="M0 134 H360 M0 142 H360" stroke="#334c54" stroke-width="1" opacity=".55"/>
        </svg>
        <span class="preview-stat">256² · Hydraulic Erosion</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'svo') {
    return `
      <div class="card-preview preview-svo" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="svo-bg" x2="1" y2="1">
              <stop stop-color="#110e1c"/>
              <stop offset=".55" stop-color="#1f1828"/>
              <stop offset="1" stop-color="#0d111d"/>
            </linearGradient>
            <radialGradient id="svo-glow" cx="50%" cy="46%" r="48%">
              <stop stop-color="#ff9f68" stop-opacity=".42"/>
              <stop offset="1" stop-color="#ff9f68" stop-opacity="0"/>
            </radialGradient>
            <g id="svo-vox">
              <polygon points="0,-8 10,-3 0,2 -10,-3" fill="#f7c89c"/>
              <polygon points="-10,-3 0,2 0,12 -10,7" fill="#c97b4b"/>
              <polygon points="0,2 10,-3 10,7 0,12" fill="#8f4c34"/>
            </g>
          </defs>
          <rect width="360" height="150" fill="url(#svo-bg)"/>
          <ellipse cx="180" cy="74" rx="112" ry="60" fill="url(#svo-glow)"/>
          <g stroke="#ff9f68" stroke-opacity=".28" stroke-width="1">
            <polygon points="180,14 256,52 256,118 180,146 104,118 104,52"/>
            <path d="M180 14V146M104 52L180 86L256 52M142 33L218 69M218 33L142 69"/>
          </g>
          <g stroke="#7dd3fc" stroke-opacity=".5" stroke-width="1" stroke-dasharray="3 3">
            <polygon points="180,38 218,57 218,92 180,108 142,92 142,57"/>
            <line x1="48" y1="36" x2="150" y2="66"/>
            <line x1="56" y1="54" x2="144" y2="78"/>
          </g>
          <use href="#svo-vox" transform="translate(150 96)"/>
          <use href="#svo-vox" transform="translate(170 106)"/>
          <use href="#svo-vox" transform="translate(190 106)"/>
          <use href="#svo-vox" transform="translate(210 96)"/>
          <use href="#svo-vox" transform="translate(160 84)"/>
          <use href="#svo-vox" transform="translate(180 94)"/>
          <use href="#svo-vox" transform="translate(200 84)"/>
          <use href="#svo-vox" transform="translate(170 72)"/>
          <use href="#svo-vox" transform="translate(190 72)"/>
          <use href="#svo-vox" transform="translate(180 56)"/>
          <use href="#svo-vox" transform="translate(180 42)"/>
          <circle cx="180" cy="78" r="4.5" fill="#fff2b8"/>
          <circle cx="150" cy="86" r="3" fill="#67e8f9" opacity=".88"/>
          <circle cx="210" cy="86" r="3" fill="#67e8f9" opacity=".88"/>
        </svg>
        <span class="preview-stat">128³ · Sparse Octree</span>
      </div>
    `;
  }

  if (demo.previewVariant === 'hair') {
    return `
      <div class="card-preview preview-hair" aria-hidden="true">
        <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="hr-bg" cx="46%" cy="44%" r="60%">
              <stop stop-color="#291d46"/>
              <stop offset="1" stop-color="#090814"/>
            </radialGradient>
            <linearGradient id="hr-strand" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#6d4ab8"/>
              <stop offset="34%" stop-color="#e9dcff"/>
              <stop offset="56%" stop-color="#c4a3ff"/>
              <stop offset="78%" stop-color="#f472b6"/>
              <stop offset="100%" stop-color="#4c287a" stop-opacity=".2"/>
            </linearGradient>
            <linearGradient id="hr-rim" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#a78bfa" stop-opacity=".2"/>
              <stop offset="45%" stop-color="#ffffff" stop-opacity=".92"/>
              <stop offset="72%" stop-color="#f0abfc" stop-opacity=".68"/>
              <stop offset="100%" stop-color="#c4a3ff" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <rect width="360" height="150" fill="url(#hr-bg)"/>
          <circle cx="118" cy="72" r="28" fill="#151226" stroke="#7c68a8" stroke-opacity=".45" stroke-width="1.4"/>
          <path d="M98 128 C 98 104, 108 96, 118 96 C 128 96, 138 104, 138 128 Z" fill="#151226"/>
          ${Array.from({ length: 13 }, (_, i) => {
            const y0 = 38 + i * 4.4;
            const c1y = 22 + i * 5.2;
            const c2y = 92 + i * 3.8;
            const y1 = 44 + i * 7.2;
            const w = i % 3 === 0 ? 3.2 : 2.1;
            const op = (0.58 + (i % 4) * 0.1).toFixed(2);
            return `<path d="M108 ${y0.toFixed(1)} C 166 ${c1y.toFixed(1)}, 226 ${c2y.toFixed(1)}, 334 ${y1.toFixed(1)}" stroke="url(#hr-strand)" stroke-width="${w}" stroke-linecap="round" opacity="${op}"/>`;
          }).join('')}
          <path d="M126 46 C 176 34, 224 72, 294 58" stroke="url(#hr-rim)" stroke-width="4.2" stroke-linecap="round" opacity=".78"/>
          <path d="M122 66 C 180 56, 232 98, 312 82" stroke="url(#hr-rim)" stroke-width="2.4" stroke-linecap="round" opacity=".62"/>
        </svg>
        <span class="preview-stat">5K Strands · Marschner</span>
      </div>
    `;
  }

  return `
    <div class="card-preview preview-generic" aria-hidden="true">
      <span class="preview-stat">WebGPU · TSL</span>
    </div>
  `;
}
