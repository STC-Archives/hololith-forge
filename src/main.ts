import './style.css';
import { createRouter } from './router/createRouter';
import { mountParticlesPage } from './pages/particlesPage';
import { mountRubikPage } from './pages/rubikPage';

const pageRoot = document.getElementById('page-root');
if (!pageRoot) {
  throw new Error('Missing #page-root container');
}

const router = createRouter({
  root: pageRoot,
  defaultRoute: '/',
  routes: {
    '/': {
      title: 'CG Lab · WebGPU + TSL 大规模粒子',
      mount: mountParticlesPage,
    },
    '/rubik': {
      title: 'CG Lab · WebGPU + TSL 魔方模拟器',
      mount: mountRubikPage,
    },
  },
});

void router.start();
