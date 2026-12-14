import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'VitePress Ariada Fixture',
  description: 'Fixture docs site for the Ariada VitePress integration.',

  // The build fails without this: the bundler's default target ("modules"
  // baseline — chrome87/edge88/es2020/firefox78/safari14) is older than the
  // syntax the site generator emits, and esbuild refuses to transform the
  // two destructurings in its client bundle down to it ("Transforming
  // destructuring to the configured target environment ... is not supported
  // yet"). Verified by removing this block and building from a clean dist:
  // the build fails with exactly those two errors at the resolution this
  // tree carries today (vite 6.4.x — the override ceiling in the root
  // manifest holds vitepress there; at vite 8 the defaults happen to cover
  // the syntax, which is how this comment once briefly went stale).
  //
  // So the target is named here, at the fixture, where the reason is
  // visible — not inherited from whichever bundler major resolves.
  vite: {
    build: { target: 'es2022' },
  },
});
