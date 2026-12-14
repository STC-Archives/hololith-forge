import {
  DEMO_CATEGORY_LABELS,
  DEMO_REGISTRY,
  UPCOMING_IDEAS,
  type DemoCategory,
  type DemoDefinition,
} from '../demos/registry';
import shipConcept from '../battleship/crown-of-ash.webp';
import type { PageInstance } from '../router/createRouter';
import { mountHomeBackdrop, type HomeBackdropHandle } from './homeBackdrop';

function renderPreviewArtwork(demo: DemoDefinition): string {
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
        <svg viewBox="0 0 1536 504" xmlns="http://www.w3.org/2000/svg">
          <image href="${shipConcept}" width="1536" height="504" preserveAspectRatio="xMidYMin slice" />
        </svg>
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

  return `
    <div class="card-preview preview-generic" aria-hidden="true">
      <span class="preview-stat">WebGPU · TSL</span>
    </div>
  `;
}

export async function mountHomePage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="home-shell">
      <div class="home-backdrop" id="home-backdrop"></div>

      <div class="home-container">
        <header class="home-hero">
          <div class="hero-meta-row">
            <span class="badge" id="home-gpu-badge">COGITATOR INIT</span>
            <a
              class="hero-stack-tag"
              href="https://github.com/STC-Archives/hololith-forge"
              target="_blank"
              rel="noreferrer"
            >
              STC-ARCHIVES / hololith-forge · Three.js 0.187 · TSL
            </a>
          </div>
          <h1 class="hero-title">
            Hololith <span class="title-gradient">Forge</span>
          </h1>
          <p class="hero-subtitle">
            隶属 STC-Archives 档案馆的实时全息石板锻炉 —— 以 WebGPU 思算核心与 Three.js Shading Language (TSL) 为机魂，持续锻造并归档大规模粒子、流体、织物、光线步进、程序化材质与 GPU 驱动渲染蓝图。
          </p>

          <div class="hero-stats">
            <div class="stat-box">
              <span class="stat-num" id="home-demo-total">${DEMO_REGISTRY.length}</span>
              <span class="stat-label">已归档 STC 蓝图</span>
            </div>
            <div class="stat-box">
              <span class="stat-num">WebGPU</span>
              <span class="stat-label">思算机并行渲染管线</span>
            </div>
            <div class="stat-box">
              <span class="stat-num">TSL</span>
              <span class="stat-label">节点式光影圣典</span>
            </div>
          </div>
        </header>

        <section class="home-toolbar" aria-label="STC 蓝图筛选与搜索">
          <div class="filter-pills" id="home-filter-pills" role="tablist"></div>
          <label class="search-box">
            <span class="search-icon" aria-hidden="true">⌕</span>
            <input
              id="home-search-input"
              type="search"
              placeholder="检索 STC 蓝图、技术标签（如 Curl、SPH、Indirect）…"
              autocomplete="off"
            />
          </label>
        </section>

        <section class="demo-grid" id="home-demo-grid" aria-label="STC 全息蓝图列表"></section>

        <section class="home-roadmap" aria-label="待掘 STC 蓝图与扩展指引" ${UPCOMING_IDEAS.length ? '' : 'hidden'}>
          <div class="section-head">
            <h2>待掘 STC 蓝图 · Forge Roadmap</h2>
            <span class="section-hint">归档新全息蓝图只需在 <code>src/demos/registry.ts</code> 追加一条配置即可自动接入</span>
          </div>
          <div class="roadmap-grid">
            ${UPCOMING_IDEAS.map(
              (idea) => `
              <article class="roadmap-card">
                <span class="roadmap-cat">${DEMO_CATEGORY_LABELS[idea.category]}</span>
                <h3>${idea.title}</h3>
                <p>${idea.note}</p>
              </article>
            `,
            ).join('')}
          </div>
        </section>

        <footer class="home-footer">
          <span>STC-Archives / hololith-forge · Praise the Omnissiah</span>
          <span>每项 STC 蓝图独立路由与显存生命周期管理</span>
        </footer>
      </div>
    </div>
  `;

  const backdropHost = root.querySelector<HTMLElement>('#home-backdrop')!;
  const gpuBadgeEl = root.querySelector<HTMLElement>('#home-gpu-badge')!;
  const filterPillsEl = root.querySelector<HTMLElement>('#home-filter-pills')!;
  const searchInput = root.querySelector<HTMLInputElement>('#home-search-input')!;
  const gridEl = root.querySelector<HTMLElement>('#home-demo-grid')!;

  let activeCategory: 'all' | DemoCategory = 'all';
  let query = '';
  let backdrop: HomeBackdropHandle | null = null;
  let disposed = false;

  // --- 1. 渲染分类筛选胶囊 ---
  const categories: Array<'all' | DemoCategory> = ['all', 'compute', 'interactive', 'shader'];

  const renderFilterPills = () => {
    filterPillsEl.replaceChildren();
    categories.forEach((cat) => {
      const count =
        cat === 'all'
          ? DEMO_REGISTRY.length
          : DEMO_REGISTRY.filter((d) => d.category === cat).length;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-pill${activeCategory === cat ? ' active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(activeCategory === cat));
      btn.innerHTML = `<span>${DEMO_CATEGORY_LABELS[cat]}</span><span class="pill-count">${count}</span>`;
      btn.addEventListener('click', () => {
        activeCategory = cat;
        renderFilterPills();
        renderCards();
      });
      filterPillsEl.appendChild(btn);
    });
  };

  // --- 2. 渲染 Demo 卡片网格（含鼠标追光效果） ---
  const renderCards = () => {
    const q = query.trim().toLowerCase();
    const filtered = DEMO_REGISTRY.filter((demo) => {
      if (activeCategory !== 'all' && demo.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        `STC-${demo.number}`,
        demo.title,
        demo.subtitle,
        demo.description,
        DEMO_CATEGORY_LABELS[demo.category],
        ...demo.tags,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="empty-state">
          <p>暂无匹配的实验项目，试试切换分类或清空搜索词。</p>
        </div>
      `;
      return;
    }

    gridEl.innerHTML = filtered
      .map(
        (demo) => `
        <a
          href="${demo.path}"
          data-route="${demo.path}"
          class="demo-card"
          style="--card-accent: ${demo.accent}"
        >
          ${renderPreviewArtwork(demo)}
          <div class="card-body">
            <div class="card-top-meta">
              <span class="card-number">STC-${demo.number}</span>
              <span class="card-cat">${DEMO_CATEGORY_LABELS[demo.category]}</span>
            </div>
            <h2 class="card-title">${demo.title}</h2>
            <p class="card-subtitle">${demo.subtitle}</p>
            <p class="card-desc">${demo.description}</p>
            <div class="card-tags">
              ${demo.tags.map((tag) => `<span class="tag-chip">${tag}</span>`).join('')}
            </div>
            <div class="card-cta">
              <span>激活全息投影</span>
              <span class="cta-arrow" aria-hidden="true">→</span>
            </div>
          </div>
        </a>
      `,
      )
      .join('');

    gridEl.querySelectorAll<HTMLElement>('.demo-card').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
      });
    });
  };

  renderFilterPills();
  renderCards();

  const onSearch = () => {
    query = searchInput.value;
    renderCards();
  };
  searchInput.addEventListener('input', onSearch);

  // --- 3. 挂载轻量 WebGPU + TSL 地形等高线氛围背景 ---
  gpuBadgeEl.textContent = 'COGITATOR INIT…';
  mountHomeBackdrop(backdropHost)
    .then((handle) => {
      if (disposed) {
        handle.dispose();
        return;
      }
      backdrop = handle;
      gpuBadgeEl.textContent = handle.isWebGPU
        ? 'COGITATOR · WEBGPU ACTIVE'
        : 'COGITATOR · WEBGL FALLBACK';
      gpuBadgeEl.classList.toggle('fallback', !handle.isWebGPU);
    })
    .catch((err) => {
      console.warn('Home backdrop initialization skipped:', err);
      gpuBadgeEl.textContent = 'READY';
    });

  return {
    dispose: () => {
      disposed = true;
      searchInput.removeEventListener('input', onSearch);
      backdrop?.dispose();
      backdrop = null;
    },
  };
}
