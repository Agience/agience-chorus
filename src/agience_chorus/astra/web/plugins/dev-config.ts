// The dev server's `/config.js`, from a file a dev stack writes. `public/config.js` derives each
// service's address from the page's host and fixed local ports; a stack that runs its services on
// ports of its own states them instead, in the file `AGIENCE_DEV_CONFIG_JS` names. The file is read
// on every request, so a restarted stack is picked up on the next page load. Unset, the dev server
// serves `public/config.js` as before. The build never uses it.
import { readFileSync } from 'fs'
import type { Plugin } from 'vite'

export function devConfigJs(path: string | undefined): Plugin {
  return {
    name: 'agience-dev-config-js',
    apply: 'serve',
    configureServer(server) {
      if (!path) return
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== '/config.js') return next()
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(readFileSync(path, 'utf-8'))
      })
    },
  }
}
