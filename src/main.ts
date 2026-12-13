import './style.css';
import { createRouter, type RouteEntry } from './router/createRouter';
import { DEMO_REGISTRY } from './demos/registry';
import { mountHomePage } from './pages/homePage';

const pageRoot = document.getElementById('page-root');
if (!pageRoot) {
  throw new Error('Missing #page-root container');
}

const demoNav = document.getElementById('demo-nav');
const demoSwitcher = document.getElementById('demo-switcher-select') as HTMLSelectElement | null;

if (demoSwitcher) {
  demoSwitcher.innerHTML = DEMO_REGISTRY.map(
    (demo) => `<option value="${demo.path}">STC-${demo.number} · ${demo.title}</option>`,
  ).join('');
}

const routes: RouteEntry[] = [
  {
    path: '/',
    title: 'Hololith Forge · STC-Archives',
    mount: mountHomePage,
  },
  ...DEMO_REGISTRY.map((demo) => ({
    path: demo.path,
    title: demo.pageTitle,
    mount: demo.mount,
  })),
];

const router = createRouter({
  root: pageRoot,
  defaultPath: '/',
  routes,
  onRouteChange: (path) => {
    const isHome = path === '/';
    document.body.classList.toggle('is-home', isHome);
    if (demoNav) {
      demoNav.hidden = isHome;
    }
    if (demoSwitcher && !isHome) {
      demoSwitcher.value = path;
    }
  },
});

if (demoSwitcher) {
  demoSwitcher.addEventListener('change', () => {
    router.navigate(demoSwitcher.value);
  });
}

void router.start();
