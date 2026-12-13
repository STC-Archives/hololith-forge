export interface PageInstance {
  dispose: () => void;
}

export type PageMountFn = (root: HTMLElement) => Promise<PageInstance> | PageInstance;

export interface RouteEntry {
  path: string;
  title: string;
  mount: PageMountFn;
}

export interface RouterOptions {
  root: HTMLElement;
  routes: RouteEntry[];
  defaultPath: string;
  onRouteChange?: (path: string) => void;
}

function normalizePath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

export function createRouter(options: RouterOptions) {
  const { root, routes, defaultPath, onRouteChange } = options;
  const routeMap = new Map<string, RouteEntry>(
    routes.map((entry) => [normalizePath(entry.path), entry]),
  );

  let activePage: PageInstance | null = null;
  let activePath: string | null = null;
  let navigationToken = 0;

  const resolveRoute = (rawPath: string): RouteEntry => {
    const normalized = normalizePath(rawPath);
    return routeMap.get(normalized) ?? routeMap.get(defaultPath) ?? routes[0];
  };

  const renderRoute = async (rawPath: string) => {
    const entry = resolveRoute(rawPath);
    const nextPath = normalizePath(entry.path);
    if (nextPath === activePath && activePage) {
      return;
    }

    const token = ++navigationToken;

    if (activePage) {
      activePage.dispose();
      activePage = null;
    }

    root.replaceChildren();
    activePath = nextPath;
    document.title = entry.title;
    onRouteChange?.(nextPath);

    try {
      const instance = await entry.mount(root);
      if (token !== navigationToken) {
        instance.dispose();
        return;
      }
      activePage = instance;
    } catch (err) {
      console.error(`Failed to mount route "${nextPath}":`, err);
    }
  };

  const navigate = (path: string) => {
    const normalized = normalizePath(path);
    if (window.location.pathname !== normalized) {
      window.history.pushState({}, '', normalized);
    }
    void renderRoute(normalized);
  };

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest<HTMLAnchorElement>('a[data-route]');
    if (!anchor) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(anchor.dataset.route ?? '/');
  });

  window.addEventListener('popstate', () => {
    void renderRoute(window.location.pathname);
  });

  return {
    start: () => renderRoute(window.location.pathname),
    navigate,
    getCurrentPath: () => activePath ?? normalizePath(window.location.pathname),
  };
}
