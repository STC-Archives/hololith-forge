import {
  DEMO_CATEGORY_LABELS,
  DEMO_REGISTRY,
  UPCOMING_IDEAS,
  type DemoCategory,
} from '../demos/registry';
import { bindFrameMeter, fpsButton, fpsReadout } from '../ui/fps';
import { renderPreviewArtwork } from '../demos/previews';
import type { PageInstance } from '../router/createRouter';
import { mountHomeBackdrop, type HomeBackdropHandle } from './homeBackdrop';

export async function mountHomePage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="home-shell">
      <div class="home-backdrop" id="home-backdrop"></div>

      <div class="home-container">
        <header class="home-hero">
          <div class="hero-meta-row">
            <span class="badge" id="home-gpu-badge">COGITATOR INIT</span>
            ${fpsButton}${fpsReadout}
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

  // --- 2. 预构建并缓存所有 Demo 卡片 DOM，筛选和搜索零 SVG 重解析 ---
  const emptyStateEl = document.createElement('div');
  emptyStateEl.className = 'empty-state';
  emptyStateEl.innerHTML = '<p>暂无匹配的实验项目，试试切换分类或清空搜索词。</p>';

  const cardEntries = DEMO_REGISTRY.map((demo) => {
    const template = document.createElement('template');
    template.innerHTML = `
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
    `.trim();
    const el = template.content.firstElementChild as HTMLAnchorElement;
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
    return { demo, el, haystack };
  });

  const renderCards = () => {
    const q = query.trim().toLowerCase();
    const visible: HTMLElement[] = [];
    for (const entry of cardEntries) {
      if (activeCategory !== 'all' && entry.demo.category !== activeCategory) continue;
      if (q && !entry.haystack.includes(q)) continue;
      visible.push(entry.el);
    }
    if (visible.length === 0) {
      gridEl.replaceChildren(emptyStateEl);
      return;
    }
    gridEl.replaceChildren(...visible);
  };

  // 单一委托鼠标追光 + rAF 节流 + 悬停缓存 Rect，避免高频触发布局重算
  const events = new AbortController();
  let hoveredCard: HTMLElement | null = null;
  let hoveredRect: DOMRect | null = null;
  let pendingX = 0;
  let pendingY = 0;
  let pointerRaf = 0;

  gridEl.addEventListener(
    'pointerover',
    (e) => {
      const card = (e.target as Element | null)?.closest<HTMLElement>('.demo-card') ?? null;
      if (card !== hoveredCard) {
        hoveredCard = card;
        hoveredRect = card ? card.getBoundingClientRect() : null;
      }
    },
    { signal: events.signal, passive: true },
  );
  gridEl.addEventListener(
    'pointerleave',
    () => {
      hoveredCard = null;
      hoveredRect = null;
    },
    { signal: events.signal, passive: true },
  );
  gridEl.addEventListener(
    'pointermove',
    (e) => {
      if (!hoveredCard) return;
      pendingX = e.clientX;
      pendingY = e.clientY;
      if (pointerRaf) return;
      pointerRaf = requestAnimationFrame(() => {
        pointerRaf = 0;
        if (!hoveredCard) return;
        const rect = hoveredRect ?? hoveredCard.getBoundingClientRect();
        hoveredRect = rect;
        hoveredCard.style.setProperty('--mx', `${pendingX - rect.left}px`);
        hoveredCard.style.setProperty('--my', `${pendingY - rect.top}px`);
      });
    },
    { signal: events.signal, passive: true },
  );
  root.addEventListener(
    'scroll',
    () => {
      hoveredRect = null;
    },
    { signal: events.signal, passive: true },
  );

  renderFilterPills();
  renderCards();

  const onSearch = () => {
    query = searchInput.value;
    renderCards();
  };
  searchInput.addEventListener('input', onSearch, { signal: events.signal });

  // --- 3. 挂载轻量原生 WebGPU 等高线氛围背景 ---
  gpuBadgeEl.textContent = 'COGITATOR INIT…';
  const meter = bindFrameMeter(root, events.signal);
  mountHomeBackdrop(backdropHost, meter.frame)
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
      meter.frame(performance.now(), false);
    });

  return {
    dispose: () => {
      disposed = true;
      if (pointerRaf) cancelAnimationFrame(pointerRaf);
      events.abort();
      backdrop?.dispose();
      backdrop = null;
    },
  };
}
