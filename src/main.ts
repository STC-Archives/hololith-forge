import './style.css';
import { createRouter, type RouteEntry } from './router/createRouter';
import { DEMO_REGISTRY } from './demos/registry';
import { mountHomePage } from './pages/homePage';

const pageRoot = document.getElementById('page-root');
if (!pageRoot) {
  throw new Error('Missing #page-root container');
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
    mount: (root: HTMLElement) => demo.mount(root, DEMO_REGISTRY, demo),
  })),
];

const router = createRouter({
  root: pageRoot,
  defaultPath: '/',
  routes,
  onRouteChange: (path) => {
    document.body.classList.toggle('is-home', path === '/');
  },
});

void router.start();
