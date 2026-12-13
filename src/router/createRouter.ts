export type RoutePath = '/' | '/rubik';

export interface PageInstance {
  dispose: () => void;
}

export type PageMountFn = (root: HTMLElement) => Promise<PageInstance> | PageInstance;

export interface RouterOptions {
  root: HTMLElement;
  routes: Record<RoutePath, { title: string; mount: PageMountFn }>;
  defaultRoute: RoutePath;
}

function normalizePath(pathname: string): RoutePath {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/rubik' || clean === '/cube') {
    return '/rubik';
  }
  return '/';
}

export function createRouter(options: RouterOptions) {
  const { root, routes, defaultRoute } = options;
  let activePage: PageInstance | null = null;
  let activePath: RoutePath | null = null;
  let navigationToken = 0;

  const updateNavLinks = (path: RoutePath) => {
    document.querySelectorAll<HTMLAnchorElement>('[data-route]').forEach((el) => {
      const isCurrent = el.dataset.route === path;
      el.classList.toggle('active', isCurrent);
      if (isCurrent) {
        el.setAttribute('aria-current', 'page');
      } else {
        el.removeAttribute('aria-current');
      }
    });
  };

  const renderRoute = async (rawPath: string) => {
    const path = normalizePath(rawPath) in routes ? normalizePath(rawPath) : defaultRoute;
    if (path === activePath && activePage) {
      return;
    }

    const token = ++navigationToken;

    if (activePage) {
      activePage.dispose();
      activePage = null;
    }

    root.replaceChildren();
    activePath = path;
    updateNavLinks(path);

    const routeDef = routes[path];
    document.title = routeDef.title;

    try {
      const instance = await routeDef.mount(root);
      if (token !== navigationToken) {
        instance.dispose();
        return;
      }
      activePage = instance;
    } catch (err) {
      console.error(`Failed to mount route "${path}":`, err);
    }
  };

  const navigate = (path: RoutePath) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    void renderRoute(path);
  };

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest<HTMLAnchorElement>('a[data-route]');
    if (!anchor) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    const nextPath = normalizePath(anchor.dataset.route ?? '/');
    navigate(nextPath);
  });

  window.addEventListener('popstate', () => {
    void renderRoute(window.location.pathname);
  });

  return {
    start: () => renderRoute(window.location.pathname),
    navigate,
  };
}
